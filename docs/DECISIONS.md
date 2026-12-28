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
- **Bare hands at night: 4 m of sight, not a light.** The player sees that far, but it does not count as lit, so the Kept are not held off by it.
- **A torch burns only in the hand**, day or night. It gutters for its last 15 seconds, then the next torch in the bag is lit. With none left the hand takes
  up the melee weapon that hits hardest, and the message names it.
- **The sun never goes lower than about 30 degrees**, or its shadows would cover the whole picture at dawn and dusk.
- **Work under way keeps the context button.** A held chop goes on until the tree is down, even if loose wood lies closer by then; only a threat
  interrupts it. Wood that is still coming down with the trunk already holds the button, so a held thumb collects it before it starts on the
  next tree, and it always lands where the player can reach it. And a hold that began as a blow never turns into chopping when the enemy hops
  back: the thumb has to come up first.
- **The target gets a light and dark line around it** instead of brackets on the ground, which were lost on sand and did not say which of two
  trees. It is drawn over everything, also over the player: in a forest something nearly always stands in front of what lies at the player's
  feet, and a line with gaps reads as noise. People keep the brackets. It needs a stencil buffer, which shares the four bytes that depth already had.
- **What cannot be done comes last and says why**: loose items with a full bag, rock without a pick. The button is dimmed and a tap explains.
- **A Watcher watches from 7–9 m, not 11–16 m, and retreats within 6 m, not 8 m.** On a 915x412 screen the picture reaches 11.7 m to the sides but only
  about 7 m up and down, so at the old distance it was in the picture 16% of the time and clear of the controls 7%. Fights are fought at 4–6 m, so
  watching stays outside that. The simulation does not know how the camera is turned, so a lookout is chosen to suit all four turns: at most 6.6 m
  along either diagonal of the map, beside a tree if there is a good one, and with few trees in front of it from any side. In 240 simulated games it
  is now in the picture 80% of the time and clear of the controls 71%: 85% if the player stands still, 74% if they gather, 52% if they never stop
  walking.
- **A new Watcher is put down in the middle of a tile where its body has room.** At a random point beside a cliff it could not take one step, and
  stayed there for good. Below a ledge that it cannot climb, a Kept wades round rather than wait at the last dry spot.
- **Blows of a group land at least 0.9 s apart**, about one dodge and its cooldown. One that is in reach while another arm is up stands ready until there
  is room. The more of them circle, the longer each one waits, so a big group is pressure and not a storm.
- **A fire keeps the Kept out unless they raid; a torch in the hand only makes them wait longer and farther off.** Otherwise carrying a torch would end
  every fight. By day light means nothing to them, and a Hollow never notices it.
- **A Kept that is down can be finished off, but only with a new press.** A thumb held down in the fight never does it. If nobody comes for ten
  seconds it dies by itself. An ally does not come near while the player stands over it.
- **A Breaker walks through hits** and only stops for one that lands after its own blow. It goes for whatever is in `sim.breakables`, which is empty
  until structures exist (#13, #21), and for the player if they hit it or stand in its way.
- **Taking water, eating, crafting and dropping make no noise that the Kept notice.** The design lists none, and a player beside a pond or in the
  bag should not be punished for it.
- **A Hollow goes to the place where the sound was**, not to the player, and swings there. It starts at the first sound after a silence, which gives a
  moment to freeze.
- **Who comes to the test island goes by the clock** (`VISITS` in `data/enemies.ts`): only the one Watcher for the first 160 seconds of a new
  game, then a Caller, a Breaker with a Watcher, a Hollow, and all three together, until morning. After ten seconds without any Watcher another one
  comes, whatever became of the last. The Hollow feels its way to a place about 7 m from the player and has heard nothing: whoever keeps still is
  safe from it. Attention replaces this (#18).
- **The mark at the edge of the screen also points at a Kept that is in the picture but in the dark**, because it is heard and cannot be seen.
- **A dry night without fire makes the player cold but does not kill; a night in water does.** Warmth settles at 80 by day and at 15 at night. A torch
  (+15) is just enough to stay out of the weak zone, and rain, water or the ridge take a night down to 0.
- **A low need is a label with a word**, in the place of its small gauge. One message and one sound tell what it does; they come again only after the
  need has recovered by 10 points, so that wading in and out does not repeat them.
- **Messages at the top take a limited height.** If long ones wrap in a phone's wide font, the oldest leaves early rather than cover the joystick.
- **A blow comes with a step in of up to 0.75 m, and Attack lights up exactly as far out as that carries.** The old step was a push that friction
  mostly swallowed, so about the last 0.6 m of the offer were air. Shortening the offer instead would have taken Attack away from fights that work
  today. For the fifth of a second until the blow lands, the player cannot walk out of its reach. The step is not taken after a Kept that hops back.
- **A press on wood that is still coming down is kept**, and the button is dimmed once everything there has been pressed for. The wood comes to hand
  when it lands, also if the player has walked on. Loose items can be picked up in the middle of a dodge or a meal too, so that no press on a bright
  button is lost.
- **A full bag is mentioned once for each heap** when the button goes on to something else beside it, and again if there has been room for it since.
- **All lamps go into a map of the ground, instead of the nearest seven with the farthest fading out.** Fading by rank would darken a ring of equally
  distant torches, and the rules would have had to follow it. With the maps no lamp is ever left out, so the picture and `isLit` cannot disagree,
  and twenty lamps cost the shader as much as one. Lamps near each other share one direction for shading and flicker as one.
- **The sun stands still while the player does**, and catches up at 0.008 radians for each metre walked. Moving it in small steps would only have
  made the shadow edges twitch now and then instead of all the time.
- **The map has no gap that the player fits through and a Kept does not.** `shutCracks` moves two trunks or rocks up to a few centimetres together.
  Behind such a pair at 39, 19 a player was out of reach for good.
- **No migrations before there are saves.** Until #15 nothing is ever stored, so a change to the shape of `sim.state` gets no version bump, migration
  or fixture. #15 sets the first version, and the rule in `CLAUDE.md` applies from there.
- **Fresh water is taken into the bag, not drunk at the edge**, so that it can be boiled later and drinking works like all other food. The sea gives nothing.
  The test island has a pond for it, which is marked as fresh on the map (`Area.fresh`).
- **Crafting takes no time.** It happens in the bag, which pauses the game (#12), so a wait would only be a wait. If the bag has no room, nothing is used up.
- **Eating breaks off work on a tree, but not a blow.** A press during a blow or a dodge is kept and carried out when it ends. A meal that is broken off is
  not used up. The quick button does nothing during a meal, and neither does Use in the bag for the same item, so that a
  double tap does not cost two bandages. Another item chosen in the bag is no double tap: it comes next.
- **What the player puts down stays down** until they have stepped away from it, or press the button. Otherwise it would jump back into the bag.
- **With a satchel gone, whole stacks fall out** until the rest fits, key gear last. Nothing is lost.
- **At night a bow only takes aim at what can be seen**, by its own light, a fire or the player's. The health bar of a Kept that was hit goes out in the dark too.
- **A decoy cannot be used until #28**, which makes the Kept go and look. Using it now would only waste it.
- **Eating from the bag closes it.** Eating takes a moment of play in which one can be hit, so it cannot happen while the game is paused. For a second
  helping there is the quick button. Everything else in the bag happens at once and leaves it open.
- **Drop puts down the whole stack**, because only that makes room. Key gear has no Drop button: what lies forgotten somewhere could make the game
  unwinnable. The simulation would still allow it, for a satchel that is lost. Afterwards nothing is chosen, so that a double tap costs one stack.
- **The recipe list is sorted again only when Make is let go** and something else has become possible. The panel stays on the same recipe, so nothing
  moves under the thumb. Holding Make goes on making, except for things that do not stack: a second axe by accident would cost too much.
  A tap on anything else ends the hold: what is held was meant for the recipe that was chosen when it began.
- **The back gesture closes the bag.** Phones that leave full screen first show the pause page instead, since only a tap can bring full screen back.
- **The island is drawn in letters and shapes, not generated.** Noise only roughens edges and scatters small things. The regions are drawn a little
  larger than they need to be, because at a run of 5 m/s the way across is half a minute, and something to gather lies within 9 m everywhere.
- **The sites for a base stand two steps above the land around them, with two ramps each.** A body climbs one step, so the shelf itself is most of the
  wall. There is one in every region but the Pale Orchard, which is not meant for staying.
- **Wreckage is a new thing to gather** (a scrap, sometimes wood, back after three days). Before, scrap only came out of crates, which take eight days, and
  a few recipes would have had to wait for them.
- **Every landing point has wood and stone around it and no cave mouth within 15 m.** There is one in each of the five regions, so that a new survivor can
  come to any of them.
- **The beacon is a slow red pulse every three seconds, also as a glow at the edge of the screen on the side of the mast.** The camera sees 23 m of an
  island of 170, so a light far away could never be in the picture. It shows only at night and is large, soft and slow, unlike the marks for the Kept.
- **The map page zooms to what is known** instead of showing an empty frame as large as the island: that would give away its size, and the first few steps
  would be a dot. It is turned like the camera, so that up on the map is up on the screen, with an N for north.
- **Two marks under one thumb:** a second tap on the map goes on to the mark beside it. Back and Next go through all of them.
- **Until attention (#18), who comes on the island goes by region and hour** (`data/regions.ts`): nobody in the first four minutes, then a Watcher after
  45 to 80 quiet seconds, two in the Pale Orchard after 25, and larger parties by night from the second day on. Whoever is left 45 m behind is forgotten.
- **A Kept that finds no way to the player in six tries stays away.** Looking on would cost time in one tick, and only somebody who is shut off is that hard to reach.
- **"Go in" at a cave mouth only says what is in the way** until the caves are there (#24, #25).
