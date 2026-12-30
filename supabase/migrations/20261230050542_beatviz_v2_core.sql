-- BeatViz v2: additive schema; no existing Google data is overwritten.
begin;
create schema if not exists beatviz_private;
revoke all on schema beatviz_private from public, anon, authenticated;

create table public.bv_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 160),
  created_at timestamptz not null default now()
);
create table public.bv_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  trial_started_at timestamptz not null,
  trial_ends_at timestamptz not null,
  paid_until timestamptz,
  created_at timestamptz not null default now(),
  check (trial_ends_at >= trial_started_at)
);
create table public.bv_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  aspect_ratio text not null default '16:9',
  export_quality text not null default 'hd',
  project_data jsonb not null default '{}'::jsonb check (jsonb_typeof(project_data) = 'object' and octet_length(project_data::text) <= 2097152),
  revision bigint not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bv_projects_owner_updated_idx on public.bv_projects (user_id, updated_at desc, id);
create table public.bv_payment_orders (
  order_id text primary key,
  user_id uuid not null references auth.users(id) on delete restrict,
  amount_paise integer not null check (amount_paise = 19900),
  currency text not null check (currency = 'INR'),
  created_at timestamptz not null default now()
);
create index bv_payment_orders_user_idx on public.bv_payment_orders(user_id);
create table public.bv_transactions (
  payment_id text primary key,
  order_id text not null unique references public.bv_payment_orders(order_id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  amount_paise integer not null check (amount_paise = 19900),
  currency text not null check (currency = 'INR'),
  invoice_no text not null unique,
  paid_at timestamptz not null default now(),
  subscription_start timestamptz not null,
  subscription_end timestamptz not null,
  check(subscription_end > subscription_start)
);
create index bv_transactions_user_paid_idx on public.bv_transactions(user_id, paid_at desc);
create table public.bv_email_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null,
  state text not null default 'pending' check (state in ('pending','sent','failed')),
  attempts integer not null default 0 check (attempts >= 0),
  provider_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique(user_id,event_key)
);
create index bv_email_events_pending_idx on public.bv_email_events(created_at) where state in ('pending','failed');

alter table public.bv_profiles enable row level security;
alter table public.bv_entitlements enable row level security;
alter table public.bv_projects enable row level security;
alter table public.bv_payment_orders enable row level security;
alter table public.bv_transactions enable row level security;
alter table public.bv_email_events enable row level security;
revoke all on public.bv_profiles, public.bv_entitlements, public.bv_projects, public.bv_payment_orders, public.bv_transactions, public.bv_email_events from anon, authenticated;
grant select on public.bv_profiles, public.bv_entitlements, public.bv_transactions to authenticated;
grant select, delete on public.bv_projects to authenticated;
grant insert (id,user_id,name,aspect_ratio,export_quality,project_data) on public.bv_projects to authenticated;
grant update (name,aspect_ratio,export_quality,project_data) on public.bv_projects to authenticated;
grant all on public.bv_profiles, public.bv_entitlements, public.bv_projects, public.bv_payment_orders, public.bv_transactions, public.bv_email_events to service_role;

create policy bv_profiles_own_read on public.bv_profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy bv_entitlements_own_read on public.bv_entitlements for select to authenticated using ((select auth.uid()) = user_id);
create policy bv_transactions_own_read on public.bv_transactions for select to authenticated using ((select auth.uid()) = user_id);
create policy bv_projects_own_read on public.bv_projects for select to authenticated using ((select auth.uid()) = user_id);
create policy bv_projects_own_insert on public.bv_projects for insert to authenticated with check ((select auth.uid()) = user_id and coalesce((select auth.jwt()->>'is_anonymous'),'false') <> 'true');
create policy bv_projects_own_update on public.bv_projects for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy bv_projects_own_delete on public.bv_projects for delete to authenticated using ((select auth.uid()) = user_id);

create function beatviz_private.initialize_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null and not coalesce(new.is_anonymous,false) then
    insert into public.bv_profiles(user_id,display_name)
    values (new.id,left(coalesce(nullif(new.raw_user_meta_data->>'full_name',''),nullif(new.raw_user_meta_data->>'name',''),split_part(coalesce(new.email,''),'@',1)),160))
    on conflict (user_id) do nothing;
    insert into public.bv_entitlements(user_id,trial_started_at,trial_ends_at)
    values (new.id,new.email_confirmed_at,new.email_confirmed_at + interval '7 days')
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function beatviz_private.initialize_user() from public, anon, authenticated;
create trigger bv_initialize_user after insert or update of email_confirmed_at on auth.users
for each row execute function beatviz_private.initialize_user();

create function beatviz_private.touch_project() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.revision := old.revision + 1;
  return new;
end; $$;
revoke all on function beatviz_private.touch_project() from public, anon, authenticated;
create trigger bv_touch_project before update on public.bv_projects for each row execute function beatviz_private.touch_project();

-- Atomic, idempotent fulfillment. The Edge Function must independently verify
-- Razorpay's signature, captured payment, amount, currency and order ownership.
create function public.bv_fulfill_payment(p_user_id uuid,p_order_id text,p_payment_id text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  entitlement public.bv_entitlements%rowtype;
  payment_order public.bv_payment_orders%rowtype;
  prior public.bv_transactions%rowtype;
  starts timestamptz;
  ends timestamptz;
  invoice text;
begin
  select * into entitlement from public.bv_entitlements where user_id=p_user_id for update;
  if not found then raise exception 'Account not verified'; end if;
  select * into payment_order from public.bv_payment_orders where order_id=p_order_id and user_id=p_user_id for update;
  if not found then raise exception 'Order not found'; end if;
  select * into prior from public.bv_transactions where payment_id=p_payment_id or order_id=p_order_id;
  if found then
    if prior.user_id<>p_user_id or prior.payment_id<>p_payment_id or prior.order_id<>p_order_id then
      raise exception 'Payment already assigned';
    end if;
    return jsonb_build_object('success',true,'duplicate',true,'invoiceNo',prior.invoice_no,'expiresAt',entitlement.paid_until);
  end if;
  starts := greatest(now(),coalesce(entitlement.paid_until,now()));
  ends := starts + interval '30 days';
  invoice := 'BV-' || upper(replace(gen_random_uuid()::text,'-',''));
  insert into public.bv_transactions(payment_id,order_id,user_id,amount_paise,currency,invoice_no,subscription_start,subscription_end)
    values (p_payment_id,p_order_id,p_user_id,payment_order.amount_paise,payment_order.currency,invoice,starts,ends);
  update public.bv_entitlements set paid_until=ends where user_id=p_user_id;
  insert into public.bv_email_events(user_id,event_key) values(p_user_id,'invoice:'||p_payment_id) on conflict do nothing;
  return jsonb_build_object('success',true,'invoiceNo',invoice,'expiresAt',ends);
end; $$;
revoke all on function public.bv_fulfill_payment(uuid,text,text) from public, anon, authenticated;
grant execute on function public.bv_fulfill_payment(uuid,text,text) to service_role;

insert into storage.buckets(id,name,public) values ('beatviz-media','beatviz-media',false);
create policy bv_media_own_read on storage.objects for select to authenticated
using (bucket_id='beatviz-media' and (storage.foldername(name))[1]=(select auth.uid()::text));
create policy bv_media_own_insert on storage.objects for insert to authenticated
with check (bucket_id='beatviz-media' and (storage.foldername(name))[1]=(select auth.uid()::text) and coalesce((select auth.jwt()->>'is_anonymous'),'false')<>'true');
create policy bv_media_own_delete on storage.objects for delete to authenticated
using (bucket_id='beatviz-media' and (storage.foldername(name))[1]=(select auth.uid()::text));

-- Preserve trial dates for users who were already verified in this project.
insert into public.bv_profiles(user_id,display_name)
select id,left(coalesce(nullif(raw_user_meta_data->>'full_name',''),nullif(raw_user_meta_data->>'name',''),split_part(coalesce(email,''),'@',1)),160)
from auth.users where email_confirmed_at is not null and not coalesce(is_anonymous,false) on conflict do nothing;
insert into public.bv_entitlements(user_id,trial_started_at,trial_ends_at)
select id,email_confirmed_at,email_confirmed_at + interval '7 days' from auth.users
where email_confirmed_at is not null and not coalesce(is_anonymous,false) on conflict do nothing;
commit;
