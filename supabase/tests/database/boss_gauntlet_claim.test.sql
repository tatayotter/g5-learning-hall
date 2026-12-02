-- pgTAP tests for 20261202120000_boss_claim_reads_public_bank.sql: a player who beat every
-- shadow of a term can claim the reward Curio as themselves (the locked-down
-- draft_questions table must not hide the shadow list), only once, never early, and never
-- for someone else.

begin;
create extension if not exists pgtap;
select plan(6);

create temp table fx as
select gen_random_uuid() as kid_auth, 'pgtap_claim_kid' as kid,
       gen_random_uuid() as other_auth, 'pgtap_claim_other' as other_kid;
grant select on fx to authenticated;

insert into user_identity_map (auth_uid, app_user_id)
select kid_auth, kid from fx union all select other_auth, other_kid from fx;

-- Term 99 keeps these rows apart from anything else in the database.
insert into boss_gauntlet_rewards (grade, term, reward_monster_id) values (5, 99, 'emberwyrm');
insert into draft_questions (id, week_starting_date, grade, subject, tier, topic, question, options, correct_answer, status, term)
values
  ('00000000-0000-0000-0000-00000000c001', '2026-10-04', 5, 'Mathematics', 1, 't', 'q1', '["A","B"]', 'A', 'published', 99),
  ('00000000-0000-0000-0000-00000000c002', '2026-10-04', 5, 'Science', 1, 't', 'q2', '["A","B"]', 'A', 'published', 99),
  ('00000000-0000-0000-0000-00000000c003', '2026-10-04', 5, 'English', 1, 't', 'q3', '["A","B"]', 'A', 'pending_review', 99);

create or replace function pg_temp.login_as(p_auth_uid uuid) returns void as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_auth_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_auth_uid::text, true);
end;
$$ language plpgsql;

select pg_temp.login_as(kid_auth) from fx;
set local role authenticated;

insert into boss_persona_defeats (user_id, grade, subject, term) select kid, 5, 'Mathematics', 99 from fx;
select is(claim_boss_gauntlet_reward((select kid from fx), 5, 99), false,
  'one shadow left: no claim yet');

insert into boss_persona_defeats (user_id, grade, subject, term) select kid, 5, 'Science', 99 from fx;
select is(claim_boss_gauntlet_reward((select kid from fx), 5, 99), true,
  'every published shadow beaten: the player claims the Curio as themselves (unpublished subjects do not count)');
select is((select count(*)::int from user_caught_monsters where user_id = (select kid from fx) and monster_id = 'emberwyrm'), 1,
  'the reward Curio is in their collection');
select is(claim_boss_gauntlet_reward((select kid from fx), 5, 99), false,
  'a second claim gives nothing');

reset role;
select pg_temp.login_as(other_auth) from fx;
set local role authenticated;
select is(claim_boss_gauntlet_reward((select kid from fx), 5, 99), false,
  'nobody can claim for another player');
select is(claim_boss_gauntlet_reward((select other_kid from fx), 5, 99), false,
  'a player with no wins cannot claim');

select * from finish();
rollback;
