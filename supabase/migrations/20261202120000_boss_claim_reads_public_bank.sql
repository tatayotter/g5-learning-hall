-- Term Boss gauntlet claim: count shadows from draft_questions_public, not draft_questions.
--
-- claim_boss_gauntlet_reward runs as the calling player (security invoker, so the
-- insert-own RLS policies on boss_gauntlet_claims and user_caught_monsters still stop
-- anyone claiming for someone else). But draft_questions has been locked down since
-- 20260812100000 (RLS on, no player policy), so as a player both reads below saw zero
-- rows: expected_count was 0 and every claim returned false ("The seal held").
-- draft_questions_public is the answer-free, published-only view players already read
-- the boss bank from, so it gives the same subject list without opening the table.

create or replace function public.claim_boss_gauntlet_reward(p_user_id text, p_grade int, p_term int)
returns boolean
language plpgsql
set search_path to 'public'
as $$
declare
  cfg record;
  expected_count int;
  defeated_count int;
  inserted int;
begin
  select reward_monster_id into cfg from public.boss_gauntlet_rewards
  where grade = p_grade and term = p_term;
  if not found then
    return false;
  end if;

  select count(distinct subject) into expected_count from public.draft_questions_public
  where grade = p_grade and term = p_term;
  if expected_count = 0 then
    return false;
  end if;

  select count(*) into defeated_count from public.boss_persona_defeats d
  where d.user_id = p_user_id and d.grade = p_grade and d.term = p_term
    and exists (
      select 1 from public.draft_questions_public q
      where q.grade = p_grade and q.term = p_term and q.subject = d.subject
    );
  if defeated_count < expected_count then
    return false;
  end if;

  insert into public.boss_gauntlet_claims (user_id, grade, term)
  values (p_user_id, p_grade, p_term)
  on conflict do nothing;
  get diagnostics inserted = row_count;
  if inserted = 0 then
    return false;
  end if;

  insert into public.user_caught_monsters (user_id, monster_id) values (p_user_id, cfg.reward_monster_id);
  return true;
end;
$$;
