-- pgTAP tests for the Stylist's outfit shop (20261211150000_stylist_outfits.sql): outfit items
-- are sold through spend_gold_and_grant_item at their shop price, and user_looks lets a kid write
-- only their own look while everyone can read every look.

begin;
create extension if not exists pgtap;
select plan(7);

create temp table fx as
select
  gen_random_uuid() as auth_a, 'pgtap_look_a_' || substr(md5(random()::text), 1, 8) as user_a,
  gen_random_uuid() as auth_b, 'pgtap_look_b_' || substr(md5(random()::text), 1, 8) as user_b;
grant select on fx to authenticated;

insert into user_identity_map (auth_uid, app_user_id)
select auth_a, user_a from fx union all select auth_b, user_b from fx;

create or replace function pg_temp.login_as(p_auth_uid uuid) returns void as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_auth_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_auth_uid::text, true);
end;
$$ language plpgsql;

select ok((select count(*) from shop_items where key like 'outfit_%' and category = 'sprite' and cost > 0) > 100,
  'every outfit that costs gold has a shop row');

-- Buying one: the shop price comes off and the item is in the bag.
insert into player_progress (user_id, gold) select user_a, 5000 from fx;
select pg_temp.login_as(auth_a) from fx;
select lives_ok(format('select spend_gold_and_grant_item(%L, %L, 1)', (select user_a from fx), 'outfit_hair_bangs_bun'),
  'a kid can buy an outfit item');
select is((select gold from player_progress where user_id = (select user_a from fx)),
  5000 - (select cost from shop_items where key = 'outfit_hair_bangs_bun'), 'it costs its shop price');

-- Looks: write your own, not someone else's; read everyone's.
set local role authenticated;
select lives_ok(format('insert into user_looks (user_id, look) values (%L, %L)', (select user_a from fx), '1~olive~brown~head_a~hair_bob.black'),
  'a kid can save their own look');
select throws_ok(format('insert into user_looks (user_id, look) values (%L, %L)', (select user_b from fx), '1~olive'),
  '42501', null, 'a kid cannot save a look for someone else');
reset role;

insert into user_looks (user_id, look) select user_b, '1~bronze~blue~head_b' from fx;
select pg_temp.login_as(auth_a) from fx;
set local role authenticated;
update user_looks set look = '1~light' where user_id = (select user_b from fx);
select ok((select look from user_looks where user_id = (select user_b from fx)) = '1~bronze~blue~head_b',
  'a kid cannot change someone else''s look');
select ok((select count(*) from user_looks where user_id in (select user_a from fx union all select user_b from fx)) = 2,
  'every look can be read (other kids see it on the map)');
reset role;

select * from finish();
rollback;
