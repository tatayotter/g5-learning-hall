-- Live battle challenge types (2026-12-12): Smart Battle (questions, earns Curio EXP + the daily
-- first-win gold) and Pure Battle (no questions, earns nothing). Wins are counted per type.
-- See lib/battleMode.ts.
--
-- Safe on production data: both columns are new; live_battles.mode defaults to 'smart' (every
-- existing battle was a question battle) and monster_battle_log.battle_mode stays null for
-- non-live battles and old rows (the leaderboard treats a null live-battle win as Smart).
-- Re-runnable: IF NOT EXISTS on the columns, drop-if-exists before the constraint and trigger.

alter table public.live_battles add column if not exists mode text not null default 'smart';
alter table public.live_battles drop constraint if exists live_battles_mode_check;
alter table only public.live_battles
  add constraint live_battles_mode_check check (mode in ('smart', 'pure'));

alter table public.monster_battle_log add column if not exists battle_mode text;
alter table public.monster_battle_log drop constraint if exists monster_battle_log_battle_mode_check;
alter table only public.monster_battle_log
  add constraint monster_battle_log_battle_mode_check
  check (battle_mode is null or battle_mode in ('smart', 'pure'));

-- The mode is fixed when the challenge is sent. Players can update their own live_battles row
-- (accept, decline, round state), so without this a Pure Battle winner could flip the row to
-- 'smart' before resolve-live-battle runs and collect EXP and gold for a battle with no questions.
create or replace function public.live_battles_lock_mode()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if new.mode is distinct from old.mode then
    raise exception 'A live battle''s mode cannot change after the challenge is sent';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_live_battles_lock_mode on public.live_battles;
create trigger trg_live_battles_lock_mode
  before update on public.live_battles
  for each row execute function public.live_battles_lock_mode();
