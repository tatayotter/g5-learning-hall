-- pgTAP tests for live battle challenge types (20261212060000_battle_modes.sql): a battle is Smart
-- unless sent as Pure, only 'smart'/'pure' are allowed, and the mode can't change afterwards (so a
-- Pure Battle can't be flipped to Smart to collect EXP and gold).

begin;
create extension if not exists pgtap;
select plan(5);

-- Battle rows only (no children rows), so the linked-parent PvP gate has nothing to block.
insert into live_battles (id, challenger_id, opponent_id, channel_name, challenger_team, opponent_team, challenger_hp, opponent_hp)
values ('00000000-0000-0000-0000-00000000b001', 'pgtap_bm_a', 'pgtap_bm_b', 'x', '[]', '[]', '{}', '{}');
insert into live_battles (id, challenger_id, opponent_id, channel_name, challenger_team, opponent_team, challenger_hp, opponent_hp, mode)
values ('00000000-0000-0000-0000-00000000b002', 'pgtap_bm_a', 'pgtap_bm_b', 'x', '[]', '[]', '{}', '{}', 'pure');

select is((select mode from live_battles where id = '00000000-0000-0000-0000-00000000b001'), 'smart',
  'a challenge is a Smart Battle unless sent as Pure');
select throws_ok($$insert into live_battles (challenger_id, opponent_id, channel_name, challenger_team, opponent_team, challenger_hp, opponent_hp, mode)
  values ('pgtap_bm_a', 'pgtap_bm_b', 'x', '[]', '[]', '{}', '{}', 'easy')$$, '23514', null,
  'only smart and pure are battle modes');
select throws_ok($$update live_battles set mode = 'smart' where id = '00000000-0000-0000-0000-00000000b002'$$,
  'P0001', null, 'a Pure Battle cannot be switched to Smart');
select lives_ok($$update live_battles set status = 'completed', winner_id = 'pgtap_bm_a' where id = '00000000-0000-0000-0000-00000000b002'$$,
  'the rest of the row still updates normally');
select lives_ok($$insert into monster_battle_log (user_id, opponent, result, monster_exp_earned, battle_mode)
  values ('pgtap_bm_a', 'pgtap_bm_b', 'win', 0, 'pure')$$, 'a Pure win is logged as pure');

select * from finish();
rollback;
