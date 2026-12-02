-- ============================================================
-- APP 埋点与统计（2026-12-02）
-- 作用：记录 APP 的打开（open）/ 详情浏览（view）/ 网盘下载（download），
--       供后台「APP 管理」展示今日 / 7 天 / 总计。
-- 说明：独立新表，不动现有 comments / page_views；匿名只能通过 app_track 写入，
--       同设备同事件 1 分钟内只记 1 次，避免刷量。
-- 运行：Supabase 控制台 → SQL Editor → 整段粘贴运行（可重复执行）。
-- ============================================================

create table if not exists public.app_metrics (
  id         bigserial primary key,
  event      text        not null check (event in ('open', 'view', 'download')),
  target     text        not null default '',
  device     text        not null,
  created_at timestamptz not null default now()
);

create index if not exists app_metrics_event_time_idx
  on public.app_metrics (event, created_at desc);

create index if not exists app_metrics_device_idx
  on public.app_metrics (device, event, created_at desc);

alter table public.app_metrics enable row level security;

-- 不建 select 策略：匿名读不到明细，只能通过下面的聚合函数拿数字
drop policy if exists app_metrics_public_read on public.app_metrics;

-- ---------- 写入：APP 调用 ----------
create or replace function public.app_track(
  p_event  text,
  p_target text,
  p_device text
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_last int;
begin
  if p_event is null or p_event not in ('open', 'view', 'download') then
    return json_build_object('ok', false, 'error', 'event 无效');
  end if;

  p_device := btrim(coalesce(p_device, ''));
  if char_length(p_device) < 8 or char_length(p_device) > 64 then
    return json_build_object('ok', false, 'error', 'device 无效');
  end if;

  p_target := btrim(coalesce(p_target, ''));
  if char_length(p_target) > 64 then
    return json_build_object('ok', false, 'error', 'target 过长');
  end if;

  select count(*) into v_last
    from public.app_metrics
   where device = p_device
     and event = p_event
     and created_at > now() - interval '1 minute';
  if v_last > 0 then
    return json_build_object('ok', true, 'skipped', true);
  end if;

  insert into public.app_metrics (event, target, device)
  values (p_event, p_target, p_device);

  return json_build_object('ok', true);
end;
$$;

revoke all on function public.app_track(text, text, text) from public;
grant execute on function public.app_track(text, text, text) to anon, authenticated;

-- ---------- 读取：后台统计卡 ----------
-- 只返回聚合数字，不含设备与明细；匿名可调用，数字本身不敏感
create or replace function public.app_stats()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today json;
  v_week  json;
  v_all   json;
begin
  select json_build_object(
           'open',     count(*) filter (where event = 'open'),
           'view',     count(*) filter (where event = 'view'),
           'download', count(*) filter (where event = 'download')
         )
    into v_today
    from public.app_metrics
   where created_at >= date_trunc('day', now());

  select json_build_object(
           'open',     count(*) filter (where event = 'open'),
           'view',     count(*) filter (where event = 'view'),
           'download', count(*) filter (where event = 'download')
         )
    into v_week
    from public.app_metrics
   where created_at >= now() - interval '7 days';

  select json_build_object(
           'open',     count(*) filter (where event = 'open'),
           'view',     count(*) filter (where event = 'view'),
           'download', count(*) filter (where event = 'download')
         )
    into v_all
    from public.app_metrics;

  return json_build_object('ok', true, 'today', v_today, 'week', v_week, 'total', v_all);
end;
$$;

revoke all on function public.app_stats() from public;
grant execute on function public.app_stats() to anon, authenticated;
