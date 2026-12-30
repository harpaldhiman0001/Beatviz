-- Transactional fixtures; roll back all test users, data and storage metadata.
begin;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('b1f0743e-72b4-46b0-baa5-cd0773ed1001','studio-a@example.invalid',now(),'{}'),
('b1f0743e-72b4-46b0-baa5-cd0773ed1002','studio-b@example.invalid',now(),'{}');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"b1f0743e-72b4-46b0-baa5-cd0773ed1001","role":"authenticated"}',true);
insert into public.bv_release_kits(id,user_id,name,kit_data,cover_path) values
('b2f0743e-72b4-46b0-baa5-cd0773ed1001','b1f0743e-72b4-46b0-baa5-cd0773ed1001','Test release','{"song":"Test release"}','b1f0743e-72b4-46b0-baa5-cd0773ed1001/b2f0743e-72b4-46b0-baa5-cd0773ed1001/cover.jpg');
insert into public.bv_brand_kits(user_id,brand_data) values('b1f0743e-72b4-46b0-baa5-cd0773ed1001','{"artist":"Fixture"}');
update public.bv_release_kits set name='New name' where id='b2f0743e-72b4-46b0-baa5-cd0773ed1001' and revision=1;
update public.bv_brand_kits set brand_data='{"artist":"Changed fixture"}' where user_id='b1f0743e-72b4-46b0-baa5-cd0773ed1001' and revision=1;
do $$ begin
if not exists(select 1 from public.bv_release_kits where name='New name' and revision=2) then raise exception 'release revision failed';end if;
if not exists(select 1 from public.bv_brand_kits where revision=2) then raise exception 'brand revision failed';end if;
begin
  update public.bv_release_kits set cover_path='b1f0743e-72b4-46b0-baa5-cd0773ed1002/b2f0743e-72b4-46b0-baa5-cd0773ed1001/cover.jpg' where id='b2f0743e-72b4-46b0-baa5-cd0773ed1001';
  raise exception 'accepted foreign cover path';
exception when check_violation then null;end;
begin
  insert into public.bv_release_kits(user_id,name) values('b1f0743e-72b4-46b0-baa5-cd0773ed1002','Unauthorized');
  raise exception 'inserted foreign release';
exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"b1f0743e-72b4-46b0-baa5-cd0773ed1002","role":"authenticated"}',true);
do $$ begin
if exists(select 1 from public.bv_release_kits where id='b2f0743e-72b4-46b0-baa5-cd0773ed1001') then raise exception 'cross account release exposed';end if;
if exists(select 1 from public.bv_brand_kits where user_id='b1f0743e-72b4-46b0-baa5-cd0773ed1001') then raise exception 'cross account brand exposed';end if;
update public.bv_release_kits set name='Unauthorized' where id='b2f0743e-72b4-46b0-baa5-cd0773ed1001';
if found then raise exception 'cross account release changed';end if;
end $$;
reset role;
select 'PASS: own release and brand write, revisions, ownership checks, cross-account denial' as result;
rollback;
