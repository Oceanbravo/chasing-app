-- CHASING 用戶報料一期（2026-12-25）
-- 僅草稿：整段貼到 app PR，等創始人確認後才可在 Supabase Dashboard 執行。
-- 本輪禁止執行。不含密鑰。不改現有表、不改現有 RLS、不改現有 GRANT。
-- 前端只用 publishable key；service key 不進前端。
-- 用戶只能插入 pending；狀態改為 approved / rejected 由管理員核過官方源後在後台處理。
-- 通過後的列才可被匿名讀取，頁面標「由 @昵稱 提供線索」。絕不自動上站。

create table if not exists public.event_tips (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  nickname text not null,
  body text not null,
  source_url text not null,
  event_id text,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint event_tips_nickname_len check (char_length(nickname) between 1 and 40),
  constraint event_tips_body_len check (char_length(body) between 1 and 2000),
  constraint event_tips_source_https check (source_url ~ '^https://[^[:space:]]+$'),
  constraint event_tips_status_chk check (status in ('pending', 'approved', 'rejected')),
  constraint event_tips_review_stamp check (
    (status = 'pending' and reviewed_at is null)
    or (status in ('approved', 'rejected') and reviewed_at is not null)
  )
);

create index if not exists event_tips_author_created_idx
  on public.event_tips (author_id, created_at desc);
create index if not exists event_tips_event_status_idx
  on public.event_tips (event_id, status);

alter table public.event_tips enable row level security;

drop policy if exists "event_tips public approved read" on public.event_tips;
create policy "event_tips public approved read" on public.event_tips
  for select
  using (status = 'approved');

drop policy if exists "event_tips own read" on public.event_tips;
create policy "event_tips own read" on public.event_tips
  for select
  to authenticated
  using (auth.uid() = author_id);

drop policy if exists "event_tips own insert pending" on public.event_tips;
create policy "event_tips own insert pending" on public.event_tips
  for insert
  to authenticated
  with check (
    auth.uid() = author_id
    and status = 'pending'
    and reviewed_at is null
  );

-- 不授予 authenticated update/delete。用戶不能自己改狀態或把自己的 pending 改成 approved。
grant select on public.event_tips to anon, authenticated;
grant insert on public.event_tips to authenticated;

create or replace function public.guard_event_tips_insert()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;
  new.status := 'pending';
  new.reviewed_at := null;
  if (
    select count(*) from public.event_tips
    where author_id = new.author_id
      and created_at > now() - interval '1 hour'
  ) >= 5 then
    raise exception '報料過於頻繁，請稍後再試';
  end if;
  return new;
end;
$$;

drop trigger if exists event_tips_insert_guard on public.event_tips;
create trigger event_tips_insert_guard
  before insert on public.event_tips
  for each row
  execute procedure public.guard_event_tips_insert();
