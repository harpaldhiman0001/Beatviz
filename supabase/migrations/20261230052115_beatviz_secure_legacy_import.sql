-- Private, one-time migration archive. No passwords or legacy session tokens.
begin;
create table beatviz_private.legacy_accounts (
  legacy_id text primary key,
  email text not null unique check(email=lower(btrim(email))),
  display_name text not null,
  created_at timestamptz not null,
  was_verified boolean not null,
  auth_provider text,
  previous_supabase_id text,
  trial_started_at timestamptz not null,
  trial_ends_at timestamptz not null,
  paid_from timestamptz,
  paid_until timestamptz,
  subscription_status text not null,
  razorpay_reference text,
  email_sent_count integer not null default 0,
  email_last_sent timestamptz,
  launch_sent_count integer not null default 0,
  launch_last_sent timestamptz,
  -- UUID remains recorded after account deletion, preventing an unrelated
  -- replacement account from claiming this old account automatically.
  claimed_by uuid unique,
  claimed_at timestamptz,
  imported_at timestamptz not null default now(),
  check(trial_ends_at>=trial_started_at)
);
create table beatviz_private.legacy_transactions (
  payment_id text primary key,
  order_id text not null unique,
  legacy_id text not null references beatviz_private.legacy_accounts(legacy_id),
  invoice_no text not null unique,
  base_paise integer not null,
  cgst_paise integer not null,
  sgst_paise integer not null,
  amount_paise integer not null check(amount_paise>0),
  paid_at timestamptz not null,
  subscription_start timestamptz not null,
  subscription_end timestamptz not null,
  status text not null
);
create index bv_legacy_transactions_owner_idx on beatviz_private.legacy_transactions(legacy_id);
create table beatviz_private.legacy_projects (
  id uuid primary key default gen_random_uuid(),
  legacy_id text not null references beatviz_private.legacy_accounts(legacy_id),
  source_project_id text not null,
  name text not null,
  updated_at timestamptz not null,
  original_data jsonb not null,
  project_data jsonb not null,
  unique(legacy_id,source_project_id)
);
create index bv_legacy_projects_owner_idx on beatviz_private.legacy_projects(legacy_id);
alter table beatviz_private.legacy_accounts enable row level security;
alter table beatviz_private.legacy_transactions enable row level security;
alter table beatviz_private.legacy_projects enable row level security;
revoke all on beatviz_private.legacy_accounts,beatviz_private.legacy_transactions,beatviz_private.legacy_projects from public,anon,authenticated;

-- Old receipts have other valid sale prices; keep them exactly as recorded.
alter table public.bv_payment_orders drop constraint bv_payment_orders_amount_paise_check;
alter table public.bv_payment_orders add constraint bv_payment_orders_positive_amount check(amount_paise>0);
alter table public.bv_transactions drop constraint bv_transactions_amount_paise_check;
alter table public.bv_transactions add constraint bv_transactions_positive_amount check(amount_paise>0);
alter table public.bv_transactions add column base_paise integer,add column cgst_paise integer,add column sgst_paise integer,add column source text not null default 'razorpay' check(source in ('razorpay','legacy'));

create or replace function beatviz_private.initialize_user() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  old_account beatviz_private.legacy_accounts%rowtype;
begin
  if new.email_confirmed_at is null or coalesce(new.is_anonymous,false) then return new; end if;
  -- Only the Auth-managed, verified email is used. Never trust editable user metadata for ownership.
  select * into old_account from beatviz_private.legacy_accounts
    where email=lower(btrim(new.email)) for update;
  if found and old_account.claimed_by is null then
    insert into public.bv_profiles(user_id,display_name,created_at,marketing_opt_in)
      values(new.id,left(old_account.display_name,160),old_account.created_at,
        coalesce(new.raw_user_meta_data->>'marketing_opt_in','false')='true')
      on conflict(user_id) do nothing;
    insert into public.bv_entitlements(user_id,trial_started_at,trial_ends_at,paid_until,created_at)
      values(new.id,old_account.trial_started_at,old_account.trial_ends_at,old_account.paid_until,old_account.created_at)
      on conflict(user_id) do update set
        trial_started_at=excluded.trial_started_at,trial_ends_at=excluded.trial_ends_at,
        paid_until=greatest(public.bv_entitlements.paid_until,excluded.paid_until),
        created_at=least(public.bv_entitlements.created_at,excluded.created_at);
    insert into public.bv_payment_orders(order_id,user_id,amount_paise,currency,created_at)
      select order_id,new.id,amount_paise,'INR',paid_at from beatviz_private.legacy_transactions where legacy_id=old_account.legacy_id and status='paid';
    insert into public.bv_transactions(payment_id,order_id,user_id,amount_paise,currency,invoice_no,paid_at,subscription_start,subscription_end,base_paise,cgst_paise,sgst_paise,source)
      select payment_id,order_id,new.id,amount_paise,'INR',invoice_no,paid_at,subscription_start,subscription_end,base_paise,cgst_paise,sgst_paise,'legacy'
      from beatviz_private.legacy_transactions where legacy_id=old_account.legacy_id and status='paid';
    insert into public.bv_projects(id,user_id,name,aspect_ratio,export_quality,project_data,created_at,updated_at)
      select id,new.id,left(name,120),coalesce(project_data->'settings'->>'aspectRatio','16:9'),coalesce(project_data->'settings'->>'exportQuality','hd'),project_data,updated_at,updated_at
      from beatviz_private.legacy_projects where legacy_id=old_account.legacy_id;
    if old_account.launch_sent_count>0 then
      insert into public.bv_email_events(user_id,event_key,state,provider_id,sent_at) values(new.id,'launch199','sent','legacy-import',old_account.launch_last_sent) on conflict do nothing;
    end if;
    update beatviz_private.legacy_accounts set claimed_by=new.id,claimed_at=now() where legacy_id=old_account.legacy_id;
  elsif found then
    -- The account is already associated. Do not issue another trial to a new UUID using the same verified email.
    if old_account.claimed_by<>new.id then
      insert into public.bv_profiles(user_id,display_name) values(new.id,left(old_account.display_name,160)) on conflict do nothing;
      insert into public.bv_entitlements(user_id,trial_started_at,trial_ends_at) values(new.id,old_account.trial_started_at,least(old_account.trial_ends_at,now())) on conflict do nothing;
    end if;
  else
    insert into public.bv_profiles(user_id,display_name,marketing_opt_in)
      values(new.id,left(coalesce(nullif(new.raw_user_meta_data->>'full_name',''),nullif(new.raw_user_meta_data->>'name',''),split_part(coalesce(new.email,''),'@',1)),160),
        coalesce(new.raw_user_meta_data->>'marketing_opt_in','false')='true') on conflict do nothing;
    insert into public.bv_entitlements(user_id,trial_started_at,trial_ends_at)
      values(new.id,new.email_confirmed_at,new.email_confirmed_at+interval '7 days') on conflict do nothing;
  end if;
  return new;
end; $$;
revoke all on function beatviz_private.initialize_user() from public,anon,authenticated;
commit;
