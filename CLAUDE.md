# Putt Hippo: notes for Claude

## What this is
A three.js daily mini-golf game, built in Duel Hippo's shape. One web
codebase (`src/web`) is bundled by Vite into `src/www`, and three shells run
that bundle:

- Electron (`src/app`)
- the browser
- iOS through Capacitor (`src/ios`)

Every entry point is in the Makefile:

- `make debug`, `make web` and `make ios` run the game.
- `make test`, `make lint` and `make fmt-check` are the checks.

## features/ belongs to the user
`features/` holds the design notes (`DESIGN.md`). Read it; don't edit it
unless asked. The feel numbers it quotes live in `constants.js`.

## The invariant: a day's course never changes
Today's course is nine holes laid out from the day number
(`daily.js` → `rng.js` → `course.js`). Players share cards and challenge links
for days already played, and the daily board ranks them, so anything that
changes what a seed lays out changes history. `course.test.js` pins course
#1's shape by hash. If a change moves it, say so and agree with the user how
to handle it (for instance, a generator version chosen by day number) rather
than updating the pin.

The same goes for the ball: a challenge link replays putts from their angle,
power and tick, so a change to `physics.js` or the feel numbers changes how
old links replay. The ghost is put where the sender's ball stopped after each
putt, so old links still end right, but the roll in between will differ.

Rules that follow:

- **No Math.random in course or physics.** Layouts draw from `mulberry32`
  (integer arithmetic, the same in every engine); fresh seeds come from
  `crypto` (`freshSeed`). `audio.js` may use Math.random for noise.
- **Fixed steps.** `physics.js` steps by `DT` (1/120 s). The hole clock `k`
  counts those steps from the hole's start and places the moving parts
  (`spinnerAngle`, `gateOffset`). Never step by frame time.
- **Quantise before you play.** A putt is rounded (`quantise`) before the
  shooter's own copy is simulated, so the sender and the replay start from
  the same numbers.
- **Random that replays.** Anything that looks random during a putt (which
  cannon a ship fires) is a hash of the hole seed and the tick, and anything
  that moves (sails, gates, spinners, the blimp's timetable) is a function
  of the tick.
- **Where it stopped is the truth.** Every putt that travels (link, room)
  carries its rest position; replays snap to it.
- **New things come with a new generator.** `course.js` `GEN` is the
  newest; `daily.js` (`dayGen`, `weekGen`, `GEN2_DAY`, `GEN2_WEEK`) says
  which days and weeks get it, free play takes the newest and a shared
  free round carries its own (`share.js`, `sF00DCAFEg2`). Every draw and
  every key a newer generator adds sits behind `gen >= n`, so older
  courses lay out (and hash) exactly as before; physics follows the data
  (a pool's `skim`, a ship exit's `flag`, a tile's `jump`), so their putts
  roll as before too. The second generator brought the jump, the
  lighthouse, the ship's flag and skimmable water of varied size.
- The third generator (`GEN3_DAY` 7, `GEN3_WEEK` 1, so the second never
  reached a day or a tour) brought longer holes of several shapes
  (`walk3`), loops of varied size (`ringLoop`), the camber, the belt, the
  bowl and volcano, the tunnel pipe and the roller coaster (a `blimp` with
  `kind: "coaster"`, on its own timetable). Its rounds remember what their
  holes laid out (`makeRound` passes a memo), so a lone hole of a
  third-generator round is `courseHole`, never `makeHole` past hole 0.
  `tests/physics.test.js` pins how putts roll on every generator's
  courses (the third's since course #7, its first, was played), and
  `course.test.js` their layouts.
- The fourth generator (`GEN4_DAY` 17, `GEN4_WEEK` 3: Monday 14 December
  2026) brought the yawning hippo (a structure of `kind: "hippo"` whose
  `jaw` is a timetable, `jawAt`: shut, a bumper before its door), the
  loop-the-loop (`hole.loops`; a `tunnel` whose exit is `kind: "loop"`,
  round if speed² ≥ 5 G r, else back out) and the banked corner (a square
  corner tile's `bank`: level out to the quarter circle between its outside
  corners, then up to twice a rail's height in the far one, `bankAt`,
  through `heightAt` and `slopeAt` as a camber's does).
  Its layouts are tested but not pinned; pin a course's hash and its putts
  once its first course (#17) has been played.

## Layout and modules
`src/web/scripts/`:

- `constants`: every number the course and ball are built from
- `rng`: seeded randomness (`mulberry32`, `hash`, `freshSeed`)
- `daily`: day and week numbers (local calendar; #1 is 28 November 2026,
  week #1 starts Monday 30 November)
- `course`: lays out a hole from a seed (lane, ramps, jumps, bridges, obstacles,
  structures, the blimp); `tileAt`, `heightAt`, `slopeAt`, `gapAt`,
  `blimpAt`, `flagAt`, `lampAngle`
- `physics`: one putt, in fixed steps; everything is a capsule
- `scene`: the three.js picture of a hole, balls, the aim arrow
- `overview`: the whole-course view's framing (pure maths, tested)
- `share`: the card, the round as text (encode/decode), the challenge link,
  strokes helpers
- `scores`: the device store (id, initials, name, days played, a weekly
  tour left part way), the daily board's client
- `audio`: synthesised sounds, no files
- `chat`: quick chat's set messages; `flags`: build-time features
  (`QUICK_CHAT`, defined by `vite.config.mjs` from the environment)
- `game`: flow, input, the frame loop and boot
- `main`: the browser entry point
- `about`, `updates`, `platform`, `rude`, `sha256`: from Duel Hippo, renamed
- `net/`: `room` (a seat on the server's relay), `lobby` (the Multi-player
  screen and its messages), `config` (where the server is), `clock` (the
  room's tick), `lockstep` (a room's hole, every ball on every machine),
  `shares` (a shared round to the server and back)

`src/tools/fairness.mjs` plays daily courses (or `--weekly` tours) with a
greedy bot and lists any hole it can't finish; run it after changing the
generator or the feel numbers.

Only `game.js` (`boot`) and `main.js` touch the renderer; `scene.js` is called
only by `game.js`. Everything else runs headless under Node.

- Shell differences belong in `platform.js`, `src/app/` and `src/ios/`, never
  in game code.
- `src/app/main.js` serves `www/` over `app://putthippo/`, not `file://`.
- The preload exposes `window.putthippo` and nothing else.

## Multi-player
Rooms use Duel Hippo's `server/room.js` unchanged but for `MAX_SEATS` (8).
Putt Hippo sends only `g` envelopes through the relay — no WebRTC. The
messages are listed at the top of `net/lobby.js`; bump `PROTO` in
`net/room.js` whenever one changes shape.

A room plays in lockstep (`net/lockstep.js`): every machine steps every
ball together (`physics.js` `worldStep`), so balls can hit each other.
- A putt travels as `shot {h, a, p, t}` and is struck at tick `t`, which is
  `INPUT_DELAY` ticks after it was made, on the shooter's machine too.
- The room's clock (`net/clock.js`) is the organiser's; everyone else pings
  it. A putt that arrives after its tick is played by rolling the world back
  to a copy taken at that tick and replaying.
- The organiser is the authority: once every ball has stopped it sends
  `fix` (where every ball is) and everyone snaps to it; once every ball is
  out it sends `next` with the hole's scores and the room tick the next
  hole starts at.
- `worldStep` is fixed in its order (putts, then moves, then ball–ball
  contacts, then settles, all in seat order); keep it so.

## The match server
`src/server/` is a Cloudflare Worker with its own `package.json`.
- `room.js` holds the room rules, tested under Node.
- `board.js` holds the daily and weekly boards' rules and SQL; the `Board`
  Durable Object (one, named "daily", with a table for each) runs it on its
  SQLite storage; the tests run it on `node:sqlite`.
- `shares.js` holds shared rounds' rules: the round's text, checked with the
  game's `share.js`, for `SHARE_DAYS` under a short id (`?s=`). The `Shares`
  Durable Object's alarm deletes them. The boards and these are all the server
  stores. The game makes no more `#c=` links (the round whole in the
  fragment), but still opens them.
- The server bundles some of the game's modules; list each in
  `server.yml`'s paths.
- Player ids are never returned by the server and never sent to a room.

## Icons, releases and the website
As Duel Hippo's:
- `src/icons/putthippo.svg` is the drawing of record; `make icons` rasterises
  every icon from it. hippoherd's `scripts/make-marks.mjs` copies the motif,
  and `#769108` also appears in hippoherd's `content/hippos.mjs`.
- `CHANGELOG.md` is one line per change: add it under `## Unreleased` in the
  commit's own PR. `make release` stamps it (`scripts/changelog.sh`, copied
  from hippoherd), and hippoherd.com's Putt Hippo page shows it.
- `make release VERSION=x.y.z` cuts a release; the tag runs `release.yml`
  (installers, GitHub Release, the web build into hippoherd, the iPhone app
  to TestFlight).
- The iPhone app goes to TestFlight only: it isn't put up for App Store
  review (`make ios-submit`, by hand) and isn't mentioned on the website
  until it is released.
- The Mac App Store build (`build.mas`, `src/packaging/`,
  `STORE-PUBLISHING.md`) is the same Electron app, sandboxed:
  `network.client` is its only entitlement beyond the sandbox and the JIT.
  It differs only at run time, through `process.mas`: no updater, no Check
  for Updates, no sponsor link. `make release` runs `make mas` and
  `make mas-upload` on this Mac after its push (uploaded, not submitted);
  `make mas-dev` is by hand. The profiles are git-ignored, and without them
  `make mas` skips and `make release` makes no store build. Like the
  iPhone app, it isn't on the website until it is released.
- `make site` copies `src/www` into `../hippoherd/website/putthippo/`,
  leaving `about/` (hippoherd generates it) alone.

## Conventions
- **License header.** Every first-party JS, MJS and CSS file under
  `src/app`, `src/web` and `src/tools` starts with the GPL header. `make test`
  checks it and `make license-headers` stamps it.
- **Formatting.** ESLint flat config, plus Prettier at its defaults. Run both
  from `src/`.
- **Comments.** Explain why, not what. Credit numbers to DESIGN.md.
- **Tests.** `node --test`. Game tests in `src/web/scripts/tests` (ESM),
  Electron tests in `src/app/tests` (CommonJS), server tests in
  `src/server/tests`.
