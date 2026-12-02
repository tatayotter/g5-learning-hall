// lib/curioTeam.ts
//
// Moving a curio from the bench (Catch Inbox, user_caught_monsters) into a team slot. Shared by
// My Team's "Move to Team" (components/MonsterGuild.tsx) and the "Put it on your team?" step of
// the new-curio reveal (components/CurioRevealModal.tsx).
import { supabase } from '@/lib/supabase';
import { dropPrefetch } from '@/lib/tabPrefetch';
import type { CaughtMonster } from '@/components/monster/types';

// set_team_slot benches whoever held the slot (slot -> NULL, its row and progress untouched),
// so nothing is lost. The caught record only seeds a fresh row if this species has never been
// owned; an already-owned (benched) instance keeps its real progress.
export async function promoteCaughtToTeam(userId: string, caught: CaughtMonster, slot: number): Promise<boolean> {
  const { error } = await supabase.rpc('set_team_slot', {
    p_user_id: userId, p_monster_id: caught.monster_id, p_slot: slot,
    p_init_level: caught.monster_level, p_init_exp: caught.monster_exp,
    p_init_quality: caught.quality,
  });
  if (error) {
    console.error('set_team_slot error:', error);
    return false;
  }
  const { error: delError } = await supabase.from('user_caught_monsters').delete().eq('id', caught.id);
  if (delError) console.error('Failed to clear the bench row:', delError);
  // My Team's login prefetch predates this move.
  dropPrefetch(userId, 'monsterGuild');
  return true;
}
