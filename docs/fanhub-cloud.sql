-- CHASING FanHub 直接發布（2026-12-21）：整段貼到 Supabase Dashboard → SQL Editor → Run。
-- 可重跑（冪等）。不含任何密鑰。登入即發、自己可下架、管理員（postgres）可管理。

-- 1) posts 權限（RLS 仍把關：公開只讀 published，寫只限自己）
grant select on public.posts to anon, authenticated;
grant insert, update on public.posts to authenticated;

-- 2) 改狀態守衛：登入用戶可直接 published（或 pending），自己可 closed／軟刪；
--    author／created_at 不可改，被拒帖不可自己復活；postgres／service_role 全權管理。
create or replace function public.guard_post_status()
returns trigger language plpgsql as $$
begin
  if current_user in ('postgres','supabase_admin','service_role') then return new; end if;
  if tg_op = 'INSERT' then
    if new.status not in ('published','pending') then
      raise exception '新增帖子狀態只能是 published 或 pending';
    end if;
    return new;
  end if;
  if new.created_at is distinct from old.created_at then raise exception '不允許修改此欄位'; end if;
  if new.author_id is distinct from old.author_id then raise exception '不允許轉移帖子作者'; end if;
  if old.status = 'rejected' and new.status = 'published' then
    raise exception '已被下架的帖子不能自己重新發布';
  end if;
  if new.status not in ('published','pending','closed') then
    raise exception '不允許此狀態';
  end if;
  return new;
end; $$;

-- 3) 圖片空間：公開讀、登入只上傳／刪除自己資料夾，單檔 3MB，只收圖片
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fan-spots','fan-spots',true,3145728,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true, file_size_limit=3145728,
  allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "fan-spots public read" on storage.objects;
create policy "fan-spots public read" on storage.objects for select
  using (bucket_id = 'fan-spots');
drop policy if exists "fan-spots own upload" on storage.objects;
create policy "fan-spots own upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'fan-spots' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "fan-spots own delete" on storage.objects;
create policy "fan-spots own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'fan-spots' and (storage.foldername(name))[1] = auth.uid()::text);
