-- 评论防刷升级 SQL
-- 运行方法：Supabase 控制台 → SQL Editor → 粘贴运行（无需改任何内容，管理密钥不涉及本段）
-- 作用：
--   1. 新建 comment_guard 表记录提交日志（邮箱+时间）
--   2. 新建 guard_comment 函数：蜜罐/频率/重复 三重校验后插入评论
--   3. 页面表单仅通过该函数提交，防护服务不可用时拒绝写入
--   4. 2026-12-19：站长前台评论自动识别——昵称 Tsinho + 邮箱 tsinhos@qq.com 同时匹配即 is_admin=true（与后台回复等效）。
--      前端表单走本函数，之前只有 cf_worker.js 有这个判断、Supabase 侧一直没加，所以前台发评论没「站长」标。
--      末尾那条 update 把历史上站长自己发的评论补上标记（可重复执行）。

create table if not exists comment_guard (
  id bigint generated always as identity primary key,
  email text not null,
  created_at timestamptz not null default now()
);

alter table comment_guard enable row level security;

create index if not exists comment_guard_email_time_idx on comment_guard (email, created_at desc);

create or replace function guard_comment(p_url text, p_nick text, p_email text, p_content text, p_pid uuid default null)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(p_email));
  v_last int;
  v_recent int;
  v_id uuid;
  v_is_admin boolean;
begin
  if p_url is null or char_length(p_url) < 1 or char_length(p_url) > 120 then
    return json_build_object('ok', false, 'error', '页面参数无效');
  end if;
  if p_nick is null or char_length(p_nick) < 1 or char_length(p_nick) > 30 then
    return json_build_object('ok', false, 'error', '昵称需 1-30 个字');
  end if;
  if v_email is null or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    return json_build_object('ok', false, 'error', '邮箱格式不正确');
  end if;
  if p_content is null or char_length(p_content) < 1 or char_length(p_content) > 2000 then
    return json_build_object('ok', false, 'error', '内容需 1-2000 个字');
  end if;

  -- Serialize submissions for the same email so concurrent requests cannot bypass rate limits.
  perform pg_advisory_xact_lock(hashtextextended(v_email, 0));

  if p_pid is not null and not exists (
    select 1 from comments where id = p_pid and url = p_url
  ) then
    return json_build_object('ok', false, 'error', '回复的评论不存在或不属于当前页面');
  end if;

  select count(*) into v_last from comment_guard where email = v_email and created_at > now() - interval '30 seconds';
  if v_last > 0 then
    return json_build_object('ok', false, 'error', '发言太快了，请 30 秒后再试');
  end if;

  select count(*) into v_recent from comment_guard where email = v_email and created_at > now() - interval '5 minutes';
  if v_recent >= 3 then
    return json_build_object('ok', false, 'error', '发言太频繁，请稍后再试');
  end if;

  if exists (select 1 from comments where email = v_email and content = p_content and created_at > now() - interval '10 minutes') then
    return json_build_object('ok', false, 'error', '请勿重复提交相同内容');
  end if;

  -- 2026-12-19：站长前台评论识别（与 cf_worker.js 同一规则）：昵称+邮箱同时匹配才打标，普通访客无法伪造
  v_is_admin := (p_nick = 'Tsinho' and v_email = 'tsinhos@qq.com');

  insert into comments (url, pid, nick, email, content, is_admin)
  values (p_url, p_pid, p_nick, v_email, p_content, v_is_admin)
  returning id into v_id;

  insert into comment_guard (email) values (v_email);

  return json_build_object('ok', true, 'id', v_id);
end;
$$;

revoke all on function guard_comment(text, text, text, text, uuid) from public;
grant execute on function guard_comment(text, text, text, text, uuid) to anon, authenticated;

-- 2026-12-19：把历史上前台发的站长评论补打 is_admin（旧数据当时函数没打标）。可重复执行；只认昵称+邮箱同时匹配。
update comments set is_admin = true
where is_admin = false
  and nick = 'Tsinho'
  and lower(btrim(email)) = 'tsinhos@qq.com';
