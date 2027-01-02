# Still Transmitting: game design

This expands section 2 of `PROMPT.md` into exact rules. Numbers are starting values; the
live values are in `src/data/`, and that is where to tune them. **Rules** may not change
without a `needs-noah` issue. **Numbers** may.

Units: 1 tile = 1 m. Times are real seconds of play unless stated. `0–100` meters unless stated.

## 1. Story

Eleven years ago Dr. Imogen Vale led five people to an uncharted island to study a lichen
that glows and, when it glows, emits faint radio pulses. They called it **the Choir**. People who sleep near it
stop ageing, stop speaking, and start listening. Her crew changed one by one, and so did others before and after them:
castaways, a salvage crew, sailors who came to help. They are **the Kept**: still wearing waxed jackets, headsets, survey vests
and life jackets, lichen grown through the seams.

Vale found that a steady carrier wave keeps the Choir drowsy and the Kept slow. So she has kept
the beacon on for eleven years. It was never a call for help. Her voice was once on it, saying *do not come*,
but the modulator failed in the second winter and only the carrier was left. To everyone else a
bare carrier is a distress beacon. Her warning is what lured the flotilla, and the player, here.

**Final choice**, at the root in the Choir chamber, once the engineer sits:

- **Silence it.** Cut the beacon and burn the root. The Choir dies and Vale, who is half Choir by
  now, dies with it. Nobody will be drawn here again. Afterwards, on the island: the Kept are
  leaderless, attention gains are halved and raids are at most 3 strong.
- **Keep transmitting.** Fit the modulator (the player finds it as story progress) so the beacon
  finally carries her warning. Vale stays to tend it. Afterwards, on the island: the Kept are as before, but
  the beacon mast area is a safe zone and Vale's warning repeats there as on-screen text over a generated signal tone (no speech).

Either way the player leaves by the flotilla tender moored in the sea cave behind the chamber, credits roll,
and they may then keep surviving on the same island. "The choice" and "Afterwards" below say how.

Tone: spare, damp, lonely, a little dry. The Kept are colleagues who did not get to leave.
Never tribal: no masks, bones, totems, face paint, chanting villages, spears or huts.

### The choice

**Where.** The button in front of the root says "Decide" once the engineer sits, and always needs a press of its own. It opens a page, and the world stands still. Vale can be asked first, and as often as one likes.

**The page** says what each choice does, in three short sentences each (the second page says it in full), on two cards of the same size, colour and distance from the thumbs. Nothing is chosen beforehand. Which of the two is on the left goes by the game, so half of all players find them the other way round, and the place says nothing about which is right.
"Not yet" is on every page of it, always in the same place. It leads back to the room, and nothing has happened.

**Two steps.** A tap on a card only opens the second page. That one says the same once more in full, that it cannot be undone, and has the button that does it: in the row below, and on the other side of the screen from the card that was tapped, so away from that finger. "Not yet" stays between the thumbs. Both ends have the same button in the same
colour. After each page has been drawn it does nothing for 0.35 s, and a finger that was down before does not count, so neither a double tap nor a held button can go through. A game that is closed on either page has chosen nothing.

**Without the modulator** both cards are there all the same. The second page of "Keep transmitting" then says where the modulator is instead of asking: in the Sump, in a box and whose, in the bag of somebody who fell, on the ground, or with one of the Kept, and in which part of the island or which cave. "Lead me there" lets the signal
and the goal in the journal lead to it, over whatever gear that takes, until it is in the bag, and then back to the root. The choice waits. Fitting it uses it up.

**It is saved before anything is shown.** The tap on the last button changes the world and writes the save, and only then the scene begins. Whoever closes the game in the scene sees that scene again from its beginning; whoever closes it on a page after it finds that page.

### The two endings

Made of what is true in this game (`src/data/endings.ts`): the survivor as they look, the hour and the weather outside. Neither shows blood or a body. One tap on "Skip" leads to the credits.

| Shot | s | Silence it | Keep transmitting |
|---|---|---|---|
| 1 Root | 5 | The survivor at the root. The four relays fail one after another, each with its sound, and it gets dark. Then a fire comes up at the root | The relays run, as they were left, but dimly. The survivor bends over the root with the modulator. Then they get brighter, one after another, and all of them beat together |
| 2 Vale | 5 | By the light of the fire Vale, who could not leave her place for eleven years, comes to where Tobias sits, and sits down beside him. The survivor stands there, and then goes | Vale stands in her tangle as before. She looks up at her own words, the first line of the warning over the signal, and raises a hand as the survivor goes |
| 3 Boat | 4 | The way out: a narrow basin among the rocks, open to the sea, and a small orange tender. The light of the fire in the mouth of the cave goes out while the survivor casts off | The same. The cold light of the relays beats in the mouth |
| 4 Sea | 5 | The island from the sea, at the hour and in the weather of the game. The mast is dark, and there is no sound but water and wind. The tender goes away from it | The same, with the lamps of the mast beating, and the next line of the warning over the signal |

19 s each. Less flashing: the relays go out and come on slowly, and the lamps shine steadily.

**The warning** is text, over a tone that is made by code. Nobody speaks. On the island it is the same few lines, which are in `src/data/after.ts`.

**The credits** are one page: the day, who decided what, the last three survivors who came before and how long they lived, the notes found, what the game is made with and under which licence. One tap ends them. They can be read again from the settings, under Picture, without the numbers of the game for whoever has not finished it.

### Afterwards

After the credits a page says once what is different now, and offers to go on on the island. **How they come to be there again:** the tender holds one person and a little fuel, and beyond the rocks there is only open sea. They turn it round. They come ashore at the landing that is nearest to their base, or at the first one of the game without a base.
No time has passed, all that they had is with them, and all that they have built stands. The first minute is quiet, as after coming out of a cave.

| | Silence it | Keep transmitting |
|---|---|---|
| The mast | Dark and silent for good. No glow, no signal in the radio | Its lamps beat as before. Within 14 m of it is a **safe zone** |
| The Kept | Nobody leads them. Whatever adds to their attention counts half. A raid is at most 3 strong, and a Caller calls nobody to it. The rest is as before | As before, but none of them goes into the safe zone. Whoever is after a player who goes in there gives up and goes away. If a raid comes for somebody who is in there, it is over for that night. What is built in there is left alone, also when nobody is there to see |
| The last room | The root is dead: no light in it, nor in what grows on the walls of this room, no breath, no spores from its pores. In the rooms before it some of that still shines. Vale is gone. The engineer sits | The relays are bright. Vale is there and talks. The engineer sits |
| Heard at the mast | Nothing | The warning, one line every 30 s, as text over its tone, with a mark towards the mast that is no arrow |
| The journal | Says what was decided, and that nobody will come after this light again | Says what was decided, and that the mast is safe |

- **The spores before the mouth** of the last cave stay in both, and so does what grows in the others: that takes longer to go than anybody will be there.
- **Decided once.** The next survivor finds the world as it is, is told in one message after coming ashore what was decided and by whom, and nothing asks again. The root has no button any more.
- **Permanent death** changes nothing about any of this. If somebody falls in the fight, or between the fight and the choice, the next one finds the last room as it was left (section 11), and the modulator by its place (section 7, rule 8).
- Being taken alive, the cell, ruins and records go on by the same rules as before. There is no more to find out, only days to be lived. A new game can be started from the page after the credits and from the pause page as always.

### The opening

A new game begins with a short scene (`OPENING` in `src/data/scenes.ts`, played by `src/render/scenes` and `src/ui/scene.ts`). It tells the premise and nothing else: who went there, that a light went on for years,
that others followed it, and what the sea did. **Everything above this heading is for later and may not be told or hinted at in it:** what the beacon is for, what became of Vale and her people, how many they were,
when it was, and that there is anything to choose. Her people are seen in field gear of a kind that none of the Kept wears.

The pictures tell it. The words are there for the name, and nobody needs them to understand.

| Shot | s | Seen | Moves | Heard, and what is seen doing it | Words |
|---|---|---|---|---|---|
| 1 Landing | 7.5 | A bay in the morning, green and empty. A blue launch with a white wheelhouse, three people in it: a woman with red hair and a light coat, one in green, one in blue | The launch runs up the beach. She goes ashore first and looks at the land with a hand over her eyes. The others carry cases | Sea, breeze; the keel on the sand; steps; a case put down | "Dr. Imogen Vale, a field biologist, landed on an island that is on no chart." |
| 2 Beacon | 8.5 | A hill at dusk: a red and white mast, two tents, a table with a radio, cases | The lamps of the mast flash and all three look up. Then she lights a lantern and walks away into the trees, and one of them looks after her. The light of the lantern goes with her | The ping of the beacon with each flash; the click of the lantern; her steps, fainter and fainter | "She put up a radio beacon." "Then nobody heard from her again." |
| 3 Years | 7.5 | The same hill. Nobody is there any more | Days and nights run over it. Bushes, ferns and young pines come up in the camp. One tent falls in, then the other. The beacon flashes as before | The same ping; canvas that comes down | "The beacon went on, year after year." |
| 4 Flotilla | 8 | The open sea at night. Four small orange boats, a lamp and one person in each. Ahead of them a dark island with the red light on it | The boats make for the light. Clouds come up | The same ping; bows in the water | "This spring, volunteers went to look for her. They steered by its light." |
| 5 Wreck | 7.5 | Black rocks before a beach, rain, breakers | The first boat strikes a rock and breaks in two. One half stays on the rock, the other goes under. The second is thrown on its side, the third turns over. Everybody is in the water in their orange vests, and swims for the beach. It goes dark | Sea, rain; wood that breaks; people who fall into the water; the sinking half creaks | "The sea took every boat." |
| 6 Waking | 5.4 | The shore of the game itself, close: the survivor on their belly, planks, a ring and a scrap of orange cover beside them | Eyes open, fall shut and open again. The water runs back. They push themselves up, kneel, stand and turn, while the picture draws back to where it is in play | Sea; the water; their clothes; a step | None. The name of the survivor and that of the place come up in play, as always |

Together 44.4 s, of which 39 are the opening. **Waking up** (`WAKING`) is the last of it and also a scene of its own: every later survivor begins with it, wherever they land, at whatever hour and in whatever weather, and as the person that they are.
What the sea left lies on the nearest level spot, stays there until the player has gone away, and is of no use.

- **The game stands still in a scene.** Nothing happens to anybody, no need falls and no time passes. A game is the same with and without its scenes.
- **"Skip"** is there from the first moment to the last, in the corner of the thumb that hits. It leads straight into play, past the waking as well. Nothing that one needs to know is only in a scene. A tap elsewhere makes the button stand out for a moment and does nothing else.
- **A call, a turned phone, a lost picture or leaving full screen** stops it at that moment. "Go on" goes on from there.
- **It is seen once.** Whoever closes the game in the middle finds the pause page, and "Continue" goes on with the shot in which they were. Once it is over or skipped it does not come back. The title has "See the opening" from then on.
- **Less flashing:** no days run by in shot 3 and only the plants grow, the beacon shines steadily, and every picture comes out of the dark in two seconds. **Less shaking:** the blows against the rocks do not shake the picture.
- It works without sound: everything that is heard is seen. Nobody speaks.
- **The first time in each cave, and at the beacon** (#138), there is a short look at the place, without words: 4.4 s into the dark of the cave, and 6 s up along the mast, at the hour and in the weather of the game. Each comes once in a game (`DECISIONS.md`).

## 2. Time

| | |
|---|---|
| Full day | 480 s |
| Daylight | 330 s, including 30 s dawn and 45 s dusk |
| Night | 150 s |
| New game starts | 40 s into the day (early morning) |
| Sleep | Allowed in a shelter from dusk on, not while enemies or a boar that is after the player are within 14 m, nor while raiders are at the base or on their way back (section 5). If those who are near cannot get in and will go, the button says so. Skips to dawn. Needs fall by 60% of the awake rate. Lying down takes 1.2 s. A need that hurts too much wakes the player. |
| Sleep attack chance | watch 0%, scout 10%, probe 35%, raid 70%. Halved if the shelter is enclosed: nobody can walk up to it, because of walls, gates and cliffs. An attack wakes the player partway through the night, with the first attacker 18 to 26 m away and the others beside it. One a night at most, and getting up in between does not change the chance. |

## 3. Survival needs

| Need | Falls from 100 to 0 in | Weakens below 25 | At 0 |
|---|---|---|---|
| Hunger | 14 min | stamina cap 60 | −0.35 health/s |
| Thirst | 10 min | stamina regen halved | −0.45 health/s |
| Warmth | varies | move speed −12%, swings 15% slower | −0.4 health/s |

- Health 100. Regenerates 0.35/s when hunger and thirst are both over 50 and no damage in 8 s. Health lost to a need counts as damage.
- Stamina 100. Regenerates 16/s after 0.6 s without use. Costs: chop 5, attack 8, dodge 18, run 3.5/s.
  A dodge needs 1 and takes what there is. At 0 the player cannot dodge or run; swings are 40% slower. Never fully blocked. While a Breaker's sweep is on its way nothing but a dodge takes the last 1, and whoever is down to it is as slow as at 0.
- Warmth target is 80 by day and 15 at night (between the two at dusk and dawn), plus region (Cinder Ridge −25), rain (−60 by day, −25 at night, nothing with a coat or under a roof),
  fire (+80 within 5 m), torch (+15), hide coat (+30), wading (−15). Warmth moves toward the target at 1.2/s when
  cooling and 5/s when warming.
- **Rain is a reason to go to a fire, not a way to die** (#181). By day it takes somebody from well to weak in three quarters of a minute, which is half of the shortest spell, and no farther than 20, or 10 on the ridge: on land rain never hurts by day. Together with the half minute's warning that is time to finish something and go home.
  **The one exception is wading in it on the ridge:** there it goes down to nothing. By day it weakens somebody who was warm (80) after 46 s, as on land, and takes health from 67 s on, 0.4 a second, until they step out of the water. Then they are back at 10 within two seconds.
  In the water anywhere else rain leaves 5 by day, on the first day on the ridge 15, and with a coat 70: none of these hurts.
  At night the rain takes what it always took. Whoever was out in it all afternoon goes into the evening colder, so there the cold hurts a few seconds sooner. A roof, a fire and a coat each take away all that the rain does. The cold of the night itself is still there under a roof.
  **On the first day, as long as no fire has been built, rain takes only 25,** which weakens nobody: whoever has just come ashore has nothing to go to yet. The first night is a night like any other.

  Seconds in the rain until somebody who was warm (80) is weakened, and until the cold takes health. A dash is never:

  | | dry, or under a roof | rain, before #181 | rain | with a torch, until it is put out | with a coat | by a fire |
  |---|---:|---:|---:|---:|---:|---:|
  | by day | – / – | – / – | 46 / – | 48 / – | – / – | – / – |
  | by day on the ridge | – / – | – / – | 46 / – | 46 / – | – / – | – / – |
  | from dusk on | 49 / – | 46 / 67 | 46 / 67 | 46 / 67 | – / – | – / – |
  | from dusk on, on the ridge | 46 / 67 | 46 / 67 | 46 / 67 | 46 / 67 | 54 / – | – / – |
  | at night | 46 / – | 46 / 67 | 46 / 67 | 46 / 67 | – / – | – / – |
  | at night on the ridge | 46 / 67 | 46 / 67 | 46 / 67 | 46 / 67 | 46 / – | – / – |
  | out since two and a quarter minutes before dusk | – | 164 / 184 | 46 / 180 | – | – | – |
  | the same on the ridge | – | 143 / 164 | 46 / 169 | – | – | – |

  Under a roof or once the rain is over somebody who was weakened is over 25 again after a second and warm after 12; beside a fire they get to 100.
- **The cold can be seen before it does anything.** In the rain clothes, skin and hair get dark and drip, all wet after 15 s. While it is the rain that cools them, the thermometer has drops beside it. Below 45 they draw themselves up, hold their arms close and shiver, which in the rain begins 17 s before it weakens them.
  Beside a fire they steam and are dry after 6 s, elsewhere after 25 s. With "Less shaking" they only hold their arms close. When it gets low the words say "Cold and wet", and the card of the first time tells of fire, roof and coat, and not of a torch.
- Multiple needs at 0 add up, but from full neglect takes over 4 minutes to kill.

## 4. Movement and actions

- Joystick tilt sets speed: below 55% tilt is a **quiet walk** (2.2 m/s, noise 1), above is a walk
  (4.2 m/s, noise 4), full tilt is a **run** (5.6 m/s, noise 8, uses stamina). Noise is radius in metres.
- Dodge: 3 m in 0.28 s, invulnerable for 0.24 s, cooldown 0.7 s. It goes where the stick says. Without the stick it goes straight away from a raised arm, to the side of a charge, or else backwards; if there are not
  2 m of room that way, or it would end within reach of a raised arm or in the line of a charge, it turns aside, no farther than it has to.
- Terrain height is in 0.5 m steps. One step up or down is walkable; more is a cliff. Water one step deep is
  wading (60% speed); deeper is blocked.
- **Context button** picks one target by priority: threat in reach → rescue/story → pickup → an animal that the player looks at → finish a Kept
  that is down → use/open → needs materials (build, repair, feed a fire that burns low) → harvest → what can wait (cook, more wood for a good fire) → water → what the player has put down themselves → an animal that is only about → nothing. Then nearest, weighted
  toward facing. In a raid it waits for a damaged piece that the player looks at and can repair, up to a metre out of reach, before it is for use, cooking, harvest or water,
  also while raiders whom the player has slipped away from are on their way back. Only what stands right in the way of that piece stays available, because one has to get past it, and so does what the player touches when they cannot get any farther, as between two trunks. In a cave none of this counts.
  An animal that means no harm waits while the player looks about as squarely at something nearer that they can reach and use
  (water, a plant, a box, a fire, a snare with something in it): take a step away from the other thing and the shot is there. Turning is enough too, unless the animal stands
  straight behind that thing: then both are in front, whichever way the player looks. If the thing cannot be done (all the water one can carry, a fire without
  wood, a rock without a pick), a tap at it says why, and an animal that the player does not look at is left alone,
  however long the thumb stays down.
  Holding repeats, but finishing off a Kept, feeding a fire, cooking, hanging up meat, opening a box and taking back what one has put down always need a press of their own:
  a thumb that went down for anything else goes on with harmless things and stops short of these. One that went down for work does not go on to shoot
  at an animal either.
- **Put down stays down** (#172): what the player puts down out of the bag on purpose never goes back into it by walking, however far they have been away, also after a reload. Only the button takes it, with a press of its own,
  and only when nothing else in reach has work for it; then a few words over the thing say what a press takes ("Pick up", its picture, how many). A thumb that came down while it was still falling, on nothing, or for a tree never takes it. In a fight it is not offered,
  and in a raid it is in the way of no wall. What is there for ever and is not work that gets done (a way in or out, a box, fresh water, a bag out of which nothing more fits, a clue or a journal that has been read) would keep it from the button for good, so whoever stands right on the thing and turns away from that gets the thing. In a pond there is water on every side, so there it is enough to stand on it.
  Everything else on the ground is taken up by walking: what falls from trees, animals and boxes, what a thief lets fall, and what falls out of a bag that got smaller, also if it was put down once before.
- **Cook or wood:** at a campfire the button offers the first of these that is possible. (1) Add wood, if the fire is out or has 90 s or less left. (2) Repair, if it is damaged.
  (3) Cook, if it burns and something can be made at it right now. (4) Add wood, until it holds five. Without wood, a low fire can still be cooked at. Cook opens the craft list with one recipe
  chosen: the one that gives most for the worse of thirst and hunger, or else for the other. That page has an "Add wood" button too, so more wood takes two presses and no step; it goes to the fire that was pressed. A thumb that adds wood goes
  on adding wood while it stays down, and only the next press cooks. If only the bag is too full, the button is dim and says so. Cook is not offered while somebody whom the player sees within 8 m is
  after them. Closing the page gives the same button back, and the bag still opens on the side where the player left it.
- **Water:** at a pond or stream the button takes one dirty water at a time, up to 3 drinks, or 10 with a waterskin (section 9). The sea is salt and gives nothing. Water comes after all other work
  because it never runs out, so a held thumb still gets to the reeds beside it. Drunk as it is, dirty water costs 8 health for 25 thirst; boiled it
  gives 40 and costs nothing.

## 5. Enemies: the Kept

| Type | Who they were | Health | Damage | Speed | Role |
|---|---|---|---|---|---|
| Watcher | surveyors in ponchos | 45 | 9 | 5.0 | Watches, scouts, flanks, feints |
| Caller | radio operator, headset | 35 | 6 | 4.4 | Calls others, drags wounded away |
| Breaker | engineer in a harness | 130 | 22 | 3.2 | Goes for structures, slow heavy swing, and a sweep that has to be dodged |
| Hollow | sleepers grown into the caves | 55 | 14 | 4.8 | Blind; hunts by noise only, caves only |
| **The Warden** (final) | Tobias Renn, Vale's second | 420 | 24 | 3.8 | 3 phases, see section 11 |

Every attack has a visible wind-up of at least 0.45 s with a sound and pose.

### Behaviour

- **Watch:** stand 7–9 m away, by day up to 10 m to the left or right in the picture, near the edge of it, beside trees rather than behind them, and
  where neither hand's controls cover them. Hold still while looked at, but step out from under a control. Follow when the
  player walks off. Retreat when the player gets within 6 m. Leave for good if chased for more than 6 s.
  They make up their mind after 14 to 26 s, more slowly while stared at. By day in the watch stage it takes twice as long; from the scout stage on, and in the dark, it does not.
- **Fight:** at most 2 attack at once; the rest circle at 4–6 m and try to get behind the player. 35% of charges are
  fakes that stop 2.5 m short. After landing a hit they back off. One that cannot reach the player comes as near as it can and keeps moving.
- **The exchange:** a raised arm always means a blow; fakes never raise it. Its last moment is a lunge of about a metre, so
  stepping straight back is not enough. A Kept with its arm up is committed: hits only graze it (×0.35) and do not stop it. After
  a miss it is open for about a second, and hits then count ×1.5. The same goes for a player hit in the middle of a swing: ×1.5 and
  the swing is lost. A Watcher steps back from most swings that it sees coming and charges into the gap. After any hit it
  breaks away, so nobody can be stunned over and over.
- **The sweep:** nearly half of a Breaker's blows at the player go all round, at the height of the hips. For 0.95 s it bends low with its tool drawn back to one side, glows yellow instead of
  red, and strides along with the player's feet. Walking or running aside or back does not get away from it. A dodge does, begun at any moment and in any direction: then it loses them and stays where it is. It is
  open for longer afterwards. It never comes from a wounded Breaker, at a structure, or at somebody who has no breath to dodge or has only just done so. All other blows can be side-stepped.
- **A blow of the player** stays with the one that it was begun for. If they go down before it lands, it does not finish them, nor anybody who lies beside them.
- **Wounded:** under 30% health a Kept falls back. It limps, at 65% of its speed, which is slower than the player walks. Whoever goes after it at once catches it;
  whoever hesitates for four seconds may lose it, and whoever stays has lost it after about five. One that leaves for any other reason runs as fast as ever. If downed (0 health, 60% chance if an ally is within 12 m) it lies
  for 10 s; an ally tries to drag it away. Being dragged off costs the player no attention; finishing one does.
- **Flee:** the group's nerve breaks when half are down or the leader (Caller, Breaker) is down.
- **Light:** they hesitate at the edge of a fire's light and do not stand in it unless raiding.
- **Giving up:** from dusk to dawn, visitors who cannot get at the player because of a fire's light or closed walls come to the edge of it sooner (after 7 to 13 s) and wait there for 25 s. Then they walk away, with a deeper
  call and the words "They give up and go away", and nobody else comes by themselves before morning. The groups with a set time in the night still do. That quiet is for those who stay in: whoever goes out into the dark, more than 20 m from where they were, out of any fire's light and not behind closed walls, is visited at once, and from then on like on any other night. Scouts go after 40 s of their round, or if they come upon the player late in it, after at least 10 s at the edge. Those who probe wait at the edge only if there was nothing to knock on.
  So nobody who stays in has to wait much longer than 40 s for each visit. Stepping out of the light, an open gate or a fire that goes out starts the 25 s anew. Raiders, those who keep a ruin or a cave, and visitors by day do not give up.
  Those who have been there since the day wait no longer than others, but a fire holds nobody off in the first 22 s of dusk, when the sky is still as bright. So at a fire without walls a bed can be refused for up to about 55 s from dusk on.
  The bed says "Not yet. Stay here and they will go" only if everybody near will. If the fire would go out before that, and no walls hold them off, it says "Not yet. Add wood and they will go", or for a standing torch alone, which takes no wood, "Not with one of them this close".
- **What they tell the others:** if it was a campfire at the player's home that kept them out, they raise attention by 10, once in a night, and the words are "They give up and go away. Others will hear of your fire". Not for walls without a fire, a light in the hand, a fire away from home, in the safe zone, or on the evening of a raid, which comes as large as it was going to. Nothing ever goes down by it.

### Attention

A hidden value from 0 to 100. The player must be able to read it from signs, never from a meter.

| Raises | | Lowers | |
|---|---|---|---|
| Chop hit / tree falls | 0.25 / 1.5 | Time | −2 per minute |
| Mine hit | 0.3 | Over 60 m from the base and last noise | −2 per minute more |
| Burning fire at night | 8 per minute | After a raid ends | set to 25 |
| Visitors gave up at a campfire at home | 10, once a night | | |
| Killing a Kept | 4 | Sleep | −8 |
| Fight noise (hit) | 0.3 | A decoy that rattles, above ground | −6 per minute, however many there are |

Day grace: day 1 caps at 30, day 2 at 55. No raid before night 3. At most one raid per night.
Meant to come out of it: it is the fire at night that draws them. Whoever sleeps at night beside one fire and is away by day is mostly only watched. More fires that burn through the night bring raids to sleepers too. Somebody who sits up by a fire has scouts within a week and a raid now and then, and only the loudest have raids from the third night on.

| Stage | Attention | What they do | How the player can tell |
|---|---|---|---|
| Watch | 0–24 | One or two watch from tree lines, leave when approached | A figure at the edge, a twig snap, birds going quiet |
| Scout | 25–49 | Pairs circle the base, leave markers | Radio-click calls, footprints, survey flags tied near the base |
| Probe | 50–74 | At night, hit a wall and run; test gates | Knocking on walls, two-tone calls, damaged walls, missing items |
| Raid | 75–100 | 3–7 come after dark, Breakers on walls | Low carrier hum builds from dusk, all birds stop, glow in the trees |

A hit is noise whoever is hit, a Kept, the player or an animal. Killing an animal adds nothing more.

A change of stage takes effect at the next dusk or dawn, so there is always warning.

**The radio in the pack** picks something up in every stage but the first: a few clicks of a key (scout), two sets that answer each other (probe), a whole crowd at once (raid). It is broken static without a note or a beat, so that it is no siren and nothing to
follow, and it has no direction. It is heard when the stage turns, once more 25 seconds later, and then every 80 to 120 seconds, which is less than a twentieth of any five minutes. While it plays, it is drawn as a small trace beside a small radio at the lower edge of the
screen, stroke for stroke. A look into the bag or a short way through a cave does not start it anew. It is a sound and its picture, not a value: it does not say how far the stage has gone. When a raid is over it stops.
**What it is, is said once in a game**, one short line with each figure. The very first says that the radio works by itself and that one should keep quiet, because there is no radio in the bag and nothing to switch. Then come what they do in this stage, that noise and fires at night
draw them, that quiet and distance lose them, and once that it is silent because they have lost interest. No line sends the player to the bag or tells how many are heard. A line waits while the bag is open, and other messages give way to it. Nothing is
said while one of them is near, on the night of a raid or in a cave. After that the radio is on its own, also after a reload.
Where a card has said the same (section 6, "What is explained"), its lines do not come.

**The base** is wherever the player's pieces stand: around the shelter that has most of them within 14 m, or without a shelter around any three
that stand close together. The Kept go for it while the player is within 40 m of it. Before there is a base, or far from it, scouts go round the
player instead, and nobody probes: they only watch.

**Who comes.** By day, after a lull that depends on the region: in the watch stage whoever belongs to that region, from then on a pair of scouts. By
night, at two set times: in the watch stage only one Watcher; a pair of scouts and then a Caller with a Watcher; or two groups that probe. From the scout stage
on, nobody comes between dusk and the first of these. When scouts have seen enough (50 s), or are found, they turn to the player like any others.

**A probe** is at most three blows for each group, 16 damage each, against pieces that stand in the dark. It never breaks anything. Whatever stands in the light of a fire is left alone.
They run when they have knocked, or when the player comes within 5 m.

**Missing items.** Those who probe take something out of a storage box if they can walk up to it in the dark: not behind closed walls, and not in the light of a
fire. They take a third of the largest stack of materials or food, at most 8, and only from a stack of 6 or more. They never take tools, weapons, medicine or anything that
the story needs, and never the last of anything. The box then stands open with its lid thrown down beside it, and says what is gone when it is opened. It is
not robbed again before that. A thief who is beaten drops what they took.

**What stays behind:** footprints for 6 minutes (40 at most), survey flags for two days (5) and lids for two days (3). A night that the player sleeps
through or spends more than 30 m away leaves the signs of its stage too: tracks and flags, and in the stages probe and raid up to two blows' damage and what is
missing from a box. The same walls and fires help as against those who are seen. If somebody has really come that night, to the base or for the sleeper, there is nothing beyond what they did.

**Animals fall silent too.** Those at their food make no sound while a Kept is within 17 m of the player, and for 9 s after. On the night of a raid no animal makes a sound from dusk to
dawn, except a boar that may hurt the player. They stay where they are and run from raiders who come near. Raiders and boars do each other no harm.

**A raid** begins 12 to 32 s after dark. From dusk on it hums and glows on the side that they will come from, louder and brighter until they are there. Three come at 75, one more for every 9 points
above that and for every three days after the third, seven at most, and there is always a Breaker. They do not fear light, and go for the base also if the player runs. It is over when
their nerve breaks or it gets light. While walls keep them out, Breakers go for a place that lets them in: near, and weak rather than strong. Those who are left walk away, and nobody else comes that night. Whoever sleeps on such a night is only in for the chance in section 2, for
as long as they sleep. If a need wakes them before the raid is due, it still comes.

**Before the first raid of a game** a scene of 5.9 s shows what the hum and the glow mean (`src/data/raidScene.ts`). As in the opening the game stands still in it, "Skip" is there from the first moment, and it can wait at any moment. The player then stands where they stood.

| Shot | s | Seen | Moves | Heard, and what is seen doing it | Words |
|---|---|---|---|---|---|
| 1 Away | 1.1 | The base, as in play | The picture leaves the player toward the side that they will come from, and goes dark | Breeze | |
| 2 Wood | 4 | A glade among pines at dusk. Hooded figures with a green glow about them. Far off, on the other side of the picture, a small fire, if one burns at the base | They step out of the trees on the side of the screen from which they will really come, stop, and all look the other way, toward the fire. One points there | The hum, by the first of them; steps, a bush | "They are gathering in the trees." |
| 3 Back | 0.8 | The base | The picture comes back to the player from the same side | Breeze | |

- **It comes only when nothing can happen:** at dusk, at least 20 s before the raid, to somebody at their base who has their hands free and no thumb on any button, was not hurt, and has none of the Kept about. The exact rule is in `DECISIONS.md`. If there is no such moment before the first raid, it never comes.
- **It says no more than the signs do:** that they come, and from where. The picture is the same whoever and however many they are. The hum, the glow and the words about the radio come as they always do, before it, after it and without it.
- **Once in a game,** and never after a raid that this phone has seen or that the game itself remembers, also on another phone. Whoever closes the game in the middle of it comes back into play.

**Under the ground** the player is away from the island. Attention falls as it does far from the base, and what happens in a cave does not raise it: no blow, killing or broken door in there. Fires that burn at the
base at night still do. The stage still turns at dusk and dawn. Glow, hum, birds, footprints and flags belong to the island: in a cave none of it is heard or seen, and all of it is as it should be at the first step outside.
**A cave is a place to hide from a raid, but not a way to be rid of it:**
- Whoever slips away into a cave has the Kept that are still standing after them again. They are back 20 s after the player comes out, with their glow and hum at once, so there is time to get ready or to go back in.
  Those that were put down stay down, and a raid that had lost its nerve is over. Nobody can sleep until they are there, or until dawn if they do not come: the shelter says that they are on their way back.
- A raid that is due, or on its way, while the player is in there waits for them too. It comes at the earliest at the end of the quiet minute, or 20 s after they come out if they get none (see below).
- Whoever stays in there until dawn is through with it, but the base has the signs of a night that nobody saw. The Kept are not calmed, so another raid may come the next night.
- For a captive in the cell all of this is over for the night: they have whom they came for.

Whoever comes out has a **quiet minute**: nobody new comes. Those who were due in it come at its end, a raid as well, and its glow and hum go on until then. If it ends at or after dawn, they do not come at all: their night is over.
There is one for every captive who gets out. Others have one again only when the last ended at least 240 s (half a day) ago, so nobody can put off their visitors by going in and out. A raid that the player has slipped away from does not wait for it.

## 6. Fear and sight

- Night light radius 4 m bare, 7 m torch, 8.5 m lantern, 8 m campfire, 6 m standing torch. Beyond: near black with fog.
- Day sight radius 26 m; fog weather 11 m; caves 3.5 m bare.
- Kept and animals are drawn only with line of sight and inside the sight radius or a light. Otherwise the player gets a
  **cue**: a sound, plus a mark at the screen edge in its direction, plus sometimes foliage moving or a 0.6 s silhouette. The one exception is what fog hides: it is heard dull and from no side, and has no mark (section 10).
- Cave rooms are black until somebody stands in them or in their doorway, whatever burns in there, or for some of them until there is light enough in them. Then the whole room comes up within half a second (1.5 s with less flashing) and stays dim for good, for every survivor after this one too. Whoever is in
  a black room is heard and has a mark, but is not drawn, however near they are. The floor of a doorway is worn pale, so that one can see where a room goes on. A cave is dark by day too, and cool: warmth settles at 50 (65 with a torch). Nothing can be built there.

### How hard

The player chooses when a new game begins, and can change it at any time in the settings, under More. It counts at once. **How hard the game is, is mostly how much of it is shown** (#231). chz160 decided on this table (`src/data/difficulty.ts`); it takes the place of the rule that everything that is heard is also seen, which now holds on Easy only.

| What is shown | Easy | Normal | Hard |
|---|---|---|---|
| An attack is coming: red mark, lit Dodge button, where the Warden will hit | yes | yes | no |
| Glow on the side that a raid will come from | yes | yes | no |
| The Kept nearby whom you cannot see: steps, calls, knocks, and the trace of the radio | yes | no | no |
| Animals, birds, your own work | yes | no | no |
| The arrow to the signal | yes | no | no |
| The ring that shows how far you are heard, only in caves | yes | no | no |

- **Whatever this design says about marks, glows, arrows and rings holds on Easy.** On Normal and Hard it holds as far as the table goes. Which row each of them belongs to stands in `SOUND_ROWS` and `SIGNAL_ROWS`.
- **Where something stands that is no danger** is in no line of the table: the red flash at the edge for the lamps of the mast, and the mark for what has power again in a puzzle. Easy and Normal have them, Hard does not: there "No marks" is true. The lamps are on the mast itself, which hums and pings from 24 m on, what has power again hums from its side, and the message and the journal say so.
- **The phone buzzes** for a blow that is coming and for a raid only where those are shown. What has happened to the player, or right beside them, is felt on all three.
- **On all three:** hunger, thirst and warmth, what every blow does and how long it takes, messages, cards and tips, the map and the journal, the health bar of somebody who was hit, and what the puzzles say and show on the things themselves. Plants that sway, birds that fly up and trees that open before an attacker are the world and no marks, so they stay too.
- **Every blow is seen coming on all three.** The Kept raise their arms or bend low, the boar lowers its head, and the Warden has a pose for each of his blows. Two things could be seen too late without a mark, so the ground tells them, for everybody: bits of root rise where the Warden's root is about to come up, more and higher the nearer it is, and a boar in the dark throws up earth where it scrapes and runs.
- **Normal and Hard want sound, best with headphones,** and the page that asks says so. Under Sound in the settings stands what is lost without the effects, and it is another sentence on each of the three. What is not marked there is heard from its side, and duller the more it comes from the lower half of the picture, as if from behind. The signal leads by ear: it is farther to its side than on Easy, and its words say "Listen which side it comes from". Reading the goal in the journal brings it again after 3 s, and there the journal says so under the goal, if it does come and can be heard: not with the effects turned off, nor while it keeps quiet, as it does all through the night of a raid. Without sound Normal and Hard can be played, but one is surprised.
- **On Easy fewer come only to watch or to scout:** a quarter of those visits, by day and in the evening, does not take place. Those who probe and who raid come as on Normal and Hard. Whoever comes is mostly fought, and that draws more of them, so what a visit brings in attention on average comes without it, and there are as many raids.
- **It belongs to the world** and is saved with it: the next survivor has the same, and a backup takes it along. Games from before there was a choice go on as they were, on Easy.
- **The page that asks** has three large buttons with a few words each, Normal in the middle. Somebody who has not played here before reads "Start here" on it. It comes once, after "Play" or "New game", and after a death nobody is asked.

### Who is heard

Hollows go by noise alone, so on Easy, while one is near, the screen shows how far the player is heard. It says the same in every cave, and is taken from the noises of the simulation, not from the stick.

- **The ring** on the ground has the true radius: close around the feet at rest, 1 m for a quiet step, 4 m for a walk, 8 m for a run, 10 m for a blow of the player that lands (3 m if it hits nobody), an arrow too, 13 m when roots crack. A fine broken line means quiet, a thick whole one loud, so nobody has to tell
  colours apart. From 9 m on, where it would leave the picture, it gets thicker instead of wider. A sudden noise shows for at least 0.35 s.
- **The stick** has a broken line in it. As long as the knob stays inside, the steps are quiet. It is there before a thumb is, too.
- **When:** from the moment in which a living Hollow is within 14 m until all have been farther than 17 m for 1.5 s, so nothing flickers at the border. It fades in and out in 0.4 s and never flashes. Elsewhere there is nothing of it.
- **The words** "It heard you. Creep aside, then stand still" come in the moment in which a Hollow hears a survivor for the first time, and once more for one who has been taken alive, because it matters most in the cell. It then stands for 0.4 s before it comes. Other messages give way to them.

### Sound

- On Easy all of it can be turned off and the game stays playable: whatever has a direction has a mark, whatever has none is seen elsewhere (`SOUND_CUES`, `BEDS`). Only in fog somebody who hears knows more: that something is out there, though not where (section 10).
- **Loudness**, from loud to quiet: a blow that is coming; calls and alarms; signs of somebody near; the player's own work; harmless animals; the player's own steps; surroundings and music. For a cue of others, the hum before a raid and the warning of a need, music and surroundings step back at once.
- **In caves** everything echoes, the player's own steps less than the rest, and they are quieter than outside, so that they stand out no more than on grass or sand. That is only what the player hears: the Kept hear a step as far as anywhere else.
- **Before a raid** the hum is all there is: from dusk on it swells every four seconds, louder until they come, and it is so close together that music and surroundings stay low all the while. The radio's figure for a raid begins when they are there, or already at dusk for whoever has the effects, and so the hum, turned off.
- **The signal of the beacon** (section 12) is the only sound with a mark that is no warning, and it neither looks nor sounds like one.
- **Music** is sparse notes without a tune or a beat: open at dawn, plain by day, sinking at dusk, dark at night, bare drops of sound in caves. The Kept are never drums, chants or animals, but radio, static and gear.
- **Surroundings:** the sea near the shore, wind by region, fires within 9 m, the beacon's hum within 24 m with a note at each flash.

### What is explained

Words and numbers are in `src/data/teaching.ts`, the reasons in `docs/DECISIONS.md` ("Who explains what, and when"). Never what the story is about.

- **The first steps.** Short prompts at the top of the screen, under 12 words each, for the first survivor of a new game on the first day: walk, take something, fell a tree, turn the camera, make a club, build a fire. Each goes with what the player does, puts a yellow ring around the control that it speaks of, and is gone once the thing
  is done. A tap on its cross ends all of them. Nothing waits for them, and danger and everything else that has something to say comes first.
- **Five cards** stop the game once each, the first time that: the Kept take an interest (scouts), they will test the walls (probe), a raid is coming and its scene could not be shown, a survey flag is near, a need gets low. Title and text are under 25 words: what it is, and what to do. One tap goes on.
  None comes while anything is about to hit, in a cave or with something in hand to build, and there is a minute between two.
  A low need waits for its card for 20 s at most, and never so long that less than 15 s are left until it hurts. Then it is said in a message, as is every other one.
- **In passing**, once each: that pieces can be taken down again, after three are finished and a minute away from any card; and what to do about a raid, after its scene.
- What is said only once waits while the game stands still, whatever the reason.

### Settings

- **Difficulty**, under More, while a game is open: Easy, Normal or Hard ("How hard" above), with one line on what changes. It is saved with the game and not on the phone.
- On the phone and not in the saved game: left hand, size of the buttons (85, 100 or 125 %), vibration, tips for new players, picture quality (automatic, low, medium, high), smoother picture, less shaking, less flashing, and the volumes of effects, music and surroundings.
- The page also shows the version of the game, for whoever reports a problem.
- **Send anonymous play statistics**, under More, on at first: how far games get, how long they take and how smoothly they run. Off sends nothing more. What exactly is in `docs/ARCHITECTURE.md`, "Play statistics".
- **Play in full screen**, under Picture, says how to put the game on the home screen. With a game open it first says how to take that along with a backup, also when the backup is not of this game or has stopped, and last what to tap in the new icon. It is there only where a page cannot ask for full screen and the game does not run from the home screen already.
- **Vibration** (`src/data/feel.ts`), 8 to 60 ms at a time: hit, a blow is coming, a piece falls within 6 m, a raid arrives, a dry root cracks underfoot; and shorter for the player's own strokes, hits, pieces placed or taken down, a felled tree and a press that did nothing. All of it is seen and heard as well, as far as the difficulty shows it: on Hard neither a blow that is coming nor a raid is felt ("How hard").
- **Less flashing:** no light over the whole screen that comes and goes, no flicker, nothing that blinks more than three times a second, and no daylight from one moment to the next after a cave or a night. The root in the Choir shines evenly and its spores are dull, and its pores, the sound and the mark tell of the breath. **Less shaking:** the camera keeps still. Both keep every warning.

## 7. Death and legacy

1. **First defeat: capture.** Screen goes dark, a short scene shows who takes them away (below), a page says how to get out, and the survivor wakes in the holding cell in the Tidewell cave with
   40 health and needs at 60 or more. Break the door (hold the context button), pick up the pack from the pile in the next room, sneak
   past two Hollows, leave. Half a day passes. This is so for any cause: blows, a boar, thirst, hunger and cold. Everything that was carried is
   in the pack, nothing is left where the survivor fell. The door takes about four seconds, with or without a tool, and does not wake the guards.
   - **The camp** goes on through the half day: fires burn down, collectors fill. Attention falls as for somebody far away (−16), and the stage turns at each dusk and dawn that lies in it.
   - **A raid that gets the player has what it came for.** It is over, and attention is 25 as after any raid. What they had taken from a box stays gone, and the box says so. At dawn the camp has the signs of a night that nobody saw
     on top of what they had already done: tracks, flags and at most two blows' damage, which never break a piece. If the raid was beaten before the player fell, nothing more happens. No second raid comes that night.
   - **Any other night** that lies in the half day leaves the signs of its stage at the camp, as section 5 says. None is left twice.
   - Whoever stood around the player is gone afterwards. On coming out there is the quiet minute of section 5, because the next defeat is the last and it is often night by then.
   - **Key gear that was not with them** and that they cannot get to from the cell goes back to its source: they may have put the filter mask down behind spores and fallen right there. Theirs is what lies in the pile beside the cell, and with each thing that they can get the next way is open to them.
     Trees and their own walls are in nobody's way who has time. So what lies in their box at home stays there, and so does everything else that they can get to.
   - The page before the cell says first what to do: they are blind but come to every sound, creep, and creep aside and stand still if one comes. After that come the ring, that the next defeat is the last, and in two sentences what happened.
     If the game cannot be saved, the page says so in place of what happened.
   - One mistake is not the end. Whoever runs until the first guard comes, creeps aside, stands still and creeps on gets out in at least 18 of 20 games. Whoever only runs does not.
   - Closing the game on the page that tells of all this, or in the scene before it, brings the page back.
2. **Second defeat: death.** Permanent. A card shows the name, days lived and cause, and in which region or cave the bag lies, if there is one. If the pack was never fetched from the cell, that place is named as well. Nothing moves until the player goes on, and closing the game brings the card back.
   One large button leads to the next survivor, a quiet one to the title. Everybody has a first defeat of their own. Before the card a short scene shows the end (below).

   **The scene of the first defeat** (`TAKEN` in `src/data/captureScene.ts`). It knows neither how the survivor fell nor where, so it fits every cause and every place. The one who does it is a Watcher as in play: a changed castaway in sea gear.

   | Shot | s | Seen | Moves | Heard, and what is seen doing it |
   |---|---|---|---|---|
   | The fall | 1.4 | The place where they fell | It goes dark | As in play |
   | 1 Dragged | 4.4 | Rain at night on a beach below rocks, with the mouth of the Tidewell in them. One of the Kept, bent over, and the survivor with shut eyes, held by the shoulders | The Kept walks backwards toward the mouth and drags them along. Their heels trail and the head falls from side to side. Then it is dark | Rain, sea, breeze; the drag over the sand; steps |
   | 2 Thrown | 6 | The cell with its lamp, and its open door. The Kept stands in it and holds the survivor up | They are thrown in and stay where they fall, on their belly. The Kept steps back and the door swings shut. Then it is dark | The cave, drops; steps; a thud; the door creaks and knocks |

   Together 11.8 s. There are no words in it, and no blood. "Skip" is there from the end of the fall on and leads to the page, which always comes. The rules of section 1 hold for it: the game stands still, a call stops it, it works without sound, and less flashing and less shaking calm it.

   **The scene of the end** (`src/data/endScene.ts`, `src/render/scenes/ending.ts`). It shows only what is true: the survivor as they look and lie there, the camp as it stood, and the very ruin that the next one can come to. So it is another one for everybody.

   | Shot | s | Seen | Moves | Heard, and what is seen doing it |
   |---|---|---|---|---|
   | The fall | 1.4 | The place where they fell | It goes dark | As in play |
   | 1 Fallen | 2.9 | The same place at the same hour and in the same weather. The survivor lies there, and nobody else is about any more | The camera draws back from them. Then it is dark | What is around them: the breeze, rain, the sea, or the cave and its drops |
   | 2 Days | 5.6 | Their camp from farther off, all of it, with the fire still burning at dusk | Two nights and a shower go over it. The fire goes out. One piece after the other leans and comes down in dust, or bends and is overgrown from the ground up, and small plants come up, until it is the ruin of rule 5 on a bright day. What they carried and their journal lie where the next one will find them | Breeze, the sea where there is one, the rain; wood that creaks and gives way, a few times |

   - **Nothing stands in front of it.** Trees between the camera and the camp, or what the dead have left, are not in the second shot. If a slope or a landmark hides it, the camera looks from another side than in play.
   - **Without anything built** the days go over the place where they lie. A single campfire is a camp.
   - **Under the ground** no day comes. Whoever has a camp above is seen to lie there, and then the camp. Whoever has none has only the first shot, 4.6 s long, in which the light goes slowly.
   - Together 9.9 s with the fall, or 6 s. No words, no blood, nobody who comes to the ruin, and nothing that says where the next one lands.
   - "Skip" is there from the end of the fall on and leads to the card, which always comes. The game was saved when they fell, so closing it at any moment leads to the card as well. The rules of section 1 hold: the game stands still, a call stops it, it works without sound.
     With less flashing the hour, the clouds and the brightness stay as they are. The camp still changes, and the shower still falls.

3. **New survivor** with a generated name and look wakes up on the shore ("The opening" in section 1) at a different region's landing point, day continues, needs 80,
   with a small salvage pack (a torch, 2 food, 1 bandage).
   - **The region** is neither the one that the last one died in nor the one where they landed. A cave counts as the region of its mouth. The landing points are part of the map: water and a way out near, and no cave mouth.
   - **Nothing waits there:** the Kept that were about are gone, the quiet minute of section 5 holds, animals are calm, and none that attack people is within 30 m. No raid comes in that night.
   - **Attention** goes on from where it was, but from 24 at most, which is the stage of watchers. They hunted one person and have them; the island stays awake.
   - **Looks** are drawn from skin, hair, how it is worn, build, clothes, the piece in orange and something of their own. All wear the orange of the flotilla, as a vest, a jacket or bib trousers, because that is what the eye finds.
     Two who follow each other never have the same hair, clothes, orange piece or own thing. Names never come twice within the last 12.
   - **What stays** is everything that was done to the world or found out about it: barriers, rooms, clues, landmarks, the map, structures, boxes, what lies about, decoys that still rattle, plants, animals, weather, time. **What begins anew** is the body, the bag and the hands, and whether they were taken before.
4. Remains stay where the survivor died, with everything carried (moved to the nearest reachable tile if needed). Reachable means: on foot and with bare hands from where the next one lands, or from the mouth of a cave;
   not in water or poison if there is dry ground, not inside a wall or a closed camp, and not behind growth, rubble or spores. A wall that is finished counts as closed, also while somebody still stands in it, and what the camp has kept from growing is back before this is looked at. A required thing that is not part of anybody's bag and is out of reach by the same measure, loose or in a box, goes back to its source.
   For whoever put it down themselves it stays where it is, for as long as they are up. When they are taken alive, it goes by what they can get to from the cell (rule 1). The spores of the Choir let in anybody who has a bag or a required thing in there.
5. The old base becomes a **ruin**: each structure has a 45% chance to be destroyed, the rest are at 20–60% health and
   overgrown. Storage keeps 50% of stacks, but required items are never destroyed or looted. 40% of ruins hold 1–3 Kept. Journal is always there.
   - **Whose it is:** everything that stands and is not already a ruin is of whoever is alive. When they die all of it, wherever it stands, is one ruin: several camps, or a single torch post. The journal and whoever lives there are in the camp that counted as home.
     A piece of an older ruin that they had made whole again goes with theirs; what they left alone stays the ruin that it was. What was only marked out is gone. Somebody who built nothing leaves no ruin, and their journal lies beside their remains.
   - **When:** in the moment in which the next one comes ashore, under the page about the end, and never later. Things grow fast on this island, so it is old at once, also for somebody who lands close by.
   - **Packs on the ground** that somebody has opened are looted by the same half, but for one thing at least and all required items. One that nobody has touched stays whole, and so does the bag of the one who has just died.
   - **A box that falls** loses what was in it, but for required items, which lie on the ground there.
   - **Use:** nothing in a ruin works: no sleep, no fire, no bench, no light, and the Kept do not take it for a camp. The gate hangs open for everybody. **Repair** on the large button, with a press of its own, makes a piece whole for the usual price, and then it is the player's. A box opens as it is and gives what is in it, but takes nothing before it is whole.
     Pieces can be taken down for the usual 50%, but not moved before they are whole, and a ruin is no base within which to move anything.
   - **Who lives there:** one Watcher, two, or a Caller with two. They stand guard like those of the cell in section 5, they are at their posts before the place comes into the picture, one of them is heard on the radio before anybody stumbles into them, and nobody comes back who was killed or driven away.
     Nobody lives in a ruin in which the player has a camp.
6. Reading the journal gives a short account of what that survivor did, and marks their remains on the map. It is under 90 words and stops the game. Each sentence is true, and says only what that survivor did or saw. How it ended is said below it by the game, with where the bag lies.
   The mark shows where the remains are and, if it lies elsewhere, the bag. What lies in a cave is marked at its mouth.
7. At most 5 ruins. The oldest becomes a grave marker; any required item it held returns to its original location. The journal lies at the marker and can still be read. This happens at a landing too.
   After the twelfth who died after them somebody is forgotten, and the marker goes. If few of those have built anything, it may still be a ruin: then all of that goes, and required items return as above.
8. **Never unwinnable:** cleared barriers, revealed cave rooms, clues and story flags belong to the world, not the survivor.
   Required items (machete, lantern, steel pick, filter mask, modulator) cannot be thrown away or stolen, and are either carried, in remains, in storage, or at their
   source. From where the next one lands each of them is within reach of bare hands or at its source, and whoever is taken alive can get to all of them, one after another. The bot checks this after every death and every capture. One that lies about glints now and then while the player can see it.

## 8. Building

Snap to a 1-tile grid, 4 rotations. Place a ghost for free, then hold the context button to add one material at a time. The
model shows 3 build stages. A ghost does not block movement; a finished piece does, except spike traps and
snares, which work by being stepped on. Damaged pieces show 3 damage states
and can be repaired for materials in proportion, also from inside while somebody strikes at them. A piece shakes when it is hit, groans when it is about to fall, and comes down in pieces. A piece can be taken down for 50% back. What the bag cannot hold lies on the ground there, and the game says so.

Blueprints are in the bag. While placing, an outline goes ahead of the player, and place, turn and cancel take the places of dodge, quick item and bag. Those
come back at once when a Kept comes close. Walls and spike traps can be placed one after another. Taking down is chosen in the bag and needs the button held.
Whoever is shut in by what is built keeps these buttons while Kept stand about outside, and loses them only for a blow, so that there is always a way out.

**Moving:** what one person could carry can be put somewhere else for free: storage box, workbench, drying rack, water collector, standing torch and snare. It is chosen
beside "Take down": one tap at the piece, one at its new place. Damage, uses, contents and what is still to come stay as they are. The piece stands where it stood until it is put down.
The place has to be good for building, and within 14 m of a finished piece that cannot be moved and that the piece stood within 14 m of too. Not during a raid, not while one of the Kept fights within 8 m
of the player, the piece or its new place, or is seen within 5 m of them (8 m if it is after something built). It is heard within 3 m, not 8 m like building.

**Where:** on dry ground within 3.5 m, and all of a piece on one level. Trails, planks over water and the floors inside landmarks will do. Not in water,
on a landmark, or where something grows or lies: that has to be gathered first, and stays away for as long as the piece stands. Nothing may be built
within 4 m of a cave mouth or a landing point, so whoever comes out there always has room. Any other way may be walled up, but never for good: all that is
built can be taken down by hand, by whoever stands beside it, on either side. Each of the four sites on the island takes a closed base with two gates and a full camp inside.

**Gates** stand in line with the walls and gates beside them, whichever came first, and "Turn" then only says so; at a corner, or without walls, they stand as the player turns them, except where cliffs, a landmark or deep water close the gap: there they stand across it.

| Blueprint | Size | Cost | Health | Effect |
|---|---|---|---|---|
| Campfire | 1 | 4 wood, 3 stone | 40 | Light, warmth, cooking, boiling. Burns fuel, 90 s per wood, up to 5 |
| Shelter | 2×2 | 10 wood, 6 leaves, 2 rope | 120 | Sleep, save |
| Wall | 1 | 4 wood | 160 | Blocks |
| Stone wall | 1 | 3 wood, 6 stone | 380 | Blocks |
| Gate | 1 | 5 wood, 1 rope | 180 | Opens for the player only |
| Storage box | 1 | 8 wood | 100 | 16 stacks |
| Spike trap | 1 | 4 wood, 2 rope | 60 | 30 damage to Kept, 5 uses, repairable |
| Snare | 1 | 2 wood, 1 rope | 30 | Catches a hare, 40% per half day, 5 times, repairable |
| Water collector | 1 | 5 wood, 3 leaves | 60 | Fills 1 water per 60 s; 1 per 8 s in rain; holds 5 |
| Drying rack | 1 | 5 wood, 1 rope | 60 | Dries up to 3 meat, 120 s each |
| Workbench | 1 | 8 wood, 4 stone | 120 | Unlocks advanced recipes |
| Standing torch | 1 | 2 wood, 1 resin | 40 | Light for the whole night, relit at dusk with 1 wood |

## 9. Items

Pack: 14 stacks (20 with the satchel). Resources stack to 30, food to 10.

**Drinks:** a player carries 3, and 10 with a waterskin. Dirty water, clean water and herb tea count together, and each kind takes one place. Stew is a meal and does not count. That goes for every way into the pack, and what does not fit stays where it is. Boiling and brewing always work, because their number
stays the same. Who has more than that, because the waterskin is gone or from an older game, keeps them and can drink them, but takes no more until there is room. Boxes and collectors have their own sizes.

**A pack that does not go into the bag all at once** (#141). This is the same for a pack of one's own, for that of a survivor before, and for what lies at a ruin.

- One press takes everything that there is room for. First a satchel, if there is none in the bag, then key gear, what was in the hand, other weapons and arrows, tools, worn gear and the waterskin, bandages, food and drink, and materials last (`WORTH` in `src/data/items.ts`). What was in the hand is in the
  hand again; an empty hand also takes one of the same kind that was in the bag already. The words say how much was taken, how much is still there, and why.
- The rest looks like one: the pack lies there slack and open, with the bedroll undone. The button says "Take what is left", or "Open what is left" if none of it fits, and beside it stands how many things there are.
- If nothing fits, a press of its own opens a page with the bag on one side and the pack on the other, as at a box. One tap puts a thing down or takes one. The pack takes 14 things; if more lie there already, somebody with a full bag can still put down one for each that they take. Nothing makes a noise there and no time passes. A pack out of which the last thing is taken is gone.
- A box that is taken down gives a satchel, key gear and a waterskin first, so nothing is left lying that there is room for with them.

**Resources:** wood, stone, fibre, leaves, resin, hide, feather, scrap, rope.
**Food and drink:** berries, raw meat, cooked meat, dried meat, dirty water, clean water, herb tea, stew, herbs, ration.
**Other:** bandage, poultice, arrows, decoy, hide coat, padded vest, waterskin, satchel, modulator.

**Tools and weapons (10):**

| Tool | From | Damage | Notes |
|---|---|---|---|
| Driftwood club | craft | 14 | Fast start |
| Stone axe | craft | 16 | Chops: 5 hits per pine |
| Stone pick | craft | 12 | Mines stone |
| Spear | craft | 22 | Longer reach 2.4 m |
| Bow | craft | 26 | 11 m, uses arrows, one shot in 1.3 s |
| Torch | craft | 8 | Light 7 m, burns 180 s |
| Machete | Tidewell cave | 30 | **Key gear.** Cuts choir growth |
| Steel pick | Rootcellar cave | 24 | **Key gear.** Breaks rubble, mines twice as fast, also from the bag |
| Lantern | Tidewell cave | 0 | **Key gear.** Light 8.5 m, no fuel. In the bag is enough: it hangs from the off hand, beside any weapon or tool |
| Filter mask | Sump cave | 0 | **Key gear.** Lets one through spores. In the bag is enough: it goes on by itself where there are any |

Fists do 6. The right tool is chosen automatically for harvesting and barriers, also from the bag. The modulator is used up when it is fitted at the root (section 1, "The choice"). Until then it cannot be lost, like key gear. Weapons are taken in hand by the player. The attack button shows
what the blow will come from; a bow without arrows is fists.

**What each thing does.** What is worn or hung on works for as long as it is in the bag, and shows on the figure.

| Thing | Effect |
|---|---|
| Berries / herbs | hunger +10, thirst +5 / hunger +2, health +2 |
| Raw / cooked / dried meat | hunger +12, health −12 / hunger +38 / hunger +50, thirst −5 |
| Dirty / clean water | thirst +25, health −8 / thirst +40 |
| Herb tea | thirst +35, warmth +30, health +8, and all stamina at once |
| Stew | hunger +60, thirst +15, warmth +20, health +10 |
| Ration | hunger +45 |
| Bandage / poultice | health +30 in 1.6 s / health +65 in 1.8 s |
| Hide coat | warmth +30, and rain does not cool at all (section 3) |
| Padded vest | blows of the Kept and charges of boars do a quarter less. Not cold, hunger, thirst, bad water or spores |
| Waterskin | room for 10 drinks instead of 3. What a drink gives stays the same. It takes one place |
| Satchel | 6 more places |
| Bow and arrows | 26 damage from up to 11 m. A shot is heard 4 m away, no farther than a step. Two in three arrows can be picked up where they fell. The button says how many are left |
| Decoy | below |

**The decoy** goes on the quick button, once the player has put it there; it is never chosen by itself. Whoever stands throws it the way that they face, 7 m far, or as far as the first thing in its way, a wall of one's own too. Thrown straight up or down the picture it still lands inside it, on every phone. Whoever walks
faster than 1.5 m/s lets it fall where they are, and is not slowed down by that. It rattles once a second for 20 s and is heard 14 m away, half as far again as a fight. Each beat shakes it and sends out a ring on the ground.
- **Those who see** (Watcher, Caller, Breaker) and have not begun a fight, or are in one and have lost sight of the player, stop, turn their heads after 0.6 s, walk there at 70% of their speed, look at it for 2.5 s and tread on it. Then they go back to what they came for.
  They leave it as soon as they see the player within 4.5 m, and give up after 14 s if they cannot get there. They do not go to one in the light of a fire that they fear.
- **Each of them falls for it once**, and nobody on a raid does. So a bag full of tins is no wall. A guard in a cave that has seen what it is stays at its post, and still goes after any other noise.
- **The Hollow** hunt it like anything else that they hear, every time, and break it with three blows. That is what it is best for: they leave the player alone meanwhile.
- **What the screen says:** "They go and look", once for each tin, as soon as somebody whom the player can see is on their way to it, a Hollow as well. "They are not fooled", a second after it has come down at the earliest, if somebody in sight hears it who has seen through one before or is on a raid, and nobody is left who might still go: nobody in sight or in hearing who has not fallen for one yet, no Hollow, and nobody on their way to another tin.
  Whoever only stands too near to the player, fights them, runs away or fears the light of a fire has not seen through anything, so the words wait until that is settled, and otherwise nothing is said. Each tin gets one of the two at the most, and several that lie there together get one word for all. Nothing is said about those who cannot be seen.
- When it has run down or was broken a piece of scrap is left. It cannot be picked up while it rattles. It is saved with the game. A night's sleep or being taken lets all of them run down.

**Recipes (20):** rope, club, stone axe, stone pick, spear, bow, arrows ×5, torch, bandage, waterskin, decoy,
*(workbench)* poultice, hide coat, padded vest, satchel, *(fire)* cooked meat, clean water, herb tea, stew, *(drying rack)* dried meat.

A station has to stand within 3 m, and a fire has to burn. Making something takes no time of its own, and never starts if the bag has no room for
the result. The first axe or pick should be a couple of minutes' work.

**Order of the list:** recipes of a station that the player stands at (burning fire, workbench, drying rack) come first, then all others. Several stations in reach count as one group. Within each
of the two groups: what can be made, then what lacks least, then the order above. Away from every station there is only the one group. While things are made the order stays as it is, so nothing moves
under the thumb. The line above the list says how many are ready here and how many below.

| By hand | Materials | At a station | Materials |
|---|---|---|---|
| Rope | 4 fibre | *Workbench:* Poultice | 3 herbs, 1 resin, 2 leaves |
| Driftwood club | 5 wood | Hide coat | 5 hide, 2 rope |
| Stone axe | 4 wood, 6 stone, 2 rope | Padded vest | 3 hide, 4 scrap, 2 rope |
| Stone pick | 4 wood, 8 stone, 2 rope | Satchel | 4 hide, 2 rope |
| Spear | 6 wood, 3 stone, 2 rope | *Fire:* Cooked meat | 1 raw meat |
| Bow | 6 wood, 2 resin, 3 rope | Clean water | 1 dirty water |
| Arrows ×5 | 2 wood, 1 stone, 2 feathers | Herb tea | 1 clean water, 2 herbs |
| Torch | 2 wood, 1 resin | Stew | 1 raw meat, 1 clean water, 1 herbs |
| Bandage | 3 fibre, 2 leaves | *Drying rack:* Dried meat | 1 raw meat |
| Waterskin | 2 hide, 1 rope | | |
| Decoy | 2 scrap, 1 rope | | |

**Quick button:** the item that the player has chosen. Until they choose, or when it has run out: a bandage below 50 health, else what gives most for the
worse of thirst and hunger. What makes ill waits until its need is 50 points worse than one that something harmless would help with, and below
50 health until its need is weak. It does not wait for something that gives less than half as much: berries are no reason to go without water.

## 10. World

One island, 208×208 tiles, about 170 across, the same every game. The seed changes creatures, weather and loot in ordinary
crates, not the map.

| Region | Where | Character | Gives |
|---|---|---|---|
| Wreck Coast | south | Shingle, driftwood, the broken flotilla. Safest | wood, scrap, crabs, crates, wreckage |
| Pinewood | centre and west | Dense tall pines, dark even by day | wood, resin, deer, hares, herbs |
| Drowned Fen | east | Pools, reeds, dead trees, frequent fog | fibre, herbs, dirty water, boars |
| Pale Orchard | north-west | Expedition camp, bleached fruit trees, choir growth | berries, scrap, wreckage, more Kept |
| Cinder Ridge | north | Dark rock terraces, cold wind, the beacon mast | stone, little food |

**Caves**

| Cave | Entrance | Barrier | Holds |
|---|---|---|---|
| 1 Tidewell | Wreck Coast, west end | none | Machete, lantern, 3 clues, the holding cells |
| 2 Rootcellar | Pinewood | choir growth (machete) | Steel pick, 4 clues |
| 3 The Sump | Drowned Fen | rubble (steel pick) | Filter mask, modulator, 4 clues |
| 4 The Choir | Cinder Ridge, under the mast | spores (filter mask) | 4 clues, Vale, the Warden, the way out |

**The Tidewell** is drawn as a text map in `src/data/caves.ts`: that is the map, and nothing here repeats it. Its mouth is open to everybody at any time, in and out. Eight rooms lie around two pools: from the mouth one doorway leads up to the
hall, with the cell and the captive's pack off it, and a passage leads east to the drowned room with the lantern, which lies lower and has water over its whole floor. That water is only to be seen: only the old pool in its middle, which is darker, slows anybody down. Steps sound like steps in water in both, and nobody is heard from farther off in either (`render/sunk.ts`). A gallery and the store, where the machete is locked up, join the two, so no way in there is a dead end for long. Four Hollows keep it, at fixed posts:
two between the cell and the light, one by the lantern, one near the machete. They are there at the first visit and again whenever somebody is brought in; one that is put down stays down until then. Bare hands get everywhere except into
a small nook behind a boulder, which takes a pick and holds only salvage.

**Each cave asks for something before it gives up what it keeps.** What is wanted can be seen from the start, and whoever does not know how to get at it is stuck in front of something. The first three have theirs; the Choir gets its own later. Each has more layers than the one before it, and the second and third lead out of the cave and back. **How they go is in `docs/PUZZLES.md` and nowhere else, because that gives them away.** What holds for all of them:

- They are required. What needs doing can be done in any order that makes sense, at any hour and in any weather, and no wrong answer costs more than a few seconds or a short walk. Whatever takes its time there goes on while the player is elsewhere or asleep, as the rest of the world does.
- What somebody has done stays done, for them and for everybody who comes after them. Parts that belong to a puzzle take no place in the bag and cannot be dropped, stolen or used up. Whoever dies with one leaves it where it belongs, and the journal says so.
- Nothing that a puzzle needs can be broken or built over, and it is not offered while one of the Kept near it is after the player.
- The journal has one sentence about it under the goal, and another one after 8 minutes of play in which nothing has come of it. Neither says what to do. The map marks what somebody has laid a hand on. The signal never leads to any of it.
- Nothing is told by colour alone or by sound alone.
- Somebody who is brought into the Tidewell as a captive gets out as before and needs none of it.
- In games from before there were puzzles, whatever somebody had reached stays open.

**Barriers** stand in the mouths of the other three, and inside two of them. One can see each from outside. What gets past them is for the player to find out: nothing names the tool before they have it.

| Barrier | Opened by | Strokes | Heard within | After that |
|---|---|---|---|---|
| Choir growth | machete | 5, in a mouth 6 | 10 m | gone for good |
| Rubble | steel pick | 6, in a mouth 7 | 14 m, the last one 18 m | gone for good |
| Spores | filter mask | none | | they stay, and so does the need for the mask |

- **Growth and rubble hint** (`BARRIERS` in `src/data/places.ts`): "Tough as cable. It wants a proper edge", and "Jammed tight. It wants more than stone". They say what the stuff is like and what will not do. The button is dimmed and shows the barrier, not the tool. The map says the same for as long as a mouth is shut.
  A hint is true inside a cave as well, says that it can be got past, and sends nobody to look among the recipes. With the tool in the bag the button is bright, shows it, and says "Cut" or "Break".
- **Spores say nothing.** They show what they do: see below.
- The key gear only has to be in the bag. Without it nothing gets past: no walk, dodge, throw or building. What is cleared, in part as well, belongs to the world, so it stays that way for every survivor.
- **The mask has to be in the bag and goes on by itself** near spores and in the whole Choir. In a box at home it does nothing. That makes it the last key to be packed and not a thing that is found and forgotten.
- One exception, for rule 8 of section 7: whoever has left a pack in a cave can always get back in through its mouth. The same goes for a bag that somebody else has left there, and for a required thing. At the Choir they are told "Something was left in there: hold your breath", hold an arm over their face, and are not hurt or pushed.

**Spores without the mask** (`SPORES` in `src/data/hazards.ts`), at the mouth of the Choir and on both sides of the gap in the Sump:

1. **Before:** yellow flakes drift out and are seen from 16 m, and the hum of the Choir is heard. From 2.6 m on the figure clears its throat, bent over a little, at most once in 20 s. Nothing hurts yet, and one can walk up to them and stand there.
2. **Going in** is a push of the stick into them for 0.2 s, a dodge into them, or the button, which says "Go in" or "Go through" as if nothing were the matter. It takes 12 health. The figure coughs three times, bent over, in a cloud of flakes, and the edge of the screen turns red as with a blow. The Kept hear it within 6 m. No words.
3. **Back out:** they are driven back for half a second, up to 1.8 m and straight away from the spores, facing them. That is a walk like any other: it goes round what stands there, and stops at walls, water and the edge of a drop. They get their breath back until 1.3 s are over, at less than half their speed.
   They can dodge out of it at any time, and a blow ends it. It gives no protection against anybody.
4. **Again** takes a new try: the stick has to have pointed somewhere else or been let go, and the button has to come up. Whoever goes on holding either stands there in front of it and loses nothing more, however long that is. A button that was already down when they came within reach is no try at all. For 3 s after a loss another try only costs breath: they cough and go back.
5. **It can kill.** There is no health at which it stops. From full health that is nine tries. Whoever falls there has died of spores, or is taken alive the first time, by the same rules as for any other cause. Their things lie where the next one gets to them with bare hands.

With the mask on its way through is free at once: it is on the face from 3.5 m on, one breath through it is heard, and it says "Filter mask on: you can breathe".

**Each cave asks for something else.** The Tidewell teaches going softly past the blind. The other three have one hazard each, which lies on the ground in its own shape as well as its own colour, is told in a few words the first time that it is within 3 m, makes a sound, and has an answer:

| Cave | Looks like | Hazard | Answer |
|---|---|---|---|
| Rootcellar | Round brown cellars around a trunk | **Dry roots** crack under every step that is not a quiet one, and under a dodge. That is heard 13 m away, and most of its keepers are blind | Go softly, go round, or make them come |
| The Sump | Square concrete rooms around a black basin, pumps, planks | **Ice-cold water** up to the chest: 45% of the usual speed, and it takes 5 points of warmth a second. Without any warmth left it takes 2.5 health a second | Straight across, for a third of the warmth and no health, for whoever comes warm. With no warmth left the crossing costs about 17 health. Or dry round it, three times as far and past everybody |
| The Choir | A black nave with violet light, chapels on both sides, the heart of the root at its end | **Breathing pores:** every 7 s the root swells for 2 s with light, a mark and three rising pulls of breath, then blows spores out of its pores for 1.2 s. They do 10 damage, with the mask as well | Cross while it rests. From every pore one can walk off within the swell |

No hazard shuts anybody in: every one of these grounds can be left on every side, and none kills whoever leaves when it says so.

**The Rootcellar.** From the mouth a passage leads to the great cellar with the trunk in it. The steel pick lies at the end of the cellar north of that. The eastern cellars are longer to walk, and rubble closes the short way between them and the pick: whoever has just found it can break out there. Growth closes a
store with a clue and salvage. Four Hollows in the west, two Watchers in the east.

**The Sump.** From the entrance hall north either way: through the basin, or by the workshop and the gallery. Where the filter mask is kept is for the player to find out (`docs/PUZZLES.md`). Spores close the control room north of the pump house, where the modulator is, so the first thing that the mask opens is right there. Rubble closes a store. How high the water in the basin stands can change, and with it what is cold there, for everybody alike. Two Watchers, two Hollows,
a Breaker and a Caller.

**The Choir.** Straight north under the mast: porch, nave with a chapel on either side, choir stalls, and the round chamber of the root. The four clues are in the chapels, the nave and the chamber. Two Watchers, a Breaker and a Caller keep the upper nave, three Hollows the rest. The chamber has room for Vale (#33), the Warden and the way out (#34). Until they are there it
holds the heart of the root and a clue, and nothing in the game says that there will be more.

**Those who keep a cave** stand at posts and stay there until something draws them. The blind go by noise. Those who see notice somebody within 9 m whom they have in view, and take 0.7 s to believe it, so a step back in time is a way out. They go to look at a noise, and back. A Caller can call in Watchers here as well. They hunt until the player is out of the cave, and then they are gone: whoever comes back finds the others at their posts, and nobody at the mouth. One that is put down stays down; only the Tidewell is manned again, whenever somebody is brought in.

**Animals:** shore crab (food, slow), hare (snare, flees), deer (hide, flees), **boar (dangerous:** 60 health, 16 damage, charges if
within 5 m or hurt). Numbers in `src/data/animals.ts`:

| Animal | Where, how many | Comes back after | Health | Runs at | Gives |
|---|---|---|---|---|---|
| Shore crab | Wreck Coast near the water, 14 | 1 day | 12 | 1.7 m/s | 1 raw meat |
| Hare | Pinewood, 8 | 1 day | 10 | 7.8 m/s | 2 raw meat, like a snare |
| Deer | Pinewood, 6 | 1.5 days | 50 | 7.4 m/s, 4.3 with less than half its health | 2 hide, 2 raw meat |
| Boar | Drowned Fen, 4 | 2 days | 60 | 5.4 m/s, charges at 9 | 2 hide, 3 raw meat |

- **They look and listen.** A deer notices somebody who runs at 14 m, walks at 10, walks quietly at 5 and stands still at 3, and from behind at 60%
  of that. First it lifts its head and stares; it bolts if the player goes on, or comes within 4 m. Hares are a little less wary. A loud noise nearby
  makes them all run, a faint one makes them look up.
- **Hunting:** stop when it looks up, go on when it feeds. Damage to one that noticed nothing counts 1.5 times. An arrow kills a hare. It takes a deer below half its
  health, and then it limps, slower than the player runs. Snares catch hares without any of this.
- **They run from the Kept** (a deer at 9 m, and stares at one from 14), and take others of their kind with them. This is a warning that the player can read: animals feed
  audibly and fall silent when something is there; those that run from a Kept give a barking alarm with an amber mark, those that run from the player only patter away.
  While they only stare at a Kept they notice the player as at any other time, and look at whoever is nearer.
- **The boar** stares at whoever comes near and grunts. Within 5 m, or once hurt, it stands still, lowers its head, scrapes and glows for 0.8 s with a snort and a red mark or a lit Dodge
  button. It turns with the player for the first half of that only, then runs 8.5 m in a straight line. After that it stands and pants for 1.05 s, 1.8 s if it ran into
  something: that is the time to hit it (damage as for the Kept). It lets go of somebody who runs after a hit, and never damages what is built.
  On whom it cannot reach (behind walls, up on a ledge) it gives up within about 2 s, runs off, and leaves them alone for 20 s, unless they hurt it or come to where it can charge at them.
- **New ones** never come within 30 m of the player or 9 m of anything built, in water, or where they could not leave.

**Weather:** clear 60%, rain 25%, fog 15%, lasting 90–240 s. The Fen has twice the fog. Rain puts out torches held in the open
after 40 s, fills collectors, hides noise by 40% and chills, also by day (section 3). Fog cuts sight to 11 m, and takes the marks of all that is farther off.

- **The spells:** a new game begins clear. Every spell is drawn on its own, so the same can come twice in a row, and then goes on without a break. In the Fen fog is 30%, and rain and clear keep their
  proportion. What counts is where the player is when the next spell is decided. The weather is one for the whole island, and there is none under ground.
- **It is told 30 s ahead**, by the light, by a sign beside the hour and by a message that says what it will do. It comes and goes over 10 s.
- **A torch put out by rain** goes back into the bag with the time that it has left. It gutters for its last 15 s. It cannot be lit again in the same rain in the open. Under a roof it dries eight times as fast as it gets wet.
  Fires, standing torches and the lantern go on burning.
- **Noise in rain** carries 60% as far and adds 60% as much to attention. A kill counts in full. Animals hear somebody who moves from less far, but see somebody who stands still as before.
- **Fog is the same for everybody:** beyond 11 m the player sees nobody, not even beside a fire or as a dark shape that calls, and no Kept and no animal sees the player.
- **In fog one does not know what is out there.** Whatever makes a noise beyond 11 m has no mark. It is heard dull, from no side, and as loud wherever it is, up to 24 m: something is out there, and one does not know where, nor whether it is one of the Kept or a deer.
  So that this is noticed, a Kept that is hidden by fog is heard to tread or stand up to 17 m away, about every five seconds, also by day. The reason is the wish of a player: while a mark pointed at everybody whom the fog hid, nothing was lost by it. Whoever plays without
  sound knows less than others in fog, and only there. The fog closes and opens over 10 s, and the marks go with the sight.
- **What fog sounds like:** a soft hiss close to the ear. The wind is nearly gone, the sea has no side until one sees it, and no bird sings. Animals at their food fall silent for a Kept within 17 m, as always: that says that one is there, and not where.
- **Nobody is hit out of the fog unwarned.** A Kept that comes out of it is heard clearly and marked in that moment, also if it can be seen, at most every 5 s each. Everything within 11 m is seen, heard and marked as in clear weather: the raised arm, its sound, the red mark, the lit Dodge button.
  No blow, no leap and no charge of a boar begins beyond 11 m. The shortest times in seconds, measured from 11 m for one that comes at a run and does nothing else, from behind, by day and at night, over 16 runs each (`tests/sim/fog.test.ts`):

  | | speed | the player stands still: until the blow lands | of these with the arm up or the head down | the player runs right at it: until the blow | of these with the arm up or the head down |
  |---|---:|---:|---:|---:|---:|
  | Watcher | 5.0 m/s | 2.5 | 0.57 | 1.5 | 0.57 |
  | Caller | 4.4 m/s | 2.8 | 0.57 | 1.6 | 0.57 |
  | Breaker | 3.2 m/s | 3.7 | 0.87 | 1.9 | 0.87 |
  | Boar | 5.2 m/s, 9 in a charge | 2.4 | 1.5 | 1.4 | 0.93 |

- **What is marked through fog all the same,** and heard as ever: whatever is done to something that is built, by raiders, thieves or at a trap; the hum and the glow before a raid, and its arrival; the signal, the flashes and the warning of the beacon; and the rattle of a decoy, because the player has put it there and knows where it is. The radio in the pack comes from no side in any weather. What the player
  does is no different, but an arrow that hits something in the fog is only heard, and so is a blow on the decoy: that somebody is at it is what the fog hides. In caves there is no fog, and all noises there have their marks.
- **What fog is bad for:** going far, and being out when somebody is about, because one learns late from where they come. **What it is good for:** the Kept see 18 m by day and 11 m in it, so one can go past them; and it dulls steps by 40% for deer and hares, so a hunter who walks gets nearer: a deer notices them from 7 m and not from 10.
  A boar hears them as ever, because its grunt is a warning. It is a time to stay near the base and work, or to go hunting.
- **It is said once in a game,** when somebody stands in full fog for the first time and nobody is near: "Fog hides where sounds come from. It hides you too".

**Harvest regrowth:** plants 1.5 days, trees 5 days (never within 6 m of a structure), driftwood 1 day,
wreckage 3 days, boulders 6 days, crates 8 days.

**Wreckage** lies around the wrecks, the camp and other places where things were left behind. It gives 1 scrap and half the time 1 wood, by hand, so nothing
that needs scrap has to wait for a crate.

## 11. The last room: Vale and the Warden

The end of the Choir is a round chamber, 23 by 14 m, with room to run. In the north stands the heart of the root, and before it **Tobias Renn**, the engineer, whom the root has grown around. In each quarter of the room stands one of the
four **carrier relays** that he once put up. **Vale** stands at the west wall. Numbers are in `src/data/warden.ts`, her words in `src/data/vale.ts`.

### Vale

She is half Choir and says *we*, and she still answers. She does not fight, nothing can hurt her, and she does not leave her place. She is met as soon as somebody comes into the room and sees her, with a short entrance (below).

The button in front of her says "Talk". Her words come on a page of their own, a few sentences at a time, and the world stands still. A tap leads on, and "Leave" ends it at any point. She can be talked to again as often as one likes, but not while the engineer is on his feet.

| When | What she says |
|---|---|
| The first time | Who she is, that the notes in the caves tell it better than she does, and that he gets up when somebody comes near the root |
| With 10 or more of the 15 notes found | That it shows: whoever has read them asks other questions. That there is something to decide here, and that she would sooner not do it alone |
| After somebody has fought him and he hangs on the root again | That he goes on where he was, that he runs without looking, and that in the dark he goes by his ears. In turn with one of the first two |
| After the fight | That he is not dead, only off duty, and that the way to the root is open. With 10 notes in other words |

| After that, and again whenever she is asked | What is lost with either end: with the one the root, the long note, all that is left of her people's company, and herself; with the other the Kept go on, and so does she. That she does not know it all: not whether the Kept would wake, and not who listens out there. She does not say which she would take. And that a boat lies in the cave behind her |
| After the modulator is fitted | That the beacon says what she meant it to say. That she has work |

Until the fight is over she says nothing of what happens to her if the root dies, and that there is something to decide, but not between what.

### The Warden

He stands at the root and does nothing until somebody comes within 3.6 m of him or strikes him. The first time in a game this has a short entrance too. He has 420 health in three phases.

1. **Tethered** (100–65%). He hangs on the root and can go no farther than 3 m from where he stood. Near him he strikes, and to whoever keeps away the ground opens.
2. **Walking** (65–30%). He tears himself loose, walks after them and runs at whoever is far off. If he runs into a relay, it holds him for 3 s.
3. **Lights out** (30–0%). The root goes dark, and the relays fail after it, one after another within 2 s. He does not see any more, and goes by what he hears: the last sound, for 4.5 s. Whoever walks softly can come up to him. A dark relay can be **started again** with the button, in 0.9 s.
   It gives light for 20 s, and the noise brings him: he runs at it, and into it.

**His four blows.** Each has a wind-up of 0.85 s or more, a pose, a mark on the ground and a sound of its own, and any one of the three is enough to know which it is. The mark shows exactly what will be hit, and fills up until it lands. The dodge button lights up for whoever stands in it. All can be walked out of by somebody who starts at once, and dodged later than that.

| Blow | Phases | Wind-up | On the ground | Pose |
|---|---|---|---|---|
| **Arm** | all | 0.85 s | a wide sector before him, 3.2 m | one arm far back |
| **Slam** | all | 1.2 s | a ring all round him, 4 m | both arms over his head |
| **Root** | 1 | 1 s | a small ring under the player's feet | one hand in the ground |
| **Run** | 2, 3 | 1 s | a long lane | low, head down |

**When he can be hurt.** The root covers him, so a blow that comes at any time does a fifth of its damage. After three in a row the game says so. After an attack of his that **missed** he is open for 1 to 2 s, in a relay for 3 s, and in the dark to anybody whom he has not heard. If he hits, he is not open but strikes again. So standing before him with the button held loses, and one who gets out of the way
wins with any weapon. While he is open a blow does 9 and 40 % of its own damage: 21 with a machete, 18 with a spear, 15 with an axe, 19 with an arrow. So a good weapon makes the fight shorter, and none makes it hopeless. Nothing interrupts his blows, and nobody can push him aside: whoever walks into him is held up. While he gets up or goes from one phase to the next nothing hurts him, and he hurts nobody.

**In the dark** he is always to be seen: the lichen in his coat glows and he shimmers with it, every step throws a ring on the ground that is drawn through the dark, and the marks of his blows are as bright as before. Each step is heard, too. So neither light nor sound is needed, only easier. Without the marks (section 6, "How hard") he himself is still to be seen from everywhere in the room, and so is what he does with his arms, unless the root stands between him and the player. Then he is only heard.

**Losing** follows the rules of section 7. He goes back to the root and has the health with which the phase that he had reached began, for this survivor and for all that come after. The same if the player leaves the room for more than 3 s, goes out of the cave or is carried off. Until those 3 s are over he still strikes at somebody in the doorway or just beyond it, and nothing hurts him from there. On his way back he is as when he hangs there:
nothing hurts him, he hurts nobody, and he gets up again if somebody in the room comes within 3.6 m of him or strikes him. The phase then begins anew, and in the third the lights go out again. A phase that has been reached is never lost, and
nothing that the fight needs can be: any weapon and also bare hands do, and there are no other ways to get stuck. Nothing wounds him from outside the room.

If the fight has led him through the door and the player goes back in past him, he comes in again before he does anything else.

**The other Kept** do not come into this room. As long as the player is in it, those who were after them go back to their posts, and whoever had been called goes away.

**Beaten** he sits down at the root, alive. The root lets go of him, and the lights come on again. He stays there, and the room is open: to Vale, and to the root, where the choice is made (section 1).

### The two entrances

Vale's (`src/data/valeScene.ts`) and his (`src/data/wardenScene.ts`), played like all others (section 1, "The opening").

| Shot | s | Seen | Heard |
|---|---|---|---|
| Both 1 | 1 | The picture of play goes over towards them and gets dark | The root |
| Vale 2 | 5 | From the side, in the light of a relay: a woman in a pale coat, busy at the wall, with her back to us. She turns round and comes near. Lichen glows in one half of her face and in her sleeve. She raises a hand half way, as if she had to remember how | Her coat, a drop of water |
| Warden 2 | 4.8 | What hangs before the root is a man. He lifts his head, and then he tears himself up, with splinters and dust. The camera draws back: he is far bigger than the player, who stands before him | Bark that bends, roots that tear |
| Both 3 | 0.8 | Out of the dark into the picture of play, where nothing has moved | The root |

6.8 s and 6.6 s together.

- **Once in a game,** and the game itself remembers it: they belong to what has happened in this world, so they come neither after a lost fight, nor for the next survivor, nor on another phone to which the game was moved. They are marked as seen when they begin. Whoever plays without scenes loses nothing.
- **Nothing can hit** while they run, because the game stands still, nor in the first 2 s after: he is still getting up, and the other Kept keep out of this room.
- They tell nothing that one has to know. The game says in words that he gets up.

## 12. Fifteen clues

Each is a note of under 70 words with its signature, written by somebody who was there. All are in the caves: 3 in the Tidewell and 4 in each of the others. None is required to finish, but Vale's dialogue changes with 10 or more. The words are in
`src/data/clues.ts` and the people in `src/data/story.ts`; a test holds the two together.

**What happened**, by the years since the landing. The notes are taken from this, and anything new about the past has to fit it:

| Year | What | Told by |
|---|---|---|
| 1 | In April Dr. Imogen Vale lands with five others to study the Choir: **Tobias Renn**, engineer and her second, **Judith Crane**, surveyor, **Stefan Moll**, radio, **Agnes Pell**, doctor, and **Hugh Lomax**, stores. In May Renn puts up the mast, and they find that the root goes dim while it sends a steady note. Judith finds that all the lichen hangs on one root under the northern hill, sleeps beside it, and by July she has stopped speaking. She is the first. Vale sends their supply boat away by radio and puts her voice on the beacon: *do not come*. The voices of the expedition are not heard again outside | rootSketch (2 June), seedJars (20 June) |
| 2 | They dig the Sump to find the end of the root. In September it comes through the wall. Cold slows it, so Renn lets the basin fill with water. Judith stands in it | pumpLog (30 September), waterMarks (4 November) |
| 3 | In January, the second winter, the modulator burns out. The beacon goes on as a bare carrier, which every ship takes for a call for help. Renn mends the part by March and never takes it up: he has begun to listen. Stefan hears ships answer and cannot warn them, because his transmitter is in the beacon. In October the salvage boat *Constance* comes, skipper **Bette Harrow**, and winters in the cabin. Her mate **Dan Sorley** walks to the beacon and comes back Kept | wiringPlan (18 March), openRadio (12 October), chart (24 November) |
| 4 | The castaways of several boats eat together, thirty in November and nineteen in January. Stefan is among those who no longer do. Agnes finds the word for them: kept. Hugh and Bette follow | storeBook (8 January), sixCoats (10 February) |
| 5 | **Clara Wenning**, a passenger of the *Marigold*, writes down what the root sings. When a storm weakens the beacon for nine minutes, the Kept are quick. Agnes and Clara follow | noteSheets (6 May) |
| 6 | The cutter *Good Intent*, master **Edmund Thole**, comes to help. Vale waves them off from the rocks, and they take it for joy. Renn has gone to the root to look after the relays, and it grows around him | logbook (17 March) |
| 7 | In autumn Vale comes with fire to end it. Renn stands in front of the root and holds her until it is out | cutCoat (2 November) |
| 8 | The Kept take **Peter Lunn** and **Joss Merrick** of the fishing boat *Linnet* from the beach. Joss gets out of the cell, hides in the store, scratches what happened into the wall there, and is caught again | marks |
| 9 | Vale scratches the names of everybody who came into the wall | nameRows (1 January) |
| 12 | The flotilla follows the beacon and breaks on the rocks, eleven years after the landing. Vale is half Choir by now and says *we* | lastDiary, the player |

What nobody on the island knows for certain, and no note says: whether the Choir wants anything. The Kept bring whoever they find to where it can be heard, and what they do beyond that, each remembers from their work.

What the notes are for, in the order in which the caves open: the Tidewell says that the beacon has lured others before, that the Kept are people from the boats, and that those in the caves hear and do not see. The Rootcellar says what the root is and
what it does to whoever sleeps near it. The Sump says what the beacon is for, and what the modulator is and where. The Choir says what is lost with either end of the story, and that Vale is still somebody who answers. Each stands by itself, so any can be missed.
**Reading.** The button in front of one says "Read". The note opens on a page of its own, on paper or on stone, and the world stands still. It is in the journal from that moment on, also if the game is closed on the page. The journal, a page of the bag, lists what was found by cave and says how many there are, but not where. What was found since it was last opened is marked as new, and a dot on its button says so from the other pages. It belongs to the world, so the next survivor has all of it.

Who has read one looks at it again in the journal. Those of the expedition write its years; the others write what they know of the date, and the page adds how long ago that is. Behind the name stands the job of whoever belonged to the expedition, and for the others the boat they came on, with what kind of boat it was and its name in italics.

Not to be said by anything before the fight is over: that Vale would die with the root, and, before somebody has met him, that the engineer is still a danger. A note may let somebody guess it. Vale herself says that he gets up.

**The first words** of a new game are those of the opening (section 1): 52 in all, of Vale, the beacon, the search and the wreck. One tap skips them, and the next survivor only wakes up on the shore. Whoever skipped them is told what they are here for by the first signal, 30 s later: "Find Vale. Your radio picks up her signal. Follow the arrow."

**The goal** stands above the notes in the journal, in one sentence that is true at that moment and can be understood alone. Where the signal keeps quiet because it leads to somewhere close by, it says that they are close. It never names a cave that nobody has seen, nor gear that nobody has held.

**The signal.** The radio in the pack, which crackles with the talk of the Kept (section 6), also picks up the beacon. Its note runs in the root and is clearest where the root is open, and that is at the caves:

- **It leads** to the next cave that can be opened, and to the Choir in the end: from there backwards, whatever still shuts a cave asks for its key gear, and that for the cave it lies in. If the gear has been taken from there and is not in the bag, the signal leads to where it lies, be it a
  box, the floor or the bag of somebody who died. If that is in a cave, it leads to the mouth, and inside to the thing itself. In a cave that has nothing more to give, it leads to the way out; in the Choir, to the end of it.
- **It is heard** first 30 s after a survivor comes ashore, with a few words that explain it, and then every 100 s by day, every 180 s at night and in caves. At night it is softer.
- **It keeps quiet** while one of the Kept is near, from dusk to dawn of a raid, and within 14 m of where it leads (5 m in a cave). It comes when that is over. For somebody who was taken alive it is quiet in that cave until they have their pack back, because the radio is in it;
  the goal says so. If some of it does not fit into the bag any more, the rest is enough. Whoever gets out without it hears the signal again. After the next survivor has landed, and after coming in or out of a cave, it comes after a short while.
- **It is seen,** on Easy, as a mark of its own at the edge of the picture, an arrow to where it leads with two waves behind it, in the pale green of an instrument, for 3 s, and 5 s together with its words. As long as the words are there, so is the arrow: it moves aside for other marks, where any other would become one with them. The warning at the mast, which nobody is to follow, has a point with three waves instead. All other marks are drops.
- **It is explained** to every survivor, with the first one that they hear, and with two more as long as nobody in this game follows it, the last of them on a later day than the one before. To follow it means: twice they got to where it led within 60 s, from at least 25 m away. Once that is so, or with the tips off, every survivor is told once. The words come only above ground, and never while something else is being explained or if there is no room for the arrow: then a later signal brings them. For whoever has met Vale, or looks for the modulator, they begin like the goal does.
- **It sounds** like nothing that warns: one clean, high note, long and then short, always at the same pitch, without any sweep, beating or static. A test measures that against the hum before a raid, the radio of a Caller and the figures of the stages. The words that explain the radio wait while the signal is being explained, so that nobody has to read about both at once.
- **After the choice** it is over: there is nowhere left to lead to. While somebody looks for the modulator (section 1, "The choice") it leads to that.
- **Reading the goal** in the journal brings it 3 s after the bag is closed, for whoever wants to know which way, unless they are close already.

## 13. Pacing target

First full playthrough 3–5 hours, which is about 25–45 days when most nights are slept through. Expected: first shelter night 1;
Tidewell day 3–4; Rootcellar day 9–12; Sump day 17–22; Choir day 25+.
Key gear, needs and night limits create the pacing. Do not pad.
What was measured of it, and what is only assumed, is in `docs/BALANCE.md`.
