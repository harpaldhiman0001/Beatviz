-- Additive Release Studio schema: no changes to existing account or billing records.
begin;
create table public.bv_release_kits(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check(char_length(btrim(name)) between 1 and 120),
  kit_data jsonb not null default '{}'::jsonb check(jsonb_typeof(kit_data)='object' and octet_length(kit_data::text)<=65536),
  cover_path text check(cover_path is null or (split_part(cover_path,'/',1)=user_id::text and split_part(cover_path,'/',2)=id::text and split_part(cover_path,'/',3)<>'' and array_length(string_to_array(cover_path,'/'),1)=3)),
  revision bigint not null default 1 check(revision>0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bv_release_kits_owner_updated_idx on public.bv_release_kits(user_id,updated_at desc,id);
create table public.bv_brand_kits(
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  brand_data jsonb not null default '{}'::jsonb check(jsonb_typeof(brand_data)='object' and octet_length(brand_data::text)<=8192),
  revision bigint not null default 1 check(revision>0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.bv_release_kits enable row level security;
alter table public.bv_brand_kits enable row level security;
revoke all on public.bv_release_kits,public.bv_brand_kits from public,anon,authenticated;
grant select,delete on public.bv_release_kits,public.bv_brand_kits to authenticated;
grant insert(id,user_id,name,kit_data,cover_path) on public.bv_release_kits to authenticated;
grant update(name,kit_data,cover_path) on public.bv_release_kits to authenticated;
grant insert(user_id,brand_data) on public.bv_brand_kits to authenticated;
grant update(brand_data) on public.bv_brand_kits to authenticated;
grant all on public.bv_release_kits,public.bv_brand_kits to service_role;
create policy bv_release_read on public.bv_release_kits for select to authenticated using((select auth.uid())=user_id);
create policy bv_release_insert on public.bv_release_kits for insert to authenticated with check((select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')<>'true');
create policy bv_release_update on public.bv_release_kits for update to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id);
create policy bv_release_delete on public.bv_release_kits for delete to authenticated using((select auth.uid())=user_id);
create policy bv_brand_read on public.bv_brand_kits for select to authenticated using((select auth.uid())=user_id);
create policy bv_brand_insert on public.bv_brand_kits for insert to authenticated with check((select auth.uid())=user_id and coalesce((select auth.jwt())->>'is_anonymous','false')<>'true');
create policy bv_brand_update on public.bv_brand_kits for update to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id);
create policy bv_brand_delete on public.bv_brand_kits for delete to authenticated using((select auth.uid())=user_id);
create trigger bv_touch_release before update on public.bv_release_kits for each row execute function beatviz_private.touch_project();
create trigger bv_touch_brand before update on public.bv_brand_kits for each row execute function beatviz_private.touch_project();

-- Compressed cover artwork only; original-resolution files remain on the user's device.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('beatviz-release-art','beatviz-release-art',false,2097152,array['image/jpeg','image/png','image/webp']);
create policy bv_release_art_read on storage.objects for select to authenticated using(bucket_id='beatviz-release-art' and (storage.foldername(name))[1]=(select auth.uid()::text));
create policy bv_release_art_insert on storage.objects for insert to authenticated with check(bucket_id='beatviz-release-art' and (storage.foldername(name))[1]=(select auth.uid()::text) and coalesce((select auth.jwt())->>'is_anonymous','false')<>'true');
create policy bv_release_art_delete on storage.objects for delete to authenticated using(bucket_id='beatviz-release-art' and (storage.foldername(name))[1]=(select auth.uid()::text));
commit;
