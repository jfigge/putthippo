# Putt Hippo

A new 3D mini-golf course every day, and part of the Hippo family. Nine holes,
the same for everyone; putt round, share your card, and the link in it lets
your friends play the course against your ball. Or get up to eight of them in
a room and putt at once.

The design notes are in [`features/DESIGN.md`](features/DESIGN.md).

One web game (three.js, bundled by Vite) runs in three shells:

| Shell | Run it | What it is |
|---|---|---|
| Desktop | `make debug` | Electron, loading from the Vite dev server |
| Browser | `make web` | The Vite dev server in your browser |
| iPhone | `make ios` | Capacitor's Xcode project, in the iOS Simulator |

`make` on its own lists every target.

## Prerequisites

- Node 22 or newer.
- For iOS: Xcode with an iPhone simulator installed.
- For iOS on a real phone, run `make ios DEVICE=<udid>`, or put
  `PHONE=<udid>` in `dev.env` and run `make ios-phone`. The phone has to be
  registered once with team `2C564TQ2FY`: run `make ios-open` and let Xcode
  do it.

The first run target installs `src/node_modules` and downloads the Electron
binary. Run `make install` to do this up front.

## How it plays

- **Putting:** press on the ball, pull back, let go. The further the pull, the
  harder the putt; pull back to the ball to cancel. A drag anywhere off the
  ball turns the camera, and **VIEW** (or V) shows the whole hole from above.
  On a keyboard: arrows to aim and set power, Space to putt.
- **Today's course:** nine holes laid out from the date, in the player's own
  calendar, so it changes at local midnight. #1 is 28 November 2026. Your
  first round of the day counts for the streak and the board; play it again
  for fun.
- **Free play:** a new course from a random seed, or a friend's course code
  (eight hex digits, shown at the end of a round). 9 or 18 holes.
- **On the course:** ramps, spinners, sliding gates, bumpers, sand and water;
  windmills, houses, red barns and pirate ships whose doors lead on or send
  you back; rope bridges between platforms; and a blimp that ferries the ball
  across a pond if you catch it at its dock. `features/DESIGN.md` has the
  details.
- **Rules:** water, or falling off a bridge, costs a stroke and puts you back
  where you putted from. Eight strokes and the hole picks you up.
- `make web DAY=12` (or `make debug DAY=12`) plays course #12 instead of
  today's, to look at a course before players do. Built games ignore it.

## The card and challenge links

At the end of a round, **Share** copies (or, on a phone, shares) a card:

```
⛳ Putt Hippo #12 — 31 (−2)
🟩⬜⬜🟨🌟⬜🟩⬜⬜
https://hippoherd.com/putthippo/?s=k7m2x9qd
```

The link is an id. The round itself (the course, your name and every putt) is
left with the match server when you press **Share**, and kept for three days.
Opening the link puts a **Beat Jason: 31** card on the title screen, and that
round is played against Jason's ball as a ghost. If the server can't be
reached, the card is shared without a challenge. Older links held the whole
round after a `#c=`; they still open.

Each putt is rolled out in fixed 1/120 s steps from its angle and power
(rounded to a thousandth) and the hole tick it was struck at, so a replay is
the same putt. The round also carries where each putt stopped, and the ghost is
put there at the end of each one, so a last-bit difference in `Math.sin`
between browsers can never leave it somewhere the sender wasn't.

## Multi-player

**Multi-player** on the title links up to eight copies of the game over the
internet: any mix of iPhone, desktop app and browser.

- **Making a room:** one player makes a room and gets a four-letter code; up
  to seven friends type it in. Whoever has been in longest organises.
- **The course:** the organiser picks Today's course or a new one, and 9 or
  18 holes for a new one.
- **Playing:** everyone putts at once, each on their own ball (balls don't
  collide). The others' balls roll on your screen with their names over them.
  A hole ends when everyone has holed out or been picked up, then the
  standings show for a few seconds.
- A room round doesn't count for the daily board or the streak.

### How it connects

`src/server/` is a small Cloudflare Worker, with Duel Hippo's room rules. A
round is a handful of messages a minute — a putt as it is struck, and where
it stopped — so everything goes through the room's relay and there is no
WebRTC. Each machine rolls the others' putts out itself, then puts each ball
where its owner says it stopped.

**Cost:** it runs on Cloudflare's free Workers plan (100,000 requests a day;
the server counts 20 relayed messages as one request). An eight-player,
nine-hole round is a few hundred messages, so the free plan covers thousands
of rounds a day.

### The daily board

The same Worker keeps the daily board in one SQLite-backed Durable Object.
Players sign with three letters, A to Z, behind a random id made the first
time the game runs and never shown. One row per player per day: their first
round. Fewest strokes first. Rows go after two weeks.

A score that can't be sent (offline, or no initials yet) waits on the device
and goes with the next try. A build without `NET_URL` has no board and no
multi-player; the streak and your own rounds still work.

### Setting it up

1. Create a free Cloudflare account. Then run `npx wrangler login` in
   `src/server` (after `make server-install`) and sign in.
2. Run `make server-deploy`. It prints an address like
   `https://putthippo-net.<you>.workers.dev`.
3. Put `NET_URL=wss://putthippo-net.<you>.workers.dev` in `dev.env`, and set
   the same value as the repository variable `NET_URL` so CI builds include
   it.
4. Optional: add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as
   repository secrets. `.github/workflows/server.yml` then redeploys the
   server whenever `src/server` changes.

To work on the server itself, run `make server` in a second terminal and
start the game with an empty `NET_URL` (`make web NET_URL=`); it then uses the
local server on port 8787. Open the game in two tabs to play yourself.

## Working on it

- **`make debug`** starts Vite and Electron together. Saving under `src/web/`
  reloads the game in place; saving under `src/app/` restarts Electron.
  `DEVTOOLS=1` opens DevTools.
- **`make web`** runs the same dev server in a browser. `WEB_HOST=0.0.0.0`
  lets you play it from a phone on the LAN.
- **`make ios`** builds the web bundle, syncs it into the Xcode project, then
  builds, installs and launches the app. `make ios-live` points the app at
  the dev server so edits reload on the device.
- **`make test`** runs the unit tests, including the course suite: course
  #1's shape is pinned, so a change to the generator can't silently change
  courses people have already played, and a bot holes every hole of a week of
  courses.
- **`make build`** makes an unsigned `Putt Hippo.app` in `dist/` to
  smoke-test packaging.

Add `?debug` to the address to get `window.__putt` in the console (the game's
state and a `putt(angle, power)`), which the browser play-tests use.

To set your own defaults for the make variables, copy `dev.env.example` to
`dev.env`.

## Icons

Every icon comes from one drawing, `src/icons/putthippo.svg`: the Hippo
family mark in Putt Hippo's olive green (`#769108`), with a flag in the cup and
a ball on its snout. `make icons` redraws the rest from it: the macOS icon,
the Windows `.ico` and the Linux set, the iPhone app icon and launch screen,
and the web favicon and `apple-touch-icon`.

hippoherd's `scripts/make-marks.mjs` copies the drawing, so edit it here first
and then rerun that script there.

## CI and releases

`.github/workflows/ci.yml` runs on every push to `main` and on every pull
request: tests, lint, the format check and the web build, and it compiles the
iPhone app for the simulator.

To release, run `make release VERSION=x.y.z` on a clean, up-to-date `main`.
It checks the version and the tag, asks, runs the tests and lint, turns
CHANGELOG.md's Unreleased lines into the version's section and bumps
`src/package.json` in a "Release vX" commit, tags it, pushes both, and watches
the Release workflow. Add a line to CHANGELOG.md, under Unreleased, in the
commit that makes each change: one line each, which hippoherd.com shows under
"What's changed".

`.github/workflows/release.yml` does a whole release from that one tag:

| Job | Result |
|---|---|
| `build` and `release` | macOS, Windows and Linux installers, published as a GitHub Release (0.x releases are pre-releases). hippoherd.com's download buttons read them. |
| `web` | The web build is pushed into jfigge/hippoherd, which redeploys [hippoherd.com/putthippo/](https://hippoherd.com/putthippo/). |

Running the workflow from the Actions tab builds everything but publishes
nothing.

### Repository secrets

The names are the ones the sibling apps use. Each is optional: anything whose
secrets are missing is skipped with a notice.

- **Mac signing and notarization:** `CSC_LINK` and `CSC_KEY_PASSWORD`, plus
  `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`.
- **`HIPPOHERD_TOKEN`:** a fine-grained token with read and write access to
  the contents of jfigge/hippoherd only, used by the `web` job.
- **Repository variable `NET_URL`:** the match server, built into every
  release.

### By hand

- `make dist-mac`, `make dist-win` and `make dist-linux` build the installers
  into `dist/`.
- `make site` copies the web build into a hippoherd checkout (`HIPPOHERD=`,
  by default `../hippoherd`). Commit and push it there.
- `make mas` and `make mas-upload` build the Mac App Store package and upload
  it, after the tag. `make mas-dev` builds the sandboxed app signed for this
  Mac, to test first. [STORE-PUBLISHING.md](STORE-PUBLISHING.md) is the
  runbook, from the certificates and profiles to submitting, and
  [store/listing.md](store/listing.md) has the listing's text.

hippoherd generates the page about the game at `/putthippo/about/` from its
`content/hippos.mjs`.

## Layout

```
Makefile            every entry point
.github/workflows/  ci.yml (every push), release.yml (every tag), server.yml
features/           the design notes
src/
  package.json      all dependencies, and electron-builder's config
  vite.config.mjs   web/ → www/
  capacitor.config.json
  icons/            putthippo.svg, the one drawing every icon is made from
  web/              the game: index.html, styles/, scripts/
    scripts/        course, physics, scene, game, share, scores, audio, …
    scripts/net/    multi-player: room (the relay), lobby, config
    scripts/tests/  node --test suites
  app/              the Electron main process and preload
  ios/              the Capacitor Xcode project
  packaging/        the Mac App Store build's entitlements (and, git-ignored,
                    its provisioning profiles)
  server/           the Cloudflare Worker: rooms and the daily board
  tools/            icons, the dev launcher, App Store submission, headers
```

## License

GPL-3.0-or-later. Copyright © 2026 Jason Figge.
