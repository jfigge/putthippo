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
  course code, typed or pasted (with whatever came with it). 9 or 18 holes.
  `OBSTACLE-CODES.md` lists codes that put each obstacle on the first hole.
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
| Spinner | straight tiles | a blade across the lane, turning 1.0–1.8 rad/s; time it; from the second generator 60–100% as long |
| Gate | straight tiles | a block sliding across the lane; there is always a gap; from the second generator 70–100% as long |
| Sand | any middle tile | five times the rolling resistance |
| Water | any middle tile, to one side | a stroke, and back where you putted from; from the second generator, skimmed by a firm putt |
| Jump | a straight tile before a corner or the cup's tile | a kicker over a chasm (second generator; below) |
| Rollers | straight tiles, rarely | sine-wave humps rail to rail; settle in a trough or hop the crests (second generator; below) |
| Mogul field | any middle tile, rarely | a round patch of bumps, half as big again as sand (second generator; below) |

Structures, bridges, jumps and the blimp (below) take a tile of their own.

From the second generator (below, "Generators") water varies in size: a
pool's radius is 0.45 to 0.6–0.9 (larger later in a round), always against a
rail, so the way past is always wider than the water (the first generator's
were all 0.85, and later in a round could sit well into the lane). A ball
faster than 6 units/s skims across, slowed as by three felts, and sinks if
it slows below that over the water; a ball in the air passes over it.

A ball that stops where a spinner's blade sweeps is not at rest: the blade
comes round and knocks it on, and it stays in play until it is out of
reach. (One the blade can't move, jammed against a rail, rests once the
blade has gone half round; one held still on a slope, after half a second.)

Par is 2, plus one for two turns, one for five, one for two or more of
spinner, gate, water, structure, rollers and moguls, and one for an
eleven-tile hole; 2 to 5.

Holes are named from two word lists ("Mud Bath", "Lazy Loop").

## Structures

A structure stands across a straight tile, rail to rail, so the only way on
is through it. Doors are about 6 in wide (0.62), three and a half balls. At
most one a hole.

| Structure | Doors | Where they go |
|---|---|---|
| Windmill | 1 or 3 | four big sails turn in front; one down across the middle door shuts it |
| House | 2 | each door to an exit in the back wall, or to a drain pipe |
| Red barn | 3 | the same |
| Pirate ship | 1 hatch, up a gangplank | out of one of five cannons: three onwards, two back at you |
| Lighthouse | 1, in its base | up to the lamp, and out the way it points (second generator) |

- A door leads either **onwards** (out of the back wall, at a different slot
  from the one it went in by) or **backwards**: out of a drain pipe set in
  the rail of the nearest clear earlier tile. At least one door always leads
  on. Nothing says which is which, except on the red barn: the doors that
  lead on have the faintest warm glow round their edge, and over every door
  is a skylight on the roof's front slope, lit over the ones that lead on and
  dark over the ones that send you back, plain from overhead.
- The ball keeps 80% of its pace through a door, and always enough to clear
  the exit.
- The windmill's sails are tapered: 0.36 wide at the hub, 1.48 at the tips,
  so the gaps between them out there are only 55% of the way round. They
  reach 2.1 from a hub 2.15 up, sweeping just over the felt, so nothing
  rolls under one. The middle door is shut while a sail (and a ball's
  width) is across it: about 70% of the time. On every course.
- The ship's gangplank is a short steep ramp: a soft putt rolls back down.
  Which cannon fires is a hash of the hole's seed and the tick the ball went
  in, so it looks random but replays exactly. Cannons fire at 8.5 units/s.
- From the second generator the ship flies a flag from a staff on its stern,
  run up (100 ticks), flown (300–480, per ship), run down (100) and changed
  at the foot (50), over and over. The black flag (three hoists in five) and
  the hatch fires you onwards; the red, back at you. Which is flown is a
  hash of the hole's seed and the count of hoists; what counts is the flag
  on the staff as the ball goes in.

## The lighthouse

From the second generator, one structure in six. A square stone base
(1.44 across, 0.8 high) stands 0.5 back from the tile's middle, on a
harbour wall (1.15 high) that runs from its back corners to the rails: on
the felt, nothing gets by. Its one door faces the tee.

- In at the door, the ball climbs for 150 ticks (1¼ s) and is let go from
  the gallery, 3.0 above the felt and 0.7 out from the middle, the way the
  lamp pointed as it went in the door (not where it has turned to since),
  level, at the speed that lands it 3.4 from the middle: about as far as
  the lighthouse (3.8 to its cap) is tall.
- The lamp turns at 0.5–0.8 rad/s, either way. Its beam is drawn reaching
  down to where it points, so what it shows as the ball reaches the door
  is where the ball will land: the putt can be timed.
- Pointed on, the ball clears the wall and lands on the next tile; pointed
  back, it lands back down the lane, for nothing; pointed off the course,
  it flies a rail and is out of bounds.

## Jumps

From the second generator, about one hole in six. On a straight tile whose
next tile is a corner (or the cup's tile): a flat run-up, a wooden kicker
(0.8–1.1 long, rising 0.22–0.4) to a lip with a hazard edge, and a chasm
from the lip to the tile's far edge, 1.3 to 1.9–2.4 across (wider later in a
round). The rails beside it stop at the lip.

- Too soft and the kicker sends the ball back down. Off the lip it flies,
  climbing as the kicker had it climbing; too short and it drops into the
  chasm, a stroke, and back where you putted from.
- Too hard and it flies the corner's far rail: out of bounds, the same.
  Straight on from the run-up, about 40–65% power gets over and stays.

## Rollers and moguls

From the second generator, and rarer than the rest: on a tile with nothing
else, about one tile in a hundred has rollers and one in fifty a mogul
field. Both are felt rolled into bumps that rise from the flat and meet it,
level and flat, at their edges; they keep the felt's green, and the light
shows their shape.

- **Rollers**: a band 3.2 long across the lane, rail to rail, of two or
  three whole sine waves (1 − cos), 0.08–0.11 high (up to 0.13 late in a
  round; three-wave rollers, curving more sharply, 70% of that). Too soft
  and the ball rolls back and settles in a trough; just right and it rolls
  up and down every wave; firm and it hops off the crests and still gets
  past; very hard and it is launched, and may fly a rail.
- **A mogul field**: a circle of radius 1.65 (half as big again as
  sand's 1.1, and always clear of the rails), of bumps 0.75–0.96 apart and
  0.12–0.19 high (more later in a round): two sine waves crossed, a bump on
  the middle, under a dome that falls to nothing at the edge. It turns and
  slows a ball, and can hold one in a dip.
- A ball leaves a crest when the felt falls away faster than gravity can
  follow it: speed² × the crest's curve > g. Coming down, what counts is how
  fast it meets the slope, not how fast it falls, so a ball skimming a
  crest's far side lands softly and keeps its pace.
- The felt can't hold a ball on a crest or its shoulder: the bumps always
  roll it down into a trough, and it is at rest only there.

## The cup and the flagstick

The cup is a real hole, as deep as a real one (4 in), lined white at the
top. A holed ball drops in to the bottom.

The flagstick is in for a putt from off the cup's square and taken out for
one from on it, as on a green. Which is settled as you line the putt up,
and stays so to the end of it, even if the ball drops. From the second
generator the stick is solid: 0.02 thick, 2.3 tall and dead (restitution
0.3), so a ball that strikes it often drops; on the first generator's
courses it is only drawn.

## In the air

Off a jump's lip or out of the lighthouse's lamp the ball flies, falling
with g = 18, the pull a ramp has.

- It clears whatever stands lower than it is high (rails 0.28 above their
  felt, posts, blades, gates, the lighthouse's base and wall); taller walls
  stop it.
- Over a rail is out of bounds wherever it comes down, even on the lane
  further on: a stroke, and back where you putted from. (The lighthouse's
  wall is no rail: over it is the way on.)
- Landing, it keeps 65% of its pace; falling faster than 3 units/s it hops
  again with a quarter of its fall. Below a chasm's lip by 0.6, it's gone.
- Off a roller's or mogul's crest it flies too (above).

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
- Rails are laid tile by tile, but where one tile's runs straight on into the
  next the ball meets them as one flat rail, not the rounded end of either.
- In the air and over water: see "In the air" and the water above.

## Generators

A day's course never changes: players share links and boards for days
already played. So a new kind of thing on the lane comes with a new
generator, and the generator is chosen by the day: the second (jumps, the
lighthouse, the ship's flag, water that varies and can be skimmed, rollers,
mogul fields, a solid flagstick, spinners and gates of varied length) lays out
the daily courses from #17 and the weekly tours from week #3, both starting
Monday 14 December 2026. Earlier days and weeks keep the first, exactly.
Free play takes the newest; a shared free round says which it was played
on. Rooms need everyone on the same version.

## Sharing

The card:

```
⛳ Putt Hippo #12 — 31 (−2)
🟩⬜⬜🟨🌟⬜🟩⬜⬜
https://hippoherd.com/putthippo/?s=k3v9q2xm
```

🌟 a hole in one, 🟩 under par, ⬜ par, 🟨 bogey, 🟥 worse.

The link carries only a short id (eight characters of Crockford's base 32).
The round itself waits on the match server under that id for three days,
then is deleted: the course (day, week, or seed and the generator it was
played on), the sender's name, and every putt with its angle, power, tick,
where it stopped and how it ended (a chasm or out of bounds ends as the
water does). If the server can't be reached, the card goes without a
challenge link. Links from before 1.0.2 carried the whole round
in their fragment (`#c=…`), and still open; they ran to thousands of
characters, and Messages stopped underlining them well short of that.

Whoever opens the link plays the same course against the sender's ball, as
a ghost. The ghost replays each putt at its tick and is then put where the
sender's ball stopped, so a last-bit difference in Math.sin between two
engines can never leave the ghost somewhere the sender wasn't.

## Multi-player

Rooms are Duel Hippo's, four-letter codes on the same Worker code, up to
eight seats. **Invite friends**, under the code, sends it (the share sheet
on a phone, the clipboard elsewhere) with a link,
`https://hippoherd.com/putthippo/?room=ABCD`, that opens the game on joining
that room. A round sends a few messages a minute, so everything goes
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
trim are all sized against the real ball, not a toy one. Sand and water are
painted, not flat: sand with grains and rake lines, water with ripples that
drift and a stone rim round every pool. Into the water, a plop.

## Later

- Course themes (night, beach, snow) chosen by the day of the week.
- Group boards for a room's regulars, as Duel Hippo keeps them.
- A hole editor, sharing a single hole by link.
- Achievements: first ace, a week's streak, under par on #n.
