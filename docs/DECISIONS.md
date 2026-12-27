# Decisions

Small choices made without asking. Newest last.

- **Run is full joystick tilt**, not a button: the prompt allows only three small buttons.
- **Key gear order** is machete → steel pick → filter mask, one per cave, so caves open in sequence and each gives a use for the last.
- **Lantern** is found, not crafted, and has no fuel. Darkness should be a planning problem once, not a chore.
- **Holding cells are in the first cave**, the easiest one, so capture is survivable by a player who has seen nothing else.
- **TypeScript 6.0**, not 7: `typescript-eslint` does not support 7 yet.
- **CI does not deploy.** Deploys run from the working session so that no Cloudflare token is stored in GitHub.
- **Separate Workers** `still-transmitting-preview` and `still-transmitting`, each with its own D1 database.
- **Clues are only in caves**, and the Kept include castaways beyond the expedition: both from an independent check of the design against the prompt.
- **Site files are embedded** in the Worker script instead of using Workers static assets. The asset upload uses its own short-lived
  token, which the cloud session's credential proxy replaces, so it always fails there. Embedding keeps one Worker and one deploy command.
- **Texture budget 24 → 72 MB, because the old figure was measured wrong.** It assumed one sample per pixel and one shadow texture. The canvas has
  four samples of colour and depth, and three.js pairs the shadow depth with a colour texture. The same picture that was counted as 20.5 MB really
  asks for 70 MB. Nothing drawn got heavier. Meeting 24 MB would mean about 1.2 pixels per CSS px, or no antialiasing and a smaller shadow map.
- **Losing the graphics context pauses the game**, so that nobody is attacked behind a blank screen or in the moment that the picture returns.
  A page stays up until the picture is back, and only a tap starts the world again. The browser may never give the context back (Chromium refuses
  after a second graphics crash within about two minutes), so the game also tries a new canvas for the same game every five seconds.
- **A Watcher watches from 7–9 m, not 11–16 m, and retreats within 6 m, not 8 m.** On a 915x412 screen the picture reaches 11.7 m to the sides but only
  about 7 m up and down, so at the old distance it was in the picture 16% of the time and clear of the controls 7%. Fights are fought at 4–6 m, so
  watching stays outside that. The simulation does not know how the camera is turned, so a lookout is chosen to suit all four turns: at most 6.6 m
  along either diagonal of the map, beside a tree if there is a good one, and with few trees in front of it from any side. In 240 simulated games it
  is now in the picture 80% of the time and clear of the controls 71%: 85% if the player stands still, 74% if they gather, 52% if they never stop
  walking.
- **A new Watcher is put down in the middle of a tile where its body has room.** At a random point beside a cliff it could not take one step, and
  stayed there for good. Below a ledge that it cannot climb, a Kept wades round rather than wait at the last dry spot.
