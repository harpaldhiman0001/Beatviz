begin;
alter table public.bv_profiles add column marketing_opt_in boolean not null default false;
alter table public.bv_email_events add column leased_until timestamptz, add column next_attempt_at timestamptz not null default now();
create or replace function beatviz_private.initialize_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null and not coalesce(new.is_anonymous,false) then
    insert into public.bv_profiles(user_id,display_name,marketing_opt_in)
    values(new.id,left(coalesce(nullif(new.raw_user_meta_data->>'full_name',''),nullif(new.raw_user_meta_data->>'name',''),split_part(coalesce(new.email,''),'@',1)),160),
      coalesce(new.raw_user_meta_data->>'marketing_opt_in','false')='true')
    on conflict(user_id) do nothing;
    insert into public.bv_entitlements(user_id,trial_started_at,trial_ends_at)
    values(new.id,new.email_confirmed_at,new.email_confirmed_at+interval '7 days') on conflict(user_id) do nothing;
  end if;
  return new;
end; $$;
-- Service-only queue with idempotent keys. Marketing is not enabled by default.
create function public.bv_queue_account_emails() returns void language plpgsql security invoker set search_path='' as $$
begin
  insert into public.bv_email_events(user_id,event_key)
  select e.user_id,'launch199' from public.bv_entitlements e join public.bv_profiles p on p.user_id=e.user_id
  where p.marketing_opt_in and e.trial_ends_at > now() and e.trial_ends_at <= now()+interval '2 days' and e.paid_until is null
  on conflict do nothing;
  insert into public.bv_email_events(user_id,event_key)
  select user_id,'expiry:'||extract(epoch from paid_until)::bigint::text from public.bv_entitlements
  where paid_until<=now() and paid_until>now()-interval '7 days'
  on conflict do nothing;
end; $$;
revoke all on function public.bv_queue_account_emails() from public,anon,authenticated;
grant execute on function public.bv_queue_account_emails() to service_role;

create function public.bv_claim_email_events() returns setof public.bv_email_events
language sql security invoker set search_path='' as $$
  with candidates as (
    select id from public.bv_email_events where state in ('pending','failed') and attempts<5
      and next_attempt_at<=now() and (leased_until is null or leased_until<now())
    order by created_at limit 20 for update skip locked
  )
  update public.bv_email_events e set leased_until=now()+interval '5 minutes',attempts=e.attempts+1
  from candidates where e.id=candidates.id returning e.*;
$$;
revoke all on function public.bv_claim_email_events() from public,anon,authenticated;
grant execute on function public.bv_claim_email_events() to service_role;
commit;
