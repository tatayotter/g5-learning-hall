-- The Stylist's outfit shop (Inkwell Town, lib/lpc/look.ts, art built by tools/lpc/build_wardrobe.py).
--
-- 1. shop_items rows for every outfit item that costs gold (free starter items have none). Bought
--    with the existing spend_gold_and_grant_item, which reads the price from here, and kept as a
--    qty-1 player_inventory row 'outfit_<item id>' like the avatar pictures (category 'sprite').
--    Prices: active kids earn ~1,300-2,350 gold a week, so a fancy full outfit (~5,000) is a few
--    weeks of saving. Colours are free once an item is owned (no extra rows).
-- 2. user_looks: the look each kid wears on the map (encodeLook in lib/lpc/look.ts), readable by
--    everyone (other kids on the map see it), written only by its kid, like user_avatars. It's
--    cosmetic only; the client only offers items the kid owns.

-- ── 1. Shop rows ─────────────────────────────────────────────────────────────
insert into public.shop_items (key, name, category, cost)
values
  ('outfit_wrists_cuffs', 'Outfit: Cuffs', 'sprite', 800),
  ('outfit_wrists_lace_cuffs', 'Outfit: Lace Cuffs', 'sprite', 800),
  ('outfit_shoes_basic_boots', 'Outfit: Basic Boots', 'sprite', 300),
  ('outfit_shoes_folded_rim_boots', 'Outfit: Folded Rim Boots', 'sprite', 300),
  ('outfit_shoes_revised_boots', 'Outfit: Revised Boots', 'sprite', 300),
  ('outfit_shoes_rimmed_boots', 'Outfit: Rimmed Boots', 'sprite', 300),
  ('outfit_shoes_sandals', 'Outfit: Sandals', 'sprite', 150),
  ('outfit_shoes_revised_shoes', 'Outfit: Revised Shoes', 'sprite', 300),
  ('outfit_shoes_sara_shoes', 'Outfit: Sara Shoes', 'sprite', 300),
  ('outfit_socks_ankle_socks', 'Outfit: Ankle Socks', 'sprite', 150),
  ('outfit_socks_high_socks', 'Outfit: High Socks', 'sprite', 150),
  ('outfit_socks_tabi_socks', 'Outfit: Tabi Socks', 'sprite', 150),
  ('outfit_hair_afro', 'Outfit: Afro', 'sprite', 600),
  ('outfit_hair_cornrows', 'Outfit: Cornrows', 'sprite', 600),
  ('outfit_hair_dreadlocks_long', 'Outfit: Dreadlocks long', 'sprite', 600),
  ('outfit_hair_dreadlocks_short', 'Outfit: Dreadlocks short', 'sprite', 600),
  ('outfit_hair_flat_top_fade', 'Outfit: Flat top fade', 'sprite', 600),
  ('outfit_hair_flat_top_straight', 'Outfit: Flat top straight', 'sprite', 600),
  ('outfit_hair_natural', 'Outfit: Natural', 'sprite', 600),
  ('outfit_hair_twists_fade', 'Outfit: Twists Fade', 'sprite', 600),
  ('outfit_hair_twists_straight', 'Outfit: Twists straight', 'sprite', 600),
  ('outfit_hair_bob_side_part', 'Outfit: Side Bob', 'sprite', 600),
  ('outfit_hair_lob', 'Outfit: Long Bob', 'sprite', 600),
  ('outfit_hair_relm_short', 'Outfit: Pixie', 'sprite', 1200),
  ('outfit_hair_bangs_bun', 'Outfit: Bangs bun', 'sprite', 600),
  ('outfit_hair_braid', 'Outfit: Braid', 'sprite', 600),
  ('outfit_hair_half_up', 'Outfit: Half up', 'sprite', 600),
  ('outfit_hair_high_ponytail', 'Outfit: High ponytail', 'sprite', 600),
  ('outfit_hair_long_tied', 'Outfit: Long Tied', 'sprite', 600),
  ('outfit_hair_relm_w_ponytail', 'Outfit: Long Ponytail', 'sprite', 1200),
  ('outfit_hair_relm_xlong', 'Outfit: Extra Long', 'sprite', 1200),
  ('outfit_hair_shoulderl', 'Outfit: Side Swoop L', 'sprite', 600),
  ('outfit_hair_shoulderr', 'Outfit: Side Swoop R', 'sprite', 600),
  ('outfit_hair_long_topknot', 'Outfit: Long Topknot', 'sprite', 600),
  ('outfit_hair_long_topknot_2', 'Outfit: Long Topknot 2', 'sprite', 600),
  ('outfit_hair_short_topknot_2', 'Outfit: Short Topknot 2', 'sprite', 600),
  ('outfit_hair_large_curls', 'Outfit: Large Curls', 'sprite', 1200),
  ('outfit_hair_large_curls_xlong', 'Outfit: Large Curls XLong', 'sprite', 1200),
  ('outfit_hair_curly_long', 'Outfit: Curly long', 'sprite', 600),
  ('outfit_hair_curly_short_2', 'Outfit: Curly short 2', 'sprite', 600),
  ('outfit_hair_jewfro', 'Outfit: Curly Top', 'sprite', 600),
  ('outfit_hair_curtains_long', 'Outfit: Curtains long', 'sprite', 600),
  ('outfit_hair_long_center_part', 'Outfit: Long center part', 'sprite', 600),
  ('outfit_hair_long_messy', 'Outfit: Long messy', 'sprite', 600),
  ('outfit_hair_long_straight', 'Outfit: Long straight', 'sprite', 600),
  ('outfit_hair_wavy', 'Outfit: Wavy', 'sprite', 600),
  ('outfit_hair_cowlick', 'Outfit: Cowlick', 'sprite', 600),
  ('outfit_hair_curtains', 'Outfit: Curtains', 'sprite', 600),
  ('outfit_hair_idol', 'Outfit: Idol', 'sprite', 1200),
  ('outfit_hair_page', 'Outfit: Page', 'sprite', 600),
  ('outfit_hair_page2', 'Outfit: Page Cut 2', 'sprite', 600),
  ('outfit_hair_parted_3', 'Outfit: Side Part', 'sprite', 600),
  ('outfit_hair_side_parted_w_bangs', 'Outfit: Side Parted with Bangs', 'sprite', 600),
  ('outfit_hair_side_parted_w_bangs_2', 'Outfit: Side Parted with Bangs 2', 'sprite', 600),
  ('outfit_hair_single', 'Outfit: Single Braid', 'sprite', 600),
  ('outfit_hair_side_swoop', 'Outfit: Side Swoop', 'sprite', 600),
  ('outfit_hair_halfmessy', 'Outfit: Half Messy', 'sprite', 600),
  ('outfit_hair_spiked', 'Outfit: Spiked', 'sprite', 600),
  ('outfit_hair_spiked_liberty2', 'Outfit: Spiked liberty 2', 'sprite', 600),
  ('outfit_hair_princess', 'Outfit: Princess', 'sprite', 600),
  ('outfit_hair_sara', 'Outfit: Sara', 'sprite', 600),
  ('outfit_hair_xlong', 'Outfit: Extra Long 2', 'sprite', 1200),
  ('outfit_hair_xlong_wavy', 'Outfit: XLong Wavy', 'sprite', 1200),
  ('outfit_facial_eyes_eyepatch_left', 'Outfit: Eyepatch', 'sprite', 800),
  ('outfit_facial_eyes_glasses', 'Outfit: Glasses', 'sprite', 400),
  ('outfit_facial_eyes_halfmoon_glasses', 'Outfit: Halfmoon Glasses', 'sprite', 400),
  ('outfit_bandana_bandana', 'Outfit: Bandana', 'sprite', 600),
  ('outfit_bandana_bordered_bandana', 'Outfit: Bordered Bandana', 'sprite', 600),
  ('outfit_headcover_kerchief', 'Outfit: Kerchief', 'sprite', 600),
  ('outfit_headcover_thick_headband', 'Outfit: Thick Headband', 'sprite', 600),
  ('outfit_headcover_tied_headband', 'Outfit: Tied Headband', 'sprite', 600),
  ('outfit_hat_hood', 'Outfit: Hood', 'sprite', 1200),
  ('outfit_hat_bicorne_athwart', 'Outfit: Pirate Hat', 'sprite', 2400),
  ('outfit_hat_bonnie', 'Outfit: Bonnet', 'sprite', 1200),
  ('outfit_hat_cavalier', 'Outfit: Cavalier', 'sprite', 2400),
  ('outfit_hat_leather_cap', 'Outfit: Leather Cap', 'sprite', 1200),
  ('outfit_hat_christmas_hat', 'Outfit: Christmas Hat', 'sprite', 2400),
  ('outfit_hat_celestial_wizard_hat', 'Outfit: Wizard Hat', 'sprite', 2400),
  ('outfit_hat_celestial_wizard_moon_hat', 'Outfit: Moon Wizard Hat', 'sprite', 2400),
  ('outfit_hat_tricorne', 'Outfit: Tricorne', 'sprite', 2400),
  ('outfit_neck_bowtie_2', 'Outfit: Bow Tie', 'sprite', 800),
  ('outfit_necklace_large_beaded_necklace', 'Outfit: Large Beaded Necklace', 'sprite', 400),
  ('outfit_necklace_small_beaded_necklace', 'Outfit: Small Beaded Necklace', 'sprite', 400),
  ('outfit_necklace_simple_necklace', 'Outfit: Simple Necklace', 'sprite', 400),
  ('outfit_legs_hose', 'Outfit: Tights', 'sprite', 200),
  ('outfit_legs_leggings', 'Outfit: Leggings', 'sprite', 200),
  ('outfit_legs_leggings_2', 'Outfit: Leggings 2', 'sprite', 200),
  ('outfit_legs_cuffed_pants', 'Outfit: Cuffed Pants', 'sprite', 400),
  ('outfit_legs_formal_pants', 'Outfit: Formal Pants', 'sprite', 800),
  ('outfit_legs_striped_formal_pants', 'Outfit: Striped Formal Pants', 'sprite', 800),
  ('outfit_legs_long_pants', 'Outfit: Long Pants', 'sprite', 400),
  ('outfit_legs_short_shorts', 'Outfit: Short Shorts', 'sprite', 200),
  ('outfit_legs_belle_skirt', 'Outfit: Belle skirt', 'sprite', 800),
  ('outfit_apron_overskirt', 'Outfit: Over-skirt', 'sprite', 400),
  ('outfit_legs_straight_skirt', 'Outfit: Straight skirt', 'sprite', 400),
  ('outfit_overalls_overalls', 'Outfit: Overalls', 'sprite', 1000),
  ('outfit_overalls_suspenders', 'Outfit: Suspenders', 'sprite', 500),
  ('outfit_cape_solid', 'Outfit: Cape', 'sprite', 800),
  ('outfit_cape_tattered', 'Outfit: Ragged Cape', 'sprite', 800),
  ('outfit_dress_kimono', 'Outfit: Kimono', 'sprite', 1000),
  ('outfit_dress_split_kimono', 'Outfit: Split Kimono', 'sprite', 1000),
  ('outfit_clothes_longsleeve_2', 'Outfit: Long Sleeve', 'sprite', 500),
  ('outfit_clothes_longsleeve_2_buttoned', 'Outfit: Button-up', 'sprite', 500),
  ('outfit_clothes_cardigan', 'Outfit: Cardigan', 'sprite', 1000),
  ('outfit_clothes_longsleeve_polo', 'Outfit: Long Polo', 'sprite', 500),
  ('outfit_clothes_longsleeve_2_scoop', 'Outfit: Scoop Long Sleeve', 'sprite', 500),
  ('outfit_clothes_longsleeve_2_vneck', 'Outfit: V-neck Long Sleeve', 'sprite', 500),
  ('outfit_clothes_scoop', 'Outfit: Scoop', 'sprite', 500),
  ('outfit_clothes_shortsleeve_cardigan', 'Outfit: Short Cardigan', 'sprite', 1000),
  ('outfit_clothes_shortsleeve_polo', 'Outfit: Polo', 'sprite', 250),
  ('outfit_clothes_tshirt_buttoned', 'Outfit: Button T-shirt', 'sprite', 250),
  ('outfit_clothes_tshirt_scoop', 'Outfit: Scoop T-shirt', 'sprite', 250),
  ('outfit_clothes_tshirt_vneck', 'Outfit: V-neck T-shirt', 'sprite', 250),
  ('outfit_clothes_original_sleeveless', 'Outfit: Tank Top', 'sprite', 500),
  ('outfit_clothes_sleeveless_2', 'Outfit: Sleeveless', 'sprite', 500),
  ('outfit_clothes_sleeveless_2_buttoned', 'Outfit: Button Vest Top', 'sprite', 500),
  ('outfit_clothes_sleeveless_2_cardigan', 'Outfit: Sleeveless Cardigan', 'sprite', 1000),
  ('outfit_clothes_sleeveless_2_polo', 'Outfit: Sleeveless Polo', 'sprite', 500),
  ('outfit_clothes_sleeveless_2_scoop', 'Outfit: Scoop Tank', 'sprite', 500),
  ('outfit_clothes_sleeveless_2_vneck', 'Outfit: V-neck Tank', 'sprite', 500),
  ('outfit_sash_obi', 'Outfit: Obi Belt', 'sprite', 800)
on conflict (key) do update set name = excluded.name, cost = excluded.cost, category = excluded.category;

-- ── 2. What each kid wears ───────────────────────────────────────────────────
create table if not exists public.user_looks (
  user_id text primary key,
  look text,
  updated_at timestamptz not null default now()
);

alter table public.user_looks enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_looks' and policyname = 'user_looks: read all') then
    create policy "user_looks: read all" on public.user_looks for select using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_looks' and policyname = 'user_looks: insert own') then
    create policy "user_looks: insert own" on public.user_looks for insert with check (public.current_app_user_id() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_looks' and policyname = 'user_looks: update own') then
    create policy "user_looks: update own" on public.user_looks for update
      using (public.current_app_user_id() = user_id) with check (public.current_app_user_id() = user_id);
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'user_looks_look_length' and conrelid = 'public.user_looks'::regclass) then
    alter table only public.user_looks add constraint user_looks_look_length check (look is null or length(look) <= 600);
  end if;
end $$;

grant select on public.user_looks to anon, authenticated;
grant insert, update on public.user_looks to anon, authenticated;
