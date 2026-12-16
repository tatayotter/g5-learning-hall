-- pgTAP tests for 20261216120000_map_combat_ink.sql: the Rewrite Scroll (250 gold, 5 at most,
-- used once per entry) and Ink Jars (bag holds 3, the Kitchen's kettle brews one at a time for
-- 8 hours and 3 a day, a right answer pours a brewed jar, a wrong one keeps it), and nobody can
-- act for someone else.

begin;
create extension if not exists pgtap;
select plan(27);

create temp table fx as
select gen_random_uuid() as kid_auth, 'pgtap_ink_kid' as kid,
       gen_random_uuid() as other_auth, 'pgtap_ink_other' as other;
grant select on fx to authenticated;

insert into user_identity_map (auth_uid, app_user_id) select kid_auth, kid from fx;
insert into user_identity_map (auth_uid, app_user_id) select other_auth, other from fx;
insert into player_progress (user_id, gold) select kid, 1400 from fx
on conflict (user_id) do update set gold = excluded.gold;

insert into content_weeks (grade, week_starting_date) values (5, '2030-07-07');
insert into content_days (content_week_id, weekday)
select id, 'Monday' from content_weeks where grade = 5 and week_starting_date = '2030-07-07';
insert into content_quizzes (content_day_id, subject)
select d.id, 'Science' from content_days d
join content_weeks w on w.id = d.content_week_id
where w.grade = 5 and w.week_starting_date = '2030-07-07';
insert into content_questions (content_quiz_id, prompt, options, correct_answer, sort_order)
select q.id, 'ink q', '["a","b"]'::jsonb, 'a', 1
from content_quizzes q
join content_days d on d.id = q.content_day_id
join content_weeks w on w.id = d.content_week_id
where w.grade = 5 and w.week_starting_date = '2030-07-07';
create temp table qs as
select cq.id from content_questions cq
join content_quizzes qz on qz.id = cq.content_quiz_id
join content_days d on d.id = qz.content_day_id
join content_weeks w on w.id = d.content_week_id
where w.grade = 5 and w.week_starting_date = '2030-07-07';
grant select on qs to authenticated;

create or replace function pg_temp.login_as(p_auth_uid uuid) returns void as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_auth_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_auth_uid::text, true);
end;
$$ language plpgsql;

create or replace function pg_temp.st(p jsonb) returns text as $$ select p ->> 'status' $$ language sql;
create or replace function pg_temp.have(p_key text) returns int as $$
  select coalesce((select quantity from player_inventory where app_user_id = (select kid from fx) and item_key = p_key), 0);
$$ language sql;

select pg_temp.login_as(kid_auth) from fx;

-- ── Rewrite Scroll ──
select is(pg_temp.st(buy_rewrite_scroll((select kid from fx))), 'bought', 'a kid can buy a Rewrite Scroll');
select is((select gold from player_progress where user_id = (select kid from fx)), 1150, 'it costs 250 gold');
select buy_rewrite_scroll((select kid from fx)) from generate_series(1, 4);
select is(pg_temp.have('rewrite_scroll'), 5, 'five fit in the bag');
select is(pg_temp.st(buy_rewrite_scroll((select kid from fx))), 'full', 'a sixth is not sold');
select is((select gold from player_progress where user_id = (select kid from fx)), 150, 'and costs nothing');

create temp table e as select gen_random_uuid() as a, gen_random_uuid() as b;
grant select on e to authenticated;
select is(pg_temp.st(use_rewrite_scroll((select kid from fx), (select a from e))), 'used', 'using a scroll works');
select is(pg_temp.st(use_rewrite_scroll((select kid from fx), (select a from e))), 'used', 'the same use answers the same');
select is(pg_temp.have('rewrite_scroll'), 4, 'but takes only one scroll');
select is(pg_temp.st(buy_rewrite_scroll((select kid from fx))), 'gold', 'not enough gold: nothing sold');

-- ── Ink Jars ──
select is(pg_temp.st(bank_ink_jar((select kid from fx), (select a from e))), 'banked', 'a full jar goes in the bag');
select is(pg_temp.st(bank_ink_jar((select kid from fx), (select a from e))), 'banked', 'the same jar answers the same');
select is(pg_temp.have('ink_jar'), 1, 'and counts once');
select bank_ink_jar((select kid from fx), gen_random_uuid()) from generate_series(1, 2);
select is(pg_temp.st(bank_ink_jar((select kid from fx), gen_random_uuid())), 'bag_full', 'the bag holds 3 jars');
select is(pg_temp.have('ink_jar'), 3, 'still 3');

select is(pg_temp.st(start_ink_brew((select kid from fx))), 'no_kitchen', 'brewing needs a Kitchen');
reset role;
insert into player_hideouts (user_id, cost) select kid, 2000 from fx;
insert into player_hideout_plots (user_id, plot_id) select kid, 'kitchen' from fx;
select pg_temp.login_as(kid_auth) from fx;

select is(pg_temp.st(start_ink_brew((select kid from fx))), 'brewing', 'a jar goes in the kettle');
select is(pg_temp.have('ink_jar'), 2, 'out of the bag');
select ok((select ready_at - started_at = interval '8 hours' from player_ink_kettle where user_id = (select kid from fx)),
  'it brews for 8 hours');
select is(pg_temp.st(start_ink_brew((select kid from fx))), 'busy', 'one kettle at a time');
select is(pg_temp.st(collect_ink_brew((select kid from fx))), 'not_ready', 'it can''t be taken early');

update player_ink_kettle set ready_at = now() - interval '1 minute' where user_id = (select kid from fx);
select is(pg_temp.st(collect_ink_brew((select kid from fx))), 'collected', 'a finished jar can be taken');
select is(pg_temp.have('ink_jar_brewed'), 1, 'it is brewed now');

update player_ink_kettle set brews_today = 3 where user_id = (select kid from fx);
select is(pg_temp.st(start_ink_brew((select kid from fx))), 'day_limit', 'at most 3 brews a day');

select is(pg_temp.st(pour_ink_jar((select kid from fx), (select id from qs), 'b', (select a from e))), 'wrong',
  'a wrong answer does not pour');
select is(pg_temp.st(pour_ink_jar((select kid from fx), (select id from qs), 'a', (select b from e))), 'poured',
  'a right answer pours the jar');
select is(pg_temp.have('ink_jar_brewed'), 0, 'the jar is used up');

-- Nobody can act for someone else.
select pg_temp.login_as(other_auth) from fx;
select throws_ok(format('select buy_rewrite_scroll(%L)', (select kid from fx)), 'not authorized',
  'a kid cannot buy for someone else');

select * from finish();
rollback;
