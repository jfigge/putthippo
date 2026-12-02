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
- **The weekly tour.** A harder 18-hole course, new each Monday and the same
  for everyone, laid out from the week (week #1 starts Monday 30 November
  2026). Play it as often as you like: your best round of the week counts,
  on a week-long board.

## Controls

One gesture: press on the ball, pull back like a catapult, let go. The further
the pull, the harder the putt. The pull is measured on the course, not the
screen: a full putt is 3.6 units back on the felt, so once the view widens
the same finger movement gives more power. Past a full pull the power bar
stops at MAX (it glows) while the pull and the view can carry on. Pull
back to the ball to cancel. Anywhere off the ball, a drag turns the camera.
On a phone the screen's edge comes quickly: hold the finger at the edge and
the view slowly widens, so the pull keeps growing; move off the edge and the
wider view stays, so you can ease forward for a softer putt. The view comes
back in once the ball rolls.
Keyboard: arrows to aim and set power, Space to putt, Q/E to turn the camera,
V for the overhead view.

## The course

A hole is a lane of 4×4 tiles walked out on a grid from the tee. The walk
never crosses itself and never runs beside itself, so every rail belongs to
one tile. Holes get longer and turnier through a round: 7–9 tiles on the
first, 9–13 on the last, about 20 to 40 ft of real mini golf.
`tools/fairness.mjs` plays the daily courses with a greedy bot to check
every hole can be finished.

On the lane:

| Thing | Where | What it does |
|---|---|---|
| Ramp | straight tiles, never two running | climbs or drops one step (0.9); pulls the ball back down |
| Bumper posts | any middle tile, 1–3 | livelier than a rail (restitution 0.95) |
| Spinner | straight tiles | a blade across the lane, turning 1.0–1.8 rad/s; time it |
| Gate | straight tiles | a block sliding across the lane; there is always a gap |
| Sand | any middle tile | five times the rolling resistance |
| Water | any middle tile, to one side | a stroke, and back where you putted from |

Structures, bridges and the blimp (below) take a tile of their own.

Par is 2, plus one for two turns, one for five, one for two or more of
spinner, gate, water and structure, and one for an eleven-tile hole; 2 to 5.

Holes are named from two word lists ("Mud Bath", "Lazy Loop").

## Structures

A structure stands across a straight tile, rail to rail, so the only way on
is through it. Doors are about 6 in wide (0.62), three and a half balls. At
most one a hole.

| Structure | Doors | Where they go |
|---|---|---|
| Windmill | 1 or 3 | four sails turn in front; one down across the middle door shuts it |
| House | 2 | each door to an exit in the back wall, or to a drain pipe |
| Red barn | 3 | the same |
| Pirate ship | 1 hatch, up a gangplank | out of one of five cannons: three onwards, two back at you |

- A door leads either **onwards** (out of the back wall, at a different slot
  from the one it went in by) or **backwards**: out of a drain pipe set in
  the rail of the nearest clear earlier tile. At least one door always leads
  on. Nothing says which is which.
- The ball keeps 80% of its pace through a door, and always enough to clear
  the exit.
- The ship's gangplank is a short steep ramp: a soft putt rolls back down.
  Which cannon fires is a hash of the hole's seed and the tick the ball went
  in, so it looks random but replays exactly. Cannons fire at 8.5 units/s.

## Bridges

Modelled on the classic rope bridge: two raised platforms, the gap between
them, a narrow plank deck (1.2 wide) across it on steel plates, posts and
crossbars at each end, and rope rails that keep nothing in. Funnels at both
ends steer the ball onto the deck. Off the side is a fall: a stroke, and back
where you putted from. A bridge may climb or drop a level; a level one arches
a little. One a hole at most.

## The blimp

Blimp holes are laid out as a loop round a pond:

```
        cup
         |            j  the far side: the blimp's stop, high up
 . . . . j - + .      +  corners;  #  the ramp back up
 . . (pond)  # .      i  the blimp's corner; the ledge drops from
 . . . . i - + .         i to the tile after it
         |
        tee
```

- The lane runs straight up to the corner, and the blimp's narrow ramp is
  straight ahead at the far rail, a ball's width or more off the middle: a
  straight shot, but one you aim.
- Up the ramp while the blimp is docked and it carries the ball across the
  pond to the top of the far side, which winds down ramps to the cup. While
  it's away, a red barrier knocks the ball back down the ramp.
- Miss the ramp and the lane turns and drops off a ledge, a level down,
  which the ball can't climb back up. The long way loops round, climbs a ramp
  back up and reaches the same stop.
- The timetable is in ticks: 2 s at the dock, the flight at 2.6 units/s,
  1¼ s at the far side, the flight back. A ride replays exactly.
- About one hole in four from the third hole on (three in ten of those
  eligible). A blimp hole runs 11 to 13 tiles.

## The ball

The feel numbers, all in `src/web/scripts/constants.js`:

- Real proportions. A tile is one lane's width, about 3 ft, so a unit is
  about 9.7 in. The ball (1.68 in) is 0.087 in radius and the cup (4.25 in)
  0.22: the ball is 40% of the cup's width, and a lane about 21 balls wide.
  (The first cuts were 0.22 and then 0.165, with a cup of 0.42.)
- A full putt is 20 units/s. Rolling resistance 1.82 units/s² plus 0.245/s of
  speed (both 30% under the first cut's 2.6 and 0.35): a full putt on the
  flat runs about ten and a half tiles, some 34 ft.
- Ramps pull with g = 18 along the slope (0.9 rise over 4), which beats
  rolling resistance, so a ball never rests on a ramp.
- The cup takes a ball slower than 5 units/s. Its lip draws a slow ball in.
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
through the room's relay and there is no WebRTC. The organiser — the longest
in the room — picks Today's course or a new one, and 9 or 18 holes.

Everyone putts at once, from their own spot across the tee, and the balls
hit each other (equal masses, restitution 0.9). It runs in lockstep:

- Each putt is sent as its direction, its power and the tick it is to be
  struck at: a fifth of a second (24 ticks) after it was made, on every
  machine, so it has reached everyone by then and balls meet at the same
  moment everywhere. Every machine runs the same simulation of every ball;
  the server only relays.
- The organiser keeps the room's clock; the others ask it the time every
  couple of seconds. A putt that arrives late anyway is played by rolling
  back to its tick and replaying the few seconds since.
- Fixed steps, a fixed order (putts, rolls, contacts, all in seat order) and
  nothing random during play. To cover last-bit differences between
  devices, the organiser says where every ball is once they have all
  stopped, and everyone puts them there.
- A ball knocked into the water goes back where it lay, with no stroke; one
  knocked into the cup counts. Holed and picked-up balls leave the course.
- Challenge ghosts are unchanged, and don't collide.

Quick chat, in rooms only: no typed text or voice, so nothing to moderate.
The 💬 button opens a row of eight set messages along the top (Nice shot!,
Oops!, So close!, Lucky!, Watch this, Get out of my way!, Well played, Good
game; `scripts/chat.js`); a tap sends the message's number to the room, and
it shows over the sender's ball and by their name for a couple of seconds.
It is a build-time feature, not a setting: `QUICK_CHAT=off` in the
environment (in CI, the repository's Actions variable) leaves it out.

## The daily board

On the match server: one row per player per day, the first round, kept two
weeks. Three initials A–Z (rude ones refused), behind a random id that is
never shown. Fewest strokes first, then who finished first. A day is accepted
while it is today somewhere on Earth.

## The weekly board

Beside the daily board, in the same Durable Object: one row per player per
week, their best round (ties to whoever got there first), kept four weeks.
The same three initials and hidden id. The tour's holes are laid out as if
well into a round (difficulty from 0.35 up rather than 0), leave fewer tiles
bare and lean to gates, sand and water.

## Look

Duel Hippo's smoked-glass cards and glowing double ring, in fairway lime
(#b8f35a) and flag red (#ff6b5e) instead of CGA cyan and magenta. The herd
colour is #769108, hue 72: the midpoint of the widest arc left on the herd's
wheel (Keep's yellow at 50, Scan's green at 94), at Duel Hippo's contrast
(4.73:1 on #1c1c1c, 3.61:1 under the white mark). The mark's motif is a flag
in the cup and a ball, on the snout.

The 3D: low-poly, flat-shaded trees, rocks and grazing hippos around the
lane; felt tiles in alternating greens; slim white rails (1.5 in) with red
tops. The line art is thin: rails, posts, blades, gates, door frames and
trim are all sized against the real ball, not a toy one.

## Later

- Course themes (night, beach, snow) chosen by the day of the week.
- Group boards for a room's regulars, as Duel Hippo keeps them.
- A hole editor, sharing a single hole by link.
- Achievements: first ace, a week's streak, under par on #n.
