begin;
insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data) values
('e87f8c5b-778a-4b0d-9b88-a77f30110101','beatviz-test-a@example.invalid',now(),'{"name":"Test A"}'),
('e87f8c5b-778a-4b0d-9b88-a77f30110102','beatviz-test-b@example.invalid',now(),'{"name":"Test B"}');
insert into public.bv_payment_orders(order_id,user_id,amount_paise,currency) values('order_test_a','e87f8c5b-778a-4b0d-9b88-a77f30110101',19900,'INR');
do $$ declare a jsonb; b jsonb; begin
if (select count(*) from public.bv_entitlements where user_id in ('e87f8c5b-778a-4b0d-9b88-a77f30110101','e87f8c5b-778a-4b0d-9b88-a77f30110102'))<>2 then raise exception 'trial initialization failed'; end if;
a:=public.bv_fulfill_payment('e87f8c5b-778a-4b0d-9b88-a77f30110101','order_test_a','pay_test_a');
b:=public.bv_fulfill_payment('e87f8c5b-778a-4b0d-9b88-a77f30110101','order_test_a','pay_test_a');
if a->>'expiresAt'<>b->>'expiresAt' or b->>'duplicate'<>'true' then raise exception 'duplicate fulfillment failed'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"e87f8c5b-778a-4b0d-9b88-a77f30110101","role":"authenticated","is_anonymous":false}',true);
insert into public.bv_projects (id,name,project_data) values('2baf0408-e88c-4faa-8c1d-2dbd661d1011','RLS test','{"formatVersion":2}');
update public.bv_projects set name='RLS updated' where id='2baf0408-e88c-4faa-8c1d-2dbd661d1011' and revision=1;
do $$ begin
if (select revision from public.bv_projects where id='2baf0408-e88c-4faa-8c1d-2dbd661d1011')<>2 then raise exception 'revision not updated'; end if;
if has_table_privilege(current_user,'public.bv_entitlements','UPDATE') then raise exception 'untrusted entitlement updates allowed'; end if;
if has_function_privilege(current_user,'public.bv_fulfill_payment(uuid,text,text)','EXECUTE') then raise exception 'untrusted fulfillment allowed'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"e87f8c5b-778a-4b0d-9b88-a77f30110102","role":"authenticated","is_anonymous":false}',true);
do $$ begin
if exists(select 1 from public.bv_projects where id='2baf0408-e88c-4faa-8c1d-2dbd661d1011') then raise exception 'user B can read user A project'; end if;
if exists(select 1 from public.bv_entitlements where user_id='e87f8c5b-778a-4b0d-9b88-a77f30110101') then raise exception 'user B can read user A entitlement'; end if;
begin
insert into public.bv_projects(user_id,name) values('e87f8c5b-778a-4b0d-9b88-a77f30110101','invalid');
raise exception 'cross-account insert allowed';
exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'PASS: trial, atomic duplicate fulfillment, revision, ownership and payment privilege' as result;
rollback;