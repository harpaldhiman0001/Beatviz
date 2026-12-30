import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const env=(name:string)=>Deno.env.get(name)||"";
const admin=createClient(env("SUPABASE_URL"),env("BEATVIZ_SERVICE_KEY")||env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
const workerSecret=env("BEATVIZ_EMAIL_WORKER_SECRET"),providerKey=env("RESEND_API_KEY"),from=env("BEATVIZ_EMAIL_FROM");
const bytes=new TextEncoder();
async function equal(a:string,b:string){
  if(!a||!b)return false;
  const [x,y]=await Promise.all([crypto.subtle.digest("SHA-256",bytes.encode(a)),crypto.subtle.digest("SHA-256",bytes.encode(b))]);
  let diff=0;const A=new Uint8Array(x),B=new Uint8Array(y);for(let i=0;i<A.length;i++)diff|=A[i]^B[i];return diff===0;
}
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
  if(req.method!=="POST")return json({error:"Method not allowed"},405);
  if(!await equal(req.headers.get("x-beatviz-secret")||"",workerSecret))return json({error:"Unauthorized"},401);
  if(!providerKey||!from)return json({error:"Email provider not configured"},503);
  try{
    const {error:queueError}=await admin.rpc("bv_queue_account_emails");if(queueError)throw queueError;
    const {data:jobs,error}=await admin.rpc("bv_claim_email_events");if(error)throw error;
    let sent=0,failed=0,skipped=0;
    for(const job of jobs||[]){
      try{
        const {data:{user},error:userError}=await admin.auth.admin.getUserById(job.user_id);
        if(userError||!user?.email||!user.email_confirmed_at)throw new Error("Verified email unavailable");
        let subject="",text="";
        if(job.event_key.startsWith("invoice:")){
          const paymentId=job.event_key.slice(8);
          const {data:txn,error:txnError}=await admin.from("bv_transactions").select("invoice_no,amount_paise,subscription_end").eq("payment_id",paymentId).eq("user_id",job.user_id).single();
          if(txnError||!txn)throw new Error("Transaction unavailable");
          subject="Your BeatViz Creator payment receipt";
          text="Thank you for your BeatViz Creator purchase.\n\nReceipt: "+txn.invoice_no+"\nAmount: INR "+(txn.amount_paise/100).toFixed(2)+"\nPass valid through "+new Date(txn.subscription_end).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"})+".\n\nSupport: support@beatviz.in";
        }else if(job.event_key==="launch199"){
          const {data:profile}=await admin.from("bv_profiles").select("marketing_opt_in").eq("user_id",job.user_id).single();
          const {data:entitlement}=await admin.from("bv_entitlements").select("paid_until,trial_ends_at").eq("user_id",job.user_id).single();
          if(!profile?.marketing_opt_in||!entitlement||entitlement.paid_until||Date.parse(entitlement?.trial_ends_at)<=Date.now()){
            await admin.from("bv_email_events").update({state:"sent",provider_id:"skipped",sent_at:new Date().toISOString(),leased_until:null}).eq("id",job.id);skipped++;continue;
          }
          subject="Keep creating with the BeatViz Launch Pass";
          text="Your BeatViz trial is ending soon. Get 30 days of Creator access for ₹199 at https://beatviz.in/#pricing.\n\nYou can stop marketing emails by contacting support@beatviz.in.";
        }else if(job.event_key.startsWith("expiry:")){
          const {data:entitlement}=await admin.from("bv_entitlements").select("paid_until").eq("user_id",job.user_id).single();
          if(Date.parse(entitlement?.paid_until)>Date.now()){await admin.from("bv_email_events").update({state:"sent",provider_id:"skipped",sent_at:new Date().toISOString(),leased_until:null}).eq("id",job.id);skipped++;continue;}
          subject="Your BeatViz Creator pass has expired";text="Your saved projects remain in your account. Renew your Creator pass at https://beatviz.in/#pricing when you're ready.";
        }else{throw new Error("Unknown job type");}
        const result=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+providerKey,"Content-Type":"application/json","Idempotency-Key":"beatviz-"+job.id},body:JSON.stringify({from,to:[user.email],subject,text,reply_to:"support@beatviz.in"}),signal:AbortSignal.timeout(10000)});
        if(!result.ok)throw new Error("Email provider error");
        const response=await result.json(),{error:recordError}=await admin.from("bv_email_events").update({state:"sent",provider_id:response.id,sent_at:new Date().toISOString(),leased_until:null}).eq("id",job.id);
        if(recordError)throw recordError;sent++;
      }catch{
        failed++;await admin.from("bv_email_events").update({state:"failed",leased_until:null,next_attempt_at:new Date(Date.now()+Math.min(3600000,60000*2**job.attempts)).toISOString()}).eq("id",job.id);
      }
    }
    return json({sent,failed,skipped});
  }catch(error){console.error("BeatViz mail worker failed",error instanceof Error?error.name:"database error");return json({error:"Email worker could not complete the request."},500);}
});
