// lib/monsterConfig.ts
// Full monster roster, element system, skill definitions, and battle constants
// for the Monster Guild feature.

import type { GuildKey } from '@/lib/dailyChecklist';
import { QualityTier, QUALITY_STAT_MULTIPLIER } from '@/lib/curioQuality';
import type { CurioSize } from '@/lib/curioBody';
import type { AttackClass } from '@/lib/attackClasses';

// ─── ELEMENT SYSTEM ─────────────────────────────────────────────────────────

export type Element = 'fire' | 'water' | 'leaf' | 'storm' | 'shadow' | 'light';

// attacker: elements that attacker is strong against (deals 1.5x to).
// Leaf beats both Water and Storm — this closes Storm into the loop
// (Leaf → Storm → Water → Fire → Leaf) so Storm isn\'t the only element
// with no weakness of its own.
const ELEMENT_WEAKNESSES: Record<Element, Element[]> = {
  fire:   ['leaf'],
  leaf:   ['water', 'storm'],
  water:  ['fire'],
  storm:  ['water'],
  light:  ['shadow'],
  shadow: ['light'],
};

// Small badge icon per element, rendered next to the element name wherever a
// monster\'s element is shown (Compendium, team roster, trainer list, etc).
export const ELEMENT_ICON_SRC: Record<Element, string> = {
  fire:   '/elements/elem_fire_100.webp',
  water:  '/elements/elem_water_100.webp',
  leaf:   '/elements/elem_leaf_100.webp',
  storm:  '/elements/elem_storm_100.webp',
  shadow: '/elements/elem_shadow_100.webp',
  light:  '/elements/elem_light_100.webp',
};

// Shared placeholder icon for element-agnostic "fighting skills" (element:
// null) — Rest and the universal/alt skill tree\'s non-elemental moves all
// fall back to this single badge rather than needing one each.
export const NORMAL_SKILL_ICON_SRC = '/elements/elem_normal_100.webp';

// Curio egg sprite per element (see lib/curioEggs.ts + docs/curio-egg-mechanism-design.md).
// The fire asset\'s filename doesn\'t follow the other five\'s plain
// `egg_<element>_200px.png` convention (it has a `NO_COIN_TRUE_TRANS` suffix
// left over from its export) — accounted for here rather than renamed on
// disk, so nothing else has to know about the mismatch.
export const EGG_SPRITE_SRC: Record<Element, string> = {
  fire:   '/eggs/egg_fire_NO_COIN_TRUE_TRANS_200px.png',
  water:  '/eggs/egg_water_200px.png',
  leaf:   '/eggs/egg_leaf_200px.png',
  storm:  '/eggs/egg_storm_200px.png',
  shadow: '/eggs/egg_shadow_200px.png',
  light:  '/eggs/egg_light_200px.png',
};

// Icon shown on a skill button during battle — the skill\'s own element badge,
// or the shared normal-attack placeholder for element-agnostic skills.
export function getSkillIconSrc(skill: { element: Element | null }): string {
  return skill.element ? ELEMENT_ICON_SRC[skill.element] : NORMAL_SKILL_ICON_SRC;
}

// Returns damage multiplier when attacker element hits defender element
export function getElementMultiplier(attacker: Element, defender: Element): number {
  return ELEMENT_WEAKNESSES[attacker].includes(defender) ? 1.5 : 1.0;
}

// Given a player monster\'s element, returns the (first) element it is strong
// against — used to build a Training Dummy opponent that\'s always weak to
// whatever the player is currently fielding.
export function getCounterElement(element: Element): Element {
  return ELEMENT_WEAKNESSES[element][0];
}

// Full list of elements the given element is strong against — used by the
// Codex element wheel, which needs every arrow, not just the first.
export function getCounterElements(element: Element): Element[] {
  return ELEMENT_WEAKNESSES[element];
}

// ─── STATUS EFFECTS ─────────────────────────────────────────────────────────

export type StatusEffect = 
  | 'burn' | 'paralyze' | 'curse' | 'blessed' | null 
  | 'def_boost' | 'atk_boost' | 'revive';

export const STATUS_DEFINITIONS: Record<NonNullable<StatusEffect>, {
  label: string;
  emoji: string;
  iconSrc: string;
  description: string;
}> = {
  burn:     { label: 'Burn',     emoji: '🔥', iconSrc: '/icons/stats/burn.svg', description: 'Deals 5 damage per turn' },
  paralyze: { label: 'Paralyze', emoji: '⚡', iconSrc: '/icons/stats/paralyze.svg', description: 'Skips next attack turn' },
  curse:    { label: 'Curse',    emoji: '🌑', iconSrc: '/icons/stats/curse.svg', description: 'Reduces damage dealt by 50% for 2 turns' },
  blessed:  { label: 'Blessed',  emoji: '✨', iconSrc: '/icons/stats/blessed.svg', description: 'Next correct answer deals double damage' },
  def_boost: { label: 'Def Boost', emoji: '🛡️', iconSrc: '/icons/stats/def_boost.svg', description: 'Damage taken halved' },
  atk_boost: { label: 'Atk Boost', emoji: '⚔️', iconSrc: '/icons/stats/atk_boost.svg', description: 'Damage dealt increased' },
  revive: { label: 'Revived', emoji: '🔄', iconSrc: '/icons/stats/revive.svg', description: 'Back in action' }
};

// Which element applies which status effect (only on perfect answers)
export const ELEMENT_STATUS: Partial<Record<Element, StatusEffect>> = {
  fire:   'burn',
  storm:  'paralyze',
  shadow: 'curse',
  light:  'blessed',
};

// ELEMENT_STATUS entries that buff the caster instead of debuffing whoever
// it just hit. Every entry above except 'blessed' is a debuff (burn/paralyze/
// curse — see STATUS_DEFINITIONS) and belongs on the defender as normal;
// 'blessed' ("next correct answer deals double damage") only makes sense
// applied to the attacker\'s own next turn, matching how it\'s granted by
// items elsewhere (apply_blessed) and read back via `status === 'blessed'`
// wherever a caster\'s own damage is calculated.
export const SELF_TARGETING_ELEMENT_STATUSES: StatusEffect[] = ['blessed'];

// ─── SKILLS ─────────────────────────────────────────────────────────────────

// A secondary mechanical effect a skill applies alongside (or instead of) its
// raw damage. `magnitude` is a decimal fraction (0.15 = 15%); negative values
// are a downside (e.g. Wild Abandon trading away some Defense). `duration`
// is a turn count, 'battle' for rest-of-battle, or 'instant' for a one-time
// effect (heal/cleanse) applied the moment the skill lands.
export interface SkillEffect {
  kind: 'self_atk_up' | 'self_def_up' | 'self_speed_up' | 'enemy_atk_down' | 'enemy_def_down'
      | 'lifesteal' | 'accuracy_soften' | 'flat_heal' | 'cleanse';
  magnitude?: number;
  duration?: number | 'battle' | 'instant';
}

export interface Skill {
  id: string;
  name: string;
  element: Element | null; // null for element-agnostic "fighting skills"
  tier: 1 | 2 | 3;
  questionCount: 1 | 2 | 3;  // matches tier
  baseDamageMultiplier: number;
  description: string;
  // Present on the Vault-taught alt/universal skills and the legendary-only
  // skills; absent (defaults to 'base') on the original 18 species-kit skills
  // above so those don\'t need touching. See SkillEffect for what `effects`
  // entries do in battle. 'legendary' skills are never sold in the Vault —
  // see SCROLL_CATALOG in lib/skillScrolls.ts.
  category?: 'base' | 'alt' | 'universal' | 'legendary';
  effects?: SkillEffect[];
  // Which battle-stage animation sequence plays when this skill is used — see
  // lib/attackClasses.ts. Required so every new skill states how it looks.
  // Its colors always come from THIS skill's element (not the user's).
  animation: AttackClass;
}

export const SKILLS: Record<string, Skill> = {
  // FIRE
  ember:         { id: 'ember',         name: 'Cinder Flick',         element: 'fire',   tier: 1, questionCount: 1, baseDamageMultiplier: 1.0, description: 'Flicks a hot cinder at the foe. Weak, but hard to dodge.', animation: 'projectile' },
  flamethrower:  { id: 'flamethrower',  name: 'Blaze Stream',  element: 'fire',   tier: 2, questionCount: 2, baseDamageMultiplier: 1.5, description: 'A long, steady stream of fire.', animation: 'beam' },
  inferno_blast: { id: 'inferno_blast', name: 'Magma Crash',  element: 'fire',   tier: 3, questionCount: 3, baseDamageMultiplier: 2.0, description: 'Leaps high and crashes down in a burst of magma.', animation: 'pounce' },

  // WATER
  water_gun:     { id: 'water_gun',     name: 'Spray Shot',     element: 'water',  tier: 1, questionCount: 1, baseDamageMultiplier: 1.0, description: 'A quick, pressurized squirt of water.', animation: 'projectile' },
  hydro_pump:    { id: 'hydro_pump',    name: 'Torrent Jet',    element: 'water',  tier: 2, questionCount: 2, baseDamageMultiplier: 1.5, description: 'A roaring jet of water that doesn\'t let up.', animation: 'beam' },
  hydro_blast:   { id: 'hydro_blast',   name: 'Rogue Wave',   element: 'water',  tier: 3, questionCount: 3, baseDamageMultiplier: 2.0, description: 'A giant wave rises out of nowhere and crashes down.', animation: 'wave' },

  // LEAF
  vine_whip:     { id: 'vine_whip',     name: 'Bramble Lash',     element: 'leaf',   tier: 1, questionCount: 1, baseDamageMultiplier: 1.0, description: 'A quick, stinging lash of thorny vine.', animation: 'strike' },
  razor_leaf:    { id: 'razor_leaf',    name: 'Shredleaf Volley',    element: 'leaf',   tier: 2, questionCount: 2, baseDamageMultiplier: 1.5, description: 'A rapid volley of sharp-edged leaves.', animation: 'barrage' },
  solar_beam:    { id: 'solar_beam',    name: 'Sunroot Cannon',    element: 'leaf',   tier: 3, questionCount: 3, baseDamageMultiplier: 2.0, description: 'Soaks up sunlight through its roots, then fires it as a searing green beam.', animation: 'beam' },

  // STORM
  thunder_shock: { id: 'thunder_shock', name: 'Static Snap', element: 'storm',  tier: 1, questionCount: 1, baseDamageMultiplier: 1.0, description: 'A small snap of static electricity.', animation: 'projectile' },
  thunderbolt:   { id: 'thunderbolt',   name: 'Arc Lance',   element: 'storm',  tier: 2, questionCount: 2, baseDamageMultiplier: 1.5, description: 'A crackling lance of lightning, straight to the target.', animation: 'beam' },
  thunder_surge: { id: 'thunder_surge', name: 'Skybreaker', element: 'storm',  tier: 3, questionCount: 3, baseDamageMultiplier: 2.0, description: 'Calls a thunderbolt down from the clouds onto the foe.', animation: 'zone' },

  // SHADOW
  shadow_claw:   { id: 'shadow_claw',   name: 'Gloom Rake',  element: 'shadow', tier: 1, questionCount: 1, baseDamageMultiplier: 1.0, description: 'A raking swipe out of the dark.', animation: 'strike' },
  dark_pulse:    { id: 'dark_pulse',    name: 'Duskwave',   element: 'shadow', tier: 2, questionCount: 2, baseDamageMultiplier: 1.5, description: 'A rolling wave of dusk-dark energy.', animation: 'wave' },
  void_strike:   { id: 'void_strike',   name: 'Abyss Rift',  element: 'shadow', tier: 3, questionCount: 3, baseDamageMultiplier: 2.0, description: 'Tears open a rift under the foe and lets the dark pour through.', animation: 'zone' },

  // LIGHT
  flash:         { id: 'flash',         name: 'Glint Burst',        element: 'light',  tier: 1, questionCount: 1, baseDamageMultiplier: 1.0, description: 'A small, dazzling burst of light.', animation: 'projectile' },
  sacred_beam:   { id: 'sacred_beam',   name: 'Halo Ray',  element: 'light',  tier: 2, questionCount: 2, baseDamageMultiplier: 1.5, description: 'A focused ray of bright halo-light.', animation: 'beam' },
  divine_burst:  { id: 'divine_burst',  name: 'Dawnbreak Nova', element: 'light',  tier: 3, questionCount: 3, baseDamageMultiplier: 2.0, description: 'A burst of sunrise light erupts right where the foe stands.', animation: 'zone' },

  // ─── LEGENDARY SKILLS ─── one per element, exclusive default tier3 move for
  // legendary monsters (wild-only legendaries, and guild companions whose
  // evolution reaches 'legendary' — see getGuildEnhancementLevel). 2.25x is a
  // modest step above every other skill\'s damage ceiling (base tier3 tops out
  // at 2.0x) — strictly the strongest kit in the game, but not by a swingy
  // margin. Never sold as a scroll (see skillId in lib/skillScrolls.ts) and
  // rejected server-side if taught directly (see learn_monster_skill RPC).
  legendary_fire:    { id: 'legendary_fire',    name: 'Starfall Inferno',      element: 'fire',   tier: 3, questionCount: 3, baseDamageMultiplier: 2.25, category: 'legendary', description: 'A legendary wyrm calls down a falling star of fire, hotter than any Magma Crash.', animation: 'zone' },
  legendary_water:   { id: 'legendary_water',   name: 'Ocean\'s Wrath',        element: 'water',  tier: 3, questionCount: 3, baseDamageMultiplier: 2.25, category: 'legendary', description: 'A wall of water with the force of a whole tide behind it.', animation: 'wave' },
  legendary_leaf:    { id: 'legendary_leaf',    name: 'Worldroot Awakening',      element: 'leaf',   tier: 3, questionCount: 3, baseDamageMultiplier: 2.25, category: 'legendary', description: 'Every root in reach bursts up from the ground at once.', animation: 'zone' },
  legendary_storm:   { id: 'legendary_storm',   name: 'Heavensplit Bolt',     element: 'storm',  tier: 3, questionCount: 3, baseDamageMultiplier: 2.25, category: 'legendary', description: 'A whole storm front, split open and dropped in a single bolt.', animation: 'zone' },
  legendary_shadow:  { id: 'legendary_shadow',  name: 'Endless Eclipse',    element: 'shadow', tier: 3, questionCount: 3, baseDamageMultiplier: 2.25, category: 'legendary', description: 'Swallows the foe in an eclipse that seems to never end.', animation: 'zone' },
  legendary_light:   { id: 'legendary_light',   name: 'Heaven\'s Verdict', element: 'light',  tier: 3, questionCount: 3, baseDamageMultiplier: 2.25, category: 'legendary', description: 'A verdict of pure light that no shadow survives.', animation: 'beam' },

  // ─── VAULT ALT SKILLS ─── one per tier per element, trading raw damage for
  // a themed secondary effect. Damage numbers are uniform across elements at
  // a given tier (0.85x/1.15x/1.45x); only the effect differs per element.

  // FIRE — self Attack Up
  fire_fang:     { id: 'fire_fang',     name: 'Hearthfang',     element: 'fire',   tier: 1, questionCount: 1, baseDamageMultiplier: 0.85, category: 'alt', description: 'A bite warm as a hearth fire that fires up the biter.', animation: 'strike', effects: [{ kind: 'self_atk_up', magnitude: 0.10, duration: 1 }] },
  flame_wheel:   { id: 'flame_wheel',   name: 'Blaze Tumble',   element: 'fire',   tier: 2, questionCount: 2, baseDamageMultiplier: 1.15, category: 'alt', description: 'Tumbles through the foe in a ring of flame, building momentum.', animation: 'strike',           effects: [{ kind: 'self_atk_up', magnitude: 0.15, duration: 2 }] },
  wildfire:      { id: 'wildfire',      name: 'Bonfire Frenzy',      element: 'fire',   tier: 3, questionCount: 3, baseDamageMultiplier: 1.45, category: 'alt', description: 'Spreads fire across the field, fueling every follow-up hit.', animation: 'wave', effects: [{ kind: 'self_atk_up', magnitude: 0.20, duration: 3 }] },

  // WATER — enemy Attack Down
  aqua_jet:      { id: 'aqua_jet',      name: 'Riptide Dash',      element: 'water',  tier: 1, questionCount: 1, baseDamageMultiplier: 0.85, category: 'alt', description: 'A rushing dash like a riptide that rattles the target.', animation: 'strike',      effects: [{ kind: 'enemy_atk_down', magnitude: 0.10, duration: 1 }] },
  whirlpool:     { id: 'whirlpool',     name: 'Undertow Spiral',     element: 'water',  tier: 2, questionCount: 2, baseDamageMultiplier: 1.15, category: 'alt', description: 'A spiral of undertow opens under the foe and drags it down.', animation: 'zone',             effects: [{ kind: 'enemy_atk_down', magnitude: 0.15, duration: 2 }] },
  tidal_surge:   { id: 'tidal_surge',   name: 'Crushing Tide',   element: 'water',  tier: 3, questionCount: 3, baseDamageMultiplier: 1.45, category: 'alt', description: 'A crushing tide that saps the target\'s power.', animation: 'wave',   effects: [{ kind: 'enemy_atk_down', magnitude: 0.20, duration: 3 }] },

  // LEAF — self Lifesteal
  leech_vine:    { id: 'leech_vine',    name: 'Sapping Tendril',    element: 'leaf',   tier: 1, questionCount: 1, baseDamageMultiplier: 0.85, category: 'alt', description: 'A tendril that drinks a little life with every hit.', animation: 'drain',               effects: [{ kind: 'lifesteal', magnitude: 0.15 }] },
  bramble_guard: { id: 'bramble_guard', name: 'Thornbind', element: 'leaf',   tier: 2, questionCount: 2, baseDamageMultiplier: 1.15, category: 'alt', description: 'Binds the foe in thorns that strike and mend the user.', animation: 'drain',                effects: [{ kind: 'lifesteal', magnitude: 0.20 }] },
  verdant_bloom: { id: 'verdant_bloom', name: 'Lifebloom Siphon', element: 'leaf',   tier: 3, questionCount: 3, baseDamageMultiplier: 1.45, category: 'alt', description: 'A blossoming burst that damages the foe and restores the user.', animation: 'drain',     effects: [{ kind: 'lifesteal', magnitude: 0.25 }] },

  // STORM — self Speed Up
  static_spark:  { id: 'static_spark',  name: 'Zip Jolt',  element: 'storm',  tier: 1, questionCount: 1, baseDamageMultiplier: 0.85, category: 'alt', description: 'A zippy jolt that quickens the user\'s reflexes.', animation: 'projectile',    effects: [{ kind: 'self_speed_up', magnitude: 0.15, duration: 1 }] },
  volt_charge:   { id: 'volt_charge',   name: 'Livewire Dash',   element: 'storm',  tier: 2, questionCount: 2, baseDamageMultiplier: 1.15, category: 'alt', description: 'Dashes in like a live wire, charged with crackling speed.', animation: 'strike',        effects: [{ kind: 'self_speed_up', magnitude: 0.20, duration: 2 }] },
  storm_surge:   { id: 'storm_surge',   name: 'Cyclone Rampage',   element: 'storm',  tier: 3, questionCount: 3, baseDamageMultiplier: 1.45, category: 'alt', description: 'Whirls up like a cyclone and slams down, faster with every step.', animation: 'pounce',       effects: [{ kind: 'self_speed_up', magnitude: 0.25, duration: 3 }] },

  // SHADOW — enemy Defense Down
  shade_bite:    { id: 'shade_bite',    name: 'Inkfang',    element: 'shadow', tier: 1, questionCount: 1, baseDamageMultiplier: 0.85, category: 'alt', description: 'An inky bite that cracks the target\'s guard.', animation: 'strike',  effects: [{ kind: 'enemy_def_down', magnitude: 0.10, duration: 1 }] },
  umbral_grasp:  { id: 'umbral_grasp',  name: 'Grasping Murk',  element: 'shadow', tier: 2, questionCount: 2, baseDamageMultiplier: 1.15, category: 'alt', description: 'Murky hands rise under the foe and pry its defenses open.', animation: 'zone', effects: [{ kind: 'enemy_def_down', magnitude: 0.15, duration: 2 }] },
  nightfall:     { id: 'nightfall',     name: 'Blackout Veil',     element: 'shadow', tier: 3, questionCount: 3, baseDamageMultiplier: 1.45, category: 'alt', description: 'A veil of darkness rolls over the field, weakening the foe\'s guard.', animation: 'wave', effects: [{ kind: 'enemy_def_down', magnitude: 0.20, duration: 3 }] },

  // LIGHT — self Defense Up
  piercing_ray:  { id: 'piercing_ray',  name: 'Lumen Needle',  element: 'light',  tier: 1, questionCount: 1, baseDamageMultiplier: 0.85, category: 'alt', description: 'A needle of light that steels the user\'s resolve.', animation: 'projectile', effects: [{ kind: 'self_def_up', magnitude: 0.10, duration: 1 }] },
  radiant_pulse: { id: 'radiant_pulse', name: 'Aegis Pulse', element: 'light',  tier: 2, questionCount: 2, baseDamageMultiplier: 1.15, category: 'alt', description: 'A shining pulse that shields the user as it strikes.', animation: 'wave',      effects: [{ kind: 'self_def_up', magnitude: 0.15, duration: 2 }] },
  sunburst:      { id: 'sunburst',      name: 'Solar Crest',      element: 'light',  tier: 3, questionCount: 3, baseDamageMultiplier: 1.45, category: 'alt', description: 'A crest of sunlight bursts on the foe and hardens the user\'s guard.', animation: 'zone', effects: [{ kind: 'self_def_up', magnitude: 0.20, duration: 3 }] },

  // ─── UNIVERSAL FIGHTING SKILLS ─── element-agnostic, zero direct damage —
  // the entire tier budget goes into effect strength since they occupy a
  // slot that would otherwise be a damage move.
  focus_stance:     { id: 'focus_stance',     name: 'Steady Aim',     element: null, tier: 1, questionCount: 1, baseDamageMultiplier: 0, category: 'universal', description: 'Softens the sting of a partial-credit answer for a few turns.', animation: 'power_up', effects: [{ kind: 'accuracy_soften', magnitude: 0.15, duration: 2 }] },
  quick_step:       { id: 'quick_step',       name: 'Nimble Step',       element: null, tier: 1, questionCount: 1, baseDamageMultiplier: 0, category: 'universal', description: 'A burst of speed that helps you act first.', animation: 'power_up',                    effects: [{ kind: 'self_speed_up', magnitude: 0.25, duration: 2 }] },
  guard_up:         { id: 'guard_up',         name: 'Stone Stance',         element: null, tier: 1, questionCount: 1, baseDamageMultiplier: 0, category: 'universal', description: 'Plants its feet like stone, cutting incoming damage.', animation: 'guard',                    effects: [{ kind: 'self_def_up', magnitude: 0.25, duration: 2 }] },
  intimidate:       { id: 'intimidate',       name: 'Menacing Roar',       element: null, tier: 2, questionCount: 2, baseDamageMultiplier: 0, category: 'universal', description: 'A fearsome roar that dulls the foe\'s next attacks.', animation: 'hex',                   effects: [{ kind: 'enemy_atk_down', magnitude: 0.25, duration: 3 }] },
  guard_break:      { id: 'guard_break',      name: 'Armor Crack',      element: null, tier: 2, questionCount: 2, baseDamageMultiplier: 0, category: 'universal', description: 'Finds the weak spot and cracks the foe\'s defenses wide open.', animation: 'hex',                          effects: [{ kind: 'enemy_def_down', magnitude: 0.25, duration: 3 }] },
  adrenaline_rush:  { id: 'adrenaline_rush',  name: 'Fired Up',  element: null, tier: 2, questionCount: 2, baseDamageMultiplier: 0, category: 'universal', description: 'A surge of speed and power.', animation: 'power_up',                                    effects: [{ kind: 'self_speed_up', magnitude: 0.15, duration: 3 }, { kind: 'self_atk_up', magnitude: 0.15, duration: 3 }] },
  iron_resolve:     { id: 'iron_resolve',     name: 'Unbreakable Will',     element: null, tier: 3, questionCount: 3, baseDamageMultiplier: 0, category: 'universal', description: 'Hardens your resolve for the rest of the battle.', animation: 'guard',              effects: [{ kind: 'self_def_up', magnitude: 0.35, duration: 'battle' }] },
  berserkers_edge:  { id: 'berserkers_edge',  name: 'Wild Abandon', element: null, tier: 3, questionCount: 3, baseDamageMultiplier: 0, category: 'universal', description: 'Trades safety for raw power, for the rest of the battle.', animation: 'power_up',      effects: [{ kind: 'self_atk_up', magnitude: 0.40, duration: 'battle' }, { kind: 'self_def_up', magnitude: -0.20, duration: 'battle' }] },
  second_wind:      { id: 'second_wind',      name: 'Deep Breath',      element: null, tier: 3, questionCount: 3, baseDamageMultiplier: 0, category: 'universal', description: 'Catch your breath, heal up, and shake off any status.', animation: 'restore',          effects: [{ kind: 'flat_heal', magnitude: 0.25, duration: 'instant' }, { kind: 'cleanse', duration: 'instant' }] },
};

// ─── REST SKILL ──────────────────────────────────────────────────────────────

export interface RestConfig {
  hpRestorePercent: number;
  maxUsesPerBattle: number;
}

export const REST_BY_ELEMENT: Record<Element, RestConfig> = {
  leaf:   { hpRestorePercent: 0.40, maxUsesPerBattle: 2 },
  water:  { hpRestorePercent: 0.30, maxUsesPerBattle: 1 },
  fire:   { hpRestorePercent: 0.25, maxUsesPerBattle: 1 },
  storm:  { hpRestorePercent: 0.25, maxUsesPerBattle: 1 },
  shadow: { hpRestorePercent: 0.25, maxUsesPerBattle: 1 },
  light:  { hpRestorePercent: 0.25, maxUsesPerBattle: 1 },
};

// ─── MONSTER DEFINITIONS ─────────────────────────────────────────────────────

export type MonsterArchetype = 'tank' | 'balanced' | 'glass_cannon';

export interface MonsterDef {
  id: string;
  name: string;
  element: Element;
  archetype: MonsterArchetype;
  emoji: string;
  description: string;
  baseHp: number;
  baseAttack: number;
  baseDefense: number;
  baseSpeed: number;
  skills: [string, string, string]; // [tier1_id, tier2_id, tier3_id]
  // Skill tier unlocks by monster level
  skillUnlocks: { tier2: number; tier3: number }; // tier1 always available at level 1
  // Battle-stage body (see lib/curioBody.ts): how big this curio's art is drawn
  // relative to others, and whether it hovers (bob + lifted, shrinking shadow)
  // or stands on the ground. Required so no curio silently defaults — a baby
  // curio must never render the same size as a hulking one.
  size: CurioSize;
  floats: boolean;
  isLegendary?: boolean;
  // Overrides which /public/monsters/{spriteId}.webp file MonsterImage loads,
  // when it differs from `id` (e.g. a guild companion\'s tier1 sprite file is
  // named after its tier1 form, not the DB monster_id). Falls back to `id`.
  spriteId?: string;
  // Present only on the 5 guild companion monsters (see GUILD_MONSTERS below).
  // Gates the monster\'s *displayed* name/emoji/sprite on the owning player\'s
  // guild level — separate from monster_level/monster_exp, which progress
  // normally regardless of guild level.
  guildEvolution?: {
    guildKey: GuildKey;
    tier2: GuildEvolutionStage;
    tier3: GuildEvolutionStage;
  };
  // Present only on regular starter/wild monsters that have a purchasable
  // "graduation" upgrade — unlike guildEvolution (free, keyed on guild level),
  // graduating consumes a Graduation Scroll (see GRADUATION_SCROLL_COST) and
  // is gated on the monster\'s own level (see GRADUATION_LEVEL_REQUIREMENT).
  // Once bought it\'s permanent for that specific monster instance, tracked in
  // user_monsters.graduation_tier (0 = ungraduated, matches no `graduation`).
  graduation?: {
    first: GraduationStage;
    second?: GraduationStage;
  };
}

interface GraduationStage {
  level: number;
  name: string;
  emoji: string;
  spriteId?: string;
  // New art = new body — every stage states its own size/floats (see MonsterDef).
  size: CurioSize;
  floats: boolean;
  description?: string;
}

// Monster level required to buy each graduation tier, and flat gold cost of
// the Graduation Scroll consumed to do it (see lib/inventory.ts SHOP_CATALOG).
export const GRADUATION_LEVEL_REQUIREMENT: Record<1 | 2, number> = { 1: 20, 2: 32 };
export const GRADUATION_SCROLL_COST = 200;

// Highest graduation tier a species supports (0 if it has none defined).
export function getMaxGraduationTier(monsterDef: MonsterDef): 0 | 1 | 2 {
  if (!monsterDef.graduation) return 0;
  return monsterDef.graduation.second ? 2 : 1;
}

// Returns a MonsterDef with name/emoji/spriteId/description swapped, and base
// stats scaled up, for a specific graduation tier of a regular monster —
// independent of monster level (unlike getGuildMonsterDisplay\'s guild-level
// lookup), since graduation is a one-time player purchase tracked per
// monster instance. Growth reuses GUILD_ENHANCEMENT_GROWTH\'s 'enhanced'
// (first graduation) / 'super_enhanced' (second) multipliers rather than a
// parallel table, so a graduation lands on the same power curve as a guild
// companion\'s tier2/tier3 — shown to the player as an old-stat -> new-stat
// comparison in the graduation ceremony. Skills are unaffected; growth
// always compounds from the ungraduated base stats, never stacked
// tier-on-tier, mirroring getGuildMonsterTierDef.
export function getGraduatedMonsterDisplay(monsterDef: MonsterDef, graduationTier: number): MonsterDef {
  const grad = monsterDef.graduation;
  if (!grad || graduationTier <= 0) return monsterDef;
  const stage = graduationTier >= 2 && grad.second ? grad.second : grad.first;
  const growth = GUILD_ENHANCEMENT_GROWTH[graduationTier >= 2 && grad.second ? 'super_enhanced' : 'enhanced'];
  return {
    ...monsterDef,
    baseHp: Math.round(monsterDef.baseHp * growth),
    baseAttack: Math.round(monsterDef.baseAttack * growth),
    baseDefense: Math.round(monsterDef.baseDefense * growth),
    baseSpeed: Math.round(monsterDef.baseSpeed * growth),
    name: stage.name,
    emoji: stage.emoji,
    spriteId: stage.spriteId ?? monsterDef.spriteId,
    size: stage.size,
    floats: stage.floats,
    description: stage.description ?? monsterDef.description,
  };
}

// Per-instance wrapper around getGraduatedMonsterDisplay for callers holding a
// species-wide display map (guild-tier swaps baked in, see MonsterGuild\'s
// displayMonsters) plus one specific owned row. Graduation is purchased per
// user_monsters instance, not per species — since the egg mechanism a player
// can own more than one instance of the same species at different
// graduation tiers (e.g. a graduated adult and its own freshly hatched,
// ungraduated egg-child both named "duskral"), so graduation must always be
// layered on at the instance the row belongs to, never baked into the
// shared species entry the way guild tier is.
export function getOwnedMonsterDisplay(
  speciesDisplay: MonsterDef | undefined,
  graduationTier: number | null | undefined
): MonsterDef | undefined {
  if (!speciesDisplay?.graduation) return speciesDisplay;
  return getGraduatedMonsterDisplay(speciesDisplay, graduationTier ?? 0);
}

// description is optional — omitting it falls back to the base species'
// value. Stats are never authored by hand here: they\'re derived from the
// base species stats by GUILD_ENHANCEMENT_GROWTH, keyed off tier + isLegendary
// (see getGuildEnhancementLevel/getGuildMonsterTierDef below).
interface GuildEvolutionStage {
  level: number;
  name: string;
  emoji: string;
  spriteId?: string;
  size: CurioSize;
  floats: boolean;
  isLegendary?: boolean;
  description?: string;
}

const STAT_PRESETS: Record<MonsterArchetype, { baseHp: number; baseAttack: number; baseDefense: number; baseSpeed: number }> = {
  tank:         { baseHp: 120, baseAttack: 15, baseDefense: 20, baseSpeed: 8  },
  balanced:     { baseHp: 100, baseAttack: 18, baseDefense: 15, baseSpeed: 12 },
  glass_cannon: { baseHp: 80,  baseAttack: 25, baseDefense: 10, baseSpeed: 18 },
};

// Wild-only monsters get a step up across every stat — they\'re meant to feel
// like a real prize after such a rare, hard-won catch.
const WILD_STAT_PRESET = { baseHp: 140, baseAttack: 26, baseDefense: 20, baseSpeed: 16 };

// One starter per element — the rest of the original 12 (Embrak, Coralyn,
// Mosshorn, Galestrik, Duskral, Luminos) now live in WILD_MONSTERS below,
// only obtainable through a wild encounter.
export const MONSTERS: Record<string, MonsterDef> = {
  shadrak: {
    id: 'shadrak', name: 'Shadrak', element: 'shadow', archetype: 'glass_cannon',
    size: 'small', floats: true,
    emoji: '👻', description: 'A cloaked phantom with hollow eyes — a fragment of the world\'s Ledger that keeps what\'s hidden or overlooked. It wove its cloak from leftover night. It doesn\'t cast a shadow — it wears one. Moves without sound and watches from doorways.',
    ...STAT_PRESETS.glass_cannon,
    skills: ['shadow_claw', 'dark_pulse', 'void_strike'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'Shadeveil', emoji: '🌒', spriteId: 'shadeveil', size: 'medium', floats: true,
        description: 'Shadrak\'s cloak has thickened into a true veil — less a garment now and more a second skin of woven night. It rarely opens its eyes in bright light anymore, preferring the clarity that comes from seeing through the dark alone.',
      },
      second: {
        level: 32, name: 'Shadecrown', emoji: '🌑', spriteId: 'shadecrown', size: 'large', floats: true,
        description: 'What was once a veil has hardened into something older — a crown of compressed shadow that no light touches. It no longer watches from doorways. It becomes the doorway.',
      },
    },
  },
  torrenth: {
    id: 'torrenth', name: 'Torrenth', element: 'water', archetype: 'tank',
    size: 'medium', floats: false,
    emoji: '🐢', description: 'An armored sea turtle with a crashing shell — a fragment of the Ledger that keeps change and feeling. Each ridge on its shell holds the echo of a wave. Can tuck in and become almost immovable, like a small island.',
    ...STAT_PRESETS.tank,
    skills: ['water_gun', 'hydro_pump', 'hydro_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'Torrentide', emoji: '🌊', spriteId: 'torrentide', size: 'large', floats: false,
        description: 'Torrenth\'s shell has widened and ridged further, each ridge now holding not just the echo of a wave but a living current. It can anchor itself so completely that smaller creatures shelter in its wake during storms.',
      },
      second: {
        level: 32, name: 'Torrentitan', emoji: '🏔️', spriteId: 'torrentitan', size: 'huge', floats: false,
        description: 'It has grown past immovable into something that changes the water around it — a tide unto itself. Ships give it a wide berth, not out of fear, but because the sea behaves differently wherever Torrentitan rests.',
      },
    },
  },
  voltmane: {
    id: 'voltmane', name: 'Voltmane', element: 'storm', archetype: 'glass_cannon',
    size: 'small', floats: false,
    emoji: '⚡', description: 'A wild-maned beast crackling with static — a fragment of the Ledger that keeps momentum and consequence. Its mane stands straight up from its own charge. Runs in short, blinding bursts that leave the smell of rain.',
    ...STAT_PRESETS.glass_cannon,
    skills: ['thunder_shock', 'thunderbolt', 'thunder_surge'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'Voltzane', emoji: '🌩️', spriteId: 'voltzane', size: 'medium', floats: false,
        description: 'Voltmane\'s mane has grown out further, arcing between its own tips in constant small sparks. Its bursts are longer now, and it lingers in the smell of rain long after it has gone.',
      },
      second: {
        level: 32, name: 'Voltzar', emoji: '⛈️', spriteId: 'voltzar', size: 'large', floats: false,
        description: 'The static has nowhere left to build — it simply is. Voltzar no longer runs in bursts. It moves at the speed of consequence, already somewhere else by the time the thunder catches up.',
      },
    },
  },
  fernix: {
    id: 'fernix', name: 'Fernix', element: 'leaf', archetype: 'balanced',
    size: 'small', floats: false,
    emoji: '🦅', description: 'A bird made entirely of woven leaves and vines — a fragment of the Ledger that keeps growth and patience. Its body rustles when it flies. If it loses a feather, a small green sprout appears where it lands.',
    ...STAT_PRESETS.balanced,
    skills: ['vine_whip', 'razor_leaf', 'solar_beam'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'Fernox', emoji: '🍃', spriteId: 'fernox', size: 'medium', floats: false,
        description: 'Fernix\'s woven feathers have grown denser and overlapped into something closer to bark than leaf — harder to lose, slower to rustle. The sprouts it leaves behind now take root instead of fading.',
      },
      second: {
        level: 32, name: 'Fernthos', emoji: '🌿', spriteId: 'fernthos', size: 'large', floats: true,
        description: 'It no longer flies so much as drifts on currents it chooses. Its body is all old growth now — layered vines, crossed branches — and the forest it passes through leans in for a moment before straightening again.',
      },
    },
  },
  solarch: {
    id: 'solarch', name: 'Solarch', element: 'light', archetype: 'tank',
    size: 'small', floats: false,
    emoji: '🦁', description: 'A regal lion with a sun-disc mane — a fragment of the Ledger that keeps what\'s been proven true. The disc floats just off its fur and glows like late morning. Wakes early and lies in the highest sun it can find.',
    ...STAT_PRESETS.tank,
    skills: ['flash', 'sacred_beam', 'divine_burst'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'Starlune', emoji: '🌟', spriteId: 'starlune', size: 'medium', floats: false,
        description: 'Solarch\'s sun-disc mane has widened into a halo of starlight, bright even at noon. It no longer needs to chase the sun — it carries a piece of the sky with it wherever it walks.',
      },
      second: {
        level: 32, name: 'Stellarch', emoji: '⭐', spriteId: 'stellarch', size: 'large', floats: false,
        description: 'The star-halo has expanded past Starlune\'s shoulders and begun to orbit slowly on its own. It no longer needs to find the light — wherever Stellarch stands, morning comes a little early.',
      },
    },
  },
  pyravex: {
    id: 'pyravex', name: 'Pyravex', element: 'fire', archetype: 'glass_cannon',
    size: 'small', floats: false,
    emoji: '🦊', description: 'A grumpy dinosaur-like monster with a blazing tail — a fragment of the Ledger that keeps will and courage. The tail spins for balance when it runs. Its chest glows when it breathes in, dimming when it exhales.',
    ...STAT_PRESETS.glass_cannon,
    skills: ['ember', 'flamethrower', 'inferno_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'Volcavor', emoji: '🌋', spriteId: 'volcavor', size: 'medium', floats: false,
        description: 'Pyravex\'s tail no longer just spins — it churns, dragging heat up from somewhere deep. The chest glow no longer dims on exhale. It has stopped being grumpy and started being patient, which is somehow worse.',
      },
      second: {
        level: 32, name: 'Magmordrax', emoji: '🐉', spriteId: 'magmordrax', size: 'huge', floats: false,
        description: 'The patience has cooled into something geological. Magmordrax doesn\'t breathe in and out so much as it cycles — heat in, lava out — the will and courage of the Ledger distilled into its own slow geology.',
      },
    },
  },
};

// ─── WILD MONSTERS ───────────────────────────────────────────────────────────
// A pool only obtainable through a rare Training Map wild encounter (see
// components/WildEncounterModal.tsx) — never selectable in TeamPanel\'s normal
// add-monster flow like the MONSTERS above. Emberwyrm/Tidalynx/Zephyrion/
// Nyxfang/Aureon are the original "legendary" exclusives (boosted stats);
// Embrak/Coralyn/Mosshorn/Galestrik/Duskral/Luminos are the other half of the
// original 12 starters, demoted here to keep stat variety in the wild pool.

export const WILD_MONSTERS: Record<string, MonsterDef> = {
  embrak: {
    id: 'embrak', name: 'Embrak', element: 'fire', archetype: 'balanced',
    size: 'large', floats: false,
    emoji: '🦎', description: 'A stocky lizard with magma cracks on its hide — a loose fragment of the Ledger, never claimed by any watch-post. Spends days half-buried in warm mud with only nostrils showing. Its bite leaves a clean, cauterized mark.',
    ...STAT_PRESETS.balanced,
    skills: ['ember', 'flamethrower', 'inferno_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'Magmabrak', emoji: '🔥', spriteId: 'magmabrak', size: 'large', floats: false,
        description: 'Embrak\'s magma cracks have widened and begun to glow orange-white at the edges. It no longer needs to half-bury itself in warm mud — it brings its own heat wherever it goes. The cauterized bite mark it leaves now takes twice as long to fade.',
      },
      second: {
        level: 32, name: 'Infernabrax', emoji: '💥', spriteId: 'infernabrax', size: 'huge', floats: false,
        description: 'The mud phase is long over. Infernabrax hasn\'t cooled in years — its surface runs at a permanent simmer, the Ledger\'s fragment of will burning so steadily now that it has simply become part of how the world feels warm.',
      },
    },
  },
  coralyn: {
    id: 'coralyn', name: 'Coralyn', element: 'water', archetype: 'balanced',
    size: 'medium', floats: true,
    emoji: '🌊', description: 'An elegant coral-horned seahorse — a fragment of the Ledger that drifted loose long ago and never found a post to guard. Her branching coral horns filter water and house tiny shrimp. She drifts slowly and guards one patch of reef fiercely.',
    ...STAT_PRESETS.balanced,
    skills: ['water_gun', 'hydro_pump', 'hydro_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'Coralyss', emoji: '🪸', spriteId: 'coralyss', size: 'large', floats: false,
        description: 'Her coral crown has bloomed into a full reef of its own, busy with shrimp and anemones she\'s long since stopped noticing. The patch of ocean she guards has grown right along with her.',
      },
      second: {
        level: 32, name: 'Coralythia', emoji: '🌺', spriteId: 'coralythia', size: 'huge', floats: false,
        description: 'The reef that grew on Coralyss has become its own ecosystem — Coralythia carries a living ocean on its back, no longer guarding a single patch but becoming the patch. The shrimp and anemones have forgotten it was ever anything else.',
      },
    },
  },
  mosshorn: {
    id: 'mosshorn', name: 'Mosshorn', element: 'leaf', archetype: 'tank',
    size: 'small', floats: false,
    emoji: '🦌', description: 'A gentle deer with a mossy antler crown — a loose fragment of the Ledger, patient enough to wait uncaught for years. The moss on its antlers holds rainwater and tiny ferns. Sheds its antlers each year, leaving a small mossy hill behind.',
    ...STAT_PRESETS.tank,
    skills: ['vine_whip', 'razor_leaf', 'solar_beam'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'Mossloft', emoji: '🌿', spriteId: 'mossloft', size: 'medium', floats: false,
        description: 'Mosshorn\'s antlers have spread outward and the moss has grown past them, hanging in heavy curtains that brush the ground. Rain no longer collects in the antlers — it flows down them. The small mossy hill it leaves behind is larger every year.',
      },
      second: {
        level: 32, name: 'Eldermoss', emoji: '🌳', spriteId: 'eldermoss', size: 'large', floats: false,
        description: 'The antlers are fully grown over now — more forest than deer. Eldermoss moves slowly because the moss it carries is home to hundreds of things it hasn\'t quite noticed yet. The Ledger\'s patience made flesh, layered by time into something that no longer hurries for anything.',
      },
    },
  },
  galestrik: {
    id: 'galestrik', name: 'Galestrik', element: 'storm', archetype: 'glass_cannon',
    size: 'medium', floats: false,
    emoji: '🦅', description: 'A hawk that rides and generates thunderclouds — a fragment of the Ledger that outran every post built to hold it. It surfs wind currents without flapping and drags lightning behind its wingtips when it dives.',
    ...STAT_PRESETS.glass_cannon,
    skills: ['thunder_shock', 'thunderbolt', 'thunder_surge'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  duskral: {
    id: 'duskral', name: 'Duskral', element: 'shadow', archetype: 'glass_cannon',
    size: 'small', floats: false,
    emoji: '🐈‍⬛', description: 'A sleek panther that melts into darkness — a loose fragment of the Ledger keeping what\'s hidden, drifting between watch-posts unclaimed. In low light its outline softens until only its eyes and crescent chest mark remain. Hunts at the edge of lamplight.',
    ...STAT_PRESETS.glass_cannon,
    skills: ['shadow_claw', 'dark_pulse', 'void_strike'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'Noctral', emoji: '🌑', spriteId: 'noctral', size: 'medium', floats: false,
        description: 'Duskral has stopped melting into the dark and become it — a panther-shaped absence with a crescent of stars where its chest mark used to be. Lamplight bends around it now instead of touching it.',
      },
      second: {
        level: 32, name: 'Astralyx', emoji: '🌌', spriteId: 'astralyx', size: 'large', floats: false,
        description: 'Noctral\'s outline has dissolved entirely into a constellation of scattered light — a void-panther whose form is defined only by the stars that frame where it isn\'t. It doesn\'t hunt in the dark anymore. It is the dark that decides where the stars sit.',
      },
    },
  },
  luminos: {
    id: 'luminos', name: 'Luminos', element: 'light', archetype: 'balanced',
    size: 'medium', floats: false,
    emoji: '🦊', description: 'A small glowing fox with a radiant tail — a loose fragment of the Ledger, never bound to any single post. Its tail works like a lantern that dims and brightens with its breathing. Leaves faint light pawprints that fade by morning.',
    ...STAT_PRESETS.balanced,
    skills: ['flash', 'sacred_beam', 'divine_burst'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  emberwyrm: {
    id: 'emberwyrm', name: 'Emberwyrm', element: 'fire', archetype: 'tank',
    size: 'huge', floats: true,
    emoji: '🐉', description: 'A legendary wyrm wreathed in slow, eternal flame — said to be one of the oldest fragments of the Ledger, old enough to remember when the Forgetting had no name yet. Sleeps coiled around dormant volcanoes. Its flame moves so slowly you can watch it crawl across its scales over days.',
    ...WILD_STAT_PRESET,
    skills: ['ember', 'flamethrower', 'legendary_fire'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    isLegendary: true,
  },
  tidalynx: {
    id: 'tidalynx', name: 'Tidalynx', element: 'water', archetype: 'tank',
    size: 'huge', floats: false,
    emoji: '🐋', description: 'A serene leviathan said to command the deep tides — one of the oldest fragments of the Ledger, holding more change and feeling than any single watch-post could contain. Lives along untouched coasts. Where it steps, water pulls back, leaving its pawprints filled with clear tide.',
    ...WILD_STAT_PRESET,
    skills: ['water_gun', 'hydro_pump', 'legendary_water'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    isLegendary: true,
  },
  zephyrion: {
    id: 'zephyrion', name: 'Zephyrion', element: 'storm', archetype: 'tank',
    size: 'huge', floats: true,
    emoji: '🦅', description: 'A storm-forged raptor that rides lightning itself — one of the oldest fragments of the Ledger, carrying more momentum than any single watch-post could hold. Nests above the clouds where air is thin and stays aloft for weeks. Its shadow passing makes flags change direction.',
    ...WILD_STAT_PRESET,
    skills: ['thunder_shock', 'thunderbolt', 'legendary_storm'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    isLegendary: true,
  },
  lexiwyrm: {
    id: 'lexiwyrm', name: 'Lexiwyrm', element: 'leaf', archetype: 'tank',
    size: 'large', floats: false,
    emoji: '📚', spriteId: 'lexiwyrm', description: 'A legendary spine of pages that never quite closes — one of the oldest fragments of the Ledger, holding more written memory than any single watch-post could shelve. It reads its own margins aloud in a voice like turning paper. Every root and vine within reach seems to lean in to listen.',
    ...WILD_STAT_PRESET,
    skills: ['vine_whip', 'razor_leaf', 'legendary_leaf'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    isLegendary: true,
  },
  nyxfang: {
    id: 'nyxfang', name: 'Nyxfang', element: 'shadow', archetype: 'tank',
    size: 'large', floats: false,
    emoji: '🐺', description: 'A wolf woven from pure night, rarely ever seen — one of the oldest fragments of the Ledger, holding more of what\'s hidden than any single watch-post dares keep. Its fur absorbs light, so at night it looks like a wolf-shaped hole in the dark. Its howl feels like pressure more than sound.',
    ...WILD_STAT_PRESET,
    skills: ['shadow_claw', 'dark_pulse', 'legendary_shadow'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    isLegendary: true,
  },
  aureon: {
    id: 'aureon', name: 'Aureon', element: 'light', archetype: 'tank',
    size: 'large', floats: false,
    emoji: '🦄', description: 'A radiant beast said to bring fortune to its keeper — one of the oldest fragments of the Ledger, holding more proven truth than any single watch-post could shelter. Its mane scatters light like golden dust. At dawn, the air around it glitters for minutes after it has already left.',
    ...WILD_STAT_PRESET,
    skills: ['flash', 'sacred_beam', 'legendary_light'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    isLegendary: true,
  },
  emberpaw: {
    id: 'emberpaw', name: 'Emberpaw', element: 'fire', archetype: 'balanced',
    size: 'small', floats: false,
    emoji: '🐾', description: 'A loose fragment of the Ledger, found near hearths and campfires. Leaves glowing pawprints that last hours. Superstitious travelers follow them at night, but Emberpaw just likes warm stones. It sneezes embers when nervous.',
    ...STAT_PRESETS.balanced,
    skills: ['ember', 'flamethrower', 'inferno_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  magmarox: {
    id: 'magmarox', name: 'Magmarox', element: 'fire', archetype: 'tank',
    size: 'large', floats: false,
    emoji: '🦏', description: 'A solitary magma rhino, a loose fragment of the Ledger that lives in cooled lava fields. Its armor is volcanic rock it coats itself in for protection, then sheds when it gets too heavy. It bathes in ash, not water.',
    ...STAT_PRESETS.tank,
    skills: ['ember', 'flamethrower', 'inferno_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  bubbloon: {
    id: 'bubbloon', name: 'Bubbloon', element: 'water', archetype: 'balanced',
    size: 'small', floats: true,
    emoji: '🫧', description: 'A tidepool axolotl, a loose fragment of the Ledger that stores fresh water in its cheek bubbles to survive low tide. It drifts with the current and inflates to look bigger. Its bubbles pop with a clean ping.',
    ...STAT_PRESETS.balanced,
    skills: ['water_gun', 'hydro_pump', 'hydro_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  coralune: {
    id: 'coralune', name: 'Coralune', element: 'water', archetype: 'balanced',
    size: 'small', floats: true,
    emoji: '🪸', description: 'A shy reef seahorse, a loose fragment of the Ledger that grows a small living coral crown. The coral\'s health reflects the water\'s. Coralune hums to keep the polyps calm. If water turns sour, it leaves.',
    ...STAT_PRESETS.balanced,
    skills: ['water_gun', 'hydro_pump', 'hydro_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  luminibee: {
    id: 'luminibee', name: 'Luminibee', element: 'light', archetype: 'balanced',
    size: 'tiny', floats: true,
    emoji: '🐝', description: 'A nocturnal bee, a loose fragment of the Ledger, whose abdomen hardens into a lantern of solid light. It uses it to lure moths and to signal other Luminibee across meadows. The light never goes out, even while it sleeps.',
    ...STAT_PRESETS.balanced,
    skills: ['flash', 'sacred_beam', 'divine_burst'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  solaraffe: {
    id: 'solaraffe', name: 'Solaraffe', element: 'light', archetype: 'tank',
    size: 'large', floats: false,
    emoji: '🦒', description: 'A savanna giraffe, a loose fragment of the Ledger, with sun-like spots that hold heat through the night. It stands still for hours absorbing light, then releases it slowly to warm the grass around it in winter.',
    ...STAT_PRESETS.tank,
    skills: ['flash', 'sacred_beam', 'divine_burst'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  zapkit: {
    id: 'zapkit', name: 'Zapkit', element: 'storm', archetype: 'glass_cannon',
    size: 'small', floats: false,
    emoji: '🐱', description: 'A mountain kitten, a loose fragment of the Ledger, whose fur generates static. Before a storm, its fur stands straight up and crackles. It hunts by zapping insects out of the air.',
    ...STAT_PRESETS.glass_cannon,
    skills: ['thunder_shock', 'thunderbolt', 'thunder_surge'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  thundrake: {
    id: 'thundrake', name: 'Thundrake', element: 'storm', archetype: 'tank',
    size: 'large', floats: true,
    emoji: '🐉', description: 'A serpentine dragon, a loose fragment of the Ledger, that lives inside storm clouds. It doesn\'t create thunder — it lives where thunder already is, because the vibrations help it shed old cloud-scales. Often mistaken for distant thunder.',
    ...STAT_PRESETS.tank,
    skills: ['thunder_shock', 'thunderbolt', 'thunder_surge'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  gloombat: {
    id: 'gloombat', name: 'Gloombat', element: 'shadow', archetype: 'glass_cannon',
    size: 'small', floats: true,
    emoji: '🦇', description: 'A small bat, a loose fragment of the Ledger, that roosts in abandoned attics and caves. Its large ears absorb sound, so it hears whispers from far rooms. It is active only when the moon is thin.',
    ...STAT_PRESETS.glass_cannon,
    skills: ['shadow_claw', 'dark_pulse', 'void_strike'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  umbraven: {
    id: 'umbraven', name: 'Umbraven', element: 'shadow', archetype: 'balanced',
    size: 'medium', floats: false,
    emoji: '🐦‍⬛', description: 'A forest raven, a loose fragment of the Ledger, whose feathers have a soft ink-like edge that blurs in dim light. It is hard to photograph because cameras can\'t focus on it. It collects shiny black stones.',
    ...STAT_PRESETS.balanced,
    skills: ['shadow_claw', 'dark_pulse', 'void_strike'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  darkkor: {
    id: 'darkkor', name: 'Darkkor', element: 'shadow', archetype: 'glass_cannon',
    size: 'medium', floats: true,
    emoji: '🫥', spriteId: 'darkkor',
    description: 'A shadow that never left when the light came back — a loose fragment of the Ledger, unclaimed by any watch-post, that learned to float instead of fade. It hides in the darkest corners of the Logic Labyrinth, feeding quietly on unfinished answers.',
    ...STAT_PRESETS.glass_cannon,
    skills: ['shadow_claw', 'dark_pulse', 'void_strike'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'VoidLore', emoji: '🕳️', spriteId: 'voidlore', size: 'large', floats: true,
        description: 'Darkkor has torn wings from its own stitched shadow and learned to fly. It has no face — only two hollow yellow eyes, without pupils, that read every blank space a Keeper left behind.',
      },
      second: {
        level: 32, name: 'Nuhilore', emoji: '🌌', spriteId: 'nuhilore', size: 'huge', floats: true,
        description: 'It has swallowed too many blanks to still be called a shadow. Null. Nihil. Lore. It no longer hides in the Labyrinth — on a bad night, it becomes the Labyrinth, where every unfinished answer drifts to be nothing.',
      },
    },
  },
  sproutle: {
    id: 'sproutle', name: 'Sproutle', element: 'leaf', archetype: 'balanced',
    size: 'small', floats: false,
    emoji: '🦌', description: 'A fawn, a loose fragment of the Ledger, that sprouts a single seed on its head at birth. The sprout grows based on soil and mood, but never roots. Sproutle eat morning dew off their own leaves.',
    ...STAT_PRESETS.balanced,
    skills: ['vine_whip', 'razor_leaf', 'solar_beam'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  platydew: {
    id: 'platydew', name: 'Platydew', element: 'water', archetype: 'balanced',
    size: 'small', floats: false,
    emoji: '🦆', description: 'A small, pudgy platypus, a loose fragment of the Ledger, whose bill is perpetually wet with morning dew. It naps face-down at the water\'s edge with its bill just submerged, feeling for movement. Nobody is sure when it sleeps and when it is simply very still.',
    ...STAT_PRESETS.balanced,
    skills: ['water_gun', 'hydro_pump', 'hydro_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'Tidebill', emoji: '🌊', spriteId: 'tidebill', size: 'medium', floats: false,
        description: 'Platydew\'s bill has grown longer and more sensitive, reading entire currents at once. It no longer naps at the edge — it drifts with one eye open, bill sweeping the water ahead like a slow, deliberate question.',
      },
      second: {
        level: 32, name: 'Tideboard', emoji: '🏄', spriteId: 'tideboard', size: 'medium', floats: false,
        description: 'Tidebill has grown broad and flat enough to ride its own wake — a living surfboard of a platypus that steers tides more than it follows them. The bill now reads the ocean floor from the surface. It rarely needs to submerge anymore; the water comes to it.',
      },
    },
  },
  brambleon: {
    id: 'brambleon', name: 'Brambleon', element: 'leaf', archetype: 'tank',
    size: 'medium', floats: false,
    emoji: '🦁', description: 'A lowland lion, a loose fragment of the Ledger, with a mane of thick leaves and vines. The leaves change color with the season, but never fall out completely. It marks territory by tangling vines into knots.',
    ...STAT_PRESETS.tank,
    skills: ['vine_whip', 'razor_leaf', 'solar_beam'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  kasagbon: {
    id: 'kasagbon', name: 'Kasagbon', element: 'water', archetype: 'balanced',
    size: 'small', floats: false,
    emoji: '🦀', description: 'A small stone crab dressed in river gold and a raffia skirt, with wide amber eyes like the first stars after rain. Legend says the river elders once stomped the stones in a dance to thank the sky for the first rain of the year, and wherever their feet landed, Kasagbon popped up clapping along. It keeps lucky droplets tucked in its skirt — let one fall on you and the whole day turns out good.',
    ...STAT_PRESETS.balanced,
    skills: ['water_gun', 'hydro_pump', 'hydro_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    graduation: {
      first: {
        level: 20, name: 'Marabon', emoji: '🪇', spriteId: 'marabon', size: 'medium', floats: false,
        description: 'Kasagbon after its first festival — taller now, in a beaded abaca headdress, shaking twin blessed-coconut maracas. Its old raffia skirt grew into a full woven skirt that rattles like rain; one maraca calls the rain down, the other sends it home. Locals say catching it mid-spin, seven turns without a stumble, means a lucky year ahead.',
      },
      second: {
        level: 32, name: 'Datubon', emoji: '👑', spriteId: 'datubon', size: 'large', floats: false,
        description: 'The procession\'s elder — shield-backed, crowned like a chieftain, leaning on a staff capped with a blue scroll. Its shell is carved with every rain-dance step danced in the last forty years, and the river folk say it carries the spirit of the old chief who first asked for rain after the worst typhoon anyone remembers. It has stopped dancing; when its staff comes down, confetti hangs in the air like rain that forgot to fall.',
      },
    },
  },
};

// Legendary wild species are weighted well below the regular wild pool, so
// a legendary encounter feels like a real, rare event rather than one of
// eleven equally-likely species. A legendary starts ~10x rarer per-species
// than a regular wild monster (common weight 10 vs legendary base weight 1).
const WILD_RARITY_WEIGHT = { common: 10, legendaryBase: 1 } as const;
// Each legendary species already in the player\'s collection makes every
// remaining legendary harder to stumble into — weight decays multiplicatively
// per owned legendary, floored so the last one stays possible, just rare.
const LEGENDARY_WEIGHT_DECAY_PER_OWNED = 0.6;
const LEGENDARY_MIN_WEIGHT = 0.05;

// Picks a random wild-only monster id, biased away from legendaries per
// WILD_RARITY_WEIGHT, with legendary odds falling further as
// ownedLegendaryCount (distinct legendary species already in the player\'s
// collection) grows — the closer to a full legendary set, the rarer the next one.
// `allowedElements`, when provided (World Map elemental regions), restricts
// the candidate pool to only those elements before weighting — omitted
// entirely, behavior is identical to the original unfiltered roll.
export function pickRandomWildMonsterId(ownedLegendaryCount = 0, allowedElements?: Element[]): string {
  const legendaryWeight = Math.max(
    LEGENDARY_MIN_WEIGHT,
    WILD_RARITY_WEIGHT.legendaryBase * Math.pow(LEGENDARY_WEIGHT_DECAY_PER_OWNED, ownedLegendaryCount)
  );
  const entries = allowedElements
    ? Object.values(WILD_MONSTERS).filter(m => allowedElements.includes(m.element))
    : Object.values(WILD_MONSTERS);
  const totalWeight = entries.reduce(
    (sum, m) => sum + (m.isLegendary ? legendaryWeight : WILD_RARITY_WEIGHT.common), 0
  );
  let roll = Math.random() * totalWeight;
  for (const m of entries) {
    const weight = m.isLegendary ? legendaryWeight : WILD_RARITY_WEIGHT.common;
    if (roll < weight) return m.id;
    roll -= weight;
  }
  return entries[entries.length - 1].id; // unreachable in practice
}

// ─── WILD ENCOUNTER (CURIO) CHANCE ──────────────────────────────────────────
// A curio now spawns on the map from a single roll made when a *scroll*
// question is answered correctly (see components/monster/TrainingMap.tsx\'s
// handleScrollAnswer) — a deliberate, walked-to event, not ambient
// background noise on every grass step like the old system this replaced.
// Flat rate for everyone: ~1 curio every 20 correct answers on average, with
// no scaling by trainers defeated or monsters owned — that two-axis scaling
// only mattered when rolls were cheap and frequent; at this cadence a flat
// number is both simpler and easier to reason about for players.
const WILD_ENCOUNTER_CHANCE = 0.05;

export function getWildEncounterChance(): number {
  return WILD_ENCOUNTER_CHANCE;
}

// ─── WILD ENCOUNTER (CURIO) PITY TIMER ──────────────────────────────────────
// Safety net against a long unlucky streak — always active for every player
// (no owned-monster or defeated-trainer gating), unlike the old tiered table
// this replaced, which silently granted zero pity to anyone owning 5+
// monsters. A curio is forced once this many correct scroll answers pass
// without one spawning naturally; resets to 0 the moment one does.
export const WILD_ENCOUNTER_PITY_THRESHOLD = 30;

// ─── GUILD COMPANION MONSTERS ────────────────────────────────────────────────
// One dedicated monster per Side Quest Guild, granted the first time that
// guild reaches level 5 (see ensureGuildMonsterGranted in lib/guildEngine.ts).
// Skills/skillUnlocks/EXP work exactly like any other monster and never
// change. The tier1 fields above (name/emoji/description/base stats) are
// what\'s active until the player\'s guild level crosses
// guildEvolution.tier2/tier3.level, at which point that stage\'s own
// name/emoji/description take over and stats scale up per
// GUILD_ENHANCEMENT_GROWTH (tier2 'enhanced', tier3 'super_enhanced', or
// 'legendary' — the top tier — if that stage sets isLegendary, regardless of
// whether it\'s reached at tier2 or tier3). See getGuildMonsterDisplay below.
export const GUILD_MONSTERS: Record<string, MonsterDef> = {
  lorekeeper_familiar: {
    id: 'lorekeeper_familiar', name: 'Scryvyn', element: 'leaf', archetype: 'tank',
    size: 'small', floats: true,
    emoji: '📜', spriteId: 'scryvyn',
    description: 'The Scroll Wyrm — the Lorekeeper watch-post\'s own fragment of the Ledger, a tiny dragon made entirely of old study scrolls, with green self-rewriting runes and a hooded cloak fused from its first master\'s robe. It lives in libraries closed too long, eating forgotten footnotes and orbiting itself with floating scrolls of memory.',
    ...STAT_PRESETS.tank,
    skills: ['vine_whip', 'razor_leaf', 'solar_beam'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    guildEvolution: {
      guildKey: 'lorekeeper',
      tier2: {
        level: 10, name: 'Lexiwyrm', emoji: '📚', spriteId: 'lexiwyrm', size: 'large', floats: false,
        description: 'As the Lorekeeper watch-post grows stronger, the scrolls have bound themselves into a spine of pages that never quite closes. It reads its own margins aloud in a voice like turning paper, filing away everything its keeper has learned.',
      },
      tier3: {
        level: 20, name: 'ChroniLex', emoji: '🌌', spriteId: 'chronilex', size: 'huge', floats: false, isLegendary: true,
        description: 'A living archive that has outgrown its shelf and started keeping the library instead — the Ledger itself, waking further with every page its keeper has sealed against the Forgetting. Its runes now trail off into the space between stars, cataloguing knowledge no one has asked for yet.',
      },
    },
  },
  spellcaster_familiar: {
    id: 'spellcaster_familiar', name: 'Inkybble', element: 'shadow', archetype: 'glass_cannon',
    size: 'small', floats: true,
    emoji: '🖋️', spriteId: 'inkybble',
    description: 'The SpellCaster watch-post\'s own fragment of the Ledger — a tiny ink blot that spilled from an unfinished spell and learned to crawl. It hides in margins and erasures, feeding on crossed-out words and misspelled letters.',
    ...STAT_PRESETS.glass_cannon,
    skills: ['shadow_claw', 'dark_pulse', 'void_strike'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    guildEvolution: {
      guildKey: 'spellcaster',
      tier2: {
        level: 10, name: 'Quillara', emoji: '🪶', spriteId: 'quillara', size: 'medium', floats: true,
        description: 'As the Spelling Spire\'s wards strengthen, the ink has grown a spine of quills that write faster than thought. It leaves perfect sentences in its wake, correcting typos it hasn\'t even seen yet.',
      },
      tier3: {
        level: 20, name: 'Astrypta', emoji: '🌑', spriteId: 'astrypta', size: 'large', floats: true, isLegendary: true,
        description: 'A constellation of ink and eclipse, spelling out incantations no spellbook has printed — the Lexicon\'s wards made whole. Where it drifts, unfinished spells finish themselves.',
      },
    },
  },
  numberrealm_familiar: {
    id: 'numberrealm_familiar', name: 'Digitot', element: 'water', archetype: 'balanced',
    size: 'small', floats: true,
    emoji: '🐠', spriteId: 'digitot',
    description: 'The Number Realm watch-post\'s own fragment of the Ledger — a small fish whose scales are etched with tally marks. It counts its own bubbles as it swims.',
    ...STAT_PRESETS.balanced,
    skills: ['water_gun', 'hydro_pump', 'hydro_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    guildEvolution: {
      guildKey: 'number_realm',
      tier2: {
        level: 10, name: 'Sumray', emoji: '🐟', spriteId: 'sumray', size: 'medium', floats: true,
        description: 'As the Realm holds its shape more firmly, its tally-mark scales have spread into wide gliding wings, a ledger of sums whose seams flare orange whenever a calculation comes up short.',
      },
      tier3: {
        level: 20, name: 'Infinifin', emoji: '🐉', spriteId: 'infinifin', size: 'large', floats: true, isLegendary: true,
        description: 'A leviathan built from every number it has ever counted, so vast that some digits are still catching up to its tail — the Realm\'s Ledger-fragment fully awake.',
      },
    },
  },
  logiclabyrinth_familiar: {
    id: 'logiclabyrinth_familiar', name: 'Quizzicube', element: 'storm', archetype: 'tank',
    size: 'small', floats: true,
    emoji: '🧊', spriteId: 'quizzicube',
    description: 'The Logic Labyrinth watch-post\'s own fragment of the Ledger — a small cube built from shifting question-mark panels, each face humming with a different riddle. It rolls in place when stumped, waiting for the right answer to click it into shape.',
    ...STAT_PRESETS.tank,
    skills: ['thunder_shock', 'thunderbolt', 'thunder_surge'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    guildEvolution: {
      guildKey: 'logic_labyrinth',
      tier2: {
        level: 10, name: 'Labrynthox', emoji: '🌀', spriteId: 'labrynthox', size: 'medium', floats: true,
        description: 'As the Endless Maze grows harder for the Forgetting to tangle, the cube has unfolded into a maze-backed beast, corridors running the length of its shell. Wrong turns echo through its body until the right path lights up on its own.',
      },
      tier3: {
        level: 20, name: 'Infinitaze', emoji: '♾️', spriteId: 'infinitaze', size: 'large', floats: true, isLegendary: true,
        description: 'A labyrinth given form, its passages looping back through themselves without end — the Maze\'s own fragment of the Ledger, fully awake. It doesn\'t solve puzzles anymore — it simply becomes the answer, and lets you catch up.',
      },
    },
  },
  lexiconarena_familiar: {
    id: 'lexiconarena_familiar', name: 'Pollyglyph', element: 'light', archetype: 'glass_cannon',
    size: 'small', floats: false,
    emoji: '🦜', spriteId: 'pollyglyph',
    description: 'The Lexicon Arena watch-post\'s own fragment of the Ledger — a fledgling parrot that mimics every word it hears until each one sprouts a tiny glowing glyph on its feathers.',
    ...STAT_PRESETS.glass_cannon,
    skills: ['flash', 'sacred_beam', 'divine_burst'],
    skillUnlocks: { tier2: 18, tier3: 30 },
    guildEvolution: {
      guildKey: 'lexicon_arena',
      tier2: {
        level: 10, name: 'Squawkolar', emoji: '🦉', spriteId: 'squawkolar', size: 'medium', floats: false,
        description: 'As the Living Dictionary wakes further, it has traded mimicry for mastery, footnoting its own squawks with etymology no one asked for.',
      },
      tier3: {
        level: 20, name: 'Admiral Psquawk', emoji: '🦅', spriteId: 'admiral_psquawk', size: 'large', floats: false, isLegendary: true,
        description: 'A decorated commander of every word ever spoken, barking corrections from a crow\'s nest built out of dictionaries — the Dictionary\'s own fragment, fully awake.',
      },
    },
  },
};

// ─── EVENT-EXCLUSIVE MONSTERS ────────────────────────────────────────────────
// Curios only obtainable as a Custom Event reward (see lib/customEvents.ts /
// components/EventPanel.tsx) — never in the starter picker, wild pool, or
// guild grants. Kept out of WILD_MONSTERS so pickRandomWildMonsterId never
// rolls one; the only path to owning it is claim_event_reward.
export const EVENT_MONSTERS: Record<string, MonsterDef> = {
  tarsipling: {
    id: 'tarsipling', name: 'Tarsipling', element: 'leaf', archetype: 'balanced',
    size: 'small', floats: false,
    emoji: '🐿️', description: 'A wide-eyed forest sprite, part tarsier, part sapling, that can never sit still around anything new — Keepers say it only shows itself to those who keep asking questions long after the answer would\'ve been good enough. It tucks acorns, buttons, and stray answers alike into its cheeks, certain each one is worth knowing. Its ears swivel toward every rustle, every question, every "why."',
    ...STAT_PRESETS.balanced,
    skills: ['vine_whip', 'razor_leaf', 'solar_beam'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  tamablase: {
    id: 'tamablase', name: 'Tamablase', element: 'fire', archetype: 'balanced',
    size: 'medium', floats: false,
    emoji: '🐃', description: 'A calm young tamaraw whose horns burn with a steady flame, never wild. Its kind is known for fierce tempers, but Tamablase only ever warms whatever curls up next to it. Keepers say it appears only when someone has kept their temper through a hard question.',
    ...STAT_PRESETS.balanced,
    skills: ['ember', 'flamethrower', 'inferno_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  palalume: {
    id: 'palalume', name: 'Palalume', element: 'light', archetype: 'balanced',
    size: 'small', floats: false,
    emoji: '🦚', description: 'A small peacock-pheasant whose wing eye-spots are tiny stars, glowing brighter with every kind thing it witnesses. It circles back to the same rooftops each dusk, dropping soft light onto whoever is still studying below.',
    ...STAT_PRESETS.balanced,
    skills: ['flash', 'sacred_beam', 'divine_burst'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  bleedune: {
    id: 'bleedune', name: 'Bleedune', element: 'shadow', archetype: 'balanced',
    size: 'small', floats: false,
    emoji: '🕊️', description: 'A quiet ground dove with a red heart mark on its chest — a fragment of the Ledger that only comes out for a Keeper willing to sit with a hard problem overnight. It walks the dark forest floor, coos softly, and is gone by the time anyone looks twice.',
    ...STAT_PRESETS.balanced,
    skills: ['shadow_claw', 'dark_pulse', 'void_strike'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  tawili: {
    id: 'tawili', name: 'Tawili', element: 'water', archetype: 'balanced',
    size: 'small', floats: true,
    emoji: '🐟', description: 'A small, affectionate tawilis, a silver freshwater sardine found in only one lake, that grows fonder of its waters the longer it stays, one lap of the current at a time. It hums when it recognizes a face, a low bubbling note that carries clean across still water.',
    ...STAT_PRESETS.balanced,
    skills: ['water_gun', 'hydro_pump', 'hydro_blast'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
  bukitok: {
    id: 'bukitok', name: 'Bukitok', element: 'storm', archetype: 'balanced',
    size: 'large', floats: false,
    emoji: '🐊', description: 'A stout storm crocodile with a mane of thundercloud that swells and crackles right before a storm breaks. It rumbles out warnings no one else can hear yet, and river farmers say a Bukitok sighting means the weather is about to turn.',
    ...STAT_PRESETS.balanced,
    skills: ['thunder_shock', 'thunderbolt', 'thunder_surge'],
    skillUnlocks: { tier2: 18, tier3: 30 },
  },
};

// Combined lookup for anywhere a monster id might be either a normal starter
// monster or a wild-only one (e.g. resolving an NpcTrainer\'s monsters, since a
// wild encounter is represented as a synthetic one-monster NpcTrainer).
export const ALL_MONSTERS: Record<string, MonsterDef> = { ...MONSTERS, ...WILD_MONSTERS, ...GUILD_MONSTERS, ...EVENT_MONSTERS };

// ─── NPC TRAINERS ────────────────────────────────────────────────────────────

export interface TrainerMonster {
  monsterId: string;
  level: number;
  // Only wild curios set this (the quality they spawned with); trainers' curios are Normal.
  quality?: QualityTier;
}

export interface NpcTrainer {
  id: string;
  name: string;
  element: Element | 'mixed';
  levelRequirement: number;
  monsters: TrainerMonster[];
  reward: { exp: number; gold: number };
  emoji: string;
  intro: string;
  // Overrides the default `/trainers/{id}.png` sprite lookup for trainers
  // whose art lives elsewhere (e.g. a pre-existing decorative asset).
  spriteOverride?: string;
}

// Monster levels below are calibrated off real monster_level progress across
// the 4 active players rather than off levelRequirement (a separate player-
// level gate): after ~1-2 weeks of play, levels ranged from 2 (a player just
// starting out) up through 9, 14, and 42 (a heavy grinder) — see git history
// around 2026-07-20 for the actual reference numbers. Each trainer now fields
// 3 monsters (was 2) for a longer, more attritional fight, with levels ramped
// gradually so the curve tracks a normally-active player\'s real pace instead
// of jumping straight to the levelRequirement number. The Grand Master tops
// out around 29 — a real capstone for a dedicated player, without requiring
// the outlier-grinder pace to ever be reachable.
export const NPC_TRAINERS: NpcTrainer[] = [
  {
    id: 'forest_scout', name: 'Forest Scout', element: 'leaf', levelRequirement: 1,
    emoji: '🌿', intro: 'Another keeper-in-training. Show me you can hold what you\'ve learned.',
    monsters: [
      { monsterId: 'mosshorn', level: 2 },
      { monsterId: 'fernix',   level: 3 },
      { monsterId: 'sproutle', level: 4 },
    ],
    reward: { exp: 50, gold: 20 },
  },
  {
    id: 'tide_watcher', name: 'Tide Watcher', element: 'water', levelRequirement: 5,
    emoji: '🌊', intro: 'The Ledger doesn\'t rush its keepers. Let\'s see if you\'ve learned that yet.',
    monsters: [
      { monsterId: 'coralyn',  level: 6 },
      { monsterId: 'torrenth', level: 7 },
      { monsterId: 'bubbloon', level: 8 },
    ],
    reward: { exp: 75, gold: 30 },
  },
  {
    id: 'ember_acolyte', name: 'Ember Acolyte', element: 'fire', levelRequirement: 7,
    emoji: '🔥', intro: 'The Forgetting consumes what\'s left unpracticed. Prove yours isn\'t.',
    monsters: [
      { monsterId: 'embrak',   level: 9 },
      { monsterId: 'pyravex',  level: 10 },
      { monsterId: 'emberpaw', level: 11 },
    ],
    reward: { exp: 100, gold: 40 },
  },
  {
    id: 'storm_caller', name: 'Storm Caller', element: 'storm', levelRequirement: 10,
    emoji: '⚡', intro: 'A fragment of the Ledger answers to no one but a keeper who has earned it. Have you?',
    monsters: [
      { monsterId: 'voltmane',  level: 12 },
      { monsterId: 'galestrik', level: 13 },
      { monsterId: 'zapkit',    level: 14 },
    ],
    reward: { exp: 125, gold: 50 },
  },
  {
    id: 'shadow_stalker', name: 'Shadow Stalker', element: 'shadow', levelRequirement: 13,
    emoji: '🌑', intro: 'You cannot hold a memory you refuse to look at.',
    monsters: [
      { monsterId: 'shadrak',  level: 15 },
      { monsterId: 'duskral',  level: 16 },
      { monsterId: 'gloombat', level: 17 },
    ],
    reward: { exp: 150, gold: 60 },
  },
  {
    id: 'light_bearer', name: 'Light Bearer', element: 'light', levelRequirement: 16,
    emoji: '✨', intro: 'What you have truly learned cannot be un-written. Show me.',
    monsters: [
      { monsterId: 'luminos',   level: 18 },
      { monsterId: 'solarch',   level: 19 },
      { monsterId: 'luminibee', level: 20 },
    ],
    reward: { exp: 175, gold: 70 },
  },
  {
    id: 'elemental_knight', name: 'Elemental Knight', element: 'mixed', levelRequirement: 20,
    emoji: '⚔️', intro: 'I have held every kind of memory the Ledger keeps. Have you?',
    monsters: [
      { monsterId: 'pyravex',  level: 21 },
      { monsterId: 'torrenth', level: 22 },
      { monsterId: 'voltmane', level: 23 },
    ],
    reward: { exp: 200, gold: 100 },
  },
  {
    id: 'grand_master', name: 'The Grand Master', element: 'mixed', levelRequirement: 25,
    emoji: '👑', intro: 'Few keepers hold this much of the Ledger. None have held more than me.',
    monsters: [
      { monsterId: 'solarch',   level: 25 },
      { monsterId: 'galestrik', level: 27 },
      { monsterId: 'duskral',   level: 29 },
    ],
    reward: { exp: 300, gold: 150 },
  },
  // No levelRequirement gate — an anytime, joke capstone fight.
  {
    id: 'tatay', name: 'Tatay', element: 'mixed', levelRequirement: 0,
    emoji: '👴', intro: 'You have no power here, kid!',
    monsters: [
      { monsterId: 'emberwyrm', level: 100 },
      { monsterId: 'zephyrion', level: 100 },
      { monsterId: 'lexiwyrm',  level: 100 },
    ],
    reward: { exp: 0, gold: 0 },
    spriteOverride: '/tatay sprite.webp',
  },
];

// ─── BATTLE CONSTANTS ────────────────────────────────────────────────────────

export const BATTLE_CONSTANTS = {
  MONSTER_EXP_PER_LEVEL:       100,
  MONSTER_EXP_PER_GRASS_ANSWER: 10,
  MONSTER_EXP_PER_BATTLE_WIN:   25,
  BURN_DAMAGE_PER_TURN:          5,
  CURSE_DAMAGE_REDUCTION:       0.5,
  CURSE_DURATION_TURNS:          2,
  // Attack Scroll\'s atk_boost status — matches Iron Shield\'s def_boost being
  // a symmetric halving of incoming damage (lib/inventory.ts item copy: "Boost
  // your monster\'s attack by 1.5x for one turn").
  ATK_BOOST_MULTIPLIER:          1.5,
  // How many turns each ELEMENT_STATUS debuff lasts once inflicted by a
  // perfect hit — burn/paralyze previously had no real duration (see
  // statusDuration below), which is what let a paralyzed monster stay
  // paralyzed forever instead of skipping exactly one turn.
  BURN_DURATION_TURNS:           3,
  PARALYZE_DURATION_TURNS:       1,
  // One-shot item buffs (Attack Scroll/Iron Shield) — active for exactly the
  // turn they\'re used on, then gone.
  ATK_BOOST_DURATION_TURNS:      1,
  DEF_BOOST_DURATION_TURNS:      1,
  // apply_blessed / a self-targeting ELEMENT_STATUS perfect hit — how many
  // turns the buff waits around to be consumed by a perfect answer before it
  // expires unused.
  BLESSED_DURATION_TURNS:        3,
  // Five team slots (Rowil 2026-12-12; was three): a new one every 5 player levels.
  PLAYER_LEVEL_FOR_SLOT: { 1: 5, 2: 10, 3: 15, 4: 20, 5: 25 } as Record<number, number>,
  // +8%/level over the monster\'s level-1 base stats, so a Lv.25 monster (the
  // highest-level NPC trainer) hits roughly 2.9x as hard/tanky as a fresh catch.
  STAT_GROWTH_PER_LEVEL:      0.08,
  // NPCs don\'t answer quiz questions, so their counter-attacks need a stand-in
  // accuracy instead of a real correct/total ratio. calculateDamage only cares
  // whether the ratio is a perfect 1 (full damage), a partial >0 (0.5x, same
  // reduction a player gets for any wrong answer), or exactly 0 (miss) — so
  // this pair just needs to land in the "partial" bucket, simulating an NPC
  // that gets roughly 2/3 of its own questions right rather than always
  // landing a perfect hit.
  NPC_COUNTER_ACCURACY: { correct: 2, total: 3 },
  MONSTER_LEVEL_CAP: 100,
  // "Skip for gold" — a player can pay gold instead of answering a question,
  // which counts as a correct answer for that question. Capped per battle
  // (not per question) so a player with a huge gold stockpile can't just buy
  // every attack's full damage all match long — same cap in NPC, same-session
  // PvP, and live PvP battles (see BattleQuestionModal in components/battle/shared.tsx).
  QUESTION_SKIP_GOLD_COST:        5,
  MAX_GOLD_SPENT_PER_BATTLE:    100,
};

// How many turns a given status effect lasts once (re-)granted — the single
// source of truth for every grant site (ELEMENT_STATUS perfect hits, item
// effects) so a status\'s lifetime can\'t drift between where it\'s applied and
// where it\'s ticked down. def_boost/atk_boost/revive/null all resolve to a
// flat 1 turn or 0 (revive/null aren\'t ticked; they\'re cleared/consumed
// directly wherever they\'re granted).
export function statusDuration(status: StatusEffect): number {
  switch (status) {
    case 'burn':      return BATTLE_CONSTANTS.BURN_DURATION_TURNS;
    case 'paralyze':  return BATTLE_CONSTANTS.PARALYZE_DURATION_TURNS;
    case 'curse':     return BATTLE_CONSTANTS.CURSE_DURATION_TURNS;
    case 'blessed':   return BATTLE_CONSTANTS.BLESSED_DURATION_TURNS;
    case 'atk_boost': return BATTLE_CONSTANTS.ATK_BOOST_DURATION_TURNS;
    case 'def_boost': return BATTLE_CONSTANTS.DEF_BOOST_DURATION_TURNS;
    default:          return 0;
  }
}

// Decrements a status effect\'s remaining duration by one turn, clearing it
// once it reaches 0 — mirrors tickModifiers but for the single-slot `status`
// field (which unlike modifiers has no array to filter, so needs its own
// helper). Shared by the solo BattleScreen and PVP round resolution so a
// status\'s actual on-screen lifetime can\'t drift between the two — this is
// what previously let a paralyzed/burned monster stay that way forever
// instead of the status wearing off after its intended number of turns.
export function tickStatus(status: StatusEffect, statusTurns: number): { status: StatusEffect; statusTurns: number } {
  if (!status || statusTurns <= 0) return { status: null, statusTurns: 0 };
  const remaining = statusTurns - 1;
  return remaining <= 0 ? { status: null, statusTurns: 0 } : { status, statusTurns: remaining };
}

// ─── HELPERS ─────────────────────────────────────────────────────────────────

export function getMonsterLevel(exp: number): number {
  return Math.min(Math.floor(exp / BATTLE_CONSTANTS.MONSTER_EXP_PER_LEVEL) + 1, BATTLE_CONSTANTS.MONSTER_LEVEL_CAP);
}

export function getAvailableSkillTiers(monsterLevel: number, monsterDef: MonsterDef): (1|2|3)[] {
  const tiers: (1|2|3)[] = [1];
  if (monsterLevel >= monsterDef.skillUnlocks.tier2) tiers.push(2);
  if (monsterLevel >= monsterDef.skillUnlocks.tier3) tiers.push(3);
  return tiers;
}

// Resolves a monster instance\'s actual 3 skill slots, layering its
// `equipped_skills` override (from the Vault learn/unlearn scrolls) on top of
// its species' default kit. Per slot: `null`/`undefined` = species default
// still active (free, never customized), `'EMPTY'` = unlearned and awaiting a
// scroll (no skill usable in that slot), anything else = the taught skill id.
// This is the single source of truth battle/UI code should read from instead
// of `monsterDef.skills` directly, since the latter ignores any customization.
export function getEquippedSkills(equippedSkills: (string | null)[] | null | undefined, monsterDef: MonsterDef): (Skill | null)[] {
  return [0, 1, 2].map(i => {
    const slot = equippedSkills?.[i];
    if (slot == null) return SKILLS[monsterDef.skills[i]] ?? null;
    if (slot === 'EMPTY') return null;
    return SKILLS[slot] ?? null;
  });
}

// ─── SKILL EFFECTS (alt/universal skills taught via Vault scrolls) ──────────
// A multi-turn buff/debuff a monster is currently carrying, stacked from
// `SkillEffect`s of kind self_atk_up/self_def_up/self_speed_up/enemy_atk_down/
// enemy_def_down/accuracy_soften. Only one modifier per `kind` is ever active
// at a time (a fresh one replaces the old, it doesn\'t stack additively) —
// mirrors how the existing potion-driven atk_boost/def_boost statuses work.
export interface ActiveModifier {
  kind: 'atk' | 'def' | 'speed' | 'accuracy';
  magnitude: number; // decimal fraction; negative = a downside
  turnsRemaining: number | 'battle';
}

// 1 + net magnitude for atk/def/speed (multiply straight into the stat), or
// the raw magnitude for 'accuracy' (added onto the 0.5 partial-credit floor).
export function getModifierMultiplier(modifiers: ActiveModifier[] | undefined, kind: ActiveModifier['kind']): number {
  const total = (modifiers ?? []).filter(m => m.kind === kind).reduce((sum, m) => sum + m.magnitude, 0);
  return kind === 'accuracy' ? total : 1 + total;
}

// Called once per turn end for each monster still carrying modifiers —
// decrements turn-limited ones and drops any that just expired. 'battle'
// duration modifiers (Unbreakable Will, Wild Abandon) never tick down.
export function tickModifiers(modifiers: ActiveModifier[] | undefined): ActiveModifier[] {
  return (modifiers ?? [])
    .map(m => (m.turnsRemaining === 'battle' ? m : { ...m, turnsRemaining: m.turnsRemaining - 1 }))
    .filter(m => m.turnsRemaining === 'battle' || m.turnsRemaining > 0);
}

export interface SkillEffectResult {
  casterModifiers: ActiveModifier[];
  targetModifiers: ActiveModifier[];
  casterHpDelta: number; // lifesteal/flat_heal — added to caster\'s currentHp
  cleanseCaster: boolean;
  logMessages: string[];
}

// Applies one skill\'s `effects` (Phase B — alt/universal skills only; base
// species skills have no `effects` and this is a no-op for them) to the
// caster\'s and target\'s modifier stacks. Shared by both battle screens so the
// two turn engines can\'t drift on what a given effect actually does.
export function applySkillEffects(
  skill: Skill,
  damageDealt: number,
  casterMaxHp: number,
  casterModifiers: ActiveModifier[] | undefined,
  targetModifiers: ActiveModifier[] | undefined,
): SkillEffectResult {
  let nextCaster = [...(casterModifiers ?? [])];
  let nextTarget = [...(targetModifiers ?? [])];
  let hpDelta = 0;
  let cleanse = false;
  const logs: string[] = [];

  const setCaster = (kind: ActiveModifier['kind'], magnitude: number, duration: SkillEffect['duration']) => {
    nextCaster = nextCaster.filter(m => m.kind !== kind);
    nextCaster.push({ kind, magnitude, turnsRemaining: duration === 'instant' || duration == null ? 'battle' : duration });
  };
  const setTarget = (kind: ActiveModifier['kind'], magnitude: number, duration: SkillEffect['duration']) => {
    nextTarget = nextTarget.filter(m => m.kind !== kind);
    nextTarget.push({ kind, magnitude, turnsRemaining: duration === 'instant' || duration == null ? 'battle' : duration });
  };

  for (const effect of skill.effects ?? []) {
    switch (effect.kind) {
      case 'self_atk_up':
        setCaster('atk', effect.magnitude ?? 0, effect.duration);
        logs.push(`${effect.magnitude! >= 0 ? '⬆️' : '⬇️'} Attack ${effect.magnitude! >= 0 ? 'rose' : 'fell'}!`);
        break;
      case 'self_def_up':
        setCaster('def', effect.magnitude ?? 0, effect.duration);
        logs.push(`${effect.magnitude! >= 0 ? '⬆️' : '⬇️'} Defense ${effect.magnitude! >= 0 ? 'rose' : 'fell'}!`);
        break;
      case 'self_speed_up':
        setCaster('speed', effect.magnitude ?? 0, effect.duration);
        logs.push(`⬆️ Speed rose!`);
        break;
      case 'enemy_atk_down':
        setTarget('atk', -(effect.magnitude ?? 0), effect.duration);
        logs.push(`⬇️ The enemy\'s Attack fell!`);
        break;
      case 'enemy_def_down':
        setTarget('def', -(effect.magnitude ?? 0), effect.duration);
        logs.push(`⬇️ The enemy\'s Defense fell!`);
        break;
      case 'accuracy_soften':
        setCaster('accuracy', effect.magnitude ?? 0, effect.duration);
        logs.push(`🎯 Accuracy sharpened!`);
        break;
      case 'lifesteal':
        hpDelta += Math.round(damageDealt * (effect.magnitude ?? 0));
        logs.push(`🩸 Drained some HP!`);
        break;
      case 'flat_heal':
        hpDelta += Math.round(casterMaxHp * (effect.magnitude ?? 0));
        logs.push(`💚 Restored some HP!`);
        break;
      case 'cleanse':
        cleanse = true;
        logs.push(`🧼 Status conditions cleansed!`);
        break;
    }
  }

  return { casterModifiers: nextCaster, targetModifiers: nextTarget, casterHpDelta: hpDelta, cleanseCaster: cleanse, logMessages: logs };
}

// Which evolution tier a guild companion monster\'s *display* is at, based on
// the owning player\'s guild level (not monster level/exp). Regular monsters
// (no guildEvolution) are always tier 1.
export function getGuildMonsterTier(monsterDef: MonsterDef, guildLevel: number): 1 | 2 | 3 {
  const evo = monsterDef.guildEvolution;
  if (!evo) return 1;
  if (guildLevel >= evo.tier3.level) return 3;
  if (guildLevel >= evo.tier2.level) return 2;
  return 1;
}

// Stat "power level" a guild companion\'s tier maps to. Tier1 is always
// 'normal'; tier2/tier3 are 'enhanced'/'super_enhanced' UNLESS that stage is
// flagged isLegendary, in which case 'legendary' — the top enhancement —
// overrides it regardless of whether legendary status lands on tier2 or tier3.
export type GuildEnhancementLevel = 'normal' | 'enhanced' | 'super_enhanced' | 'legendary';

// Multiplier applied to a guild companion\'s tier1 base stats to produce each
// enhancement level\'s stats. Always grown from the tier1 base, never stacked
// tier-on-tier, so legendary status gives the same top stats whether it hits
// at tier2 or tier3.
const GUILD_ENHANCEMENT_GROWTH: Record<GuildEnhancementLevel, number> = {
  normal: 1.0,
  enhanced: 1.20,
  super_enhanced: 1.45,
  legendary: 1.70,
};

export function getGuildEnhancementLevel(monsterDef: MonsterDef, tier: 1 | 2 | 3): GuildEnhancementLevel {
  if (tier === 1) return 'normal';
  const stage = tier === 2 ? monsterDef.guildEvolution?.tier2 : monsterDef.guildEvolution?.tier3;
  if (stage?.isLegendary) return 'legendary';
  return tier === 2 ? 'enhanced' : 'super_enhanced';
}

// A guild companion that reaches 'legendary' swaps its tier3 skill slot for
// its element\'s exclusive legendary move (see the LEGENDARY SKILLS block in
// SKILLS above) instead of the normal species tier3 skill.
const LEGENDARY_SKILL_BY_ELEMENT: Record<Element, string> = {
  fire: 'legendary_fire', water: 'legendary_water', leaf: 'legendary_leaf',
  storm: 'legendary_storm', shadow: 'legendary_shadow', light: 'legendary_light',
};

// Returns a MonsterDef with name/emoji/spriteId/isLegendary/description/base
// stats/tier3 skill swapped for a specific evolution tier of a guild
// companion — independent of any player\'s current guild level (unlike
// getGuildMonsterDisplay below), so the Compendium can render all 3 tiers as
// separate cards side by side. Skills stay the base species values, EXCEPT
// the tier3 slot when this tier resolves to 'legendary' (see
// LEGENDARY_SKILL_BY_ELEMENT) — skillUnlocks never change.
export function getGuildMonsterTierDef(monsterDef: MonsterDef, tier: 1 | 2 | 3): MonsterDef {
  const evo = monsterDef.guildEvolution;
  if (!evo || tier === 1) return monsterDef;
  const t = tier === 2 ? evo.tier2 : evo.tier3;
  const enhancementLevel = getGuildEnhancementLevel(monsterDef, tier);
  const growth = GUILD_ENHANCEMENT_GROWTH[enhancementLevel];
  const skills: [string, string, string] = enhancementLevel === 'legendary'
    ? [monsterDef.skills[0], monsterDef.skills[1], LEGENDARY_SKILL_BY_ELEMENT[monsterDef.element]]
    : monsterDef.skills;
  return {
    ...monsterDef,
    name: t.name,
    emoji: t.emoji,
    spriteId: t.spriteId ?? monsterDef.spriteId,
    size: t.size,
    floats: t.floats,
    isLegendary: t.isLegendary ?? monsterDef.isLegendary,
    description: t.description ?? monsterDef.description,
    baseHp: Math.round(monsterDef.baseHp * growth),
    baseAttack: Math.round(monsterDef.baseAttack * growth),
    baseDefense: Math.round(monsterDef.baseDefense * growth),
    baseSpeed: Math.round(monsterDef.baseSpeed * growth),
    skills,
  };
}

// Resolves the full display+stat def for a monster, given the owning
// player\'s level in that monster\'s linked guild (0 if unknown/n/a). Skills
// and EXP are unaffected by this — see getGuildMonsterTier.
export function getGuildMonsterDisplay(monsterDef: MonsterDef, guildLevel: number): MonsterDef & { tier: 1 | 2 | 3; enhancementLevel: GuildEnhancementLevel } {
  const tier = getGuildMonsterTier(monsterDef, guildLevel);
  const d = getGuildMonsterTierDef(monsterDef, tier);
  return { ...d, tier, enhancementLevel: getGuildEnhancementLevel(monsterDef, tier) };
}

// Scales a monster\'s level-1 base stats up with its current level. Applied
// wherever a monster enters battle (both solo and live PVP) and wherever its
// effective stats are displayed, so a leveled-up monster is actually stronger
// rather than just having more skills available. `quality` (see
// lib/curioQuality.ts — defaults to 'normal' for callers that don\'t track it,
// e.g. a freshly-claimed starter) multiplies HP/Attack only, never
// Defense/Speed, so Tutoring is a pure offense/survivability chase stat.
export function getScaledStats(monsterDef: MonsterDef, level: number, quality: QualityTier = 'normal'): { hp: number; attack: number; defense: number; speed: number } {
  const growth = 1 + (level - 1) * BATTLE_CONSTANTS.STAT_GROWTH_PER_LEVEL;
  const qualityMult = QUALITY_STAT_MULTIPLIER[quality];
  return {
    hp: Math.round(monsterDef.baseHp * growth * qualityMult),
    attack: Math.round(monsterDef.baseAttack * growth * qualityMult),
    defense: Math.round(monsterDef.baseDefense * growth),
    speed: Math.round(monsterDef.baseSpeed * growth),
  };
}

export function calculateDamage(
  skill: Skill,
  baseAttack: number,
  correctAnswers: number,
  totalQuestions: number,
  attackerElement: Element,
  defenderElement: Element,
  isBlessed: boolean,
  defenderDefense: number = 0,
  // Net magnitude from any active 'accuracy' modifiers (Steady Aim and
  // friends) — added onto the 0.5 partial-credit floor, e.g. 0.15 -> 0.65.
  accuracyBonus: number = 0,
): number {
  const ratio = correctAnswers / totalQuestions;
  if (ratio === 0) return 0;

  let damage = baseAttack * skill.baseDamageMultiplier;
  if (ratio < 1) damage *= Math.min(1, 0.5 + accuracyBonus); // partial correct = reduced damage
  damage *= getElementMultiplier(attackerElement, defenderElement);
  if (isBlessed) damage *= 2;
  // Diminishing-returns mitigation (100/(100+DEF)) rather than a flat
  // subtraction, so Defense stays useful at every level without ever being
  // able to reduce damage to exactly 0 regardless of how high it\'s scaled.
  damage *= 100 / (100 + defenderDefense);

  return Math.round(damage);
}

/** The team's slots, in order (user_monsters.slot; the DB allows the same five). */
export const TEAM_SLOTS = [1, 2, 3, 4, 5] as const;

export function getUnlockedMonsterSlots(playerLevel: number): number {
  if (playerLevel >= 25) return 5;
  if (playerLevel >= 20) return 4;
  if (playerLevel >= 15) return 3;
  if (playerLevel >= 10) return 2;
  if (playerLevel >= 5)  return 1;
  return 0;
}
