-- CHASING 消息中心通知表 + RLS（2026-12-26）
-- 仅提交 SQL 供创始人审阅，本任务未在 Supabase 执行。
-- 批准后请在 Supabase SQL Editor 手动执行。

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  actor_name text not null default '',
  type text not null check (type in ('comment', 'reply', 'checkin')),
  post_id uuid,
  post_title text not null default '',
  body text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

create index if not exists notifications_user_unread_idx
  on public.notifications (user_id)
  where read_at is null;

alter table public.notifications enable row level security;

-- 用户只能读取自己的通知
drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own"
  on public.notifications
  for select
  to authenticated
  using (auth.uid() = user_id);

-- 用户只能将自己的通知标记为已读
drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own"
  on public.notifications
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 用户只能删除自己的通知（可选清理）
drop policy if exists "notifications_delete_own" on public.notifications;
create policy "notifications_delete_own"
  on public.notifications
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- 写入由服务端 / 触发器（security definer 或 service role）负责，不对匿名或普通客户端开放直接 insert。
