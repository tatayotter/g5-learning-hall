'use client';
// components/monster/map/MapCanvas.tsx
// Replaces the old CSS-grid `frameContent` in TrainingMap.tsx with a real
// Phaser canvas (lib/phaserMap/TrainingMapScene.ts) for the "world" layer —
// background image, player/other-player sprites, footstep dust, wall-bump
// shake. Name tags, GM badges, wave speech bubbles, and the town
// marker stay as a thin DOM overlay on top (same tile-percentage positioning
// the old CSS grid used) since canvas text/rounded-rect primitives would
// only regress that polish's fidelity for no gameplay benefit — see the
// scene file's header comment for the full rationale.
import { useEffect, useRef, useContext, useState, useCallback } from 'react';
import { useClientValue } from '@/hooks/useClientValue';
import { coverArea } from '@/hooks/useStageScale';
import { MapScaleContext, MapHudContext } from '@/components/MapStage';
import { USERS, gradeToNumber } from '@/lib/userSession';
import { lookSprite, encodeLook, starterLook } from '@/lib/lpc/look';
import { botLookFor, lookFromPicture } from '@/lib/lpc/sets';
import { GMBadge, MonsterImage } from '@/components/battle/shared';
import { ELEMENT_ICON_SRC, type Element as CurioElement, type MonsterDef } from '@/lib/monsterConfig';
import { REGIONS } from '@/lib/regions';
import { getQualityGroundGlowColor, type QualityTier } from '@/lib/curioQuality';
import type { MapCanvasSyncState, MapCanvasPlayer, MapBackground, Transform, MapCombatState } from '@/lib/phaserMap/TrainingMapScene';
import type { PlantSprite } from '@/lib/phaserMap/gardenPlants';
import type { TreeSprite } from '@/lib/phaserMap/wildTrees';
import type { PropSprite } from '@/lib/phaserMap/hideoutProps';
import type { GrowBar } from '@/lib/phaserMap/growBars';
import type { CookFx } from '@/lib/phaserMap/cookFire';
import type { IslandCurioState } from '@/lib/phaserMap/islandCurios';
import type { NpcMark } from '@/lib/phaserMap/guildNpcs';
import type { SwingKind } from '@/lib/gardenConfig';
import type { ToolId } from '@/lib/gearConfig';
import type { CanPour, ToolStrike } from '@/lib/phaserMap/TrainingMapScene';
import type { Ambience } from '@/lib/ambience';
import type { CritterGroup, GroundFxKinds } from '@/lib/wildlife';
import type { TownNpc } from '@/lib/townNpcs';
import type { NpcSay } from '@/lib/npcTalk';
import { mapSoundsOn, setMapSoundsOn, startRegionSounds, stopRegionSounds, REGION_SOUNDS } from '@/lib/regionSounds';
import type { Habitat } from '@/lib/phaserMap/critters';
import { CANVAS_WIDTH, CANVAS_HEIGHT, TILE_ART_ZOOM, TILE_ART_ZOOM_MIN, TILE_ART_ZOOM_MAX, TILE_ART_ZOOM_STEP, OTHER_PLAYER_MOVE_TWEEN_MS, easeInOutSine } from '@/lib/phaserMap/constants';
import { playPageFlip } from '@/lib/sounds';
import type { OnlinePlayer } from '@/hooks/useMapPresence';
import type { ContinuousMovementHandle } from '@/hooks/useContinuousMovement';
import type { TrashItem } from '@/hooks/useTrashItems';
import { decodeTeam } from '@/lib/companions';

// Everyone walks the map as an LPC hero (Rowil 2026-12-12: no more pictures): their Stylist look;
// else the look their old bought picture became (lib/lpc/sets.ts); else the School base outfit.
// Bots get a made-up outfit for their gender, the same every time.
function spriteSrcFor(userId: string, isBot = false, gender: 'boy' | 'girl' = 'boy'): string {
  if (isBot) return lookSprite(botLookFor(userId, gender));
  const profile = USERS[userId];
  if (profile?.look) return lookSprite(profile.look);
  const look = lookFromPicture(profile?.avatar) ?? starterLook(profile?.gender ?? 'boy');
  return lookSprite(encodeLook(look));
}

// Converts the Phaser scene's own camera transform (canvas-pixel tile size +
// follow offset — see TrainingMapScene.computeTransform, the ONE place that
// math lives) into overlay percentages, so the DOM overlay (name tags,
// bubbles, portal/town markers) lines up with what the canvas actually drew.
// Valid because the .mstage-frame container is always a fixed 896:504 (16:9)
// box, so "% of container" and "% of canvas pixels" are the same number.
function pctFromTransform(t: Transform) {
  const tileWPct = (t.tileW / CANVAS_WIDTH) * 100;
  const tileHPct = (t.tileH / CANVAS_HEIGHT) * 100;
  return {
    tileWPct,
    tileHPct,
    leftPct: (x: number) => ((t.offsetX + x * t.tileW) / CANVAS_WIDTH) * 100,
    topPct: (y: number) => ((t.offsetY + y * t.tileH) / CANVAS_HEIGHT) * 100,
  };
}

// Bootstrap-only fallback for the brief window before the Phaser game exists
// (its creation is a dynamic import, so it lags the first React render by a
// frame or two) — deliberately NOT the full clamped-camera formula, just an
// unclamped "center on the player" approximation for tilemaps (exact for
// painted-image backgrounds, which have no camera pan at all). Real markers
// only ever show this for a single frame before getTransform() below takes
// over, so it doesn't need to match the scene's clamp-at-map-edges behavior.
function readSavedZoom(): number | null {
  try {
    const saved = Number(localStorage.getItem('mapZoom'));
    return saved >= TILE_ART_ZOOM_MIN && saved <= TILE_ART_ZOOM_MAX ? saved : null;
  } catch {
    return null; // storage unavailable — keep default
  }
}

function naiveInitialTransform(mapWidth: number, mapHeight: number, background: MapBackground, selfX: number, selfY: number, zoom: number): Transform {
  if (background.type === 'image') {
    return { tileW: CANVAS_WIDTH / mapWidth, tileH: CANVAS_HEIGHT / mapHeight, offsetX: 0, offsetY: 0 };
  }
  const tileW = background.tileSize * zoom;
  const tileH = background.tileSize * zoom;
  return {
    tileW, tileH,
    offsetX: CANVAS_WIDTH / 2 - (selfX + 0.5) * tileW,
    offsetY: CANVAS_HEIGHT / 2 - (selfY + 0.5) * tileH,
  };
}

interface MapCanvasProps {
  mapWidth: number;
  mapHeight: number;
  background: MapBackground;
  bumping: boolean;
  stepping: boolean;
  posX: number;
  posY: number;
  // Drives the local player's continuous, per-frame position — see the rAF
  // effect below. posX/posY above stay as the "settled" (once-per-tile)
  // integer feed used everywhere else (background/others/dust/bump sync).
  movement: ContinuousMovementHandle;
  userId: string;
  waves: Record<string, number>;
  dustPuffs: { id: number; x: number; y: number }[];
  onlinePlayers: Record<string, OnlinePlayer>;
  inBattle: (userId: string) => boolean;
  resultWon: (userId: string) => boolean | undefined;
  townMarkerTile: { x: number; y: number } | null;
  // labelOnly: an exit on the map's edge, drawn by the scene (glow and arrow): just its name here.
  portalMarkers?: { x: number; y: number; regionId: string; locked: boolean; labelOnly?: boolean }[];
  // Scrolls (training questions) and the curio (wild-encounter entry point)
  // are stationary, walked-into map entities. Scrolls are drawn by the scene
  // with their magic glow (lib/phaserMap/scrollGlow.ts); the curio is a
  // static DOM overlay like the portal markers. See
  // components/monster/TrainingMap.tsx for the spawn/lifecycle logic.
  scrollMarkers?: { id: number; x: number; y: number }[];
  /** How each answered scroll ended, for its ending on the map (lib/phaserMap/scrollGlow.ts). */
  scrollFates?: Record<number, 'right' | 'wrong'>;
  /** The kid's team curios, as wisps of their element floating around them. */
  companions?: { element: CurioElement; active: boolean; legendary?: boolean }[];
  /** Map combat: Blots and the leader wisp fighting them (lib/phaserMap/blots.ts), or null. */
  combat?: MapCombatState | null;
  curioMarker?: { x: number; y: number; monsterDef: MonsterDef; quality: QualityTier } | null;
  /** Trainer NPC currently on the map — renders as a DOM overlay; cleared on encounter. */
  trainerMarker?: { id: string; x: number; y: number; emoji: string; name: string; spriteOverride?: string } | null;
  /** Trash items currently on the map (uncollected). */
  trashItems?: TrashItem[];
  /** IDs of trash items currently mid-pickup animation. */
  collectingTrashIds?: Set<string>;
  /** Recycler NPC tile for the active region. */
  recyclerTile?: { x: number; y: number } | null;
  /** Wild veggie plants (garden), drawn in the Phaser scene. */
  gardenPlants?: PlantSprite[];
  /** Wild trees (garden), and the latest swing at one. */
  wildTrees?: TreeSprite[];
  /** The Hideout's plots and the Hideout signpost in town. */
  props?: PropSprite[];
  growBars?: GrowBar[];
  cookFx?: CookFx[];
  islandCurios?: IslandCurioState | null;
  /** The kid's curio at their Hideout within reach (walk up, then E or tap), or null. */
  onCurioNear?: (id: string | null) => void;
  treeSwing?: { id: string; n: number; kind: SwingKind } | null;
  /** NPCs running off the map (a Forgetful after a talk). */
  npcFled?: string[];
  chopTree?: string | null;
  /** The tier of each tool the kid owns (the one they swing), and the latest pickaxe/shovel swing at a find. */
  tools?: Partial<Record<ToolId, number>>;
  toolStrike?: ToolStrike | null;
  canPour?: CanPour | null;
  /** The plant or tree the player can use now (gold outline), and taps on the map. */
  highlight?: { kind: 'plant' | 'tree' | 'npc' | 'scroll' | 'prop'; id: string } | null;
  /** The mark over each town NPC: Baylan's "!", a guild's "?" or a grey "?". */
  npcMarks?: Record<string, NpcMark>;
  /** The guild NPC within reach of the player, or null; called when it changes. */
  onNpcNear?: (id: string | null) => void;
  /** Tapping a guild NPC's name. */
  // `at`: where the NPC stands now (tile, feet), so a tap can walk up to it.
  onNpcClick?: (id: string, at?: { x: number; y: number }) => void;
  /** What each talking NPC says right now (by NPC id, or 'recycler'): a bubble over them. */
  npcSay?: Record<string, NpcSay>;
  /** The kid walked up close to a town NPC (once each time they come near). */
  onNpcApproach?: (id: string) => void;
  /** The Knight Commander's squad halted at a stop; where he stands. */
  onSquadHalt?: (at: { x: number; y: number }, npcs: { id: string; x: number; y: number }[]) => void;
  /** A page is open over the map: stop drawing frames until it closes. */
  paused?: boolean;
  onMapTap?: (x: number, y: number) => void;
  /** The map's sky: cloud shadows, drifting leaves, sunset (lib/ambience.ts). */
  ambience?: { key: string; sky: Ambience } | null;
  /** The map's little animals (lib/wildlife.ts). */
  wildlife?: { key: string; groups: CritterGroup[]; habitat: Habitat; fx?: GroundFxKinds; sand: boolean[][]; npcs?: TownNpc[]; puddle?: boolean[][] } | null;
  /** The region whose background sounds play (lib/regionSounds.ts), with an on/off button. */
  soundRegion?: string | null;
  onPlayerClick: (userId: string) => void;
  /** Tapping an edge exit's name (portalMarkers' labelOnly). */
  onExitLabelClick?: (regionId: string) => void;
}

// Tiles: a kid this close to a town NPC may get a hello bubble.
const NPC_APPROACH = 3;

export default function MapCanvas({
  mapWidth, mapHeight, background, bumping, stepping, posX, posY, movement, userId, waves,
  dustPuffs, onlinePlayers, inBattle, resultWon, townMarkerTile, portalMarkers, scrollMarkers, scrollFates, companions, combat,
  curioMarker, trainerMarker, trashItems, collectingTrashIds, recyclerTile, gardenPlants, wildTrees, props, growBars, cookFx, islandCurios, onCurioNear, treeSwing, npcFled, chopTree, tools, toolStrike, canPour, highlight, onMapTap, ambience, wildlife, soundRegion, onPlayerClick, onExitLabelClick,
  npcMarks, onNpcNear, onNpcClick, npcSay, onNpcApproach, onSquadHalt, paused,
}: MapCanvasProps) {
  // When MapStage renders in fullscreen cover mode (CSS scale > 1) only a
  // central strip of the canvas is visible. Consume the scale so we can
  // tighten the overlay scroll clamps to match the actual visible window.
  const mapScale = useContext(MapScaleContext);
  // Visible strip of the canvas in CSS pixels = viewport width ÷ CSS scale.
  // (CANVAS_WIDTH is the canvas's own pre-transform CSS pixel width; the
  // transform scales it up so only viewport_width / scale pixels are visible.)
  const visibleCanvasW = (mapScale > 1 && typeof window !== 'undefined')
    ? Math.round(coverArea().width / mapScale)
    : CANVAS_WIDTH;

  const containerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // The rows of the canvas actually on screen, in canvas pixels: in cover
  // mode a wide screen crops the top and bottom, and the fixed HUD covers
  // the top of what's left. The camera keeps the map's edges inside this band
  // so the top rows never hide under the HUD.
  const hudBottom = useContext(MapHudContext);
  const [visibleCanvasY, setVisibleCanvasY] = useState<{ top: number; bottom: number }>({ top: 0, bottom: CANVAS_HEIGHT });
  useEffect(() => {
    const measure = () => {
      const el = rootRef.current;
      if (!el || mapScale <= 0) return;
      const r = el.getBoundingClientRect();
      const stage = el.closest('.map-stage-full')?.getBoundingClientRect();
      const screenTop = Math.max(hudBottom, stage?.top ?? 0);
      const screenBottom = stage?.bottom ?? window.innerHeight;
      const top = Math.round(Math.min(CANVAS_HEIGHT, Math.max(0, (screenTop - r.top) / mapScale)));
      const bottom = Math.round(Math.max(top, Math.min(CANVAS_HEIGHT, (screenBottom - r.top) / mapScale)));
      setVisibleCanvasY(prev => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [mapScale, hudBottom]);

  // Player-adjustable camera zoom (tile-art maps only), remembered per device.
  // The saved zoom is read straight from storage; the player's own choice
  // this session (chosenZoom) wins over it once they zoom.
  const savedZoom = useClientValue(readSavedZoom, null);
  const [chosenZoom, setChosenZoom] = useState<number | null>(null);

  // The map's background sounds, while a tile-art map is showing and the kid hasn't turned them off.
  const [soundsOn, setSoundsOn] = useState(() => typeof window === 'undefined' || mapSoundsOn());
  const hasSounds = background.type === 'tilemap' && !!soundRegion && !!REGION_SOUNDS[soundRegion];
  useEffect(() => {
    if (!hasSounds || !soundsOn) return;
    startRegionSounds(soundRegion!);
    return () => stopRegionSounds();
  }, [hasSounds, soundsOn, soundRegion]);
  const zoom = chosenZoom ?? savedZoom ?? TILE_ART_ZOOM;
  const changeZoom = useCallback((delta: number) => {
    setChosenZoom(z => {
      const base = z ?? savedZoom ?? TILE_ART_ZOOM;
      const next = Math.min(TILE_ART_ZOOM_MAX, Math.max(TILE_ART_ZOOM_MIN, Math.round((base + delta) / TILE_ART_ZOOM_STEP) * TILE_ART_ZOOM_STEP));
      try { localStorage.setItem('mapZoom', String(next)); } catch { /* ignore */ }
      return next;
    });
  }, [savedZoom]);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let lastWheel = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = performance.now();
      if (now - lastWheel < 120) return; // one step per wheel "notch"
      lastWheel = now;
      changeZoom(e.deltaY < 0 ? TILE_ART_ZOOM_STEP : -TILE_ART_ZOOM_STEP);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [changeZoom]);
  const gameRef = useRef<import('phaser').Game | null>(null);
  const pausedRef = useRef(!!paused);
  const sceneRef = useRef<import('@/lib/phaserMap/TrainingMapScene').default | null>(null);
  // Direct DOM target for the self name-tag/status-icon wrapper — positioned
  // imperatively every animation frame (see the rAF effect below), bypassing
  // React re-render entirely so 60fps movement doesn't churn this component.
  const selfWrapRef = useRef<HTMLDivElement>(null);
  // Other-player overlays (name tags / status icons) suffer the same camera-
  // drift problem as static markers if only repositioned on React re-renders
  // (once per tile crossed). Keep their DOM nodes and current world-tile
  // positions in refs so the rAF loop can reposition them every frame, just
  // like selfWrapRef and markerElsRef below.
  const otherPlayerElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  // Guild NPC name tags (town), placed every frame where the scene's NPC walks.
  const npcTagElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const npcNearRef = useRef<string | null>(null);
  const onCurioNearRef = useRef(onCurioNear);
  useEffect(() => { onCurioNearRef.current = onCurioNear; }, [onCurioNear]);
  const curioNearRef = useRef<string | null>(null);
  const onNpcNearRef = useRef(onNpcNear);
  useEffect(() => { onNpcNearRef.current = onNpcNear; }, [onNpcNear]);
  // Talk bubbles (lib/npcTalk.ts), placed every frame over their speaker like the name tags.
  const npcBubbleElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const approachedRef = useRef<Set<string>>(new Set());
  const squadHaltedRef = useRef(false);
  const recyclerRef = useRef(recyclerTile);
  useEffect(() => { recyclerRef.current = recyclerTile; }, [recyclerTile]);
  const talkCbRef = useRef({ onNpcApproach, onSquadHalt });
  useEffect(() => { talkCbRef.current = { onNpcApproach, onSquadHalt }; }, [onNpcApproach, onSquadHalt]);
  // A first hello of the day comes with a little hop.
  const noddedRef = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    for (const [id, say] of Object.entries(npcSay ?? {})) {
      if (!say.wave || noddedRef.current.get(id) === say.key) continue;
      noddedRef.current.set(id, say.key);
      sceneRef.current?.nodNpc(id);
    }
  }, [npcSay]);
  // Mutated every render so the rAF loop always reads the latest interpolated
  // position without needing to re-subscribe to `onlinePlayers` as a dep.
  // Interpolated (not just the raw latest tile) so this overlay tracks the
  // Phaser sprite's own OTHER_PLAYER_MOVE_TWEEN_MS tween in lockstep —
  // otherwise the name tag/badge above a wandering player would jump
  // straight to their new tile the instant `onlinePlayers` updates, while
  // the sprite underneath is still gliding there, which reads as the whole
  // player blinking rather than walking.
  const otherPlayerAnimRef = useRef<Map<string, { fromX: number; fromY: number; toX: number; toY: number; start: number }>>(new Map());
  // Reconcile anim targets whenever `onlinePlayers` changes — in an effect
  // (not inline during render) so the impure performance.now() read and the
  // ref mutations stay off the render path. Any player whose tile hasn't
  // changed since last time is a no-op; a mover starts a fresh leg FROM
  // wherever they're currently interpolated to be (not their last settled
  // tile), so a new wander step that arrives mid-glide doesn't jump
  // backward before continuing on.
  useEffect(() => {
    const now = performance.now();
    const seenIds = new Set<string>();
    Object.values(onlinePlayers).forEach(p => {
      seenIds.add(p.userId);
      const prev = otherPlayerAnimRef.current.get(p.userId);
      if (!prev) {
        otherPlayerAnimRef.current.set(p.userId, { fromX: p.x, fromY: p.y, toX: p.x, toY: p.y, start: now });
        return;
      }
      if (prev.toX === p.x && prev.toY === p.y) return;
      const t = Math.min(1, (now - prev.start) / OTHER_PLAYER_MOVE_TWEEN_MS);
      const eased = easeInOutSine(t);
      const curX = prev.fromX + (prev.toX - prev.fromX) * eased;
      const curY = prev.fromY + (prev.toY - prev.fromY) * eased;
      otherPlayerAnimRef.current.set(p.userId, { fromX: curX, fromY: curY, toX: p.x, toY: p.y, start: now });
    });
    otherPlayerAnimRef.current.forEach((_, id) => {
      if (!seenIds.has(id)) otherPlayerAnimRef.current.delete(id);
    });
  }, [onlinePlayers]);
  // Every OTHER stationary-tile marker (town, portals, scrolls, curio) also
  // needs its left/top repositioned every frame the camera pans — earlier
  // these only used the once-per-tile posX/posY-derived leftPct/topPct
  // computed at render time, which was fine when the only markers were a
  // rare town icon and static portals (barely noticeable lag), but became
  // an obvious stutter once several bobbing scroll markers made the
  // once-per-tile snap vs. the continuously-panning background/self
  // visually obvious. Same imperative-ref pattern as selfWrapRef, keyed so
  // each marker's own tile position is known at reposition time.
  const markerElsRef = useRef<Map<string, { el: HTMLDivElement; x: number; y: number }>>(new Map());
  const registerMarker = (key: string, x: number, y: number, el: HTMLDivElement | null) => {
    if (el) markerElsRef.current.set(key, { el, x, y });
    else markerElsRef.current.delete(key);
  };
  // Mirrors whatever the sync effect below last computed, kept current on
  // every render regardless of whether the Phaser Game exists yet. Needed
  // because game creation is async (dynamic import) — if it finishes after
  // the sync effect's most recent run (the common case: nothing else
  // triggers a re-render in between), sceneRef.current would otherwise stay
  // pointed at a scene that's never actually been sent any real state.
  const latestStateRef = useRef<MapCanvasSyncState | null>(null);

  useEffect(() => {
    let destroyed = false;
    let sharpTimer: ReturnType<typeof setTimeout> | undefined;
    let stopPerfReport: (() => void) | undefined;
    (async () => {
      const [{ default: Phaser }, { default: TrainingMapScene, CANVAS_WIDTH, CANVAS_HEIGHT }, { startMapPerfReport }] = await Promise.all([
        import('phaser'),
        import('@/lib/phaserMap/TrainingMapScene'),
        import('@/lib/mapPerfReport'),
      ]);
      if (destroyed || !containerRef.current) return;

      const scene = new TrainingMapScene();
      sceneRef.current = scene;
      // The scene works in a fixed 896 x 504 picture that CSS stretches to the screen. Drawn at
      // that size a phone shows each of its pixels as a 3-5 px block, so the canvas is made as
      // many real screen pixels as it covers (capped at 2x for battery), and the scene's camera
      // zooms by the same amount: everything still thinks in 896 x 504, it's just sharper.
      const cssW = containerRef.current.getBoundingClientRect().width || CANVAS_WIDTH;
      let sharp = Math.round(Math.min(2, Math.max(1, (cssW * (window.devicePixelRatio || 1)) / CANVAS_WIDTH)) * 4) / 4;
      // Phones and tablets start on the plain picture: every one in the speed reports (perf_sample)
      // was too slow for the sharp one and dropped back after a rough few seconds anyway.
      if (window.matchMedia?.('(pointer: coarse)').matches) sharp = 1;
      // A device that struggles can be set back to the plain picture (localStorage g5_map_sharp = 1).
      let forced = false;
      try { const set = Number(localStorage.getItem('g5_map_sharp')); if (set >= 1 && set <= 2) { sharp = set; forced = true; } } catch { /* private mode */ }
      gameRef.current = new Phaser.Game({
        type: Phaser.AUTO,
        parent: containerRef.current,
        width: CANVAS_WIDTH * sharp,
        height: CANVAS_HEIGHT * sharp,
        transparent: true,
        pixelArt: true,
        // zoom: the canvas's CSS size stays 896 x 504 (what the rest of the map lines up with).
        scale: { mode: Phaser.Scale.NONE, zoom: 1 / sharp },
        scene: [scene],
      });
      // Scene queues this (via its own `ready` guard) until create() has
      // actually run — safe to call immediately.
      if (latestStateRef.current) scene.sync(latestStateRef.current);
      if (pausedRef.current) gameRef.current.loop.sleep();
      // Once a day: how smoothly the map runs on this phone, and what phone it is (perf_sample).
      stopPerfReport = startMapPerfReport(gameRef.current as unknown as Parameters<typeof startMapPerfReport>[0],
        { sharp, forced, isPaused: () => pausedRef.current, mapStartMs: performance.now() });
      // Too slow for the sharp picture (an older phone): back to the plain one, so walking and
      // the breeze stay smooth. Checked twice a few seconds in, after the map has loaded.
      if (sharp > 1 && !forced) {
        let slow = 0;
        const check = () => {
          const game = gameRef.current;
          if (destroyed || !game) return;
          if (pausedRef.current) { sharpTimer = setTimeout(check, 3000); return; }
          slow = game.loop.actualFps < 38 ? slow + 1 : 0;
          if (slow < 2) { sharpTimer = setTimeout(check, 2000); return; }
          console.info(`map: ${Math.round(game.loop.actualFps)} fps, back to the plain picture`);
          game.scale.resize(CANVAS_WIDTH, CANVAS_HEIGHT);
          game.scale.setZoom(1);
          scene.setCanvasScale(1);
        };
        sharpTimer = setTimeout(check, 4000);
      }
    })();

    return () => {
      destroyed = true;
      clearTimeout(sharpTimer);
      stopPerfReport?.();
      gameRef.current?.destroy(true);
      gameRef.current = null;
      sceneRef.current = null;
    };
    // Game is created once; all subsequent updates flow through sync() below.
  }, []);

  // A page open over the map hides it, so the game loop sleeps until it closes.
  useEffect(() => {
    pausedRef.current = !!paused;
    const loop = gameRef.current?.loop;
    if (!loop) return;
    if (paused) loop.sleep(); else loop.wake();
  }, [paused]);

  useEffect(() => {
    const others: MapCanvasPlayer[] = Object.values(onlinePlayers).map(p => ({
      id: p.userId, x: p.x, y: p.y, spriteSrc: spriteSrcFor(p.userId, !!p.userpic, p.gender), team: decodeTeam(p.team),
    }));
    const state: MapCanvasSyncState = {
      mapWidth,
      mapHeight,
      background,
      self: { id: userId, x: posX, y: posY, spriteSrc: spriteSrcFor(userId) },
      others,
      bumping,
      stepping,
      dustPuffs,
      onPlayerClick,
      visibleCanvasW,
      visibleCanvasTop: visibleCanvasY.top,
      visibleCanvasBottom: visibleCanvasY.bottom,
      zoom,
      trashItems: trashItems?.map(i => ({
        id: i.id,
        type: i.type,
        x: i.x,
        y: i.y,
      })),
      collectingTrashIds: collectingTrashIds ? [...collectingTrashIds] : [],
      recyclerTile: recyclerTile ?? null,
      gardenPlants,
      wildTrees,
      props,
      growBars,
      cookFx,
      islandCurios,
      treeSwing,
      npcFled,
      chopTree,
      tools,
      toolStrike,
      canPour,
      highlight,
      onMapTap,
      ambience,
      wildlife,
      npcMarks,
      scrolls: scrollMarkers,
      scrollFates,
      companions,
      combat,
    };
    latestStateRef.current = state;
    sceneRef.current?.sync(state);
  });

  // Cheap high-frequency path for the LOCAL player only — runs every
  // animation frame, fully decoupled from the full-state sync effect above
  // (which stays at "once per tile crossed"). Pushes position directly into
  // the Phaser scene and writes the self name-tag wrapper's DOM style
  // directly, bypassing React re-render entirely — the whole point of
  // keeping 60fps movement off this component's render path (see
  // useContinuousMovement.ts's header comment).
  useEffect(() => {
    let raf: number;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      // A page covers the map (its game loop sleeps too): nothing here can be seen.
      if (pausedRef.current) return;
      const { x, y } = movement.getFloatPos();
      const isMoving = movement.isMoving();
      const facingRight = movement.isFacingRight();
      sceneRef.current?.updateSelfPosition(x - 0.5, y - 0.5, isMoving, facingRight, movement.isRunning());
      sceneRef.current?.updateTrashPositions(x - 0.5, y - 0.5);
      if (selfWrapRef.current) {
        // pctFromTransform's leftPct/topPct expect a raw tile-index-style
        // coordinate (same convention as posX/posY elsewhere) — the
        // movement hook's float position is center-based, so subtract 0.5
        // to convert back before reusing the same pure function. The scene
        // has already recomputed its transform for this exact tile this
        // frame (updateSelfPosition call above), so getTransform() here is
        // never stale.
        const transform = sceneRef.current?.getTransform() ?? naiveInitialTransform(mapWidth, mapHeight, background, x - 0.5, y - 0.5, zoom);
        const { leftPct: lp, topPct: tp } = pctFromTransform(transform);
        selfWrapRef.current.style.left = `${lp(x - 0.5)}%`;
        selfWrapRef.current.style.top = `${tp(y - 0.5)}%`;
        // Every other stationary marker (town/portals/scrolls/curio) shares
        // the exact same camera-relative lp/tp this frame, just evaluated
        // at each marker's own fixed tile position instead of the player's.
        markerElsRef.current.forEach(({ el, x: mx, y: my }) => {
          el.style.left = `${lp(mx)}%`;
          el.style.top = `${tp(my)}%`;
        });
        // Other-player overlays use the same per-frame camera transform so
        // they track the world correctly even while the camera is panning,
        // and interpolate along the same tween the Phaser sprite is using
        // (see otherPlayerAnimRef above) rather than snapping to the target
        // tile immediately.
        const nowTick = performance.now();
        otherPlayerElsRef.current.forEach((el, uid) => {
          const anim = otherPlayerAnimRef.current.get(uid);
          if (!anim) return;
          const t = Math.min(1, (nowTick - anim.start) / OTHER_PLAYER_MOVE_TWEEN_MS);
          const eased = easeInOutSine(t);
          const px = anim.fromX + (anim.toX - anim.fromX) * eased;
          const py = anim.fromY + (anim.toY - anim.fromY) * eased;
          el.style.left = `${lp(px)}%`;
          el.style.top = `${tp(py)}%`;
        });
        {
          // The kid's own curios at their Hideout: the one in reach.
          let near: string | null = null, best = 1.5;
          for (const c of sceneRef.current?.getIslandCurioSpots() ?? []) {
            // Spots are tile middles (x + 0.5), like the kid's own float position.
            const d = Math.hypot(c.x - x, c.y - y);
            if (d < best) { best = d; near = c.id; }
          }
          if (near !== curioNearRef.current) { curioNearRef.current = near; onCurioNearRef.current?.(near); }
        }
        if (npcTagElsRef.current.size || npcBubbleElsRef.current.size) {
          const spots = new Map((sceneRef.current?.getNpcSpots() ?? []).map(n => [n.id, n]));
          // Coming close to a town NPC (they may say something), once per visit.
          spots.forEach(n => {
            if (!npcTagElsRef.current.has(n.id)) return;
            const d = Math.hypot(n.x - (x - 0.5), n.y - (y - 0.5));
            if (d < NPC_APPROACH && !approachedRef.current.has(n.id)) {
              approachedRef.current.add(n.id);
              talkCbRef.current.onNpcApproach?.(n.id);
            } else if (d > NPC_APPROACH + 1.5) approachedRef.current.delete(n.id);
          });
          const squad = sceneRef.current?.getSquad();
          if (squad && squad.halted !== squadHaltedRef.current) {
            squadHaltedRef.current = squad.halted;
            if (squad.halted) talkCbRef.current.onSquadHalt?.({ x: squad.x, y: squad.y }, [...spots.values()]);
          }
          npcBubbleElsRef.current.forEach((el, id) => {
            const n = id === 'recycler' ? (recyclerRef.current ? { x: recyclerRef.current.x, y: recyclerRef.current.y - 0.6 } : null) : spots.get(id);
            el.style.display = n ? '' : 'none';
            if (!n) return;
            el.style.left = `${lp(n.x)}%`;
            el.style.top = `${tp(n.y - 0.15)}%`;
          });
          // The one in reach (like a tree: walk up, then E or tap).
          let near: string | null = null, best = 1.5;
          spots.forEach(n => { const d = Math.hypot(n.x - (x - 0.5), n.y - (y - 0.5)); if (d < best) { best = d; near = n.id; } });
          if (near !== npcNearRef.current) { npcNearRef.current = near; onNpcNearRef.current?.(near); }
          npcTagElsRef.current.forEach((el, id) => {
            const n = spots.get(id);
            el.style.display = n ? '' : 'none';
            if (!n) return;
            el.style.left = `${lp(n.x)}%`;
            // A little higher than a player's: the guild masters stand a bit taller.
            el.style.top = `${tp(n.y - 0.15)}%`;
          });
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [movement, mapWidth, mapHeight, background, visibleCanvasW, zoom]);

  // Render-time-only fallback (the rAF loop above imperatively overwrites
  // every marker's actual position every frame once the scene exists) — used
  // for markers' initial style before the first rAF tick.
  const { tileWPct, tileHPct, leftPct, topPct } = pctFromTransform(
// eslint-disable-next-line react-hooks/refs -- deliberate render-time fallback for a new marker's first frame; the rAF loop above repositions every marker imperatively
    sceneRef.current?.getTransform() ?? naiveInitialTransform(mapWidth, mapHeight, background, posX, posY, zoom)
  );

  const nameTag = (targetId: string, displayName?: string, gradeKey?: string) => {
    const profile = USERS[targetId];
    // Use the passed displayName first (e.g. bot firstName), then the USERS
    // record, then the raw id as last resort.
    const label = displayName ?? profile?.name ?? targetId;
    // Bots and other players bring their grade with them (hooks/useMapPresence.ts).
    const grade = profile?.grade ?? gradeKey;
    return (
      // Crown over the name, grade under it; white with a black outline, no box.
      <div className="absolute bottom-full left-1/2 -translate-x-1/2 -mb-0.5 flex flex-col items-center leading-none map-name-tag whitespace-nowrap">
        {profile?.showCrown && <GMBadge />}
        <span className="text-[8px]">{label}</span>
        {grade && <span className="text-[7px] mt-px">Grade {gradeToNumber(grade)}</span>}
      </div>
    );
  };

  const statusIcon = (targetId: string) => {
    if (inBattle(targetId)) {
      return (
        <span
          className="absolute -top-1 left-1/2 -translate-x-1/2 text-sm z-10 animate-pulse drop-shadow"
          title={`${USERS[targetId]?.name ?? 'This player'} is in a battle`}
        >
          ⚔️
        </span>
      );
    }
    const won = resultWon(targetId);
    if (won !== undefined) {
      return (
        <span className="absolute -top-1 left-1/2 -translate-x-1/2 z-10 drop-shadow" title={won ? 'Won their battle!' : 'Lost their battle'}>
          <img src={won ? '/icons/stats/victory.svg' : '/icons/stats/defeat.svg'} alt={won ? 'Won' : 'Lost'} className="w-4 h-4 object-contain" />
        </span>
      );
    }
    return null;
  };

  const bubbles = (targetId: string) => (
    <>
      {waves[targetId] && <span className="absolute -top-5 text-xl animate-bounce">👋</span>}
    </>
  );

  return (
    <div ref={rootRef} className="relative w-full h-full">
      <div ref={containerRef} className="absolute inset-0" />

      {background.type === 'tilemap' && (
        <div
          className="absolute z-20 flex flex-col gap-1"
          // In cover-mode fullscreen the canvas is CSS-scaled and cropped on
          // both sides, so anchor to the VISIBLE strip and undo the scale so
          // the buttons stay a normal touch size below the HUD bar.
          style={{
            top: 64 / mapScale,
            right: (CANVAS_WIDTH - visibleCanvasW) / 2 + 8 / mapScale,
            transform: `scale(${1 / mapScale})`,
            transformOrigin: 'top right',
          }}
        >
          <button
            type="button"
            aria-label="Zoom in"
            disabled={zoom >= TILE_ART_ZOOM_MAX}
            onClick={() => { playPageFlip(); changeZoom(TILE_ART_ZOOM_STEP); }}
            className="w-9 h-9 rounded-lg bg-black/60 text-white text-xl leading-none border border-white/30 disabled:opacity-40 active:scale-95"
          >+</button>
          <button
            type="button"
            aria-label="Zoom out"
            disabled={zoom <= TILE_ART_ZOOM_MIN}
            onClick={() => { playPageFlip(); changeZoom(-TILE_ART_ZOOM_STEP); }}
            className="w-9 h-9 rounded-lg bg-black/60 text-white text-xl leading-none border border-white/30 disabled:opacity-40 active:scale-95"
          >−</button>
          {hasSounds && (
            <button
              type="button"
              aria-label={soundsOn ? 'Turn nature sounds off' : 'Turn nature sounds on'}
              aria-pressed={soundsOn}
              onClick={() => { playPageFlip(); setMapSoundsOn(!soundsOn); setSoundsOn(!soundsOn); }}
              className="w-9 h-9 rounded-lg bg-black/60 text-white text-base leading-none border border-white/30 active:scale-95"
            >{soundsOn ? '🔊' : '🔇'}</button>
          )}
        </div>
      )}

      {townMarkerTile && (
        <div
          ref={el => registerMarker('town', townMarkerTile.x, townMarkerTile.y, el)}
          className="absolute pointer-events-none flex items-center justify-center"
          style={{
            left: `${leftPct(townMarkerTile.x)}%`, top: `${topPct(townMarkerTile.y)}%`,
            width: `${tileWPct}%`, height: `${tileHPct}%`,
          }}
        >
          <img
            src="/items/health_potion_l_100.webp"
            alt="Town — heals your team"
            title="Town — heals your team"
            className="w-8 h-8 object-contain drop-shadow-[0_2px_3px_rgba(0,0,0,0.8)]"
          />
        </div>
      )}

      {portalMarkers?.map(portal => {
        const region = REGIONS[portal.regionId];
        if (!region) return null;
        return (
          <div
            key={`${portal.x},${portal.y}`}
            ref={el => registerMarker(`portal:${portal.x},${portal.y}`, portal.x, portal.y, el)}
            className={`absolute pointer-events-none ${portal.locked ? 'opacity-50 grayscale' : ''}`}
            style={{
              left: `${leftPct(portal.x)}%`, top: `${topPct(portal.y)}%`,
              width: `${tileWPct}%`, height: `${tileHPct}%`,
            }}
            title={portal.locked ? `${region.name} — locked until level ${region.unlockLevel}` : region.name}
          >
            {/* Name label above portal */}
            <div
              className={`absolute bottom-full left-1/2 -translate-x-1/2 mb-1 flex items-center gap-0.5 whitespace-nowrap z-10 ${portal.labelOnly ? 'pointer-events-auto cursor-pointer bg-[#1a120c]/60 rounded-full px-1.5 py-0.5' : ''}`}
              onClick={portal.labelOnly ? e => { e.stopPropagation(); onExitLabelClick?.(portal.regionId); } : undefined}
            >
              {region.element !== 'all' && (
                <img
                  src={ELEMENT_ICON_SRC[region.element]}
                  alt=""
                  className="w-3 h-3 object-contain drop-shadow-[0_1px_2px_rgba(0,0,0,1)] flex-shrink-0"
                />
              )}
              <span className="text-[8px] text-[#ffffff] drop-shadow-[0_1px_2px_rgba(0,0,0,1)] leading-none">
                {region.name}
              </span>
              {portal.locked && <span className="text-[10px] leading-none">🔒</span>}
            </div>
            {/* The sprite (public/tilesets/portals/portal-orange.png) is
                32x48 — taller than a tile — so it's bottom-anchored to sit on
                the tile like a standee instead of being squashed to fit. */}
            {!portal.labelOnly && <div className="map-portal-sprite absolute left-1/2 bottom-0 -translate-x-1/2" style={{ width: '100%', aspectRatio: '32 / 48' }} />}
          </div>
        );
      })}

      {curioMarker && (
        <div
          ref={el => registerMarker('curio', curioMarker.x, curioMarker.y, el)}
          className="absolute pointer-events-none flex items-end justify-center"
          style={{
            left: `${leftPct(curioMarker.x)}%`, top: `${topPct(curioMarker.y)}%`,
            width: `${tileWPct}%`, height: `${tileHPct}%`,
          }}
        >
          {/* Ground-shadow glow: an oval pooled under the curio's feet, as if
              lit from above, colored by its rolled QUALITY tier (not
              element) so rarer spawns visibly stand out from a distance. */}
          <span
            className="map-curio-ground-glow absolute rounded-full"
            style={{ ['--glow-color' as string]: getQualityGroundGlowColor(curioMarker.quality) }}
          />
          {/* Periodic hop — an occasional attention-grabbing jump, not a
              continuous bounce, so a spawned curio still reads as "idle"
              most of the time. */}
          <MonsterImage monster={curioMarker.monsterDef} className="relative w-8 h-8 map-curio-hop" />
        </div>
      )}

      {/* Trainer NPC marker — a stationary spawned trainer the player can
          encounter by walking into their 1-tile detection radius. Uses the
          same registerMarker pattern as scrolls/curio so the rAF loop
          repositions it every frame as the camera pans. */}
      {trainerMarker && (
        <div
          ref={el => registerMarker(`trainer:${trainerMarker.id}`, trainerMarker.x, trainerMarker.y, el)}
          className="absolute pointer-events-none"
          style={{
            left: `${leftPct(trainerMarker.x)}%`, top: `${topPct(trainerMarker.y)}%`,
            width: `${tileWPct}%`, height: `${tileHPct}%`,
          }}
        >
          {/* Ground shadow — ellipse radial gradient at the trainer's feet */}
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2 pointer-events-none"
            style={{
              width: '60%', height: '12%',
              background: 'radial-gradient(ellipse at center, rgba(0,0,0,0.30) 0%, transparent 70%)',
            }}
          />
          {/* Trainer sprite — bottom-anchored, overflows upward like a standee */}
          <img
            src={trainerMarker.spriteOverride ?? `/trainers/${trainerMarker.id}.png`}
            alt={trainerMarker.name}
            className="absolute bottom-0 left-1/2 -translate-x-1/2 h-24 w-auto object-contain object-bottom"
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
          {/* Attack icon bounces above the sprite to signal a challenge */}
          <img
            src="/icons/stats/atk.svg"
            alt="challenge"
            className="absolute -top-14 left-1/2 -translate-x-1/2 w-6 h-6 animate-bounce"
            style={{ animationDuration: '0.9s' }}
          />
          {/* Name tag below the tile */}
          <p className="absolute -bottom-4 left-1/2 -translate-x-1/2 text-[7px] bg-[#0a0807]/70
                        text-amber-300 px-1 rounded whitespace-nowrap">
            {trainerMarker.name}
          </p>
        </div>
      )}

      {/* Self — position is written directly to this ref every animation
          frame by the rAF effect above, not via React state/props, so no
          CSS transition here (it would fight/lag behind 60fps updates). */}
      <div
        ref={selfWrapRef}
        data-testid="map-self-marker"
        // FloatingJoystick.tsx steers the kid toward a held mouse cursor from here.
        data-map-self
        className="absolute pointer-events-none flex items-center justify-center"
        style={{ left: `${leftPct(posX)}%`, top: `${topPct(posY)}%`, width: `${tileWPct}%`, height: `${tileHPct}%` }}
      >
        <div className="w-full h-full flex items-center justify-center relative">
          {statusIcon(userId)}
          {bubbles(userId)}
          {nameTag(userId)}
        </div>
      </div>

      {/* Other online players — clickable to open stats popup.
          Position is written imperatively every rAF frame (otherPlayerElsRef)
          so it tracks the camera continuously, matching selfWrapRef and
          markerElsRef. No CSS transition — rAF runs at 60fps and a transition
          would fight the per-frame style writes. */}
      {Object.values(onlinePlayers).map(p => (
        <div
          key={p.userId}
          ref={(el) => {
            if (el) otherPlayerElsRef.current.set(p.userId, el);
            else otherPlayerElsRef.current.delete(p.userId);
          }}
          className="absolute cursor-pointer flex items-center justify-center"
          style={{ left: `${leftPct(p.x)}%`, top: `${topPct(p.y)}%`, width: `${tileWPct}%`, height: `${tileHPct}%` }}
          onClick={() => onPlayerClick(p.userId)}
          title={USERS[p.userId]?.name || p.name}
        >
          <div className="w-full h-full flex items-center justify-center relative">
            {statusIcon(p.userId)}
            {bubbles(p.userId)}
            {nameTag(p.userId, p.name, p.grade)}
          </div>
        </div>
      ))}

      {/* Guild NPCs (town): drawn in the scene, name tags here like the players'. */}
      {(wildlife?.npcs ?? []).filter(n => !n.noTag).map(n => (
        <div
          key={n.id}
          ref={(el) => {
            if (el) npcTagElsRef.current.set(n.id, el);
            else npcTagElsRef.current.delete(n.id);
          }}
          className="absolute pointer-events-none flex items-center justify-center"
          style={{ display: 'none', width: `${tileWPct}%`, height: `${tileHPct}%` }}
        >
          <div
            className="w-full h-full flex items-center justify-center relative pointer-events-auto cursor-pointer"
            data-testid={`npc-tag-${n.id}`}
            onClick={() => onNpcClick?.(n.id, sceneRef.current?.getNpcSpots().find(s => s.id === n.id))}
          >
            {nameTag(`npc:${n.id}`, n.name)}
          </div>
        </div>
      ))}

      {/* Talk bubbles (lib/npcTalk.ts) over town NPCs and the Recycler: parchment, ink text, a
          little tail. Placed every frame by the rAF loop above. */}
      {Object.entries(npcSay ?? {}).map(([id, say]) => (
        <div
          key={id}
          ref={(el) => {
            if (el) npcBubbleElsRef.current.set(id, el);
            else npcBubbleElsRef.current.delete(id);
          }}
          className="absolute pointer-events-none z-[5]"
          style={{ display: 'none', width: `${tileWPct}%`, height: `${tileHPct}%` }}
        >
          <div
            key={say.key}
            data-testid={`npc-say-${id}`}
            className="npc-bubble px-keep absolute left-1/2 bottom-full mb-[18px] w-max max-w-[120px] -translate-x-1/2 rounded-md border border-[#8b5e2a] bg-[#f0ddb8] px-1.5 py-1 text-center text-[7px] leading-[1.25] text-[#2a1505] shadow-md"
          >
            {say.text}
            <span className="absolute left-1/2 top-full -translate-x-1/2 border-x-[4px] border-t-[5px] border-x-transparent border-t-[#8b5e2a]" />
          </div>
        </div>
      ))}

      {/* Trash items are rendered inside the Phaser scene at depth 9 (below
          foliage at depth 12+) via applyTrashItems / updateTrashPositions —
          no DOM element needed here. */}

      {/* ── Recycler NPC ────────────────────────────────────────────────────── */}
      {/* The recycler sprite is rendered in the Phaser canvas at depth 8 so the
          player (depth 10) always appears in front. Only the name tag stays DOM. */}
      {recyclerTile && (
        <div
          ref={el => registerMarker('recycler', recyclerTile.x, recyclerTile.y, el)}
          className="absolute pointer-events-none"
          style={{
            left: `${leftPct(recyclerTile.x)}%`,
            top:  `${topPct(recyclerTile.y)}%`,
            width: `${tileWPct}%`,
            height: `${tileHPct}%`,
          }}
        >
          <p className="absolute -top-5 left-1/2 -translate-x-1/2 text-[7px] bg-[#0a0807]/70 text-green-300 px-1 rounded whitespace-nowrap">
            ♻️ Recycler
          </p>
        </div>
      )}
    </div>
  );
}
