-- ============================================================================
-- comments_privacy.sql —— 隐藏评论邮箱（2026-12-17）
-- 作用：匿名访客（网页）再也读不到评论者邮箱；站长后台用管理密钥照常看。
-- 原理：把"公开读评论"从原始表 comments 挪到视图 comments_public（不含 email 列），
--       原始表 comments 的读取权限改为：只有带正确 x-admin-key 请求头才能读。
-- 执行方式：Supabase 控制台 → SQL Editor → 整段粘贴 → 把下面的 你的管理密钥 换成后台填的那串 → Run。
-- 说明：可重复执行；执行后要等 1-2 分钟生效。
-- ============================================================================

-- 1) 公开视图：访客能读的评论字段（不含 email）
create or replace view public.comments_public
with (security_barrier = true) as
select id, url, pid, nick, is_admin, pinned, content, created_at, replied
from public.comments;

grant select on public.comments_public to anon, authenticated;

-- 2) 原始表 comments：只让带管理密钥的请求读（后台评论管理靠 x-admin-key）
drop policy if exists "comments_select" on public.comments;
drop policy if exists "comments_select_admin" on public.comments;

create policy "comments_select_admin" on public.comments
for select
using (
  coalesce(current_setting('request.headers', true)::jsonb->>'x-admin-key', '') = '你的管理密钥'
);

-- 3) 校验（可选）：在 SQL Editor 跑下面这句应返回 0 行（匿名读不到）
-- select count(*) from public.comments;
