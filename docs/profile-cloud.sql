-- CHASING 個人資料全雲端（2026-12-21）：整段貼到 Supabase Dashboard → SQL Editor → Run。
-- 可重跑（冪等）。不含任何密鑰。
-- 現有表已經夠用（遠端實測）：profiles（暱稱/頭像，公開讀、自己改）、
-- user_preferences（主題/語言，自己讀寫）、user_follows（關注藝人，自己讀寫）、
-- avatars 圖片空間已存在。這段只補五個缺口，不重建表、不動既有資料：
--   1) user_preferences 加 settings jsonb（記「哪些設定真的同步過」，
--      免雲端預設值淺色/中文洗掉你本機的深色設定）
--   2) 主題允許 auto（跟隨系統，原本只收 light/dark）
--   3) profiles 允許自己新增自己的列（原本只有註冊觸發器能建，舊帳號沒列就卡死）
--   4) 三張表 API 權限重新確認（RLS 仍把關：只能碰自己的列，profiles 公開讀）
--   5) avatars 圖片空間權限重新確認（公開讀、登入只傳/改/刪自己資料夾，512KB 圖片）

-- 1) 設定包
alter table public.user_preferences
  add column if not exists settings jsonb not null default '{}'::jsonb;

-- 2) 主題 auto
alter table public.user_preferences
  drop constraint if exists user_preferences_theme_mode_check;
alter table public.user_preferences
  add constraint user_preferences_theme_mode_check
  check (theme_mode in ('light','dark','auto'));

-- 3) profiles 自己補建自己的列（信用分等伺服器欄位仍有觸發器守衛）
alter table public.profiles enable row level security;
drop policy if exists "profiles public read" on public.profiles;
create policy "profiles public read" on public.profiles for select
  using (true);
drop policy if exists "profiles own insert" on public.profiles;
create policy "profiles own insert" on public.profiles for insert to authenticated
  with check (auth.uid() = user_id);
drop policy if exists "profiles own update" on public.profiles;
create policy "profiles own update" on public.profiles for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 4) API 權限（RLS 仍把關）
grant select on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant select, insert, update on public.user_preferences to authenticated;
grant select, insert, delete on public.user_follows to authenticated;
alter table public.user_preferences enable row level security;
alter table public.user_follows enable row level security;
drop policy if exists "preferences own all" on public.user_preferences;
create policy "preferences own all" on public.user_preferences for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "follows own all" on public.user_follows;
create policy "follows own all" on public.user_follows for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 5) 頭像空間：公開讀、登入只碰自己資料夾（前端用時間戳檔名，不靠覆寫）
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars','avatars',true,524288,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true, file_size_limit=524288,
  allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "avatars public read" on storage.objects;
create policy "avatars public read" on storage.objects for select
  using (bucket_id = 'avatars');
drop policy if exists "avatars own upload" on storage.objects;
create policy "avatars own upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars own update" on storage.objects;
create policy "avatars own update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars own delete" on storage.objects;
create policy "avatars own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
