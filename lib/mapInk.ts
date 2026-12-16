// Map combat step 3 (Rowil, 2026-12-16): the Rewrite Scroll and Ink Jars.
// Server side: supabase/migrations/20261216120000_map_combat_ink.sql.
//
// - Popped Blots drip ink into a jar on the map screen (kept on this device). 30 fair Blots fill
//   it; Blots 5-14 levels below the leader give half, scared ones none (blots.ts onPop).
// - A full jar goes to the bag (3 at most); waking in Inkwell Town spills the map jar.
// - The Hideout Kitchen's Ink Kettle brews one jar for 8 hours (3 a day). A brewed jar is poured
//   with one right answer: 100 curio EXP, half to the map leader and half shared by the rest.
// - Rewrite Scroll: 250 gold, 5 at most, gets the kid up where they fell (keeps the jar).
import { supabase } from './supabase';

/** Map combat is preview-only for now (never learninghallph.com): ?blots turns it on for the tab. */
export function blotsPreviewOn(): boolean {
  if (typeof window === 'undefined' || process.env.NEXT_PUBLIC_VERCEL_ENV === 'production' || window.location.hostname.endsWith('learninghallph.com')) return false;
  try {
    if (new URLSearchParams(window.location.search).has('blots')) sessionStorage.setItem('blots', '1');
    return !!sessionStorage.getItem('blots');
  } catch { return new URLSearchParams(window.location.search).has('blots'); }
}

export const INK_PER_JAR = 30;
export const INK_BAG_MAX = 3;
export const BREW_HOURS = 8;
export const BREWS_PER_DAY = 3;
export const POUR_EXP = 100;
export const REWRITE_COST = 250;
export const REWRITE_MAX = 5;

export interface MapInk {
  kitchen: boolean;
  unbrewed: number;
  brewed: number;
  scrolls: number;
  brewing: boolean;
  ready_at: string | null;
  brews_today: number;
  brews_left: number;
  gold: number | null;
}

export type InkResult<S extends string> = MapInk & { status: S; correct?: boolean; correct_answer?: string };

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T | null> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) { console.error(`${fn} error:`, error); return null; }
  return data as T;
}

export const getMapInk = (userId: string) => call<MapInk>('get_map_ink', { p_user_id: userId });
export const buyRewriteScroll = (userId: string) =>
  call<InkResult<'bought' | 'full' | 'gold'>>('buy_rewrite_scroll', { p_user_id: userId });
export const spendRewriteScroll = (userId: string, entryId: string) =>
  call<InkResult<'used' | 'none'>>('use_rewrite_scroll', { p_user_id: userId, p_entry_id: entryId });
export const bankInkJar = (userId: string, entryId: string) =>
  call<InkResult<'banked' | 'bag_full'>>('bank_ink_jar', { p_user_id: userId, p_entry_id: entryId });
export const startInkBrew = (userId: string) =>
  call<InkResult<'brewing' | 'no_kitchen' | 'busy' | 'no_jar' | 'day_limit'>>('start_ink_brew', { p_user_id: userId });
export const collectInkBrew = (userId: string) =>
  call<InkResult<'collected' | 'not_ready' | 'empty'>>('collect_ink_brew', { p_user_id: userId });
export const pourInkJar = (userId: string, questionId: string, selected: string | null, entryId: string) =>
  call<InkResult<'poured' | 'wrong' | 'no_jar'>>('pour_ink_jar', {
    p_user_id: userId, p_question_id: questionId, p_selected: selected, p_entry_id: entryId,
  });

// ── The map jar (this device) ───────────────────────────────────────────────
const jarKey = (userId: string) => `lh_map_ink_${userId}`;

export function readJar(userId: string): number {
  if (typeof window === 'undefined') return 0;
  const n = Number(window.localStorage.getItem(jarKey(userId)));
  return Number.isFinite(n) ? Math.max(0, Math.min(INK_PER_JAR, n)) : 0;
}

export function writeJar(userId: string, ink: number) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(jarKey(userId), String(Math.max(0, Math.min(INK_PER_JAR, ink))));
}

/** Splits a poured jar's EXP: half to the leader, half shared by the rest (all to the leader
 *  when they're alone). Returns [curio id, exp] pairs. */
export function splitPourExp(leaderId: string, others: string[]): [string, number][] {
  if (!others.length) return [[leaderId, POUR_EXP]];
  const half = POUR_EXP / 2, each = Math.floor(half / others.length);
  return [[leaderId, POUR_EXP - each * others.length], ...others.map(id => [id, each] as [string, number])];
}
