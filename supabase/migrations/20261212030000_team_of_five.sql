-- Curio team grows from 3 to 5 slots (2026-12-12). Slots 4 and 5 open at player levels 20 and
-- 25 in the app (lib/monsterConfig.ts getUnlockedMonsterSlots / PLAYER_LEVEL_FOR_SLOT).
--
-- Only widens what's allowed: every existing row (slot 1-3 or null) still passes, so this is safe
-- on production data. Re-runnable: the constraint is dropped if present and added back; the
-- function keeps its exact 7-arg signature (CREATE OR REPLACE, grants kept).

alter table public.user_monsters drop constraint if exists user_monsters_slot_check;
alter table only public.user_monsters
  add constraint user_monsters_slot_check check (slot = any (array[1, 2, 3, 4, 5]));

CREATE OR REPLACE FUNCTION public.set_team_slot(
  p_user_id text,
  p_monster_id text,
  p_slot integer,
  p_init_level integer DEFAULT 1,
  p_init_exp integer DEFAULT 0,
  p_init_quality text DEFAULT 'normal'::text,
  p_monster_row_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  incoming_id uuid;
  occupant_id uuid;
BEGIN
  IF p_slot NOT IN (1, 2, 3, 4, 5) THEN
    RETURN NULL;
  END IF;

  IF p_monster_row_id IS NOT NULL THEN
    SELECT id INTO incoming_id FROM user_monsters
    WHERE id = p_monster_row_id AND user_id = p_user_id AND monster_id = p_monster_id;
  ELSE
    SELECT id INTO incoming_id FROM user_monsters
    WHERE user_id = p_user_id AND monster_id = p_monster_id
    ORDER BY id
    LIMIT 1;
  END IF;

  SELECT id INTO occupant_id FROM user_monsters
  WHERE user_id = p_user_id AND slot = p_slot;

  IF incoming_id IS NOT NULL AND incoming_id = occupant_id THEN
    RETURN incoming_id; -- already sitting in that slot
  END IF;

  -- Lock both rows (if they exist) in a stable order before mutating either,
  -- so two concurrent calls for the same user can't deadlock or interleave.
  PERFORM 1 FROM user_monsters
  WHERE id IN (incoming_id, occupant_id)
  ORDER BY id
  FOR UPDATE;

  IF occupant_id IS NOT NULL THEN
    UPDATE user_monsters SET slot = NULL WHERE id = occupant_id;
  END IF;

  IF incoming_id IS NOT NULL THEN
    UPDATE user_monsters SET slot = p_slot WHERE id = incoming_id;
    RETURN incoming_id;
  END IF;

  INSERT INTO user_monsters (user_id, monster_id, monster_exp, monster_level, slot, rest_used, quality)
  VALUES (p_user_id, p_monster_id, p_init_exp, p_init_level, p_slot, 0, p_init_quality)
  RETURNING id INTO incoming_id;

  RETURN incoming_id;
END;
$function$;
