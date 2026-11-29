# Putt Hippo — design

A 3D mini-golf game in the Hippo family: fun, easy to play, and made to share
with friends. It follows Duel Hippo's shape — one three.js web game in three
shells (Electron, the browser, iOS through Capacitor), a Cloudflare Worker for
rooms and a board, and the web build published at hippoherd.com/putthippo/.

## The pitch

- **Today's course.** Every day there is a new nine-hole course, the same for
  everyone, laid out from the date. Your first round of the day is the one
  that counts, as in Wordle.
- **The card.** At the end you share a card: one square per hole, and a
  link. Whoever opens the link plays the same course against your ball, as a
  ghost.
- **Multi-player.** Up to eight friends in a room, on one course, all putting
  at once. Each hole ends when everyone has holed out.
- **Free play.** A fresh course from a random seed, or a friend's eight-digit
  course code. 9 or 18 holes.

## Controls

One gesture: press on the ball, pull back like a catapult, let go. The further
the pull, the harder the putt (a full pull is 4.5 units on the ground). Pull
back to the ball to cancel. Anywhere off the ball, a drag turns the camera.
Keyboard: arrows to aim and set power, Space to putt, Q/E to turn the camera,
V for the overhead view.

## The course

A hole is a lane of 4×4 tiles walked out on a grid from the tee. The walk
never crosses itself and never runs beside itself, so every rail belongs to
one tile. Holes get longer and turnier through a round: 4–6 tiles on the
first, 6–9 on the last.

On the lane:

| Thing | Where | What it does |
|---|---|---|
| Ramp | straight tiles, never two running | climbs or drops one step (0.9); pulls the ball back down |
| Bumper posts | any middle tile, 1–3 | livelier than a rail (restitution 0.95) |
| Spinner | straight tiles | a blade across the lane, turning 1.0–1.8 rad/s; time it |
| Gate | straight tiles | a block sliding across the lane; there is always a gap |
| Sand | any middle tile | five times the rolling resistance |
| Water | any middle tile, to one side | a stroke, and back where you putted from |

Par is 2, plus one for a turn, one for three turns, one for two or more of
spinner, gate and water, and one for an eight-tile hole; 2 to 5.

Holes are named from two word lists ("Mud Bath", "Lazy Loop").

## The ball

The feel numbers, all in `src/web/scripts/constants.js`:

- The ball is 0.165 in radius (a quarter smaller than the first cut's 0.22).
- A full putt is 16 units/s. Rolling resistance 1.82 units/s² plus 0.245/s of
  speed (both 30% under the first cut's 2.6 and 0.35): a full putt on the
  flat runs about seven and a half tiles.
- Ramps pull with g = 18 along the slope (0.9 rise over 4), which beats
  rolling resistance, so a ball never rests on a ramp.
- The cup is 0.42 across the radius, a little larger than life, and takes a
  ball slower than 5.6 units/s. Its lip draws a slow ball in.
- The simulation runs in fixed steps of 1/120 s, so a putt is fully decided
  by where it is struck from, its angle and power (both rounded to a
  thousandth) and the hole tick it is struck at.
- Eight strokes and the hole picks you up.

## Sharing

The card:

```
⛳ Putt Hippo #12 — 31 (−2)
🟩⬜⬜🟨🌟⬜🟩⬜⬜
https://hippoherd.com/putthippo/#c=…
```

🌟 a hole in one, 🟩 under par, ⬜ par, 🟨 bogey, 🟥 worse.

The link's fragment carries the course (day or seed), the sender's name and
every putt: angle, power, tick, where it stopped and how it ended. It never
reaches a server. The ghost replays each putt at its tick and is then put
where the sender's ball stopped, so a last-bit difference in Math.sin
between two engines can never leave the ghost somewhere the sender wasn't.

## Multi-player

Rooms are Duel Hippo's, four-letter codes on the same Worker code, up to
eight seats. A round sends a few messages a minute, so everything goes
through the room's relay and there is no WebRTC. Each putt is announced as it
is struck (so everyone sees it roll) and again where it stopped (the truth).
The organiser — the longest in the room — picks Today's course or a new one,
and 9 or 18 holes. Balls don't collide with each other.

## The daily board

On the match server: one row per player per day, the first round, kept two
weeks. Three initials A–Z (rude ones refused), behind a random id that is
never shown. Fewest strokes first, then who finished first. A day is accepted
while it is today somewhere on Earth.

## Look

Duel Hippo's smoked-glass cards and glowing double ring, in fairway lime
(#b8f35a) and flag red (#ff6b5e) instead of CGA cyan and magenta. The herd
colour is #769108, hue 72: the midpoint of the widest arc left on the herd's
wheel (Keep's yellow at 50, Scan's green at 94), at Duel Hippo's contrast
(4.73:1 on #1c1c1c, 3.61:1 under the white mark). The mark's motif is a flag
in the cup and a ball, on the snout.

The 3D: low-poly, flat-shaded trees, rocks and grazing hippos around the
lane; felt tiles in alternating greens; white rails with red tops.

## Later

- Course themes (night, beach, snow) chosen by the day of the week.
- Group boards for a room's regulars, as Duel Hippo keeps them.
- A hole editor, sharing a single hole by link.
- Achievements: first ace, a week's streak, under par on #n.
