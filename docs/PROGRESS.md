# Progress

Read this first in a fresh session, then the open `v1` issues. GitHub Issues is the source of truth.

**Milestone:** 1 to 5 are built and Noah has played them. 6 (Story) is built and waits for Noah's playtest (#49). Of 7 (Release) everything is there but the release (#43). Before it come puzzles in all four caves (#203): two are in, two are to be built.
What is due is under "What comes next", and only there.
**Preview:** https://stilltransmitting.com, the one address for players. The same build is at https://still-transmitting-preview.chz160.workers.dev, which has saves of its own.
**Production:** not deployed. That is #43, at the end.

## What works
Milestone 2 is complete: one can live on the island, day and night. The automated player (#16) was its last part.

- The island of the game (#23): five regions, 16 landmarks, four cave mouths, five landing points, and a map page in the bag that fills in
  as one walks. The small test island is only for tests now (`?map=test` in preview builds).
  Each of the four sites for a base has been tested with closed walls, gates and a full camp, and with visits and raids on it.
- Day and night, a player to steer with a thumb, and a context button that chops, gathers, picks up, opens and attacks.
- The four Kept: Watcher, Caller, Breaker and Hollow, alone and in groups that circle, feint, carry off their fallen and lose their nerve.
  By day Watchers take their time, use the width of the picture and keep clear of the controls; the Breaker has a sweep that only a dodge avoids; those that are badly hurt limp and can be caught (#67).
  On the test island they come by the clock, on the real one by attention.
- Attention (#18): noise, fires at night and blood make the Kept more interested, quiet and distance less. At dusk and dawn that decides whether they watch, scout the base, probe its
  walls or raid it. There is no meter. Signs are birds that stop singing, a twig that snaps, radio clicks, glowing footprints, survey flags, knocks, damaged walls, a box that stands
  open, and before a raid a hum and a green glow on the side that they will come from. Animals fall silent with the birds and lie low. Raids damage the base, once a night at most, and end when their nerve breaks or at dawn.
  A test plays six days as somebody quiet and as somebody loud on four seeds: no raids against thirteen. Since the balance pass (#40) a fire at night is what draws the Kept, so somebody who builds, fights and sits up beside one has scouts, probes and a raid now and then, and somebody who sleeps at night beside a single fire is mostly only watched. Before that only the very loud ever had; `docs/BALANCE.md` has the numbers.
  Raiders look for the weakest place near them that lets them in, and whoever stands behind it with wood can hold it (#21). Pieces shake, splinter, groan before they fall and come down in pieces.
  Traps and snares wear and can be repaired.
- Sound (#20): every step, tool, material, blow, call, fire, page and alarm has a sound of its own, from its side of the screen and louder from near. Music goes by the time of day, and the radio in the pack
  plays a figure for each stage of attention, which is drawn at the lower edge of the screen in the same moment. Sea, wind, fires and the beacon follow the player. There are three volumes.
  The first radio was heard in a playtest and taken for a siren, so it is rarer now, is made of static, and says once in a game what it is (#125). **Nobody has listened to the new one.** All of it was measured in the browser (`tests/e2e/listen.spec.ts`): loudness on a phone's speaker, clicks, clipping, how different the cues are, and what is left of the music under a cue.
  Under the ground there is only the rock, with drops, an echo and music of its own.
- Weather (#27): clear, rain and fog, told half a minute ahead by the light, a sign beside the hour and a message. Rain chills, by day too since #181 so much that it weakens whoever stays out in it without a coat, which is seen on them: wet, and shivering. It puts out the torch in the hand, fills collectors, whose water can be seen, and lets noise carry less far.
  Fog hides everybody beyond 11 m from each other, and also where a noise comes from out there: it is dull, from no side and without a mark (#180). One of the Kept that comes out of it is heard and marked at once. An animal is not: it is only seen, and a boar grunts as ever. Fires and standing torches go on burning.
- Crabs, hares, deer and boars (#26), each in its region. They notice noise, the player and the Kept, and run from them; a boar charges. They give raw meat and hide, and come
  back after a day or two. They are heard and marked like the Kept when they cannot be seen, with marks of their own.
- The first steps and the cards (#36). A new game asks with short prompts for six things, from walking to a fire, and one tap on the cross ends that. Five cards stop the game once each and say what the radio, a probe, a raid, a survey flag or a low need is and what to do. They never come in a fight, in a cave or two in a row, and
  "Tips for new players" in the settings turns all of it off. What is said only once now waits behind a pause, a call and a turned phone too. A scripted player gets through the first steps in under a minute of play; **whether they help a person is a question below.**
- Hunger, thirst and warmth, which weaken the player well before they kill. Berries and pond water are eaten and drunk with the quick button.
- The bag: eat, drink, take in hand, set the quick item and drop. A second tab makes things, and says what is missing for the rest. So the
  player can make and use tools, weapons, a bow and torches, and break rocks with a pick. The attack button shows what is in the hand.
- The bag, its other pages and the storage box can also be used on old small phones, down to 568x260 (#96): nothing to tap is under 48 px, and what does not fit scrolls.
- Building: a third tab in the bag has the twelve blueprints. An outline goes ahead of the player, with buttons to place, turn and cancel; the large button then
  puts the materials in and repairs. The outline gives way to a boar that charges and to a Kept that is coming or that is near and seen, and one behind a wall or a trunk is only marked,
  as always; the marks keep clear of the outline's buttons and words. Pieces can be taken down again, small ones can be moved for free within the base (#131), a gate turns with the wall that it stands in (#230), and a storage box has a page to move stacks. Breakers break pieces, traps hurt the Kept, fires
  keep them out, and walls stop feet, sight, blows and arrows.
- Sleep: from dusk on, the button at a finished shelter lets the night pass, and a page tells the news of it. Visitors whom a fire or closed walls keep out give up after about 40 s and go away (#216), so a bed is not refused all evening. Those who give up at a fire tell the others.
- The game saves by itself, also what was done in the bag or a box, and comes back paused where it was left, after the phone has closed the page too. What is known of the
  island stays known. Damaged, full or missing storage is handled and said in plain words, and a small sign stays up while nothing can be saved.
  A preview page with `?map=test` has a game of its own and does not touch the one on the island.
- Backup, if the player wants it: "Backup" on the pause page makes a recovery code and keeps a second copy on the internet, which renews itself after sleep and on a pause.
  It goes on with the next survivor. After starting over, the pause page says that the copy is still of the old game.
  "Load a backup" on the title page brings the game to another phone. The game that was there is put aside and can be brought back. Without a connection the
  game is as before, and the copy is renewed on a pause once there is one again.
  A phone that goes off at any moment still knows its own copies afterwards (#145). Where a copy is not known, "Back up now" names the survivor and the day of both games before anything is replaced.
- The first defeat is not the end (#22). The survivor wakes in a cell in the Tidewell cave, half a day later, breaks the door, finds the pack in the next room and gets past two Hollows
  to the light. The second defeat is final for this survivor.
  Noah was caught there at once and had not understood that he should creep (#132). The page now says first what to do. Near a Hollow, in every cave, a ring on the ground shows how far the player is heard, the stick shows up to where it is quiet, and the first time that one hears the player a line says what to do.
  The Hollows themselves are as they were. Simulated people who only run get out in 3 of 20 games, those who only walk in 11, those who make one mistake and then do what the game says in 19 or 20, those who creep in all. **Whether people see the ring and get out is for the next playtest.**
- **Easy, Normal and Hard** (#231), chosen before a new game and changed in the settings. Easy shows everything, as the game did before, and fewer come only to watch. Normal leaves the warnings of attacks and raids, Hard leaves none, and the rest has to be heard. The table is chz160's. Games from before are on Easy. The automated player finishes the story on all three.
  **Nobody has played Normal or Hard by ear yet,** on headphones or on a phone's speaker, and whether one can is the first question below.
- **The first puzzle** (#205) stands between the player and the machete, and with it what the puzzles of the other three caves need: steps and stations as data, parts that take no room in the bag, a page for what stands in a cave, sentences in the journal that help without telling, and the small marks on the map. Rules without solutions are in section 10 of the design;
  **how it goes is only in `docs/PUZZLES.md`, which gives it away.** What somebody has done stays done for everybody after them. Games from before it keep what they had reached. The automated player solves it by its thumbs and by what it sees.
  Noah has begun to play it, and part of it offered itself on the way in, before anybody could know why (#235). So some of it stands elsewhere now, cannot be done before its reason is known, and says more plainly what has happened. Games under way go on where they were. What it keeps is in a store that looks like one now, and nobody is told beforehand what that is (#239). The room under water looks like one now, and the drawing of the long room like a passage (#241).
  Whether it is understood, and whether anybody is stuck, is for the playtest.
- **The second puzzle** (#206) keeps the pick in the Rootcellar. It has more layers than the first one and leads out of the cave and back. What stands in the way is there to be seen at once. Parts found on the way can be found in any order. Whoever had been where the pick lies in an older game finds the way open.
  How it goes is only in `docs/PUZZLES.md`. **No person has played it yet either.**
- After the second defeat somebody else goes on in the same world (#29). A page says who died, how long they lived, of what, and where their bag lies. Then another survivor with a name and a look of their own comes ashore in another region,
  with needs at 80, a torch, two rations and a bandage, and with a first defeat of their own. Everything done to the world stays: barriers, clues, the map, the camp, boxes, weather and time. The bag lies where the last one fell, or as near to it as bare hands
  can get, so that nothing that is needed to finish is ever lost. Closing the game at any moment leads back to the page or to the next survivor. A backup holds it too.
  Whoever takes the bag of somebody else is told whose it was, and only their own is called theirs.
- A pack that does not go into the bag all at once (#141), which was reported twice from a phone. The weapon and tools come first and materials last, the words count what was taken and what is still there, what is left lies there open and slack, and if none of it fits the button opens a page to swap things,
  without a noise and without time going by. That is the same for every pack on the ground. No store is safer than one's own box: a ruined one takes nothing until it is mended, and a pack takes 14 things and is looted by half at a death once somebody has opened it. **Not seen on a phone yet.**
- What the dead leave behind (#30). The camp is a ruin as soon as the next one is ashore: nearly half of it gone, the rest broken, crooked and overgrown, half of what was in the boxes taken, and now and then one to three of the Kept in it, who are heard before one runs into them. Nothing in it works until it is mended,
  and then it is the player's own. Boxes can be opened, pieces taken down. A journal lies in it and tells in a few sentences what that survivor did, each of them true; reading it stops the game and marks the remains on the map. The remains lie under a cloth beside the bag. There are five ruins at most; the oldest becomes a grave marker.
  A raid that gets the player ends with that, and the camp has the signs of a night that nobody saw. In the cave nothing of the island is heard or seen, and after coming out nobody new comes for a minute.
- The Tidewell (#24), the first cave, at the west end of the Wreck Coast. One can walk in and out at any time, and the game saves itself both ways. Eight rooms, black until somebody stands in them; four Hollows; the machete, the lantern, which lights 8.5 m
  without needing a hand, and three notes. Neither of the two finds can be lost. A captive and a visitor are in the same cave, and bare hands get out of it whatever was opened or taken before.
  Slipping in there does not end a raid: it is back 20 s after coming out. "Under the ground" in `docs/ARCHITECTURE.md` says how to draw another cave.
- The other three caves (#25). The Rootcellar in the Pinewood, behind growth that the machete cuts, has the steel pick and roots that crack underfoot. The Sump in the Fen, behind rubble that the steel pick breaks, has the filter mask, the modulator and a basin of ice-cold water with a
  dry way round. The Choir under the beacon, behind spores that only the mask gets through, and that hurt and drive back whoever tries without it (#179), has pores that the root breathes out of. Four notes in each. From the Rootcellar on some of the guards can see. What is opened stays open; no order of opening, dropping, storing, theft or
  capture can shut anybody out of the end.
- The story (#32). The first signal says whom to find, also to whoever skipped the opening. Fifteen notes by ten people lie in the caves, each on something that fits it, and open on a page that stops the world. The journal in the bag keeps them for every survivor, marks what is new, and says in one sentence what to do now.
  The beacon can be heard now and then: a clean note, with a mark at the edge that no warning has, from the direction of the next cave that can be opened, or of the gear that is needed for it, wherever that lies. It is explained the first time and keeps quiet around the Kept and on the night of a raid.
  The course of events behind the notes is in section 12 of `docs/GAME_DESIGN.md`. Vale's words (#33) and both ends (#34) fit it.
- Darkness and sight: a Kept is drawn only where there is light and nothing in the way. A hidden one is heard: treading, brushing through leaves, or
  a murmur of static while it stands still. Every sound that comes from somewhere has a mark that points there, and one that makes up its mind in the
  dark shows as a shape for a moment. This holds in every region of the island: landmarks hide what is behind them, and a Kept that one of them
  covers on the screen has its mark. By day a Watcher at its post can be seen nearly all the time, also in the thick of the Pinewood.
- After one visit the game starts and plays without a connection, and it can be put on the home screen. A new version comes in in the background. Before play has started
  it opens by itself, once; during a game the pause page has "Update now", which saves first (#117). A game that is played never changes by itself. So **after a deploy the first start shows the old version for some seconds**, until the new one is on the phone.
  The settings page says which version is running: the first seven characters of its commit.
  Browsers without full screen show the way to the home screen on the title page, and for good in the settings, under Picture (#165). It is tested in a browser whose full screen was taken away, **not on a real iPhone**.
- Settings (#37), from the title page and from the pause page: left hand, three sizes of buttons, vibration, picture quality (it adjusts itself unless one is chosen), the smoother picture, less shaking, less flashing
  and the three volumes. They belong to the phone and outlive every game. Less shaking and flashing go by the phone's own setting for reduced motion until the player chooses. For the left hand everything
  changes sides, also the bars and the corner buttons, and Watchers keep clear of the buttons where they are now.
  One test opens every page and every state of the controls at 740x360 with a notch, for both hands and with the smallest and the largest buttons: targets, size of words, clipping, overlaps.
  Another measures the contrast of all text as it is drawn, over white and over black. The caves are in both: each cave by its name, the mouths and gaps barred, being opened and open, what each ground says, the mask, what can be looked at in each, the door of the cell, a lost pack and all key gear.
  Play is also checked at 915x412, 568x260, 568x320 and 640x300. Less shaking and less flashing hold in all four caves: the star on key gear, the lamps and the root in the Choir are steady, its spores are dull, rooms open slowly, a barrier that breaks moves nothing, and after a cave the day comes up in 2 s. What warns stays: the pores rise, and a root that cracks throws up chips and is heard. How to add a screen to both: "Every screen is on one list" in `docs/ARCHITECTURE.md`.
- Full screen and landscape, pausing for a call or a turned phone, recovery from a lost picture, and picture quality that adjusts itself.
- The title is there with the first paint, before the game itself (#87). A tap on Play is answered at once, and the game starts as soon as everything is ready. All graphics programs are built before that,
  and the models of the Kept, of damaged pieces and of the open gate too, so that nothing of this comes in the middle of a fight. "Getting ready" in `docs/ARCHITECTURE.md` says what to add for something new.
- At most 60 pictures a second on faster screens, evenly spaced (45 at 90 Hz). "Smoother picture, uses more battery" in the settings switches that off, for this phone (#84, done and merged).
  The ground is drawn after what stands on it, so less is painted twice (#85, done and merged).

- Gear (#28): every item does what its text says, and a test goes over all of them. New are the decoy, which is thrown or dropped with the quick button and draws the Kept away, once each, and the Hollow every time; the padded vest, which takes a quarter off
  blows; the waterskin, with which one carries ten drinks instead of three (#128); and tea, which gives all stamina back. The attack button says how many arrows are left. Coat, vest, satchel, waterskin, lantern and mask show on the figure from every side, alone and together, and so does what is in the hand.
  They are cut to every survivor (#29): four builds, nine cuts of hair and hats, each piece in orange, and what they have of their own stays in front.

- The opening (#134): a new game begins with five short shots without speech, 39 s together, that tell why the player is here and nothing of what is to be found out. It goes on into the survivor waking up on the shore, and every later survivor wakes up like that,
  wherever they land. "Skip" is there all the time. A call or a closed page loses nothing, and the title shows it again. Later scenes need only data: "Scenes" in `docs/ARCHITECTURE.md`. **No phone has shown it yet.**
- Being taken alive (#135): after the first fall two shots without words, 10.4 s, show how one of the Kept drags the survivor to the Tidewell, throws them into the cell and shuts the door. Then comes the page that says how to get out, also after "Skip". **No phone has shown it yet.**
- The end of a survivor (#136): after the last fall the camera draws back from them, and then days go over their camp until it is the very ruin that the next one can come to. 8.5 s without words, then the card. Whoever had no camp, or died under the ground, gets a scene that fits. **No phone has shown it yet.**
- The scene before the first raid (#137): once in a game, at dusk and at home, under 6 s, they are seen as they come together in the trees on the side that they will come from. It comes only when nobody is about and the hands are free, and otherwise not at all. **Whether that moment feels right on a
  phone is not known.**
- The first time in each cave and at the beacon (#138): a look at the place without words, once in a game each. In a cave it comes with the first picture, at the mast in a free moment. **No phone has shown it yet.**
- The last room of the Choir (#33): Vale, who can be talked to and says something else to whoever has found ten notes, and the Warden, with three phases and four blows, each told by a pose, a mark and a sound. Both have a short entrance, once in a game. A phase that has been reached stays, for the next survivor too.
  After the fight he sits, and the way to the root is open. **Nobody has fought him with a thumb yet.**
- The choice, both endings and what comes after (#34). At the root one decides in two steps between silencing the beacon and fitting the modulator. Whoever does not have it is told where it is, whether in the Sump, in a box, in somebody's bag, on the ground or with one of the Kept, and the signal leads there if they want. Each choice has four shots, 19 s, that end with the tender
  leaving, then the credits, then one page that says what is different. After that the same survivor goes on on the same island: with a dark mast, half the attention and raids of three at most, or with a mast that warns and 14 m around it into which none of the Kept goes. It is saved before anything is shown, and the next survivor finds what was decided. **No phone has shown the endings yet, and nobody has decided there who did not know what comes.**

On Cinder Ridge the cold wakes whoever sleeps without a fire close by.

## The automated player
`npm run bot -- --seeds 20` plays three days on twenty seeds with the inputs of a person, prints a table, and fails if the game breaks or fewer than 18 of
them do everything and live. CI runs it. It also plays forty careless games of ten days and fails if fewer than 26 live, so that no number makes the island far deadlier for them unnoticed (#40). `--style all` compares all ways to play, `--map test` uses the small map, and `--seed 7` tells what one of them does.
If a survivor dies, it goes on with the next one and the table says how many it took. "Lived", the days and the cause are about the first one, as before, so the tables can be compared. All other numbers are about all of them.
**The whole story** (#35). `npm run bot -- --story --seeds 20` plays from the landing to the credits and two days on, each game in one go and with nothing but inputs, and fails if one does not get there. Odd seeds end with silence, even ones with the transmission. `--json file` writes all of the
table and more into a file, for the balance (#40): days and minutes to each cave and to the end, deaths and causes, raids, health lost by cause, meals, hits by weapon, and who was met. CI plays 26 of these games on every merge, in four jobs of two to four and a half minutes; tables and files are on the page of the run.
The table is from before the balance pass; `docs/BALANCE.md` has the one of today and what somebody slower and louder gets. Measured on b80a323, with the rain of #181 and the mouths of #179, on the machines of CI. **The careful bot on seeds 1 to 20: all 20 came to the end,** ten with each ending. "Minutes" are those that were played until the choice; nights that are slept through take a moment. The numbers under the caves are the days on which it first went in; after a dash comes the day on which it had what lies there, if that was a later one.

| seed | ending | by | on day | minutes | taken alive | deaths | tidewell | rootcellar | sump | choir | raids | health lost to | ate and drank | hits with |
|---:|---|---|---:|---:|---:|---|---:|---:|---:|---:|---:|---|---|---|
| 1 | silence | no. 1 | 9 | 41 | 0 | - | 3 | 7 | 8 | 9 | 0 | warden 96, kept 52, spores 45 | berries 49, cleanWater 14 | machete 58, spear 2 |
| 2 | transmit | no. 1 | 11 | 49 | 0 | - | 3 | 6 | 8 | 9 | 0 | warden 48, spores 40, kept 23 | berries 46, cleanWater 17, cookedMeat 3 | machete 54 |
| 3 | silence | no. 1 | 9 | 42 | 0 | - | 3 | 7 | 8 | 9 | 0 | kept 167, spores 65 | berries 46, cleanWater 15, cookedMeat 1 | machete 65 |
| 4 | transmit | no. 1 | 10 | 44 | 0 | - | 3 | 6 | 7 | 8 | 0 | warden 72, spores 70, kept 23 | berries 46, cleanWater 16, cookedMeat 2 | machete 48, spear 1 |
| 5 | silence | no. 1 | 10 | 49 | 0 | - | 3 | 7 | 9 | 10 | 0 | spores 50, warden 48, kept 47 | berries 50, cleanWater 17, cookedMeat 1 | machete 52 |
| 6 | transmit | no. 1 | 10 | 45 | 0 | - | 3 | 6 | 7 | 8 | 0 | spores 70, warden 48, kept 14 | berries 43, cleanWater 16, cookedMeat 3 | machete 56 |
| 7 | silence | no. 1 | 8 | 36 | 0 | - | 3 | 7 | 7 | 8 | 0 | spores 50, warden 24, kept 18 | berries 43, cleanWater 12 | machete 52, torch 2 |
| 8 | transmit | no. 1 | 10 | 45 | 0 | - | 3 | 6 | 7 | 8 | 0 | spores 85, kept 68, warden 48 | berries 52, cleanWater 15 | machete 59 |
| 9 | silence | no. 1 | 9 | 41 | 0 | - | 3 | 7 | 8 | 9 | 0 | spores 50, kept 47, warden 24 | berries 44, cleanWater 15, cookedMeat 1 | machete 55 |
| 10 | transmit | no. 1 | 11 | 49 | 0 | - | 3 | 6 | 7 | 9 | 0 | spores 50, kept 28, warden 24 | berries 36, cleanWater 19, cookedMeat 6 | machete 57, spear 1 |
| 11 | silence | no. 1 | 9 | 42 | 0 | - | 3 | 7 | 8 | 9 | 0 | warden 96, kept 71, spores 65, warmth 10 | berries 44, cleanWater 15, cookedMeat 1 | machete 65 |
| 12 | transmit | no. 1 | 11 | 49 | 0 | - | 3 | 4 | 8 | 9 | 0 | spores 35, kept 32, warden 24 | berries 50, cleanWater 17, cookedMeat 2 | machete 56 |
| 13 | silence | no. 1 | 8 | 35 | 0 | - | 3 | 6 | 7 | 8 | 0 | warden 72, spores 25, kept 14 | berries 43, cleanWater 13 | machete 50 |
| 14 | transmit | no. 1 | 10 | 45 | 0 | - | 3 | 6 | 7 | 8 | 0 | spores 100, kept 27 | berries 49, cleanWater 16, cookedMeat 1 | machete 53, spear 1 |
| 15 | silence | no. 1 | 10 | 45 | 0 | - | 3 | 7 | 8 | 10 | 0 | spores 75, warden 72, kept 36 | berries 53, cleanWater 15 | machete 57, torch 2 |
| 16 | transmit | no. 1 | 10 | 45 | 0 | - | 3 | 5 | 7 | 8 | 0 | kept 125, spores 75, warden 24 | berries 52, cleanWater 16 | machete 63, hands 2 |
| 17 | silence | no. 1 | 8 | 37 | 0 | - | 3 | 5 | 7 | 8 | 0 | spores 145 | berries 34, cleanWater 15, cookedMeat 3 | machete 61, torch 2, spear 1 |
| 18 | transmit | no. 1 | 11 | 49 | 0 | - | 3 | 7 | 8 | 9 | 0 | spores 75, kept 42 | berries 54, cleanWater 17, cookedMeat 1 | machete 65 |
| 19 | silence | no. 1 | 10 | 48 | 0 | - | 3 | 8 | 9 | 10 | 0 | spores 100, kept 28, warden 24 | berries 54, cleanWater 15 | machete 56 |
| 20 | transmit | no. 1 | 11 | 54 | 0 | - | 3 | 8 | 8 | 9 | 0 | warden 96, kept 92, spores 65 | berries 55, cleanWater 18, cookedMeat 1 | machete 62, torch 2 |

Kept, spores, Warden and warmth together took 157 health in a game on average, 67 of that the spores. The three days to the Tidewell are its own rule (`cavesFrom`); after that it goes as soon as it can.

**Somebody dies for good, and the next one finishes:** the reckless bot fights everything, notices no blow and treats no wound until somebody has died of it. Nothing is done to it. All six games had a first survivor who was taken alive and later killed, and a second one who finished:

| seed | ending | by | on day | minutes | taken alive | deaths | tidewell | rootcellar | sump | choir | raids | health lost to | ate and drank | hits with |
|---:|---|---|---:|---:|---:|---|---:|---:|---:|---:|---:|---|---|---|
| 1 | silence | no. 2 | 18 | 109 | 1 | day 8: boar | 10 | 16 | 17 | 18 | 0 | kept 134, boar 82, spores 55, warmth 2 | berries 89, cleanWater 25 | machete 52, spear 41 |
| 2 | transmit | no. 2 | 21 | 118 | 1 | day 9: boar | 13 | 17 | 17 | 19 | 0 | kept 162, warden 72, warmth 45, spores 40, boar 32 | berries 101, cleanWater 28 | machete 65, spear 31, stoneAxe 2 |
| 3 | silence | no. 2 | 17 | 113 | 1 | day 12: boar | 14-15 | 16 | 16 | 17 | 0 | kept 100, spores 90, boar 52, warden 48, warmth 33 | berries 86, cleanWater 23 | spear 75, machete 55, stoneAxe 3 |
| 4 | transmit | no. 2 | 24 | 142 | 1 | day 10: kept | 13 | 21 | 21 | 22 | 0 | kept 177, boar 32, warmth 27 | berries 119, cleanWater 31 | machete 105, spear 60 |
| 5 | silence | no. 2 | 16 | 96 | 1 | day 7: kept | 9-10 | 14 | 15 | 16 | 0 | kept 136, boar 48, warden 48, spores 45, warmth 28 | berries 78, cleanWater 23 | machete 52, spear 45, stoneAxe 4 |
| 6 | transmit | no. 2 | 23 | 134 | 1 | day 11: boar | 14 | 19 | 20 | 21 | 0 | kept 142, boar 73, spores 30, warmth 18 | berries 113, cleanWater 30 | spear 55, machete 52 |

**Forty more, seeds 21 to 60,** on the same version and on another computer: all 40 careful ones came to the end, on day 8 to 13 and after 48 (37 to 58) minutes. Three were taken alive, nobody died, and there was no raid either.

**Not every heir gets there.** Of the reckless seeds 7 to 22, which CI does not play, 15 of 16 finished (run by hand before #179 and #181 were joined, 7 to 17 on df285c5 and the others on 12d8b5f). Seed 20 did not in 40 days: its bag was full, and it threw things away, picked them up again and could not reach its bed for what lay around it. Its own things
had the button before the bed. With #172 they do not any more, and seed 20 comes to the end: transmit, by no. 2, on day 18 after 110 minutes, one death (day 10, boar).

- **A game took the careful bot 45 minutes of play (35 to 54), and 116 (96 to 142) with a death on the way. The brief wants 3 to 5 hours for a first playthrough.** The two cannot be compared as they are: the bot is not a person. It knows all rules and recipes, never reads a page, thinks for no time, opens no menu, and leaves for the next cave the moment that it can.
  `docs/BALANCE.md` takes a person's time apart: about 2.6 hours, a little less than the brief asks for, and most of it is not measured with people. How long people need has to be asked and measured with people (#49), and what follows from it was decided in #198: puzzles in every cave (#203). What the numbers do say is that nothing in the game itself keeps anybody from finishing in ten days, where section 13 of the design expects the last cave on day 25 or later.
- **There was no raid in any of these games, and the careful bot has none today.** It makes little noise, so attention stays low, and behind walls a sleeper is seldom woken. So the runs say nothing about whether the story can be finished under raids; see below for those that were forced.
- **The machete does nearly all of the fighting** once it is there, and the spear before that. No game used a bow. It eats berries and drinks boiled water, and hardly any meat. That is what this bot likes and not what is best.
- All four caves, all four kinds of Kept and the Warden, all four animals and all three kinds of weather turned up. `tests/sim/story.test.ts` counts that in two games, and fails if one of them is missing.

**The last fight** (#33), 20 seeds each, measured again with #34. The bot begins inside the room, 5 m south of him and 1 m to the east, a few steps from the door by which one comes in, with full health and nothing said by Vale yet. The time is from the moment he gets up until he sits:

| | careful: won | seconds | health left | careless: won |
|---|---:|---:|---:|---:|
| spear, vest, 2 bandages | 20 | 70 (54 to 102) | 72 | 10 |
| bow with 40 arrows, spear, 2 bandages | 20 | 70 (49 to 111) | 76 | 1 |
| stone axe, 2 bandages | 19 | 92 (64 to 129) | 73 | 2 |
| machete, vest, 2 poultices | 20 | 49 (32 to 69) | 86 | 16 |

From before the mouth of the cave, with a machete and no vest, the careful one heard Vale, beat him, heard her again and came out in 19 of 20 games; the other time it was hurt on the way, heard Vale and came out without having tried. `--end silence` or `--end transmit` lets it choose at the root as well, by its input alone (#34).

What follows is from #33 and was not measured again. Whoever stands still and holds the button, or walks after him and holds it, never got past the first phase, with any of the four, in 20 games each.

Longer games work too, with `--days 10`. After about a week the bot has built and seen everything, and walks about.
On the island, three days on seeds 1 to 20, with attention (#18), the animals (#26), raids on a base (#21), weather (#27) the caves (#24, #25), the gear (#28), the survivors (#29), their ruins (#30), the notes (#32), and lost packs and key gear (#141, #31), measured on 89d28a2. The numbers are about the bot and say nothing about fun. All but the first are means:

| | lived | health lost to blows | to needs | hits by boars | Kept put down | nights slept |
|---|---:|---:|---:|---:|---:|---:|
| careful | 20 | 3 | 0 | 0 | 0.4 | 3.0 |
| wakeful: careful, but never sleeps | 20 | 1 | 0 | 0 | 0.5 | 0 |
| careless | 20 | 24 | 16 | 0.6 | 1.6 | 2.6 |

The careless one differs a lot from game to game. Over seeds 1 to 120 it lost 31 health to blows on average before the weather, and 119 lived. Just before #94 that was 26, also with 119: with a difference of 4.5 ± 2.9 that may well
be chance. More boars hit it, but in sixty of those games none of them did so within a second and a half after a dodge without the stick.

And ten days on seeds 1 to 10, on the same version (before it, this table was about seeds 31 to 40, so the two cannot be compared line by line):

| | lived | health lost to blows | to needs | hits by boars | Kept put down | nights slept |
|---|---:|---:|---:|---:|---:|---:|
| careful | 9: one died of spores in a cave | 89 | 6 | 0 | 11.6 | 9.8 |
| wakeful | 10 | 139 | 3 | 0 | 15.9 | 0 |
| careless | 9: one was beaten by a boar | 177 | 65 | 5.2 | 10.0 | 7.8 |

All careful and wakeful ones had every key item after ten days and had read 12.6 of the 15 notes on average, 13 at most: two or more lie where the bot does not go.

**The gear of #28 changed little for the bot**, measured on the same seeds just before it, after #25 had been joined with the settings (#37) and the fixes to raids and sleep (#111): over three days 6, 6 and 25 health lost to blows (careful, wakeful, careless), over ten days 107, 118 and 136, and 10, 10 and 8 lived.
The reason is that it hardly gets to wear anything. It does not hunt, so in ten days no careful or wakeful one had the hides for even a waterskin; 4 of the 10 careless ones, who fight more animals, sewed one.
Given 14 hides at the start, six careful ones (seeds 31 to 36) sewed the waterskin and the vest, five also the satchel and the coat. All lived, and they lost 51 health to blows in ten days, where the same six lost 111 without the hides. **Vest and coat together are strong for whoever hunts**; but 14 hides are a lot to hunt for, so they stay as they are (`docs/BALANCE.md`).

**Three drinks (#128) did no harm to the bot**, measured on the same seeds just before: over three days all 20 of each style did everything, before and after. Over ten days 9, 10 and 9 of 10 lived, before 10, 10 and 8; the careful one that did not was beaten by the Hollow in a cave and not thirsty. The careless one lost 177 health to blows
instead of 141, most of that to boars, which ten games are too few to judge. The careful and the wakeful one never had a waterskin, so they lived on three drinks.

The careful and the wakeful one go into the Tidewell on the morning of the third day, in all of these games. Each time they come out with the machete and the lantern, and have looked at two of the three clues.
The careless one stays out of caves. All that the careful one loses to blows in the first table it loses in there: one blow each in 3 of the 20 games. In one game (seed 7) it is through the Rootcellar as well before the three days are over. The table of the bot counts key gear that lies in the box at home too.
Before #24 (raids and weather as now) the careful and the wakeful one lost 0 and 1 health to blows in three days, and 4 and 3 in ten. With the machete they put down more of the Kept than before (2.9 and 6.0 in ten days instead of 1.2 and 1.4)
and take more blows from them. How it compares with the other weapons is in `docs/BALANCE.md`.

**In ten days the careful and the wakeful one go through all four caves in nearly every game** (#25). Just before #28 the wakeful one did in all ten, the careful one in 8 of 10; since then they went into a cave four times or more in 9 and in 10 of ten games. That is why they lose and put down so much more than before: it was 11 and 13 health and 2.9 and 6.0 of the Kept. The careless one stays outside. In the runs since the weather 7 to 9 of its ten lived; differences that small say nothing.
One of the two that did not had no time for the Choir (seed 38). In the other one (seed 35) a boar lives 5 m from the mouth of the Sump, and the careful bot keeps away from boars, so it turned back every time. That is its style and not a closed way: people can fight the boar, or walk past it. The styles that do not shun boars (`newcomer`, `settler`) got past all of them.
In three whole games of 25 days that were run by hand (seeds 1 to 3) the machete was found on day 3, the steel pick on day 6 or 7, the filter mask on day 7 or 8, and the last room of the Choir reached on day 8 or 9, with 12 or 13 of the 15 clues. All three lived. **Section 13 of the design expects days 3 to 4, 9 to 12, 17 to 22 and 25 or later.**
The bot goes as soon as it has the key and knows the mouth, and never stops to wonder. How long people take is a question below; `docs/BALANCE.md` estimates it.
From the mouth, on the day of section 13 and with the gear of that time, 24 seeds each: Tidewell 45 to 63 s, Rootcellar 83 to 140 s, Sump 125 to 168 s, Choir 132 to 208 s. Nobody was taken, and the least health on the way was 28, in the Choir. `tests/sim/bot-caves.test.ts` plays five seeds of each, and three games through all four in order.

In the games before #25 those that were taken got out of the cave again and lived to the end of the ten days. A game in which the bot is taken counts as not lived, whatever comes after it.

Before the weather 9 of the careless ones lived ten days, and over three days next to nobody lost health to needs. **What is new is the cold of a wet night.** Rain takes the warmth of the night from 15 to 0, and the careless bot goes to
its fire only when next to nothing is left. The careful ones go sooner and are home before dark. Whether people are caught like that is a question below.

**Rain that matters by day (#181) made nobody die of cold.** The same seeds just before it (db6ac2c) and with it, both without #180. "Weakened" are the seconds in which warmth is below 25, "from cold" is the health that cold took. All but the first are means for a game:

| three days, seeds 1 to 20 | lived | from cold | from all needs | from blows | weakened by day | weakened at night |
|---|---:|---:|---:|---:|---:|---:|
| careful, before / after | 20 / 20 | 0 / 0 | 0 / 0 | 3 / 3 | 0 / 10 | 0 / 0 |
| wakeful | 20 / 20 | 0 / 0 | 0 / 0 | 1 / 3 | 0 / 16 | 43 / 47 |
| careless | 20 / 20 | 14 / 9 | 16 / 11 | 24 / 19 | 1 / 110 | 175 / 158 |

| ten days, seeds 1 to 10 | lived | from cold | from all needs | from blows | weakened by day | weakened at night |
|---|---:|---:|---:|---:|---:|---:|
| careful, before / after | 10 / 10 | 0 / 3 | 2 / 7 | 121 / 145 | 0 / 140 | 9 / 24 |
| wakeful | 10 / 9: spores in a cave | 0 / 0 | 2 / 8 | 160 / 183 | 0 / 154 | 149 / 161 |
| careless | 9 / 8: all three by boars | 61 / 41 | 65 / 49 | 177 / 181 | 2 / 445 | 744 / 604 |

The careful one lost 3 health to cold in ten days, where it had lost none. Ten games are too few to say whether more blows and one or two deaths more are chance: whoever is cold is slower, so some of it may not be. The careless one lost less to cold than before, probably because it now goes to its fire in the rain by day too.
For this the bot has learned to go to a fire within 25 m when the rain by day has weakened it, and to stay until it is warm through. Without that the careful one was weakened for 74 seconds in three days, and not for 10.
It says nothing about the first day: each of 40 bots had its fire within 44 s, before any rain. That case is played by hand in `tests/sim/needs.test.ts`. **No phone has shown the shivering, the drops and the wet clothes yet.**

**Fog without marks (#180) changed little for the bot.** It is not told of what it could not place, so it knows as little as somebody without sound. The careful one over ten days on seeds 1 to 20, before and after: all 20 lived and had all key gear both times. Health lost to blows 133 and 152 on
average, all but 14 and 28 of the 20 games together in caves, where there is no fog. The games go another way as soon as one animal looks up later, and the caves with them. In fog itself, 100 minutes before and 109 after, it took no blow before or after, and killed 6 animals each time.
The bot sleeps through the nights and avoids what it sees, so this says that fog is not unfair to a careful player, and not whether it is tense.
**The walk through the Fen to the Sump**, 17 s from its edge to the mouth, was made 80 times by a script that holds the stick and minds nothing: ten seeds, by day and at night, with nobody and with two Watchers beside the way, in clear air and in fog. It arrived each time, and boars, the only ones that hit it,
hit it as often in fog as in clear air (16 times in 40 walks). With the Watchers there 93 noises came out of the fog in 20 walks.

An earlier run had a game that was stopped (careful, seed 34, day 3), because a wall had been finished on top of a crab that lay there beaten. Since #94 a wall waits for a beaten animal too.

On the test map, where the Kept come by day as well, all 20 careful bots lived and 19 did everything: one did not get to sleep.

- **The bot hardly ever gets the Kept interested, so it meets no raid.** In six careful games of ten days attention at dusk was mostly 0 and never above 22, so every night was in the
  watch stage. In the twenty games of three days, 2 of 60 nights were in the scout stage.
  These games are from before #40, when a day without work took 28 points off; it is 16 now. The bot fells few trees once it has built everything. How loud people are is a question for the playtest; what louder ones meet is in `docs/BALANCE.md`.
- **Raids do not kill the bot.** To see that, attention was set to 90 at every dusk from the third day on, for five days on seeds 1 to 10. The careful one met 20 raids, all of them by being woken, and the wakeful one 30.
  All 20 lived and lost 5 and 19 health to blows on average in the five days, 50 at most. Their bases of about 45 pieces lost 6 and 10 each. Without #21 that was 6 and 11 pieces, and 9 and 23 health, which is no clear difference. The bot does not repair during an attack.
  The same trial with the Tidewell, where both fetch the machete on the third day: 22 and 30 raids, all 20 lived, and they lost 12 and 25 health to blows, 46 at most. In the raids 2 and 4 pieces of each base fell.
- **Boars are a danger only to those who do not look out.** The careful bot walks around the ones that it sees or hears, also when it lives in the Fen. None charged it in the games above, also not over ten days.
  The careless one is charged about once in two days, and more than half of the charges hit it. When the bot is charged, it jumps aside and hits back.
- **Watchers keep the careful bot awake for a whole night now and then:** when it begins its game near boars, in 3 of 24 games, before #67 as well as after. It walks up to them, they back off and come again.
- It does not hunt. It takes the meat and the hide of what stands in its way, and sews a waterskin, a vest, a satchel and a coat out of that, in this order, once it has enough (#28). How seldom that is, see above. The styles `settler` and `newcomer` do go hunting (#40).
- It does not make the club, bow, arrows, herb tea, stew, dried meat and stone walls by itself yet. All but the last two were made in a trial with those goals
  added.
- By the second evening tools and supplies take 11 of the 14 places in its bag, which leaves little room for the parts of a bow. In that trial one of two bots
  never got one together in four days, because it did not think of leaving things in the box.
- Machete and lantern take two more places, for good. So once it has them it leaves the spear and the torch behind (`OUTDONE` in `src/data/bot.ts`). Before it did, its bag was so full that it threw out and picked up the same wood for days and slept
  beside a dead fire. People may feel the same squeeze: ask.
- What lies on the ground, and a storage box, get the button before plants do. So a fern beside the box can only be reached from the far side. The bot walks around. See whether people mind.
  What the bot or a player has put down themselves is not in the way any more: it comes after all work and stays there until somebody presses for it (#172). Noah had run into that.
- **What was put down stays down (#172), and what that did to the bot.** It used to throw things out 730 times in ten days and to get most of them back by walking over them. Now it goes for them and presses, if it needs them and that is quicker than a new plant or tree. The same seeds over ten days, `main` (b905d34) and with this:

  | | lived | health lost to blows | stuck, s | looks around, s |
  |---|---:|---:|---:|---:|
  | 31 games, careless | 25 → 26 | 171 → 198 (± 9) | 30 → 27 (± 2) | 202 → 395 (± 29) |
  | 10 games, careful | 10 → 9 | 158 → 154 (± 36) | 8 → 9 (± 2) | 431 → 519 (± 58) |

  In brackets is the standard error of the difference. **The careless one may lose a little more health to blows. How much, or whether at all, is not settled.** Four of those 31 seeds (205, 206, 212, 214) had been picked because this version did badly on them.
  So it was played on 51 more that nobody had chosen by their result, against 81f79c4:

  | careless, ten days, the same seeds | games | lived | health lost to blows |
  |---|---:|---:|---:|
  | 401 to 408 | 8 | 6 → 6 | 180 → 201 (± 22) |
  | 501 to 519 | 19 | 15 → 14 | 186 → 168 (± 15) |
  | 520 to 543, fixed before the first of them was played | 24 | 16 → 21 | 176 → 199 (± 17) |
  | these 51 | 51 | 37 → 41 | 180 → 188 (± 11) |
  | these 51 and the seeds 1 to 27 from above | 78 | 59 → 63 | 178 → 190 (± 8) |
  | the four that were picked | 4 | 3 → 4 | 153 → 218 (± 19) |

  So the best guess is 12 more in ten days, with anything from nothing to 27 possible. Whether that is good enough is for Noah to say. From one seed to the next the difference scatters by about 70 either way, so it takes some 50 pairs to see one of 20. An earlier version of the bot, on an older `main`, came to 173 → 182 (± 9) in 59 games, and 52 → 45 lived.
  Three faults of the bot that this brought to light are mended. They cost it time and trees, but mending them did not bring the blows down: it stood on its own pile while the button was for the bush beside it, it felled trees whose wood had no room in the bag, and with a full bag it threw out or put away what it had just fetched for a goal, again and again.
  It loses less time to picking things up, is done with its work sooner and looks around the island for longer, which is where many blows fall. Whether that is the cause is open: when both versions stayed at home instead, the difference in 16 games was +22 (± 19), so neither gone nor there. A person who wants their things back presses for them.

- **With the survivors (#29) both tables are the same as with the gear alone,** measured again after the two had been joined, all three ways to play over three and over ten days. Nobody dies for good in these games: the one who is taken gets out and lives.
  To see it go on, `tests/sim/bot-survivors.test.ts` brings it down again and again.

## What comes next
1. **Noah plays:** the Tidewell puzzle (#223), the Rootcellar puzzle (#225), Normal and Hard (#245) and the story to its end (#49). What Noah has found so far is merged: gates (#230), what stands outside the Tidewell (#235), its store (#239) and two of its rooms (#241), the names of boats in the notes (#238), and the three levels (#231) with what was left over from all that (#244, #250). Noah answers in the session or on the issue. More questions are at the end of this page.
2. **The puzzles of the Sump (#207) and the Choir (#208).** They wait for what Noah says about the first two, because they are longer still. The design is in `docs/PUZZLES.md`, which gives everything away. #203 closes with them.
3. **One contrast check was red in CI once** without a known reason (#243). The next red run brings its pictures along.
4. **The release (#43),** last: bot tables measured again, an independent comparison with every requirement in `PROMPT.md`, production, and the final playtest. Notes for it are in a comment on the issue.

That no game becomes unwinnable (#31) is checked by `src/bot/keygear.ts` in every game of the bot and the tests, and `npm run ordeal` looks for ways to break it. That is no proof: most of the holes were found by reading, and not by random play.

## Known limits
- The page about a death names the place of a bag, and the map marks it. What lies in the box of a ruin or loose is not on either. The signal and the goal in the journal lead there, but only for the gear that opens the next cave, and to the modulator for whoever has asked for it at the root: nothing points to a lantern in such a place.
- The Pixel 9 holds 60 at the highest quality in the three worst scenes (`docs/BUDGETS.md`). Three addresses open the three worst scenes on the phone, play each for a minute and show one page of numbers for a
  screenshot: https://stilltransmitting.com/?scene=raid, `?scene=forest` and `?scene=warden` there, or "Measure this phone" on the pause page. A phone that has the game from before may show the ordinary title the first time: close the page and open the address again. Counts, sizes, growth and loading are measured in `docs/BUDGETS.md`. Emulated numbers say nothing about a phone.
- Any change to the shape of the state now needs a version, a migration and a fixture: "Saves" in `docs/ARCHITECTURE.md` has the steps, and a test fails without them.
- Saving has only been tried in Chromium on a computer. Safari on an iPhone and a real phone call are for the playtest.
- While the game is built behind the title, a tap has its answer after the piece of work that is just being done. The longest ones are the engine, the first sight of the script and a part of the island's map ("Start" in `docs/BUDGETS.md`, which also has what would help more and was not built). How long
  they take on a phone is not known.
- With the widest test font, which is meant to be wider than that of any phone, the line above a list in the bag ends in dots on small phones, and at 568 px with a notch only one of two messages about a full bag stays: "The rest is on the ground".
- Birds are heard and marked, but only a few specks are seen when they fly up.
- Nobody has listened to the sound and the music, on any speaker. They were only measured, and that says nothing about whether they are pleasant or frightening.
- Sound after a phone call, a locked screen or headphones that are pulled out has only been tried with a stand-in for the browser's audio, not on a phone.
- Vibration has not been felt on any phone; the tests only see what the phone is told to do. iPhones cannot vibrate from a page, so there is no switch for it there.
- The largest buttons are 125 % where the screen is at least 360 px high, and less on lower ones and beside a notch on phones up to about 600 px wide, where they would not fit. On the smallest screens they are no larger than the normal ones, and the settings say so. No button is under 48 px.
- With the largest buttons on a small phone a Watcher by day is clear of the controls a good half of the time, against about 70 % with the normal ones: there is hardly any room beside the player.
- Playing without a connection and installing have only been tried in Chromium on a computer.
- The backup's pages have only been tried in Chromium with a keyboard that was thought of, not a real one.
- Every issue that adds structures or animals must add them to the heaviest scene in `tests/e2e/budgets.spec.ts`. Whatever is tall enough to hide
  a person has to be known to `sees` and to `engine.covered` (`docs/ARCHITECTURE.md`).

## To ask at the next playtest
- How hard it is (#231): which of the three did you choose, and did the page tell you enough to choose? Did you play with headphones, with the phone's speaker, or without sound? Was it hard enough, and what killed you or took the most health? What did you miss that Easy shows, and when did something get you that you had neither seen nor heard? Could you tell from which side a step, a call or the signal came? On Hard: did you see each blow coming, the Warden's from under the ground too? If you changed it on the way: when, and why?
- How long it takes (#40): how many hours had you played when you got to the end, on which day was that, and on which days did you get to each cave? Did you go to bed at dark or stay up, and how many fires burned at night? `docs/BALANCE.md` guesses at 2.6 hours, between 1.5 and 4.8, and the largest part of that doubt is whether people stay up. What to do about the length is decided: puzzles in every cave (#203). The estimate is made anew when all four are there, and the hours that people really took are collected in #49. **If it is still clearly less than three hours then, chz160 is asked again, in #49.**
- Raids (#40): on which nights did one come, and how much had you felled and fought before? Did they come too seldom, too often, or two nights in a row?
- Bases (#40): did you put up spikes, how many, and where? Did a raid come to them, and did you still have something to do?
- What you have put down (#172): did any of it ever get back into your bag when you did not want it? It comes only with a tap of its own when there is nothing else to do in reach, so a thumb that goes on tapping after a tree is gone and its wood is in the bag still takes it. Did that happen to you? And when you wanted something back, did you see how?
- The choice (#34): when the page came up at the root, what did you think each of the two would do, and to whom? Did you know enough to decide, did one of them look like the one that the game wants, and did you ever fear that a tap had done it already?
- After the ending (#34): what did you see happen, as you would tell it to somebody? When you were back on the island, was it clear how you got there, and did you notice anything different before the first raid, or did you have to remember the page?
- The safe place at the mast (#34): a line of the warning comes there every 30 s for good. After an evening in a base at the mast, is that still good to have, or would you rather have it less often once you know all four?
- The Warden (#33): did you see what each of his blows would hit, and get out of it in time, also in the dark and with the sound off? When did you find out when he can be hurt, and was it too hard, too long or too easy? With which weapon?
- Vale (#33): did you talk to her before you went to the root, and did you read all that she said? Who is she, as you would tell it to somebody, and what do you think is to be decided there?
- The first minutes and the cards (#36): start a new game and do only what the yellow prompts say. Was there one that you did not understand, or that asked for something you had done or could not find? And later, when a card stopped the game: did it come at a bad moment, and did you know afterwards what the clicking of the radio is and what to do?
- The evening of the first raid, if the Kept were already around your base (#162): no scene and no card comes then, because neither may come while one of them is near. Did you know that a raid was coming, and what to do? Or were you missing a word about it?
- The evening of the first raid (#137): a short scene shows them in the trees. Did it come at a good moment, or did it take the picture away when you needed it? If it was gone at once: did your thumb hit "Skip" where the big button had just been? Afterwards, could you point to the side from which they would come?
- The first time in a cave and at the beacon (#138): what did you see, and could you tell the caves apart by it? Was it too dark on your phone? Did it come at a good moment at the mast, and in a cave, did it hold you up?
- The opening (#134): watch it once without reading the words. What happened, as you would tell it to somebody? Did you want to skip it, and if so, where?
- Being taken alive (#135): after your first fall, what did you see happen, and to whom? Did you want it to be over sooner, or did you still read the page that comes after it?
- The scene of the end (#136): when a survivor had died for good, what did you see happen to their camp, and was it yours? By the third time, did you still watch it or tap "Skip" at once? How long does it stay dark between the fall and the first picture?
- Waking up on the shore: did you know at once that this is you, and did it feel like the same person when you began to walk? After the third survivor, is it still welcome?
- The signal: when did you first hear it, and what did you take it for? Did you ever follow it, and did it lead you where you expected? Was it ever in the way, too rare, or too loud, above all at night? Did you ever take it for a warning, or a warning for it?
- Did you find the Tidewell by it, and did you know afterwards where to go next?
- The notes: did you read all that you found? Was one too long, too dark, or hard to understand? What do you think happened to the expedition, and what are the Kept to you now? Did half a chart still look like a part of a map?
- The journal: did you look into it, and what for? Was the sentence about what to do now ever wrong, or did it say too much?
- Close the game completely and open it again: how soon is the title there, and if you tap Play at once, how long does it say "Starting…"? Does the title jump or change when the picture behind it appears?
- The first time that a Kept comes, a wall is damaged or a gate opens: does the picture still halt for a moment?
- The end of a survivor: did the page feel like the end of somebody, or like a message of a game? Did you want to go on, and was it clear that the world stays as it is?
- The next one: did you see that this is somebody else, and did you read the name? Is the figure as easy to find as the first one, on every ground? Is there a look that you did not like or that seemed wrong to you?
- Did you know where to look for the bag of the last one, and did you go for it? Was it too far, or too easy? The map shows it only once you have read the journal in their camp, but the signal leads there if there is gear in it that you need.
- Your old camp as a ruin: did you know it again, and did you see at once that it is one? Was it right that it is old and overgrown although only a moment has passed?
- Was the way to the ruin worth it? Did you mend any of it, take it down for wood, or leave it alone? Did you try to sleep there?
- Was somebody living in it, and did you hear them in time?
- The journal: did it sound like what you did? Is there a sentence that you would not have written, or something that is missing? Did you read all of it on your phone?
- The first minutes of the second survivor: is a torch, two rations and a bandage enough, above all if it is night?
- Did anybody land on Cinder Ridge at dusk? At night the ridge takes all the warmth of somebody who stands still in about a minute, and they die about a minute later. That was the rule there before, but nobody had to begin there. Did you see it coming, and get away or get a fire going in time?
- The Kept lose interest down to the stage of watchers when somebody dies. Too kind, or right?
- The decoy: did you find out how to put it on the quick button, and that it matters whether you stand or walk when you throw it? Did it ever help you, and did you see why? Did you try it in a cave?
- "They go and look" and "They are not fooled": did these words come at the right moment, or were they in the way? Is it clear that each of them falls for it only once?
- Is a decoy worth two scrap and a rope to you, or do they lie in the bag? Is twenty seconds long enough to do something with it?
- A decoy stops at the first wall, your own too. Did you ever want to throw one out over your walls at night?
- What you wear shows on the figure. Can you tell the pieces apart on your phone, and do you still find yourself at once? Is it too much with everything on?
- Three drinks without a waterskin and ten with one: did you notice where the room comes from, and was three too few before you had one?
- Coat, vest, satchel and waterskin: which did you make first, and did you notice what it did? Is hide hard to come by?
- The bow: was the number of arrows on the button enough, or did you run out by surprise? Did you go and pick them up again?
- Settings: which size of buttons and which hand did you play with, and is anything still hard to reach or in the way? Does the left-handed layout feel right with the bars on the right and the two corner buttons on the left?
- Vibration (Android): is it felt when you are hit, when a blow is coming and when a piece falls next to you? Is it too much, above all at each stroke of an axe?
- "Less flashing" and "Less shaking": please try both for ten minutes. Did you miss a hit or a warning with them on?
- When raiders struck at your walls, could you see and hear which piece was about to fall? Did you repair during the attack, and did that feel like saving the base?
- Weather: the same can follow itself, so about one rain in four lasts longer than the 240 s of the design, and one in twenty-five longer than a day. Should a spell of rain or fog always end after 240 s? Was half a minute of warning enough? Did you know why your torch went out?
- Rain by day (#181): it now makes you slow after three quarters of a minute without a coat. Did you change your plans for it: go to the fire, find a roof, or sew the coat? And what told you first that you were getting cold?
- Fog (#180): when something was treading or calling out there and no mark said where, what did you do: go on, go home, stand still, or go hunting? Did you ever feel hit out of nowhere?
- Is a wet night too hard without a roof or a fire? The careless automated player runs down to no warmth in it. Is the rain pleasant to look at and to listen to for four minutes, and does the phone get warmer in it?
- The cell: did you see how loud you were, and did you get out?
- Did you find the door, the pack and the way out without being told? Is the cave too dark on your phone, also outdoors?
- Did you find the Tidewell, and what is in it? Were you ever lost in there, and for how long? Could you tell a doorway to a black room from rock?
- The mouths that are shut (#179): what did you think that each of the three needs, and when did you know? Was one of the hints too plain or no help, and was it fair how the air on Cinder Ridge sent you back?
- One picture of each cave: could you say which it is? Was any of them too dark, too brown or too crowded to find your way?
- The Rootcellar: did you find out that the roots crack, and that going softly helps, before or after the Hollows came? Did you ever use the noise on purpose?
- The Sump: did you wade or go round, and why? Was the cold a price that you could judge, or a nasty surprise?
- The Choir: was it clear when the root was about to breathe: from the light, the sound or the mark? Were seven seconds a rhythm that you could move by, or a wait? Did it feel fair that the mask does not keep it out?
- The guards who see: did you notice that you had a moment to step back? Was the Choir too hard, too easy, or just crowded?
- The filter mask goes on by itself. Did you notice, and did you ever stand before spores with the mask in a box at home?
- On which day did you have the machete, the steel pick and the mask, and were you in the last room? The design expects days 3 to 4, 9 to 12, 17 to 22 and 25 or later; the automated player is far quicker.
- Did you ever hide in the cave from a raid? They are back 20 s after you come out: fair, or a trap?
- The two Hollows: did you creep, run or fight? Was it tense, or a chore? Is holding the stick below half tilt for that long comfortable?
- Is half a day the right price? Did you mind coming back to a camp whose fire had gone out?
- If a raid got you: what did you find at the base afterwards, and was that fair? Out of the cave, often at night: was there time to get your bearings before somebody came?
- Watchers now stay away for longer by day, and stand farther out, mostly to the right in the picture, where no control covers them. Is that creepier, or did you stop minding them? Did you still see them? Were they too often in the same corner?
- The Breaker has a blow that glows yellow, and that stepping aside does not avoid. Did you find out that you have to dodge, what told you, and how often were you hit before that? Was there time to get to the button?
- A Kept that is badly hurt limps now. Did you see it, did you go after one, and was it too easy or too hard to catch?
- The game now draws at most 60 pictures a second. Please play ten minutes with "Smoother picture, uses more battery" off and ten with it on: does the phone get less warm or lose less battery
  with it off, and do you see or feel a difference? What does the last but one line of the performance readout say in both cases ("cap 60, screen asks …")?
- If a phone with a 90 Hz screen is at hand: it gets 45 pictures a second, because 60 would stutter there. Is that smooth enough, or should such a screen get all 90?
  The same goes for 72 and 75 Hz, which get 36 and 37.5, fewer than a 60 Hz screen.
- Did you notice that the Kept got more interested, and could you say why? What told you first?
- Before a raid there is a hum and a green glow from dusk on. Was that a clear warning, and did you know what it meant and from where? Could you hear the hum on the phone's own speaker, from its first swell on, and is it unpleasant for a whole evening?
- The raid itself: was it tense or unfair? Did you fight, run or hide, and was the base worth repairing afterwards?
- Did you see footprints, flags or an open box without looking for them? Did you mind what was taken?
- The quiet stage must stay tense too: was a Watcher by day still easy to notice, and did it still bother you?
- **Sound, which nobody has listened to yet.** Play ten minutes with the phone's own speaker, and then with headphones:
  1. Is anything unpleasant, too loud or too quiet, or tiring after a while? Say which: steps, tools, blows, music, sea and wind.
  2. With your eyes off the screen, could you tell what a sound was and from which side it came: one of the Kept behind you, an animal, a blow that is coming? What did you mix up?
  3. Your radio (#125): does it still get on your nerves, or is it now too rare? Did the few words make clear what it is, that it is about how interested the Kept are in you, and what you can do about it? Did you ever still take it for something to follow, or for a
     place nearby? Does the small trace at the lower edge help, or does it give away too much?
     Did you still want to open the bag for it? And one of the Kept who tests you near by still calls with a high and a low note: what did you take that for?
- Your steps in caves are quieter now and echo less, most of all in water, which is now one of the quietest grounds there (outside it is the loudest). Are they still too loud, or now too faint to tell whether you are creeping, and does it still sound like a cave?
- Hunting with a thumb: did you get a hare or a deer, and how? Is it clear that one should stop when it looks up? Is holding the stick below half tilt comfortable enough to creep?
- With a bow in hand at a pool, the large button takes water while you look at the water, also if a deer stands behind you or on the far side. It shoots when you step
  back from the bank, or turn to a deer that does not stand straight across the water. Did you ever shoot when you meant to drink, or draw water when you meant to shoot?
  And while wading in the Fen, where there is no bank to step back from: could you still shoot when you wanted to? The button is for water more often there than it was.
- The boar: did you see its charge coming, and was there time to dodge? Is it clear that the pause afterwards is the time to hit it?
  Its charge misses whoever just keeps walking past at 3 or 4 m: too easy, or fair?
- When deer or hares ran from something that was not you, did you take it as a warning? Are the marks with a paw clear: green for harmless, amber for take care?
- Are Watchers in the Pinewood easy enough to notice by day?
- Building: was it clear how to get from the bag to a finished piece? Does the outline go where you expect while you walk?
- Did the placing buttons ever get in the way when a Kept came, or come back too early or too late?
- Taking a piece down is in the Build tab of the bag. Did you find it, and is a second the right time to hold the button?
- "Move" stands above "Take down" in the Build tab (#131): did you find it, did you trust that nothing in the box would be lost, and did you ever want to move something and could not?
- A wall marked out by mistake has to be taken down through the bag. Does that happen, and is it a nuisance?
- Does the game hang for a moment when the Build tab is opened for the first time? It draws the twelve pictures then.
- The storage box: did you always know which side is the bag?
- The island: can you tell at a glance which region you are in, do you find your way back, and is any walk too long or too empty?
- The beacon's glow at the edge of the screen at night: does it help, or does it distract?
- The bag: is everything in reach of the thumbs, and are the pictures clear without their names?
- Was it clear that an axe or a pick works from the bag, but a weapon has to be taken in hand?
- The attack button shows the weapon only while a Kept is in reach. Is that soon enough to notice a wrong one?
- The phone's back gesture with the bag open: it should close the bag or show the pause page. Only a real phone can tell.
- The marks at the edge of the screen: is it clear without an explanation what the pale drop, the larger one and the red one with the exclamation
  mark mean? Are there too many, and do they ever get in the way of the thumbs?
- Kept that hide behind trees or in the dark: is that tense, or does it feel unfair? Did one ever hit you without a warning that you noticed?
- Holding Attack with bare hands and never dodging costs about 60 of 100 health against one Watcher. It was about 86 before the step in that
  makes every offered blow land (#62). A player who stands still and does that while cold loses every time. Is a first fight still dangerous
  enough, and is being cold too hard on it?
- With a stone axe, holding Attack and never dodging now also beats most groups of two (#17), at the cost of about half to most of your
  health. Is that a fair price, or should it fail more often?
- After a phone call, or closing the browser and coming back: is everything as you left it?
- After a new version, open the game and wait a few seconds: it should open itself once more and then be the new one (Settings shows the number). Did you notice it, and was it ever in the way? Did "Update now" on the pause page bring you back to where you were?
- On the home screen (Android: "Install" or "Add to Home screen" in the browser's menu; iPhone: Share, then "Add to Home Screen"): does it start sideways and in full screen, is the icon
  clear and not cut off, and is there sound after the first tap, also after a call or another app?
- In flight mode: does the game start from the home screen and from the browser, and is the saved game there?
- On an iPhone, if one is at hand: do the words of the card on the title page, and of "Play in full screen" in the settings, match what Safari and Chrome show? Did you find the entry? With a game open, do its steps lead to that game in the new icon if you follow them line by line? Does everything fit between Safari's bars? Does a game begun in
  Safari really not come along to the home screen?
- Backup: did you find it, and is it clear what the code is for? Can you copy it, and also mark it with a long press? Type it in on another phone or in another browser: does the
  keyboard leave the field and the buttons free, and does the long press for "Paste" work?
- Visitors at the edge of the light go away after about 40 s, and then one can sleep (#216). Did you wait for it, go out and fight, or give up on sleep? Did "Others will hear of your fire" mean anything to you?

## How to work here
- One worktree and branch per issue. When approved branches overlap, merge them into one another in merge order, let CI and a different
  agent check the exact result, then merge the pull requests in that order with merge commits.
- Browser tests must pass at about one frame a second: hold and step frames (`tests/helpers/page.ts`) rather than wait for real time.
- The built site is embedded in the Worker (`scripts/embed-site.mjs`), because uploading static assets failed from the build environment.
- For about a minute after a deploy, Cloudflare still answers some requests with the version before. Wait for that before any check of the live address.
- After `npm run deploy:preview`: `BASE_URL=https://still-transmitting-preview.chz160.workers.dev npx playwright test smoke --trace off --workers=1`,
  and `BASE_URL=… npm run check:backup` for the backup. It ends by using up the requests of a minute, so wait that long before trying the backup by hand.
- Play statistics (#202): `npm run plays` shows how the games of all players went (`docs/ARCHITECTURE.md`, "Play statistics"). Its two databases have to exist, with their ids in `wrangler.jsonc`, before the next deploy.
  Playwright on the live address sends none, because the browser says that a program steers it. A visit there by hand does, unless the switch is off.
- `tests/e2e/offline.spec.ts` always tests the build in `dist` on a server of its own, also when `BASE_URL` is set.
