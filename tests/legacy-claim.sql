begin;
insert into beatviz_private.legacy_accounts(legacy_id,email,display_name,created_at,was_verified,trial_started_at,trial_ends_at,paid_until,subscription_status,launch_sent_count)
values ('test-only-legacy','legacy-fixture@example.invalid','Legacy fixture','2025-01-01T00:00Z',true,'2025-01-01T00:00Z','2025-01-08T00:00Z','2027-01-01T00:00Z','active',1);
insert into beatviz_private.legacy_transactions(payment_id,order_id,legacy_id,invoice_no,base_paise,cgst_paise,sgst_paise,amount_paise,paid_at,subscription_start,subscription_end,status)
values ('pay_fixture_legacy','order_fixture_legacy','test-only-legacy','BV-FIXTURE-LEGACY',4375,263,262,4900,'2025-01-02T00:00Z','2025-01-02T00:00Z','2025-02-01T00:00Z','paid');
insert into beatviz_private.legacy_projects(legacy_id,source_project_id,name,updated_at,original_data,project_data)
values ('test-only-legacy','old_project_fixture','Fixture project','2025-01-03T00:00Z','{}','{"appName":"BeatViz","formatVersion":1,"legacyReattach":true,"settings":{"aspectRatio":"16:9","exportQuality":"hd"}}');
insert into auth.users(id,email,raw_user_meta_data) values('bcf0743e-72b4-46b0-baa5-cd0773ed1001','legacy-fixture@example.invalid','{"name":"Fixture"}');
do $$ begin if exists(select 1 from public.bv_projects where user_id='bcf0743e-72b4-46b0-baa5-cd0773ed1001') then raise exception 'Unverified user claimed project';end if;end $$;
update auth.users set email_confirmed_at=now() where id='bcf0743e-72b4-46b0-baa5-cd0773ed1001';
do $$ begin
if not exists(select 1 from public.bv_entitlements where user_id='bcf0743e-72b4-46b0-baa5-cd0773ed1001' and trial_ends_at='2025-01-08T00:00Z' and paid_until='2027-01-01T00:00Z') then raise exception 'Entitlements not preserved';end if;
if not exists(select 1 from public.bv_transactions where user_id='bcf0743e-72b4-46b0-baa5-cd0773ed1001' and amount_paise=4900 and invoice_no='BV-FIXTURE-LEGACY') then raise exception 'Legacy transaction missing';end if;
if not exists(select 1 from public.bv_projects where user_id='bcf0743e-72b4-46b0-baa5-cd0773ed1001' and name='Fixture project') then raise exception 'Legacy project missing';end if;
if not exists(select 1 from public.bv_email_events where user_id='bcf0743e-72b4-46b0-baa5-cd0773ed1001' and event_key='launch199' and state='sent') then raise exception 'Historical email record not preserved';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"bcf0743e-72b4-46b0-baa5-cd0773ed1001","role":"authenticated"}',true);
do $$ begin
if has_schema_privilege(current_user,'beatviz_private','USAGE') then raise exception 'private archive schema is exposed';end if;
  begin perform 1 from beatviz_private.legacy_accounts limit 1; raise exception 'private archive exposed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'PASS: verified-email claim retains trial, paid expiry, projects, historic transaction and email tracking' as result;
rollback;
