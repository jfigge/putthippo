PuttHippo – Realism and phone putting
Feature spec for the jfigge/putthippo repo. Put it in the features/ folder.
Commits
• Implement this spec one numbered section at a time, and commit each section on its own once it works.
• Give each commit a clear one-line message, for example Scale ball and cup to real proportions, Thin obstacle and building line art, Lengthen generated holes, Add edge auto-zoom to phone putting, Measure putt power in course distance with a cap.
1. More realistic look
The game currently looks too comical and kiddie. Make it more realistic without losing its clean, low-poly style.
• Ball size: shrink the ball to real proportions. A golf ball is 1.68 in across and the cup is 4.25 in, so the ball should be about 40% of the cup's width. Scale the cup to match.
• Line art: make the buildings, walls and obstacles less thick and chunky, with thinner outlines and slimmer walls and edges.
• Hole length: make the generated holes noticeably longer, closer to real mini golf (roughly 20 to 40 ft a hole). Keep the difficulty building towards the ninth hole.
• Check the daily seed still produces a fair, finishable course at the new scale.
2. Whole-course view
• Keep the button that shows the whole course. Make sure it frames the longer holes properly.
3. Phone putting: edge auto-zoom
Problem: on a phone, pulling back to aim runs out of room at the edge of the screen, so power stops there.
• While pulling back, if the finger reaches the screen edge and stays there, the camera slowly zooms out so the drag can keep getting longer.
• If the finger moves back off the edge, the zoom stops and the camera holds that wider view. The finger can then move forward again for a softer putt, keeping the wider view.
• So a player can drag to the edge to widen the view, then ease forward to set a gentler shot.
4. Putt power
• Measure the pull-back in course distance, not screen distance. Once zoomed out, the same finger movement covers more of the course and gives more power.
• Putts have a maximum power. Past that point the finger can keep dragging and the camera can keep zooming out, but the power bar stops rising.
• Show the power bar clearly, including when it's hit the maximum.
5. Weekly tour
• A harder 18-hole course, new each week and the same for everyone, made from a seed based on the week.
• Play it as many times as you like. Your best score of the week counts.
• A week-long leaderboard. Reuse DuelHippo's Cloudflare Workers server and its high-score approach: three-letter initials plus a hidden per-player GUID, showing the top 10 and the player's own rank.
• The daily course stays as it is.
6. Multiplayer ball collisions (lockstep)
• Everyone in a room keeps putting at the same time, and balls can now hit each other mid-roll.
• Lockstep: each putt is sent to the room as its direction, its power and a shared physics tick. Every device runs the same simulation itself. The server only relays these small messages.
• Input delay: each putt starts a few ticks after the tick it was made on, on every device, so it arrives everywhere in time and collisions happen at the same moment for everyone.
• Determinism: the physics uses a fixed timestep, fixed processing order and no randomness during play.
• Correction: to cover tiny floating-point differences between devices, one authority device (the room creator) sends the final ball positions once all balls stop, and everyone snaps to them.
• Ghost balls from challenge links stay as they are, and don't collide.
7. Quick chat
• No open voice or text chat (to avoid user-generated content and the moderation that comes with it). Use quick chat instead, in multiplayer rooms only.
• A chat button opens a row of eight preset messages along the top of the screen. Tap one to send it to the room. It shows briefly by the sender's name or ball.
• Starter set (easy to change later): Nice shot!, Oops!, So close!, Lucky!, Watch this, Get out of my way!, Well played, Good game.
• Messages are sent as a message number only, not as text.
• Put quick chat behind a hidden build-time flag read from an environment variable such as QUICK_CHAT. It defaults to on, and can be turned off by setting it in the GitHub repo's Actions variables, which the CI build reads to decide whether quick chat is included. It's not a user setting.
8. Acceptance checklist
[ ] Ball is about 40% of the cup's width
[ ] Buildings and obstacles look slimmer, with thinner outlines
[ ] Holes are clearly longer, and daily courses are still fair
[ ] The whole-course view frames the longer holes
[ ] Holding a finger at the screen edge zooms out smoothly
[ ] Moving off the edge stops the zoom and keeps that view
[ ] Power follows course distance and stops at the maximum, while zoom can carry on
[ ] Desktop mouse putting still works
[ ] A weekly 18-hole tour can be replayed, and the best score shows on the weekly leaderboard
[ ] In a room, simultaneous putts collide the same way on every device
[ ] Ball positions match on every device after each shot
[ ] The chat button shows eight preset messages, and a tap sends one to everyone in the room
