import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const env = (name: string) => Deno.env.get(name) || "";
const url = env("SUPABASE_URL");
const publishable = env("BEATVIZ_PUBLISHABLE_KEY") || env("SUPABASE_ANON_KEY");
const secret = env("BEATVIZ_SERVICE_KEY") || env("SUPABASE_SERVICE_ROLE_KEY");
const razorKey = env("RAZORPAY_KEY_ID");
const razorSecret = env("RAZORPAY_KEY_SECRET");
const webhookSecret = env("RAZORPAY_WEBHOOK_SECRET");
const amount = 19900;
const currency = "INR";
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, secret, options);
const authClient = createClient(url, publishable, options);
const allowedOrigins = new Set(["https://beatviz.in","https://www.beatviz.in","https://harpaldhiman0001.github.io","http://localhost:8000","http://127.0.0.1:8000"]);
const encoder = new TextEncoder();

class RequestError extends Error { constructor(message: string, public status = 400) { super(message); } }
function json(req: Request, data: unknown, status = 200) {
  const origin = req.headers.get("origin") || "";
  const headers = new Headers({"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin",
    "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods":"POST, OPTIONS"});
  if (allowedOrigins.has(origin)) headers.set("Access-Control-Allow-Origin",origin);
  return new Response(JSON.stringify(data),{status,headers});
}
async function verifiedHmac(message: string, hex: string, key: string) {
  if (!/^[0-9a-f]{64}$/i.test(hex) || !key) return false;
  const bytes = new Uint8Array(hex.match(/../g)!.map(x => Number.parseInt(x,16)));
  const cryptoKey = await crypto.subtle.importKey("raw",encoder.encode(key),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  return crypto.subtle.verify("HMAC",cryptoKey,bytes,encoder.encode(message));
}
async function razor(path: string, body?: object) {
  if (!razorKey || !razorSecret) throw new RequestError("Payments are not configured yet.",503);
  const res = await fetch("https://api.razorpay.com/v1/"+path,{
    method:body?"POST":"GET",headers:{"Authorization":"Basic "+btoa(razorKey+":"+razorSecret),"Content-Type":"application/json"},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new RequestError("Payment provider could not complete the request.",502);
  return await res.json();
}
function validId(value: unknown, prefix: string): string {
  if(typeof value!=="string" || !new RegExp("^"+prefix+"_[A-Za-z0-9]{5,64}$").test(value))throw new RequestError("Invalid payment reference.");
  return value;
}
async function findOrder(orderId: string) {
  const {data,error}=await admin.from("bv_payment_orders").select("order_id,user_id,amount_paise,currency").eq("order_id",orderId).maybeSingle();
  if(error) throw error;
  return data;
}
async function fulfill(order: {order_id:string;user_id:string;amount_paise:number;currency:string}, paymentId: string) {
  // Never accept a browser-supplied amount or payment state.
  const [payment,remoteOrder]=await Promise.all([razor("payments/"+paymentId),razor("orders/"+order.order_id)]);
  if(payment.id!==paymentId||payment.order_id!==order.order_id||payment.status!=="captured"||
      payment.amount!==order.amount_paise||payment.currency!==order.currency||payment.amount_refunded>0||
      remoteOrder.id!==order.order_id||remoteOrder.status!=="paid"||remoteOrder.amount!==order.amount_paise||
      remoteOrder.currency!==order.currency||remoteOrder.amount_paid!==order.amount_paise)
    throw new RequestError("Payment is not yet captured or could not be verified. Please try again shortly.",409);
  const {data,error}=await admin.rpc("bv_fulfill_payment",{p_user_id:order.user_id,p_order_id:order.order_id,p_payment_id:paymentId});
  if(error)throw error;
  return data;
}
Deno.serve(async(req)=>{
  if(req.method==="OPTIONS") return json(req,{},200);
  if(req.method!=="POST") return json(req,{success:false,error:"Method not allowed"},405);
  try {
    const raw=await req.text();
    if(raw.length>100000)throw new RequestError("Request is too large.",413);
    const payload=JSON.parse(raw);
    const hookSignature=req.headers.get("x-razorpay-signature");
    if(hookSignature){
      if(!webhookSecret||!await verifiedHmac(raw,hookSignature,webhookSecret))throw new RequestError("Invalid webhook signature.",401);
      if(!["payment.captured","order.paid"].includes(payload.event))return json(req,{success:true,ignored:true});
      const payment=payload.payload?.payment?.entity;
      if(!payment) return json(req,{success:true,ignored:true});
      const paymentId=validId(payment.id,"pay"),orderId=validId(payment.order_id,"order");
      const order=await findOrder(orderId);
      if(!order)return json(req,{success:true,ignored:true}); // Other Razorpay products use the same account.
      await fulfill(order,paymentId);
      return json(req,{success:true});
    }
    const token=(req.headers.get("authorization")||"").match(/^Bearer (.+)$/i)?.[1];
    if(!token)throw new RequestError("Please log in.",401);
    const {data:{user},error}=await authClient.auth.getUser(token);
    if(error||!user?.email_confirmed_at||user.is_anonymous)throw new RequestError("Please sign in with a verified account.",401);
    if(payload.action==="createOrder"){
      const {data:ent,error:entError}=await admin.from("bv_entitlements").select("user_id").eq("user_id",user.id).maybeSingle();
      if(entError||!ent)throw new RequestError("Account setup is not complete.",403);
      const {count,error:countError}=await admin.from("bv_payment_orders").select("order_id",{count:"exact",head:true}).eq("user_id",user.id).gte("created_at",new Date(Date.now()-3600000).toISOString());
      if(countError)throw countError;
      if((count||0)>=15)throw new RequestError("Too many payments attempted. Try again later.",429);
      const result=await razor("orders",{amount,currency,receipt:"bv_"+crypto.randomUUID().replaceAll("-",""),notes:{plan:"BeatViz Launch Pass"}});
      const orderId=validId(result.id,"order");
      if(result.amount!==amount||result.currency!==currency)throw new RequestError("Invalid order response.",502);
      const {error:insertError}=await admin.from("bv_payment_orders").insert({order_id:orderId,user_id:user.id,amount_paise:amount,currency});
      if(insertError)throw insertError;
      return json(req,{success:true,orderId,amount,currency,keyId:razorKey});
    }
    if(payload.action==="verifyPayment"){
      const orderId=validId(payload.razorpay_order_id,"order"),paymentId=validId(payload.razorpay_payment_id,"pay");
      const order=await findOrder(orderId);
      if(!order||order.user_id!==user.id)throw new RequestError("Order not found.",404);
      if(!await verifiedHmac(order.order_id+"|"+paymentId,payload.razorpay_signature||"",razorSecret))throw new RequestError("Invalid payment signature.",400);
      return json(req,await fulfill(order,paymentId));
    }
    throw new RequestError("Unknown action.");
  }catch(error){
    if(error instanceof RequestError)return json(req,{success:false,error:error.message},error.status);
    console.error("BeatViz payment failure",error instanceof Error ? error.name : "backend error");
    return json(req,{success:false,error:"Payment service could not complete this request."},500);
  }
});
