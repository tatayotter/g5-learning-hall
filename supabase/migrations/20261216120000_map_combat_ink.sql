-- Map combat step 3 (Rowil, 2026-12-16): the Rewrite Scroll and Ink Jars.
--
-- Rewrite Scroll: a gold sink. 250 gold in the Shop, at most 5 in the bag. On the knock-out
-- pop-up it gets the kid up where they fell instead of waking in Inkwell Town.
--
-- Ink Jars: popped Blots drip ink into a jar on the map screen (the client counts it). A full
-- jar goes to the bag as an unbrewed Ink Jar (bag holds 3). It brews for 8 hours in the Hideout
-- Kitchen's Ink Kettle (one kettle, at most 3 brews a Manila day; the server clock decides).
-- A brewed jar is poured with one right answer; the client then gives the team 100 curio EXP
-- the same way battles do. A wrong answer keeps the jar.
--
-- Inventory keys (player_inventory): rewrite_scroll, ink_jar (unbrewed), ink_jar_brewed.
-- Re-runnable.

alter table public.player_events drop constraint if exists player_events_event_type_check;
alter table public.player_events add constraint player_events_event_type_check
  check (event_type in ('guild_session', 'main_quest_offline', 'map_offline', 'trainer_offline', 'garden_gather',
                        'gear_purchase', 'trainer_first_win', 'hideout', 'craft', 'curio_feed', 'map_ink'));

create table if not exists public.player_ink_kettle (
  user_id text primary key,
  started_at timestamptz,
  ready_at timestamptz,
  brew_day date,
  brews_today int not null default 0
);
alter table public.player_ink_kettle enable row level security;
revoke all on public.player_ink_kettle from anon;
revoke insert, update, delete on public.player_ink_kettle from authenticated;
grant select on public.player_ink_kettle to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'player_ink_kettle' and policyname = 'player_ink_kettle_read_own') then
    create policy player_ink_kettle_read_own on public.player_ink_kettle for select to authenticated
      using (user_id = public.current_app_user_id());
  end if;
end $$;

-- How many of an item the kid has.
create or replace function public.map_ink_count(p_user_id text, p_key text)
returns int
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce((select quantity from public.player_inventory where app_user_id = p_user_id and item_key = p_key), 0);
$$;
revoke all on function public.map_ink_count(text, text) from public, anon, authenticated;
grant execute on function public.map_ink_count(text, text) to service_role;

-- Everything the screens need: {kitchen, unbrewed, brewed, scrolls, brewing, ready_at, brews_today, brews_left, gold}.
create or replace function public.map_ink_json(p_user_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_k public.player_ink_kettle%rowtype;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_brews int := 0;
begin
  select * into v_k from public.player_ink_kettle where user_id = p_user_id;
  if found and v_k.brew_day = v_today then v_brews := v_k.brews_today; end if;
  return jsonb_build_object(
    'kitchen', exists (select 1 from public.player_hideout_plots where user_id = p_user_id and plot_id = 'kitchen'),
    'unbrewed', public.map_ink_count(p_user_id, 'ink_jar'),
    'brewed', public.map_ink_count(p_user_id, 'ink_jar_brewed'),
    'scrolls', public.map_ink_count(p_user_id, 'rewrite_scroll'),
    'brewing', v_k.ready_at is not null,
    'ready_at', v_k.ready_at,
    'brews_today', v_brews,
    'brews_left', greatest(0, 3 - v_brews),
    'gold', (select gold from public.player_progress where user_id = p_user_id)
  );
end;
$$;
revoke all on function public.map_ink_json(text) from public, anon, authenticated;
grant execute on function public.map_ink_json(text) to service_role;

create or replace function public.get_map_ink(p_user_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if p_user_id is distinct from current_app_user_id() then
    raise exception 'not authorized';
  end if;
  return public.map_ink_json(p_user_id);
end;
$$;
revoke all on function public.get_map_ink(text) from public, anon;
grant execute on function public.get_map_ink(text) to authenticated;

-- ── Rewrite Scroll ───────────────────────────────────────────────────────────
-- 'bought', 'full' (5 in the bag) or 'gold'.
create or replace function public.buy_rewrite_scroll(p_user_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  c_cost constant int := 250;
  c_max constant int := 5;
  v_gold int;
  v_status text;
begin
  if p_user_id is distinct from current_app_user_id() then
    raise exception 'not authorized';
  end if;
  perform pg_advisory_xact_lock(hashtext('map_ink:' || p_user_id));
  insert into public.player_progress (user_id) values (p_user_id) on conflict (user_id) do nothing;
  select gold into v_gold from public.player_progress where user_id = p_user_id for update;
  if public.map_ink_count(p_user_id, 'rewrite_scroll') >= c_max then
    v_status := 'full';
  elsif v_gold < c_cost then
    v_status := 'gold';
  else
    update public.player_progress set gold = gold - c_cost, updated_at = now() where user_id = p_user_id;
    perform public.upsert_inventory(p_user_id, 'rewrite_scroll', 1);
    v_status := 'bought';
  end if;
  return jsonb_build_object('status', v_status, 'cost', c_cost) || public.map_ink_json(p_user_id);
end;
$$;
revoke all on function public.buy_rewrite_scroll(text) from public, anon;
grant execute on function public.buy_rewrite_scroll(text) to authenticated;

-- 'used' or 'none'. The same entry id counts once.
create or replace function public.use_rewrite_scroll(p_user_id text, p_entry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_idem text := 'rewrite:' || p_entry_id::text;
  v_prev jsonb;
  v_out jsonb;
begin
  if p_user_id is distinct from current_app_user_id() then
    raise exception 'not authorized';
  end if;
  if p_entry_id is null then
    raise exception 'entry id required';
  end if;
  perform pg_advisory_xact_lock(hashtext('map_ink:' || p_user_id));
  select payload into v_prev from public.player_events where user_id = p_user_id and idempotency_key = v_idem;
  if found then
    return v_prev || jsonb_build_object('replayed', true) || public.map_ink_json(p_user_id);
  end if;
  if public.map_ink_count(p_user_id, 'rewrite_scroll') < 1 then
    return jsonb_build_object('status', 'none', 'replayed', false) || public.map_ink_json(p_user_id);
  end if;
  perform public.upsert_inventory(p_user_id, 'rewrite_scroll', -1);
  v_out := jsonb_build_object('status', 'used', 'item', 'rewrite_scroll');
  insert into public.player_events (user_id, event_type, occurred_at, payload, idempotency_key)
  values (p_user_id, 'map_ink', now(), v_out, v_idem);
  return v_out || jsonb_build_object('replayed', false) || public.map_ink_json(p_user_id);
end;
$$;
revoke all on function public.use_rewrite_scroll(text, uuid) from public, anon;
grant execute on function public.use_rewrite_scroll(text, uuid) to authenticated;

-- ── Ink Jars ─────────────────────────────────────────────────────────────────
-- A full map jar goes into the bag: 'banked' or 'bag_full' (3 unbrewed jars already; the
-- client keeps its jar full until there's room). The same entry id counts once.
create or replace function public.bank_ink_jar(p_user_id text, p_entry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  c_bag constant int := 3;
  v_idem text := 'ink_jar:' || p_entry_id::text;
  v_prev jsonb;
  v_out jsonb;
begin
  if p_user_id is distinct from current_app_user_id() then
    raise exception 'not authorized';
  end if;
  if p_entry_id is null then
    raise exception 'entry id required';
  end if;
  perform pg_advisory_xact_lock(hashtext('map_ink:' || p_user_id));
  select payload into v_prev from public.player_events where user_id = p_user_id and idempotency_key = v_idem;
  if found then
    return v_prev || jsonb_build_object('replayed', true) || public.map_ink_json(p_user_id);
  end if;
  if public.map_ink_count(p_user_id, 'ink_jar') >= c_bag then
    return jsonb_build_object('status', 'bag_full', 'replayed', false) || public.map_ink_json(p_user_id);
  end if;
  perform public.upsert_inventory(p_user_id, 'ink_jar', 1);
  v_out := jsonb_build_object('status', 'banked', 'item', 'ink_jar');
  insert into public.player_events (user_id, event_type, occurred_at, payload, idempotency_key)
  values (p_user_id, 'map_ink', now(), v_out, v_idem);
  return v_out || jsonb_build_object('replayed', false) || public.map_ink_json(p_user_id);
end;
$$;
revoke all on function public.bank_ink_jar(text, uuid) from public, anon;
grant execute on function public.bank_ink_jar(text, uuid) to authenticated;

-- Puts an unbrewed jar in the kettle: 'brewing', 'no_kitchen', 'busy', 'no_jar' or 'day_limit'.
create or replace function public.start_ink_brew(p_user_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  c_hours constant int := 8;
  c_per_day constant int := 3;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_k public.player_ink_kettle%rowtype;
  v_status text;
begin
  if p_user_id is distinct from current_app_user_id() then
    raise exception 'not authorized';
  end if;
  perform pg_advisory_xact_lock(hashtext('map_ink:' || p_user_id));
  insert into public.player_ink_kettle (user_id) values (p_user_id) on conflict (user_id) do nothing;
  select * into v_k from public.player_ink_kettle where user_id = p_user_id for update;
  if not exists (select 1 from public.player_hideout_plots where user_id = p_user_id and plot_id = 'kitchen') then
    v_status := 'no_kitchen';
  elsif v_k.ready_at is not null then
    v_status := 'busy';
  elsif public.map_ink_count(p_user_id, 'ink_jar') < 1 then
    v_status := 'no_jar';
  elsif v_k.brew_day = v_today and v_k.brews_today >= c_per_day then
    v_status := 'day_limit';
  else
    perform public.upsert_inventory(p_user_id, 'ink_jar', -1);
    update public.player_ink_kettle set
      started_at = now(),
      ready_at = now() + make_interval(hours => c_hours),
      brews_today = case when brew_day = v_today then brews_today + 1 else 1 end,
      brew_day = v_today
    where user_id = p_user_id;
    v_status := 'brewing';
  end if;
  return jsonb_build_object('status', v_status) || public.map_ink_json(p_user_id);
end;
$$;
revoke all on function public.start_ink_brew(text) from public, anon;
grant execute on function public.start_ink_brew(text) to authenticated;

-- Takes a finished jar out of the kettle: 'collected', 'not_ready' or 'empty'.
create or replace function public.collect_ink_brew(p_user_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_k public.player_ink_kettle%rowtype;
  v_status text;
begin
  if p_user_id is distinct from current_app_user_id() then
    raise exception 'not authorized';
  end if;
  perform pg_advisory_xact_lock(hashtext('map_ink:' || p_user_id));
  select * into v_k from public.player_ink_kettle where user_id = p_user_id for update;
  if not found or v_k.ready_at is null then
    v_status := 'empty';
  elsif v_k.ready_at > now() then
    v_status := 'not_ready';
  else
    update public.player_ink_kettle set started_at = null, ready_at = null where user_id = p_user_id;
    perform public.upsert_inventory(p_user_id, 'ink_jar_brewed', 1);
    v_status := 'collected';
  end if;
  return jsonb_build_object('status', v_status) || public.map_ink_json(p_user_id);
end;
$$;
revoke all on function public.collect_ink_brew(text) from public, anon;
grant execute on function public.collect_ink_brew(text) to authenticated;

-- Pours a brewed jar with one answer: 'poured' (right; the jar is used), 'wrong' (the jar is
-- kept) or 'no_jar'. The same entry id counts once.
create or replace function public.pour_ink_jar(p_user_id text, p_question_id uuid, p_selected text, p_entry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_idem text := 'ink_pour:' || p_entry_id::text;
  v_prev jsonb;
  v_grade jsonb;
  v_status text;
  v_out jsonb;
begin
  if p_user_id is distinct from current_app_user_id() then
    raise exception 'not authorized';
  end if;
  if p_entry_id is null then
    raise exception 'entry id required';
  end if;
  perform pg_advisory_xact_lock(hashtext('map_ink:' || p_user_id));
  select payload into v_prev from public.player_events where user_id = p_user_id and idempotency_key = v_idem;
  if found then
    return v_prev || jsonb_build_object('replayed', true) || public.map_ink_json(p_user_id);
  end if;
  if public.map_ink_count(p_user_id, 'ink_jar_brewed') < 1 then
    return jsonb_build_object('status', 'no_jar', 'replayed', false) || public.map_ink_json(p_user_id);
  end if;
  v_grade := public.hideout_grade(p_user_id, p_question_id, p_selected);
  if (v_grade ->> 'correct')::boolean then
    perform public.upsert_inventory(p_user_id, 'ink_jar_brewed', -1);
    v_status := 'poured';
  else
    v_status := 'wrong';
  end if;
  v_out := jsonb_build_object('status', v_status, 'question_id', p_question_id,
    'correct', (v_grade ->> 'correct')::boolean, 'correct_answer', v_grade ->> 'correct_answer',
    'exp', case when v_status = 'poured' then 100 else 0 end);
  insert into public.player_events (user_id, event_type, occurred_at, payload, idempotency_key)
  values (p_user_id, 'map_ink', now(), v_out, v_idem);
  return v_out || jsonb_build_object('replayed', false) || public.map_ink_json(p_user_id);
end;
$$;
revoke all on function public.pour_ink_jar(text, uuid, text, uuid) from public, anon;
grant execute on function public.pour_ink_jar(text, uuid, text, uuid) to authenticated;
