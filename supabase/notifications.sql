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

-- ---------------------------------------------------------------------------
-- 写入触发器：posts 新增评论 / 回复 / 打卡时，给父帖作者写入一条通知
-- 仅提交 SQL 供创始人审阅，本任务未在 Supabase 执行。
-- ---------------------------------------------------------------------------
create or replace function public.notify_on_post_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_body jsonb;
  v_report_type text;
  v_notif_type text;
  v_parent_id_text text;
  v_parent_id uuid;
  v_parent_author uuid;
  v_parent_title text;
  v_actor_name text;
  v_notif_body text;
begin
  -- posts.body 为 JSON 文本；异常内容直接跳过，不阻塞发帖
  begin
    v_body := NEW.body::jsonb;
  exception when others then
    return NEW;
  end;

  v_report_type := coalesce(v_body->>'reportType', '');
  if v_report_type not in ('comment', 'reply', 'checkin') then
    return NEW;
  end if;

  if v_report_type = 'comment' and coalesce(v_body->>'replyToId', '') <> '' then
    v_notif_type := 'reply';
  else
    v_notif_type := v_report_type;
  end if;

  v_parent_id_text := coalesce(btrim(v_body->>'parentId'), '');
  if v_parent_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return NEW;
  end if;
  v_parent_id := v_parent_id_text::uuid;

  select p.author_id, coalesce(p.title, '')
    into v_parent_author, v_parent_title
    from public.posts p
   where p.id = v_parent_id;

  -- 父帖不存在或作者为空 → 跳过
  if not found or v_parent_author is null then
    return NEW;
  end if;

  -- 自己评论 / 回复 / 打卡自己 → 不写
  if NEW.author_id is not null and NEW.author_id = v_parent_author then
    return NEW;
  end if;

  v_actor_name := left(coalesce(nullif(btrim(v_body->>'nickname'), ''), ''), 60);
  v_notif_body := left(coalesce(v_body->>'description', NEW.title, ''), 200);

  insert into public.notifications (
    user_id,
    actor_id,
    actor_name,
    type,
    post_id,
    post_title,
    body
  ) values (
    v_parent_author,
    NEW.author_id,
    v_actor_name,
    v_notif_type,
    v_parent_id,
    v_parent_title,
    v_notif_body
  );

  return NEW;
end;
$$;

drop trigger if exists trg_notify_on_post_insert on public.posts;
create trigger trg_notify_on_post_insert
  after insert on public.posts
  for each row
  execute function public.notify_on_post_insert();
