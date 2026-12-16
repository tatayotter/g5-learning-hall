# Learning Hall PH — UI Style Guide

**Read this before styling any quest, quiz, battle, or event screen.** It exists because Claude
has repeatedly reached for an older dark "dungeon" palette that was deliberately replaced —
most recently on the Topic Mastery Gauntlet (2026-08-28), which copied `BossFightScreen`'s dark
theme instead of the parchment palette everything around it already uses. Don't let it happen a
third time: check this file first, not habit or an old component you happened to copy from.

## Pixel RPG skin (2026-12-16) — read this first

The whole player game now wears a pixel RPG UI kit ("Free Basic Pixel Art UI for RPG", Free Game
Assets / CraftPix, credited in Me -> Stylist -> Art credits). **Fonts did not change** (Bungee for
titles and buttons, Inter for body); only frames, fills, buttons and corners did.

- Pieces live in `public/ui/pixel/`, cut by `scripts/build-pixel-ui.py <kit PNG folder>` and saved
  at 6x. `app/pixel-ui.css` draws them with `border-image`; one kit pixel = `var(--px)` CSS px
  (2 on phones, 3 from 1024 px up). Size pixel details (outlines, rivets, press offsets) in `--px`.
- Building blocks for new screens: `.px-panel` (wood + parchment window), `.px-head` (green title
  bar), `.px-card` (framed parchment tile), `.px-card-dark` (wood tile), `.px-btn .px-btn-{green,
  gold,brown,red,blue,purple,gray}`, `.px-close` (the kit's X).
- `GamePopup` = `.px-panel` + `.px-head` + `.px-close`. `GameButton variant="quest"` is a
  `.px-btn`; its `color` prop still takes any hex and maps to the nearest kit colour
  (`pixelButtonColor`), default green. `.qopt` answers and `.ccard` curio cards use `.px-card`.
  `woodTextureStyle` is the kit's flat plank wood and `Nail` a square rivet.
- `body.px-skin` (set by `Dashboard`) turns on a sweep for older screens: parchment cards with the
  tokens below get the pixel card frame, rectangular buttons in the common colours (blue, brown,
  green, red, gold) become kit buttons, and `rounded-*` corners shrink to one kit pixel
  (`rounded-full` stays round). Add `px-keep` to any element that must keep its old look. Admin and
  blog pages don't mount `Dashboard`, so they're untouched.
- Wood panels that used the old round gold ring now use a square pixel outline
  (`0 0 0 var(--px) #8e6a3a, 0 0 0 calc(var(--px)*2) #3e1f1d`).
- The colour tokens below still hold for text, fills and feedback states.

## The shell defaults to light now, and "white" means true white (2026-08-28)

Two related changes landed together:

1. **The outer shell** (Dashboard root, the world map, the battle stage frame) used to default to
   a dark "dungeon" look — that's gone. `components/Dashboard.tsx`'s root wrapper and no-data
   fallback screen are now `bg-white text-[#2a1505]`, matching the content panels described in the
   next section instead of contrasting with them.
2. **The parchment-tinted "white" token is retired.** `app/globals.css`'s DUNGEON RESKIN used to
   define `--color-white: #ede4d3` (a warm off-white) — every `bg-white`/`text-white`/
   `border-white` in the app baked to that tint. It's now `#ffffff`, true white. If you see
   `#ede4d3` anywhere, it's a leftover — flag it.

**Change (1) was a scoped, per-file edit, not a global token flip — change (2) was.** These
needed different techniques because `--color-black`/`--color-white`/`--color-neutral-*` are used
throughout the codebase for two unrelated purposes that happen to share the same names: (a) the
shell's dark/light mood, and (b) generic "real black/white" — `text-black` on a bright yellow
button, `border-black` comic-outline accents on already-light content, etc. Flipping
`--color-black` globally would have silently broken every (b) usage app-wide, so the shell's dark
surfaces were converted to explicit literal hex directly in their own files instead (`bg-black` →
`bg-white` etc., scoped to just that element) — `--color-black`/`--color-neutral-*` in
`app/globals.css` are still untouched. `--color-white`, on the other hand, has no such (b) usage
that depends specifically on the *off-white* tint (a pure-white card and a pure-white "text on a
dark button" both read fine), so flipping it globally was safe and is what actually reached every
`bg-white` across the whole app in one edit — including ones this pass didn't touch by hand.
**One exception**: `components/admin/**` (`/tatayadmin`) had already been decoupled onto literal
hex during the shell migration (see below), so it kept its original off-white foreground
(`#ede4d3`) unchanged regardless of the token flip — matching admin's own "stays dark, unaffected"
rule.

If you're adding a new shell-level dark surface, follow pattern (1): don't lean on the bare
`black`/`neutral-*` utilities and expect them to mean "shell dark" — write the actual dark color
you want as a literal. Plain `bg-white`/`text-white` are safe to use anywhere and will always mean
true white now.

**Deliberately still dark — persistent overlays and scrims, regardless of the shell's theme:**
`SidebarRail.tsx`'s HUD stat bar and nav-drawer/logout scrims, `MapStage.tsx`'s map letterbox/
drawer/corner-tag chrome, `BattleStage.tsx`'s battle log toggle overlay,
`MonsterHpPanel.tsx` (compact single-row HUD since 2026-09-26 — it now also carries the trainer
name that used to be a separate corner tag; keep it one row so large curios' heads stay clear), `MapCanvas.tsx`'s in-canvas name tags, and the on-screen `FloatingJoystick.tsx`
(renamed from `Joystick.tsx` 2026-09-05 when it became a MOBA-style press-and-drag joystick) —
these all float directly over game art or dim the screen behind a modal, the same category as a
video player's control bar staying dark in an otherwise light app. Don't "fix" these to match the
now-light shell; they're pinned to explicit dark hex on purpose, for contrast over unpredictable
art/photo content underneath.

**Also excluded on purpose**: `/tatayadmin` (all of `components/admin/*`, `AdminDashboard.tsx`,
`TatayAdminPage.tsx`) stays dark — it's a separate internal tool, not the player-facing shell (see
"What this doc does *not* cover" below). The loading screens (`LoadingScreen.tsx`) stay
dark/atmospheric on purpose — a deliberate title-screen moment using painted art that isn't
theme-token-driven. **`SplashScreen.tsx` (the hero-select/login screen) no longer belongs on this
list** — it moved to the parchment palette on 2026-08-29 (same tokens as everywhere else in this
doc, plus the `GameButton` quest variant for its "Enter →" CTA); the splash art still shows behind
a light parchment wash instead of a dark one.

## The two layers — don't flatten them into one

The app is **not** a single light-mode or dark-mode app. It's two deliberately different layers:

1. **The shell** — the outer Dashboard/map/HUD chrome, navigation, the world map. Now light/
   parchment by default (see above) — but still visually distinct chrome, not just "more content."
2. **Content panels floating on the shell** — quest cards, quiz/answer screens, study-session
   notes, battle screens, post-battle summaries, event cards. These are **parchment/light** —
   like a scroll or book the player opens. Now that the shell is also light, lean on borders/
   shadows/the specific parchment tokens below to keep panels reading as distinct objects
   sitting on the shell, not as a seamless continuation of it.

Getting this backwards (a dark panel floating on a dark shell, or an unstyled panel that's
indistinguishable from the shell around it) is the exact mistake this doc exists to prevent — it's
specifically what shipped wrong on the first Gauntlet build.

**One documented exception**: the Term Boss Fight (`BossFightScreen.tsx`, "The Forgetting")
keeps its dark/purple horror treatment deliberately — the boss's whole narrative conceit is
mist and corruption creeping over the game. That's an intentional exception for one
specific atmospheric set-piece, not a second default. Everyday quests, quizzes, and reviews
(including the Gauntlet) are calm, ordinary content — they get parchment, not horror styling.
Same for the "Special Event"/event-teaser cards on the board tab (`Dashboard.tsx`'s
`activeEvent` card) — a deliberately moody, gilded-treasure-chest look, independent of the shell.

## Parchment palette — copy these tokens exactly

These are real hex values pulled from shipped code
(`git show dfda0a3` — "Fix: quest/battle parchment theme" — is the source commit; `QuestModule.tsx`,
`components/battle/*.tsx`, and `Dashboard.tsx`'s quest-panel sections are the reference
implementations). Don't approximate with Tailwind's stock `amber-*`/`stone-*` scale — the app
uses these specific custom hex values everywhere, and mixing in stock ambers reads as a
mismatched third palette.

### Backgrounds

| Token | Hex | Use |
|---|---|---|
| Main card fill | `bg-[#f0ddb8]` | The primary parchment card body (quest panels, "Prepare for Battle" screens, study-session containers) |
| Nested/inset panel | `bg-[#e8d0a0]/60` | A box *inside* a parchment card (e.g. the notes/markdown container inside a quest card) |
| Pure white panel | `bg-white` | Battle screens, quiz question cards, post-battle summary — anywhere content needs to read as crisp rather than "aged paper" |
| Soft cream inset | `bg-[#f5f0e8]` | A scrollable sub-panel inside a white panel (battle log, avatar fallback background) |
| Success panel | `bg-[#e8f5e0]` with `border-green-700` | Quest-completed / perfect-score panel |
| Pending panel | `bg-[#f0ddb8]` with `border-[#8b5e2a]` | Offline/awaiting-grading state |

### Borders

| Token | Hex | Use |
|---|---|---|
| Standard border | `border-[#c9a87a]` | Default border on cards, dividers (`hr`), table rules |
| Heavy border | `border-[#8b5e2a]` | Main card outline (pairs with `bg-[#f0ddb8]`), primary button bg |
| Accent border | `border-[#c9781a]` | Selected/active state, hover state |

### Text

| Token | Hex | Use |
|---|---|---|
| Primary text | `text-[#2a1505]` | Headings, body copy that needs to read as "ink on paper" |
| Strongest emphasis | `text-[#1a0d05]` | `<strong>` inside markdown |
| Body text | `text-[#3a2610]` | Paragraph copy, list items |
| Muted/label text | `text-[#6b4820]` | Timestamps, subtitles, secondary info, placeholder-ish text |
| Accent heading | `text-[#7a4a0f]` | `h3`, "IN PROGRESS" pill text, section labels |
| Gold accent | `text-[#c9781a]` | XP callouts, active/selected emphasis (also used as `bg-[#c9781a]/20` for tinted backgrounds) |

### Semantic feedback — stays standard Tailwind, not re-themed to brown

| State | Classes |
|---|---|
| Correct answer | `bg-green-100 border-green-600` (or `bg-[#e8f5e0] border-green-700` for a full completion panel) |
| Wrong answer | `bg-red-100 border-red-500`, text `text-red-700` |
| Default/unanswered option | `bg-white border-[#c9a87a] hover:border-[#c9781a] hover:bg-[#f0ddb8]` (or `bg-[#f0ddb8] border-[#c9a87a] hover:bg-[#e8c88a]` for options sitting directly on a parchment card, per `QuestModule.tsx`) |
| Selected (before grading) | `bg-[#c9781a]/20 border-[#c9781a]` |

### Element-matched colors (battle skill buttons only)

From `ActionTile`'s `element` prop (`components/battle/BattleStage.tsx`) — pastel bg + matching
border, one shade darker on hover:

| Element | Classes |
|---|---|
| fire | `bg-orange-100 border-orange-400 hover:bg-orange-200 hover:border-orange-500` |
| water | `bg-sky-100 border-sky-400 hover:bg-sky-200 hover:border-sky-500` |
| leaf | `bg-green-100 border-green-500 hover:bg-green-200 hover:border-green-600` |
| storm | `bg-yellow-100 border-yellow-500 hover:bg-yellow-200 hover:border-yellow-600` |
| shadow | `bg-purple-100 border-purple-400 hover:bg-purple-200 hover:border-purple-500` |
| light | `bg-amber-100 border-amber-400 hover:bg-amber-200 hover:border-amber-500` |
| *(no element / default tile)* | `bg-white border-[#c9a87a] hover:bg-[#f0ddb8] hover:border-[#c9781a]` |

### Buttons

| Purpose | Classes |
|---|---|
| Primary CTA that starts something consequential (enter a quiz, begin battle) | `bg-blue-600 hover:bg-blue-500 text-white` — blue survives as the one non-parchment accent for "go" actions, don't convert it to brown |
| Secondary / "return to map" / dismiss | `bg-[#8b5e2a] hover:bg-[#6b4820] text-white` |
| Ghost / "go back" text button | `text-[#6b4820] hover:text-[#2a1505] font-bold` |

## Worked reference: `QuestCard.tsx`

`components/QuestCard.tsx` is a good sanity check for the image-backed parchment look: every
subject renders as an illustrated scene image (`cardBg`) with a white radial vignette over the art
and `text-amber-900` text. Subjects without a `SUBJECT_STYLE` entry fall through to
`DEFAULT_STYLE`, which reuses the Weekly Review art rather than a separate look — as of
2026-08-29 there is only one card style, not a real/fallback split, so there's nothing to avoid
copying here.

## Curio event modals: `components/curio/CurioEventKit.tsx`

Any modal that puts a curio center stage (hatch, new curio, starter, graduation, Growth Pill,
Tutor, duplicate catch, wild encounter) is built from this kit, which came from the egg hatch reveal
(`EggHatchModal.tsx`). Don't hand-roll a small `w-28` sprite in a wood panel again.

- `CurioEventFrame`: dark backdrop, wood panel, gold ring, corner nails, Bungee title. Pass
  `zClass="z-[95]"` if the modal can open over the fullscreen map.
- `CurioSpotlight`: the stage. The curio is big, sits on a ground shadow and idles like it does in
  battle (it breathes, or bobs if it floats). Turn on `rays` and `land` for a reward moment. Leave
  both off for a decision, like a duplicate catch. Pass `def={null}` plus children (an egg or a
  `ChargeOrb`) for the build-up beat.
- `CurioIdentity`: a short lead line, the name, the element and quality pills, and the first
  sentence of the curio's lore.
- `StatChanges`: before-and-after stat tiles. A higher stat shows green and a lower one red.
- Rays use the curio's element color (`ELEMENT_RGB`). A Tutor success uses the new tier's color
  (`QUALITY_RGB`) instead.
- A modal that also asks a question (the wild encounter) uses `size="sm"` and puts the question on
  a white quiz card inside the wood panel, with the usual `qopt` answer buttons. The quiz stays on
  the content layer even though the frame around it is the event look.

## In-game pop-ups: `components/game/GamePopup.tsx` (2026-10-29)

Every pop-up a kid opens from the world (talking to a town person who opens something, using a
station, feeding a curio, a shop) uses this one frame, so they all feel like the same game.
**Design it on a phone first** (390 x 844), then check a desktop; the frame adapts by itself.

- **Phone:** a sheet that slides up from the bottom, as tall as its content but never more than
  88% of the screen, with a grab bar. **Tablet and up:** a centred card (`size="md"` 480 px wide,
  `size="lg"` 720 px for a shop or a long list).
- **Header = wood** (`woodTextureStyle`, gold ring `#d4a017`, nails). Left: who the kid is
  talking to (`speaker.portrait`, a 56 px circle showing head and shoulders) with their one
  short line in a white speech box; or, for a place, an `icon` and a `subtitle`. Title in the
  quest-button font, gold. The close X is top right, 44 px, always there.
- **Body = parchment** (`#f0ddb8`), the only part that scrolls. Inside it, use the parchment
  tokens above; tiles and rows sit on `#fffdf7`-ish cards with the `#8b5e2a` border.
- **Toolbar** (optional): tabs or filter chips (`.schip`) that stay put while the body scrolls.
  Chips, not a dropdown: a kid sees every choice at once and taps one.
- **Footer** (optional): the main action, or the kid's gold in a shop. It stays put and clears
  the phone's home bar.
- Esc, the X and a tap outside close it. Nothing floats over the content (no speech bubbles
  over the shelves): what a person says goes in the header.
- Tiles on a phone: 4 across (`grid-cols-4`, 2 px gaps), icon, a two-line name at 10.5 px and the
  price chip. Details and the Buy button go in a small detail card, not on the tile.
- Words follow the in-game text rule: short, simple, kid-friendly.

Built on it so far: the Shopkeeper's Shop (`components/game/ShopPopup.tsx`, `MonsterShop` with
`compact`), the Hideout panels (`HideoutPanel`, `CraftPanel`, the Curio Camp, feeding a curio)
and the wild curio encounter (`CurioEncounterPanel`). A page over the map can take just the wood
header (`GamePopupHeader`): Baylan's Quests does (`BaylanQuestHeader`, `.map-home-panel.game-panel`).
Still on the older centred panel: the Recycler trade and the map scroll/plant/tree question panels.

## Checklist before shipping a new quest/quiz/battle-adjacent screen

1. Is this an everyday quest/quiz/review screen, or a deliberately atmospheric set-piece like
   the Term Boss Fight? Only the latter gets dark styling.
2. Does the outer shell around it stay dark (the map/HUD you're floating this panel on top of)?
   Don't lighten that.
3. Does the panel itself use the parchment tokens above — not stock Tailwind `neutral-*`/`gray-*`
   darks, not stock `amber-*`, but the specific hex values in this doc?
4. Do correct/wrong/selected states use the semantic feedback classes, not custom brown-tinted
   ones?
5. If there's an attack/skill button tied to a monster element, does it use the element-matched
   pastel set instead of a flat parchment tile?
6. Is it a pop-up opened from the world? Then it's a `GamePopup`, designed at phone size first.

## What this doc does *not* cover

- Admin dashboard screens (`components/admin/*`) — those intentionally stay dark/neutral, they're
  a separate internal-tool surface, not player-facing content.
- The public marketing/blog site (`app/blog/*`) — has its own established look.
- Cosmetic purchasable themes (`lib/themeShop.ts`, `THEME_CATALOG`) — a different, opt-in
  system layered on top of a player's own HUD, unrelated to this doc's default palette.
