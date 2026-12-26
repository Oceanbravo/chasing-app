-- psql -X -v ON_ERROR_STOP=1 -f tests/reply-notifications.sql
-- Disposable blank PostgreSQL cluster only. Never run fixtures in Supabase.
\set ON_ERROR_STOP on
create role authenticated nologin;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$select current_setting('test.uid')::uuid$$;
grant usage on schema auth to authenticated;
create table public.posts (
  id uuid primary key, author_id uuid references auth.users,
  body text, title text, kind text default 'free', status text default 'published', deleted_at timestamptz
);
\ir ../supabase/notifications.sql
\ir ../supabase/notifications.sql

create function uid(n int) returns uuid immutable language sql as
  $$select lpad(n::text,32,'0')::uuid$$;
insert into auth.users select uid(n) from generate_series(1,4) n;
insert into public.posts(id,author_id,body,title) values
  (uid(10),uid(1),'{"reportType":"support"}','FanHub'),
  (uid(11),uid(4),'{"reportType":"give"}','Other');
create function check_delivery(n int, actor int, kind_name text, target text, expected int[],
    expected_type text, parent int default 10, visibility text default 'published')
returns void language plpgsql as $$
declare
  got uuid[];
begin
  insert into public.posts(id,author_id,body,title,status)
  values(uid(n),uid(actor),jsonb_build_object('reportType',kind_name,'parentId',uid(parent),
    'nickname','Fan','description','Test '||n,'replyToId',target,'replyToNick','Untrusted')::text,
    'Test',visibility);
  select array_agg(user_id order by user_id) into got from public.notifications where body='Test '||n;
  if coalesce(got,'{}') <> array(select uid(i) from unnest(expected) i order by i)
     or exists(select from public.notifications where body='Test '||n and
       (post_id is distinct from uid(parent) or comment_id is distinct from uid(n) or actor_id <> uid(actor) or read_at is not null or type <> expected_type))
  then raise exception 'Case % failed. Recipients %',n,got; end if;
  raise notice 'PASS %',n;
end;
$$;
select check_delivery(20,2,'comment','','{1}','comment');
select check_delivery(21,3,'comment',uid(20)::text,'{1,2}','reply');
select check_delivery(22,1,'comment',uid(20)::text,'{2}','reply');
select check_delivery(23,3,'comment',uid(22)::text,'{1}','reply');
select check_delivery(24,2,'reply',uid(20)::text,'{1}','reply');
select check_delivery(25,1,'comment',uid(22)::text,'{}','reply');
select check_delivery(26,4,'checkin','','{1}','checkin');
select check_delivery(27,3,'comment',uid(26)::text,'{1,4}','reply');
select check_delivery(28,1,'checkin',uid(21)::text,'{3}','reply');
select check_delivery(29,3,'comment',uid(20)::text,'{4}','comment',11);
select check_delivery(30,3,'comment','bad-id','{1}','comment');
select check_delivery(31,3,'comment',uid(999)::text,'{1}','comment');
select check_delivery(32,3,'comment',uid(20)::text,'{}','reply',10,'pending');
select check_delivery(33,3,'comment',uid(20)::text,'{}','reply',999);
update public.posts set status='closed' where id=uid(26);
select check_delivery(34,3,'comment',uid(26)::text,'{1}','comment');
update public.posts set deleted_at=now() where id=uid(20);
select check_delivery(35,3,'comment',uid(20)::text,'{1}','comment');
update public.posts set status='rejected' where id=uid(11);
select check_delivery(36,3,'comment',uid(29)::text,'{}','reply',11);
insert into public.posts(id,author_id,body) values(uid(37),uid(2),'plain text');
select check_delivery(38,1,'comment',uid(37)::text,'{}','reply');
select check_delivery(39,4,'comment',uid(21)::text,'{1,3}','reply');

set role authenticated;
set test.uid='00000000-0000-0000-0000-000000000002';
do $$
begin
  if (select count(*) from public.notifications)<>2 or exists
    (select from public.notifications where user_id<>auth.uid()) then raise exception 'RLS read'; end if;
  update public.notifications set read_at=now() where user_id<>auth.uid();
  if found then raise exception 'RLS other'; end if;
  update public.notifications set read_at=now() where body='Test 22';
  if not found then raise exception 'RLS own'; end if;
  raise notice 'PASS RLS read and mark own only';
end $$;
reset role;
