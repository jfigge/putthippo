# Putt Hippo — App Store listing

What goes into App Store Connect for both platforms, iPhone and iPad and the
Mac (STORE-PUBLISHING.md, sections 1–3). One record, `com.putthippo.app`,
holds both, and the text below fits both. Each field's limit is in brackets.

## App name [30]

Putt Hippo

## Subtitle [30]

New 3D mini golf every day

## Promotional text [170]

Nine new holes every day, the same for everyone. Putt past windmills, pirate ships and rope bridges, then send your card and dare your friends to beat it.

## Description [4000]

Putt Hippo is 3D mini golf with a new course every day. Press on the ball, pull back like a catapult and let go. Nine holes, the same for everyone, and your first round of the day is the one that counts.

FOUR WAYS TO PLAY
• Today's course: nine new holes each day. Keep your streak going and take a place on the daily board.
• Weekly tour: eighteen harder holes, new every Monday. Play it as often as you like; your best round of the week counts.
• Free play: a course nobody has played yet, or the one in a friend's code. 9 or 18 holes.
• Multi-player: up to eight friends on one course, all putting at once.

ONE GESTURE
Pull back from the ball: the further you pull, the harder the putt. Pull back to the ball to change your mind. Drag anywhere else to look around, see the whole hole from above, or zoom in down the line for a finer aim.

THINGS IN THE WAY
• Windmills whose sails shut the middle door as they pass.
• Houses and red barns with doors that lead on, or send you back down a drain pipe.
• A pirate ship that fires your ball out of one of its cannons. Not always forwards.
• Rope bridges with nothing to stop you rolling off.
• A blimp that ferries your ball across the pond, if you catch it at its dock.
• Ramps, spinners, sliding gates, bumper posts, sand and water, with hippos grazing alongside.

SEND YOUR CARD
Every round ends with a card: a square for each hole, and a short link to your round. Whoever opens it plays the same course in their browser against your ball, rolling as you putted it. Links last three days.

EIGHT AT ONCE
Make a room and give your friends its four-letter code. Everyone putts at the same time, balls knock into each other, and the standings show after every hole. Play Today's course or a new one with friends on iPhone, iPad, Mac or in a browser. Quick chat has eight set lines, and nothing else can be said.

MADE FOR EACH DEVICE
• iPhone and iPad: put your thumb on the ball, pull back and let go.
• Mac: the mouse, or the keyboard. Arrow keys to aim and set the power, Space to putt, hold Shift to zoom in and aim finely, V for the view from above.

No account, no ads, no tracking. Today's course, the Weekly tour and Free play work offline. The boards ask only for three initials.

## Keywords [100]

minigolf,putter,putting,course,daily,windmill,multiplayer,friends,challenge,crazy,ball,family,hole

## URLs

- Support URL: https://hippoherd.com/putthippo/about/
- Marketing URL: https://hippoherd.com/putthippo/about/
- Privacy policy URL: https://hippoherd.com/putthippo/privacy.html

## Category

Games: Sports (primary subcategory), Puzzle (secondary)

## Copyright

2026 Jason Figge

## What's New [4000]

Not asked for on a first version. For later ones, the release's changes in a line or two.

## Age rating

The questionnaire as the game is. The expected result is **13+**, from the contests answer; 4+ and 9+ are what the rest would give. You sign for these answers, so the four marked **decide** are yours to confirm; each says what it rests on. Read Apple's own definition beside the question in the console as you go.

| Question | Answer | Why |
| --- | --- | --- |
| Parental controls, age assurance | No | There are none. |
| Unrestricted web access | No | Links in About open the system browser. |
| User-generated content (**decide**) | Yes | The cautious answer. Apple means broad distribution of what users make: initials are on public boards, and a shared round, with a free-text name, is open to anyone with its link for three days. Yes alone is still 4+. |
| Messaging and chat (**decide**) | Yes | Players in a room can send each other eight set lines. Nobody can type or speak. |
| Advertising | No | |
| Profanity, horror, alcohol, tobacco and drugs, medical, sexual content, nudity | None | |
| Cartoon or fantasy violence | None | Nobody is hurt; a ball falls in the water. |
| Realistic violence | None | |
| Guns or other weapons (**decide**) | Infrequent | The pirate ship's cannons fire a golf ball, at nobody, but Apple counts any depiction of a weapon. 9+ by itself. |
| Simulated gambling, gambling, loot boxes | No | |
| Contests (**decide**) | Frequent | Apple's definition takes in competing for rankings, and there is a new board every day and every week. No prizes, no entry. This is what makes it 13+; Infrequent would leave it at 9+. |

Names (up to 12 characters, in a room and on a card) are free text and aren't checked for rude words. They show only to people with the room's code or the card's link.

## App Privacy

From privacy.html, the policy of record (STORE-PUBLISHING.md, section 1.6). Data is collected: **Yes**.

- **Identifiers ▸ User ID:** the random player id. App Functionality; not linked to identity; not used for tracking.
- **User Content ▸ Gameplay Content:** the initials and strokes on the daily and weekly boards, and each shared round, with the name on its card, kept for three days. App Functionality; not linked to identity; not used for tracking.

Room names and putts pass through the match server without being stored, so they aren't collected in Apple's sense.

## Screenshots

All landscape: the game is landscape only.

| Device | Size | Folder in `store/PuttHippo-AppStore/` | Required |
| --- | --- | --- | --- |
| iPhone 6.9" | 2868 × 1320 | `iphone/` | if the 6.5" set is left out |
| iPhone 6.1" or 6.3" | 2622 × 1206 | `iphone-6.3/` | yes |
| iPad 13" | 2752 × 2064 | `ipad/` | yes (the app runs on iPad) |
| Mac | 2880 × 1800 | `mac/` | yes |

The same six on each, named `<device>-N-name.png`. Upload in this order, not by their numbers, since the first ones show in search results:

1. `2-windmill`: the tee shot at a windmill
2. `5-bridge`: a rope bridge
3. `4-ship`: the pirate ship
4. `6-overhead`: a whole hole from above
5. `3-aim`: down the sights
6. `1-title`: the title screen

`iphone-6.3/` is `iphone/` resized, the two screens being the same shape to within a tenth of a percent. After retaking `iphone/`, remake it:

```sh
for f in store/PuttHippo-AppStore/iphone/*.png; do
  sips -z 1206 2622 "$f" --out "store/PuttHippo-AppStore/iphone-6.3/$(basename "$f")"
done
```

`overview.png` is a contact sheet for looking over the set; it isn't uploaded.

## App Review notes

Sign-in required: **No**.

iOS:

> No account is needed. Tap Today's course on the title screen to play: put a finger on the ball, pull back, and let go to putt. Drag anywhere off the ball to look around; AIM zooms in and VIEW shows the whole hole. Everything but Multi-player can be played alone. To try Multi-player, tap Make a room and then Start (it can be started alone), or join its four-letter code from a browser at https://hippoherd.com/putthippo/. Players in a room can send only eight set messages; there is no typed or voice chat.

macOS:

> No account is needed. Click Today's course on the title screen to play: press on the ball, drag back, and let go to putt. On the keyboard, the left and right arrows aim, up and down set the power, Space putts, Shift zooms in to aim, Q and E turn the camera, V shows the whole hole, and P or Esc pauses. Everything but Multi-player can be played alone. To try Multi-player, click Make a room and then Start (it can be started alone), or join its four-letter code from a browser at https://hippoherd.com/putthippo/. Players in a room can send only eight set messages; there is no typed or voice chat.
