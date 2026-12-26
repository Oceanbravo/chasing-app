-- CHASING · 在 Supabase SQL Editor 整段执行，可重复运行。
-- 仅影响此后新增的公开评论、回复和打卡，不回填或清空历史消息。
begin;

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

-- comment_id 保存触发通知的新行，不是其 replyToId。老消息保持 NULL。
alter table public.notifications add column if not exists comment_id uuid;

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

-- 保留上面的 RLS 限制，客户端只需读消息、标记已读和删除自己的消息。
grant select, delete, update (read_at) on public.notifications to authenticated;

-- parentId 指向主题帖，replyToId 指向同一帖下被直接回复的评论或打卡。
-- 两个收件人均从 posts 查得，不使用客户端提供的昵称或用户 ID。
create or replace function public.notify_on_post_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_body jsonb;
  v_parent_id uuid;
  v_parent_author uuid;
  v_parent_title text;
  v_reply_id uuid;
  v_reply_author uuid;
  v_target jsonb;
  v_type text;
begin
  if NEW.kind is distinct from 'free' or NEW.status is distinct from 'published'
     or NEW.deleted_at is not null or NEW.author_id is null then
    return NEW;
  end if;

  -- 非 JSON 旧帖、无效父帖或静态物料 ID 不阻塞发帖。
  begin
    v_body := NEW.body::jsonb;
    v_type := v_body->>'reportType';
    if v_type is null or v_type not in ('comment', 'reply', 'checkin') then
      return NEW;
    end if;
    v_parent_id := (v_body->>'parentId')::uuid;
  exception when invalid_text_representation then
    return NEW;
  end;

  select p.author_id, coalesce(p.title, '')
    into v_parent_author, v_parent_title
    from public.posts p
   where p.id = v_parent_id and p.id <> NEW.id
     and p.kind = 'free' and p.status = 'published' and p.deleted_at is null;
  if not found then return NEW; end if;

  -- 无效或跨帖的回复引用不能增加收件人，也不影响原帖主收到通知。
  if nullif(btrim(v_body->>'replyToId'), '') is not null then
    begin
      v_reply_id := (v_body->>'replyToId')::uuid;
      select r.author_id, r.body::jsonb
        into v_reply_author, v_target
        from public.posts r
       where r.id = v_reply_id and r.id not in (NEW.id, v_parent_id)
         and r.kind = 'free' and r.status = 'published' and r.deleted_at is null;
      if not found
         or coalesce(v_target->>'reportType', '') not in ('comment', 'reply', 'checkin')
         or (v_target->>'parentId')::uuid is distinct from v_parent_id then
        v_reply_author := null;
      end if;
    exception when invalid_text_representation then
      v_reply_author := null;
    end;
  end if;

  -- 帖主回复他人时仍通知对方。两种身份属于同一人时只写一行。
  insert into public.notifications
    (user_id, actor_id, actor_name, type, post_id, comment_id, post_title, body)
  select distinct recipient, NEW.author_id,
         left(btrim(coalesce(v_body->>'nickname', '')), 60),
         case when v_reply_author is not null then 'reply' else v_type end,
         v_parent_id, NEW.id, v_parent_title,
         left(coalesce(nullif(v_body->>'description', ''), NEW.title, ''), 200)
    from (values (v_parent_author), (v_reply_author)) as recipients(recipient)
   where recipient is not null and recipient <> NEW.author_id;
  return NEW;
end;
$$;

revoke execute on function public.notify_on_post_insert() from public;
drop trigger if exists trg_notify_on_post_insert on public.posts;
create trigger trg_notify_on_post_insert
  after insert on public.posts
  for each row
  execute function public.notify_on_post_insert();

commit;
