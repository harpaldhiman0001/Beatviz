/* One browser-safe Supabase client shared by all BeatViz pages. */
(() => {
  'use strict';
  const url = 'https://ydzvhfyadcnzcckcweku.supabase.co';
  const key = 'sb_publishable_dVw-7FpGONR0qID56EBeoA_Nj1kGbgb';
  if (!window.supabase) throw new Error('Supabase could not load. Please refresh.');
  const client = window.supabase.createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' }
  });
  const page = path => new URL(path, location.href).href;
  const emptyStatus = () => ({isActive:false,trialActive:false,trialDaysLeft:0,trialEnd:null,trialUsed:true,expiresAt:null});
  function deriveStatus(row, now = Date.now()) {
    if (!row) return emptyStatus();
    const isActive = Date.parse(row.paid_until) > now;
    const trialActive = !isActive && Date.parse(row.trial_ends_at) > now;
    return {isActive, trialActive, trialDaysLeft:trialActive ? Math.ceil((Date.parse(row.trial_ends_at)-now)/86400000) : 0,
      trialEnd:row.trial_ends_at,trialUsed:!trialActive,expiresAt:row.paid_until};
  }
  async function currentUser() {
    const {data: {session}, error: sessionError} = await client.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session) return null;
    const {data,error} = await client.auth.getUser();
    if (error) throw error;
    return data.user || null;
  }
  async function status(userId) {
    const {data,error} = await client.from('bv_entitlements').select('trial_ends_at,paid_until').eq('user_id',userId).maybeSingle();
    if (error) throw error;
    return deriveStatus(data);
  }
  async function payment(payload) {
    const {data,error} = await client.functions.invoke('beatviz-payments', {body:payload});
    if (error) {
      let message = 'Payment service is unavailable. Please try again.';
      try { message = (await error.context.json()).error || message; } catch {}
      throw new Error(message);
    }
    if (!data?.success) throw new Error(data?.error || 'Payment request failed.');
    return data;
  }
  function clearLegacySession() {
    ['bvtoken','bvuser','bvsub','bv_session','bvtrialvids'].forEach(k => localStorage.removeItem(k));
  }
  window.BeatViz = Object.freeze({client,url,page,emptyStatus,deriveStatus,currentUser,status,payment,clearLegacySession});
})();
