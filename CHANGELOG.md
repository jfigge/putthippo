# Changelog

One line per change, newest first: add it under Unreleased in the
commit that makes the change. `make release VERSION=x.y.z` turns Unreleased
into that version's section, and hippoherd.com shows every version from 1.0.0.

## Unreleased

## 1.2.0 — 2026-12-05

- A sky: blue overhead paling to the horizon, the sun where the light comes from, and clouds drifting beyond the trees
- A soft shadow under every ball, which under a ball in the air shows where it will come down
- Confetti when a ball drops (a great deal more for a hole in one), a splash into water, sand kicked up, dust on landing, and a jolt from the cannon and the volcano (not with reduced motion on)
## 1.1.2 — 2026-12-04

- New from course #17 and tour #3 (Monday 14 December): the yawning hippo, which swallows a ball when its mouth is open and bumps it away when shut
- New from course #17 and tour #3: the loop-the-loop, which wants a firm putt to go round and rolls a soft one back out
- Rooms: every player needs this version, since Free play courses now have the new obstacles
- Tests: how putts roll on third-generator courses is pinned, now that course #7 has been played
- Match server: a request's body is no longer read past the size it may be
- Scores: a score left waiting from another day no longer shows that day's board as today's
- Title screen: the hole behind it moves at the game's speed on every screen, not half speed at 60 Hz
- Keyboard: Space putts without also pressing a HUD button that was clicked last
- A long session no longer builds up memory from belts, the blimp, the coaster's car and faded scenery
- Today's course and the week's tour change at midnight in a game left open, once back at the title
- Sound: comes back after a call or time in the background, and plays for a guest in a room on iPhone
- Pause: switching away while paused stays paused; About closed with Escape plays on; Play again after pausing on the last drop isn't frozen
- Multi-player: joining twice with Enter and Go takes one seat, not two
- Multi-player: a putt for a tick far ahead, or with power out of range, is refused or put right
- Multi-player: a ball the organiser says isn't holed can be putted again
- Multi-player: putts for the next hole are kept if this machine hasn't started it yet (a hidden window)
- Multi-player: a player who leaves stays gone when a late putt rolls the hole back, so the hole can end

## 1.1.1 — 2026-12-04

- Releases: `make release` also builds the Mac App Store package and uploads it to App Store Connect
- Third generator: today's course from #7 and the weekly tour from week #1; Free play takes it
- Longer holes (9–15 squares), in shapes of their own: long straights, switchbacks and S-bends
- Fewer repeats: a round leans away from what it has laid out; one blimp hole a round at most, its loop of varied size
- Busier holes, but not crowded: about six things a hole, and now and then two on one square (posts and sand, a gate before water)
- Cambered squares, bowls, and tunnel pipes: an orange drain against the rail in the first half of the hole (chevrons point into it) takes you under the lane and out of its twin in the rail of the last square but one
- Pirate ship: its flag changes about twice as often (new courses)
- Conveyor belts: a square in the middle of the lane grips the ball and throws it off the end at the belt's speed plus its own; one running back toward the tee can be beaten with a firm putt, or gone round
- Volcanoes: roll into the crater and a second later it erupts, throwing the ball out whichever way it likes
- Moguls twice as high (new courses)
- Roller coaster: board from the corner's side rail, ride out over the grass and round a loop-the-loop, or go the long way round
- Blimp ramp: the felt rises where the ramp is drawn (new courses)
- Multi-player: rooms need the same version (protocol 4)
- Camera: swings round behind the ball as it's putted, on a touch screen too
- Power: the meter is a share of a full putt's roll, so half the meter rolls half as far
- Multi-player: a ball that stops as it hits another clicks once, not over and over
- DESIGN.md: rollers, moguls, the flagstick, the windmill's sails, invites and the rest of 1.1.0

## 1.1.0 — 2026-12-04

- Multi-player: Invite friends sends the room code, with a link that opens on joining it
- Rails: a ball meets them flat where one square's runs into the next
- DESIGN.md and CLAUDE.md: the second generator and what it brings
- `tools/codes.mjs` and OBSTACLE-CODES.md: Free play codes that show each obstacle
- Desktop app: an Edit menu, so copy and paste work in text boxes
- Course code box: a pasted code is found in whatever came with it; a bad one is flagged
- Sliding gates: 70-100% long on new courses
- Windmills: big tapered sails on every course
- Flagstick: solid on new courses, taken out while the ball lies on the cup's square
- Rollers and mogul fields: bumpy felt the ball can settle in or hop off (new courses)
- Spinners: a ball stopped within reach stays in play; new courses' blades 60-100% long
- Into the water with a plop, not a splash
- The cup is a real hole the ball drops into
- Door arches: the felt runs into the doorway, no more flicker
- Sand and water textures
- Water: varied sizes, against a rail, and a fast ball skims across
- Lighthouse: in at the door, out of the lamp the way it pointed as the ball went in
- Barns: a faint glow round the doors that lead on
- Pirate ship flag: black fires onwards, red back at you, hoisted and changed as it goes
- Jumps: a kicker over a chasm; too soft drops in, too hard flies the far rail
- Shared Free play rounds carry their generator (sF00DCAFEg2); room protocol 3
- A second generator for day #17 and week #3 on: new obstacles behind gen >= 2, older courses unchanged
- Store notes: 1.0.2 released, listing corrected for it

## 1.0.2 — 2026-12-03

- Short challenge links: a shared round waits on the match server for three days, so the link stays short enough to tap

## 1.0.1 — 2026-12-02

- Ready for the App Store: store builds and listing

## 1.0.0 — 2026-12-01

- Match the iOS project's Capacitor pin to the lockfile (8.6.3)
- `make ios` on a phone says whether the build, the install or the launch failed
- A weekly tour left part way picks up later that week; aim down the sights; what's in the way fades
- The Mac app, built for the Mac App Store
