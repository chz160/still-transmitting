# The puzzles of the caves

> **SPOILERS. This document gives away every puzzle, every solution and part of the story.**
> If you want to play Still Transmitting and find things out for yourself, stop here. That goes for you too, Noah, if you want to be surprised: the questions for you are in section 14, and they give nothing away.

Design for #203. **The shared part and the Tidewell are built (#205); what became different there, and why, is in section 15.** The other three are not built yet. Numbers are first values, to be tuned in `src/data/puzzles.ts`. "Now" means the game at save version 17.

## 1. In short

**The idea that holds them together: everybody here is still on duty, and you take over from them.** The Kept do what they did most often. So behind each puzzle is one person of the expedition who never went off shift, and the way on is to understand what that person is still doing.

| Cave | Who | You solve it by | Steps | Layers | It guards | The moment to tell others about |
|---|---|---|---|---|---|---|
| Tidewell | Agnes, the doctor | looking | 5 | 1 | the machete | The lamps come on one after another, and every head lifts |
| Rootcellar | Hugh, stores | understanding a habit | 9 | 2 | the steel pick | You ring for supper, and they all come and sit down |
| Sump | Judith, surveyor | understanding a machine | 11 | 3 | the filter mask, in a new place | The water sinks, and somebody is standing in it |
| Choir | Stefan, radio | remembering, then listening | 12 | 4, on two branches | the way to the last room | The beacon goes silent because you took it apart |

**The second thread: power.** Tobias Renn gave all of it to the beacon. Each cave takes a little back, and each time the beacon's note gets thin and the Kept get quick: in the Tidewell for 20 s and nobody knows why, in the Rootcellar for 40 s, in the Sump for minutes and by your own hand, in the Choir altogether. The note "Sheets of music" says it in words, but by then the player has seen it three times.

**A correction first.** The brief said that the caves are 1 to 3 days apart on foot. They are 1 to 3 days apart *in the game's pacing*. On foot they are near, measured on the map as the shortest way that can be walked:

| From mouth to mouth | m | At a walk (4.2 m/s) |
|---|---|---|
| Tidewell to Rootcellar | 60 | 14 s |
| Rootcellar to Sump | 129 | 31 s |
| Sump to Choir | 62 | 15 s |
| Choir to Rootcellar, the longest way that a puzzle asks for | 121 | 29 s |

A daylight of 330 s is almost 1,400 m of walking. So metres are cheap. What costs is night, the Kept, and not knowing. That is why the Choir may send somebody back across the island, and why no chain is made longer by distance.

## 2. Rules for all four

**Fair**
- What is wanted is seen before the first step: a gun safe with a dead lock, a man in a doorway, a light under black water, a root across a door. Somebody who understands nothing is stuck *in front of something*.
- Every step has something that tells of it, in the same cave or at the place itself. A clue says what is, never what to do.
- Nothing is hidden in the picture. All that can be used has the glint of loose things and gets the context button within its usual reach.
- Steps may be done in any order that makes sense in the world. Who finds the spare parts before the burnt fuse simply has them.
- No wrong answer costs more than a few seconds or a short walk. No state exists from which the end cannot be reached. A test walks through *all* of them (section 9).

**Parts have a ring of their own.** Handle, spare fuse, sluice wheel, coat and crystal take none of the bag's 14 places. They cannot be dropped, put in a box, sold short or used up by mistake. They show as small pictures along the top of the bag, and for 3 s on the main screen when one is taken or fits. A bag that is full must never be the reason why a puzzle does not go on.

**Nothing can be lost**

| What happens | What becomes of it |
|---|---|
| A step is done | It stays done, for this survivor and all that follow. A puzzle belongs to the world |
| Death with a part on the ring | It is back where it belongs: the handle on its hook, the fuse in its box, the coat on its rail, the crystal in the mast, the wheel at the sluice. The Kept put things back. The next survivor is told so in the journal |
| Capture | The parts stay with the person. The ring is not in the pack |
| Raids, Kept, weather | Stations cannot be broken, burnt or taken. Nobody aims at them |
| Building | Nothing may be built within 4 m of a station outside, as at the mouths |
| Tools that break | No step needs a tool |
| The game is closed in the middle | Steps and timers are in the state. A page that was open is closed |

**The Kept and the stations.** With one of the Kept within 8 m and after the player, a station is not offered, as with building. Pages stop the world, as all pages do. The one exception is the desk in the Choir, and there it is the point.

**The thin note.** All Kept lift their heads for 2 s, which is a warning and not an attack. Then they move 1.15 times as fast, *but never faster than 5.4 m/s*, so that a run (5.6) still gets away while breath lasts. Wind-ups, damage and the engineer stay as they are. When the note is *gone* they also search twice as long. It never starts a raid, and does not add to one that is under way. It is seen as the signal's mark with nothing left of it but its two waves, thin and broken and without the arrow, for as long as it lasts, and heard as the beacon's note sagging.

**The cable.** Every cave has a thick yellow cable on the floor between its stations, with a dark stripe along it, so that it is a line also for somebody who does not see yellow. The Tidewell teaches that following it leads somewhere. After that it needs no words.

**The need comes first** (#235)

The panels of the Tidewell stood beside its mouth at first. So people cleaned them on the way in, only because they were there, and then the breaker simply held. The way out of the cave and back, which is the whole puzzle, was gone. So for every cave:

- **Nothing outside is done in passing.** It stands out of sight of the ways on which people come for the first time: from the landing by the signal, along the shore, and from the cave before. A walk of 20 seeds by each way checks it, with the picture turned in all four directions.
- **Something that is seen inside leads there**, and can be seen all the way: a cable, a pipe, a drawing of a thing that stands out on the map.
- **Until the need has been met, by anybody in this world, there is only "Look"**, and the words say what it is. Nothing that sounds like "later": no "not yet", no "you do not know why". What counts as met is everything after which the journal or a button could send them there, or somebody stands before it and is refused.
- **What the cave asks for first is not the first thing behind the mouth.** It takes some way in, along what leads to it, so that it is found and not stumbled over.

What that means for the two that are still to come:

| Cave | Outside it | Before the need is known |
|---|---|---|
| Sump | The gauge house with the shaft (step 9), past which people walk for days | Without the wheel, which lies under water until the pumps run, there is only "Look", and the words say what it is: a pipe into the hill, and a round shaft. They must not say that a wheel is missing |
| Choir | The hatch on the mast (steps 7 and 8). People climb up there early, and most have the handle by then | Only "Look" until the desk has been read, as planned. But the line "Not without knowing what for" says "come back later" and has to go. "The whole island hangs on this." is enough |
| Choir | The coats in the Rootcellar (step 4), which everybody sees two caves earlier | Only "Look" until somebody has stood before the one at the desk. "Take" in the second cave would be the panels beside the mouth once more |

The **tower of the Rootcellar** was checked as well: without the handle, which hangs in the cave, its winch can only be looked at, so nothing is done there in passing. But that look does begin the puzzle: the journal says that a box hangs there and the winch has no handle, and the map gets a mark. That is left as it is.

## 3. The Tidewell: look

**It guards the machete**, which opens the Rootcellar. It stands where it always was, in the store (room 6), but in a gun safe with an electric lock, and nobody knows that before it is open (#239; until then it was a cage of wire, through which it could be seen). The lantern stays free. The store is a dead end, so a captive who wakes with nothing gets out exactly as now.

| # | They want | They see and hear | They do | Needs | What tells of it | Aha |
|---|---|---|---|---|---|---|
| 1 | what is in the safe | A gun safe at the wall, its lock dead. Beside it a green screen, dead. A cable runs from both into the dark | "Look" | | "Dead. A cable runs from it into the dark." | The cable leads somewhere |
| 2 | power | The cable runs past a grey box with a big lever, in the passage behind the room at the mouth, 8 m from the way in | "Flip" | | The lever drops back. "You flip the breaker. Nothing happens." The cable goes on, out of the mouth | The fault is outside |
| 3 | the same | The cable comes out of the mouth and runs north over the rocks to the water. There three panels stand on a rock, 19 m on foot, crusted with salt and gull droppings. A needle at zero | "Wipe", 3 s each. "Look" until step 1 or 2 has been met | 1 or 2 | The cable. Nobody who comes from the landing has them in view, by the signal or along the shore | *They hear a low hum. Something has power again.* |
| 4 | the same | Back at the box the lever stays up. The lamps come on one by one, away into the cave. Every blind head lifts. First thin note, 20 s | "Flip" | 3, and daylight once | The hum, and a needle on the box that now trembles | **The moment.** What have I just done? |
| 5 | what is in the safe | The screen glows. Three small drawings, each with a dial from 0 to 4: a room with a pool, a long room, a room under water. "Round of the watch. How many burn?" | Turn the dials, "Report" | 4 | The page before it, by Agnes. Some lamps are burnt out, others in every game | The code is written nowhere. It is how the cave looks |

```
machete <- door of the safe <- count of the lamps <- lamps burn <- lever stays <- panels are clean (and it was day once)
```

**The real idea:** the answer is not found but looked at. The player has just walked under those lamps and did not know that they would be asked.

- **Lamps:** hall 4, gallery 4, drowned room 4, on north walls and posts where the camera sees them. By the seed 1 to 4 burn in each. A dead lamp is dark and has broken glass, so nobody has to tell colours apart. A wrong count: "That is not what I see. Go round again." No other penalty.
- **Night and rain.** Rain and fog make no difference. At night the panels can be cleaned: "Clean. Now they want a sun." The hum then comes at dawn wherever the player is, with a line in the journal. After that a battery holds for good, so the cave never goes dark again.
- **Afterwards** the cave stays lit, and the cell door has a lit button on its inside. The next capture starts with one quiet press instead of a lock to work at.
- **Way:** 174 m in all, 14 of them outside.

**What is read**

> **Agnes Pell, doctor. 3 March, fourth year**
> No more keys. They remember where a key hangs, long after they have forgotten what it is for.
> So the doors ask something instead. Nothing hard. Walk round, count the lamps, tell the door.
> If you stand here and cannot do it, that is not the fault of the lamps. Sit down where you are and wait for me.

After the right count: "Last round: A. Pell, 5 May, fifth year. Relieved by {name}." Then this can be read, and the safe opens:

> **Tobias Renn, engineer. 6 May, fifth year, to all stations**
> The mast had too little last night. It will not have too little again. I am taking your lines this evening at six, all of them.
> Put away what you are working on. What is locked stays locked. I am sorry about the lamps, Agnes.
> I have been sitting without mine for a week. One gets used to it.

New in it: that Agnes knew it was coming for her too, and why the caves are dark. It does not say what the mast is for. That is for the Sump.

## 4. The Rootcellar: people

**It guards the steel pick**, which opens the Sump. It stays in the north cellar (room 4). The doorway to it, three tiles wide now, becomes one tile wide, and somebody stands in it.

| # | They want | They see and hear | They do | Needs | What tells of it | Aha |
|---|---|---|---|---|---|---|
| 1 | past him | **Hugh Lomax**, Kept, in an apron, a spoon in his hand. He does not strike. He lays a hand on their chest and puts them back a step. A blow goes through him like through a coat. He taps the spoon on the frame, over and over: long, short, short, long | | | He can only be met, not fought | He is waiting for something |
| 2 | something to move him | In the east room a table laid for thirty, dust on the plates. At its end an electric bell, dead. The cable | "Look" | | The note "A store book" on the way: "I still lay thirty places" | A bell for supper |
| 3 | power | The grey box near the mouth. It hums already, so this time there is power | "Flip" | | They know the box from the Tidewell | *Bang.* Smoke. "You flip the breaker. The fuse burns out." It worked last time |
| 4 | a new fuse | Inside the lid somebody has drawn four legs and a ladder, and three small fuses beside it | "Look" | | That is the survey tower, 44 m from the mouth, seen from far away | The spares are up there |
| 5 | the spares | A tin box hangs high under the platform of the tower, on a wire that runs to a winch. The winch has a square pin and no handle | "Look" | | "It wants a handle with a square hole." | One layer deeper |
| 6 | a handle | In the room with the table: five coats on six hooks. The sixth hook is not a hook | "Take" | | It is bent differently, it glints, and nothing hangs on it | They have been past it twice |
| 7 | the spares | The box comes down, squeaking | "Wind", held 4 s | 6 | | |
| 8 | power | The new fuse holds. Light over the table. Thin note, 40 s, and here it matters, because the way leads past two Watchers | "Fit", "Flip" | 7 | The burnt gap in the box | |
| 9 | him to move | The bell: two wide buttons, long and short, and four places | Ring long, short, short, long | 8 | Hugh has been tapping it since the first minute | **It was the bell for supper. He has been calling them for eight years, and nobody could hear a spoon** |

Then **the supper.** Out of the dark come all the Kept of this cave, those too that were after the player a moment ago. They hang nothing up and say nothing. They sit down at the table. Hugh comes last, walks past the player, and sits at its head. For 75 s nobody in this cave does anybody any harm. One chair is free, and the button in front of it says "Sit". It does nothing at all, except that Hugh passes the salt.

When they get up, Hugh stays. The doorway is free for good.

```
pick <- Hugh leaves the door <- the bell rings his rhythm
                                 |- the rhythm <- watch Hugh
                                 '- power <- new fuse <- tin box <- winch <- handle <- the sixth hook
```

**The real idea:** the obstacle has been giving the answer all the time. And the handle hangs beside the bell, so the longest search ends where it began.

- **The rhythm** is one of ten patterns that are easy to tell apart, by the seed, never all long or all short. Long is a high swing of the spoon and a wide ring on the ground, short a small one of both. He repeats it every 5 s, and stops while somebody who can hurt the player is near.
- **A wrong rhythm** is only a noise of 14 m, which the blind ones in this cave come to look at.
- **The bell afterwards** can be rung once a day. It is the way through this cave for whoever does not want to fight.
- **Striking somebody who sits** ends the supper for all but Hugh. It is allowed. It feels as it should.
- **Way:** 382 m in all, 176 of them to the tower and back twice. Who looks at the coats before going out saves half of that.

**What is read**, at the desk in the north cellar, which needs no login ("I have nothing to hide but the sugar"):

> **Hugh Lomax, stores. 20 January, fourth year**
> Supper is at six. I ring as always, and they come. Stefan has not said a word since the new year, but he passes the salt.
> Nobody eats. Agnes wants me to stop, because of the stores. There is nothing wrong with the stores. We have food for thirty for two years, because nobody eats.
> They like to be called for something.

> **Hugh Lomax, stores. Tools out. 2 December, third year**
> Shovel, T. Renn. Back.
> Steel pick, T. Renn, for the Sump. Back, and he had sharpened it.
> Winch handle, T. Renn. Back. He hung it up with the coats, and I have stopped arguing.
> Lamp, S. Moll. Not back. He says that he can hear where he is going.

New in it: that the Kept still come when they are called by something they know, and that Hugh knew it and went on out of kindness.

## 5. The Sump: a machine

**It guards the filter mask**, which opens the Choir. **This is the one piece of key gear that moves:** from the pump house to the bottom of a new pit in the middle of the basin, where the dig was and where masks were handed out. The pit is 5 by 4 tiles, and from above it is only a blacker piece of the black water. The modulator stays where it is, behind the spores.

| # | They want | They see and hear | They do | Needs | What tells of it | Aha |
|---|---|---|---|---|---|---|
| 1 | what shines there | From the planks: a pale green light deep down in the black water | "Look" | | "Something shines down there. Too deep, and far too cold." The pump log: "with a year of work at the bottom" | It has to come out |
| 2 | the water out | Pump house: a desk with two pumps, dead. The cable goes back west | "Look" | | The pump log: "I have stopped the pumps and opened the sluice" | Do it backwards |
| 3 | power for the pumps | Workshop: a board with five levers. Each has a picture and a bar as long as what it takes. A red line at 9 | Move the levers | | Lamps 1, heater 2, pump 3, pump 3, and one that is up already and takes 5 | It is a sum |
| 4 | both pumps | Over 9 all of it drops out with a clack. One pump alone lowers the water by a hand, and no more | Try | | The desk now has light and shows the water: as much runs in as one pump takes out | Both, and there is no room for both |
| 5 | room for both | The lever with 5 has wire around it, and its picture is a mast with two waves: **those of the signal's mark** | Unwind the wire, held 2 s, and pull it down | | They have followed that mark since the first day | **It was the beacon that took the power. And I am switching it down myself** |
| 6 | the light | Long thin note, 240 s. The water sinks. Out of it come a head, and shoulders | Wait, or go and look | 5, both pumps | | **The moment.** She has been standing there all the time. The light is the lichen in her hair |
| 7 | the rest of the water out | It stops half way. The desk shows water still running in, and a page of Renn's: he threw the wheel in after it | Read | 5 | "I have thrown the wheel in after it" | The sluice, and its wheel |
| 8 | the wheel | It lies on the ledge of the pit, an arm's length from her. She does not move | "Take" | 6 | It glints beside her | Nobody has to fight. They only have to dare |
| 9 | the sluice shut | The gauge house, 31 m from the mouth: a pipe into the hill, and a round shaft without a wheel | "Fit", "Turn" | 8 | The pipe on the desk's picture has the same roof on stilts above it | That hut on stilts, which they have walked past for days |
| 10 | the pit dry | The mast lever has gone up again by itself. So once more, and this time knowing what it does | As 5 | 9 | | The second time nobody can say that they did not know |
| 11 | the mask | Steps, a dry floor, a case with masks. The screen: "Masks are given out at the change of shift. Who is on shift?" Six names | Pick **Judith Crane**, then "Take over the shift" | 10 | "Water marks": Judith's knees, her belt, "She will not come out" | "On shift for 84,096 hours. Relieved by {name}." |

Then she turns her head. She looks at the player for as long as it takes, walks up the steps past them, and out. The case opens. From the next day on she sits at the tents of Vale's camp in the sun. She does nothing there. She is off duty.

```
mask <- change of shift
         |- who is on shift <- she who stands there <- "Water marks"
         '- the pit is dry
             |- both pumps <- the mast's lever is down <- somebody dares to
             '- sluice shut <- wheel <- half the water out
                                         '- both pumps <- the mast's lever is down
```

**The real idea:** the budget of 9 can only be met by switching down the one thing that the player has been following for hours. Nobody tells them that it is a decision. They notice.

- **The mast's lever goes up again** after 240 s of the world's time, with a tick that gets faster for the last 20 s. Renn built it so. Then the pumps drop out. With the sluice open the water comes back in 60 s; with the sluice shut it stays where it is. Nothing is lost either way, only time. It cannot rise over somebody: whoever is in the pit is walked up the steps by it, cold but not hurt.
- **How fast it sinks:** 45 s to the half, 45 s more to the ground.
- **The heater** is a kindness: with it on, the planks at the basin warm like a small fire. With the mast down everything else fits exactly: 1 + 2 + 3 + 3 = 9. That is the check for whoever does the sum.
- **A wrong name** is answered and costs nothing: "Hugh Lomax. Not on this shift."
- **Once dry it stays dry.** The basin is no danger any more, and the way to the pump house is short.
- **The handle from the Rootcellar** does not help here: "It turns on the shaft and does not catch." So nobody thinks that they are missing something about it.
- **Way:** 366 m in all, 62 of them outside.

**What is read**

> **Tobias Renn, engineer. 1 October, second year** *(pump house)*
> Pumps off, sluice open. I have thrown the wheel in after it, so that nobody shuts it out of kindness. Agnes would.
> The board carries the mast or the pumps. It does not carry both, and I know which I would pick.
> If the mast goes down, it comes up again by itself. I have seen to that.

> **Agnes Pell, doctor. 28 September, second year** *(the pit)*
> Masks only at the change of shift, and only from my hand. That way I see everybody twice a day, and count.
> Judith does not speak, but she is on time, and she reads every instrument down here. So I write her in like the others.
> Whoever relieves her, please say good night.

> **Imogen Vale. 29 September, second year** *(the pit)*
> What we know, as far as I can tell. It repeats. Whatever is near it for long is repeated too: a knock, a step, somebody's evening.
> We thought that it took something out of them. I think it keeps what they did most often, and lets go of the rest.
> Judith measured. So she measures. I try to do something new every day.

New in it: what being kept *is*. No note says it. It explains Hugh backwards and Stefan forwards.

## 6. The Choir: remembering, then listening

**It guards the way from the stalls (room 2) to the last room**, and with it Vale, the engineer and the choice. The root has closed across that doorway like a fist. The machete glances off it, and so does the pick.

| # | They want | They see and hear | They do | Needs | What tells of it | Aha |
|---|---|---|---|---|---|---|
| 1 | through | The knot opens and shuts by a finger with every breath of the root. "It is wide awake." | "Look" | | | It would have to sleep |
| 2 | something against it | Beside it a radio desk with a warm lamp, the only lamp of the expedition that never went out. At it sits **Stefan Moll** in a headset. He does not get up, does not fight, and does not let anybody near the dials | "Look" | | All other Kept wear a jacket. He is in his shirt, and rubs a thumb over the place on his chest where a name would be | He is missing something |
| 3 | what he misses | | Remember, or read again | | "Six coats": "Stefan stood in front of his for two days, with a thumb on it" | **The coats.** They have been in that room three times |
| 4 | his coat | The five coats in the Rootcellar, 121 m away. No names. Each can be looked at | "Look", then "Take", one at a time | | Table below | |
| 5 | the desk | He takes it, puts it on, feels for the place with his thumb, and is still. Then he lays the headset on the desk, and goes | "Give" | 4 | | **They did want something, all these years, and it was not much** |
| 6 | to be heard | The desk hears the root: a second line under the first. It cannot send. There is an empty socket | "Sit", read | 5 | "An open radio": "The rest of it went into the beacon" | Not that. Anything but that |
| 7 | the crystal | The mast, 18 m from the mouth. A hatch with a square pin | "Open", with the handle | the handle | They know the pin | The handle was not finished |
| 8 | the same | A crystal as long as a hand, humming | "Take out", held 3 s | 6 | "The whole island hangs on this." | |
| 9 | to get back in | **Silence.** The lamps on the mast go out, one after another downwards. In the whole island every head comes up | Run. Or put it back | 8 | | **The moment.** "Nobody must simply switch that beacon off" |
| 10 | the note back | At the desk: "Fit" | | 8 | The socket | |
| 11 | the root asleep | Two lines on the scope: the note, solid, and the root, dashed, always a little behind and a little lower | "Lower", each time the dashed line comes down to meet it, five times | 10 | Stefan's page: "It always comes after. So it can be led" | One sings it to sleep |
| 12 | through | At each step the Kept get slower. At the third they kneel. At the fifth the nave is asleep, and the fist opens | Walk | 11 | | |

```
last room <- the knot opens <- the root is sung to sleep
                                |- how <- Stefan's page
                                |- the desk is free <- Stefan goes <- his coat <- which one? <- who were they?
                                '- the desk can speak <- the crystal <- the hatch <- the handle (Rootcellar)
                                                                        '- somebody dares to
```

**The coats.** Their order on the rail is by the seed. Tobias's is not there, because it is the mended one in the west chapel: that is why the sixth hook was free.

| Looked at | It is |
|---|---|
| "Flour in all the seams. A spoon in the pocket." | Hugh |
| "Barley in the lining, and the stub of a pencil." | Vale |
| "It smells of iodine. Everything in it is folded." | Agnes |
| "A line of dried mud all round, as high as the belt." | Judith |
| "Copper wire in the pocket. Where the name was, the cloth is rubbed thin." | **Stefan** |

A wrong one is given back: he looks at it, folds it, and holds it out. That costs a walk of two minutes there and back at most.

**The song.** The desk is the only page during which the world goes on. That is bearable, because the Kept stop where they are as soon as the first step holds, which takes at most two breaths of 7 s. Until then it is as dangerous as it sounds. "Lower" counts within 1.6 s around the moment when the lines meet. Too early or too late, and it goes back by one step, never to the beginning. Standing up is always possible, and the step stays for 20 s.

**The crystal** can be put back at any time, for whoever does not dare to go in. Before the desk has been seen the button at the hatch says only "Look": "The whole island hangs on this."

**Afterwards** the note comes from the desk, the mast is lit again, and the root is as it was, only the fist stays open. Its breath in the nave goes on, and so does the need for the mask. The Kept of the nave stay asleep unless one is struck. So whoever loses against the engineer does not have to fight a way back to him.

**Way:** 454 m in all, 273 of them outside.

**What is read**, on the cards at the desk. The Choir has no computer:

> **Stefan Moll, radio. 14 December, third year**
> Calls that I heard: 41. Calls that heard me: none.
> I have written down every name that they gave, in case somebody asks for them one day. Nobody has asked.
> Hugh rings for supper. I take the headset off for that. It is the only time of the day when I hear nothing.

> **Stefan Moll, radio. 30 December, third year**
> It has no words. So I gave it the note a little lower, and it came after me. I went lower still. It always comes after.
> So it can be led. Not called, and not stopped.
> I fell asleep at the desk before I got to the bottom. So did everybody else, Hugh says, as far as the orchard.

New in it: that Stefan found the way and slept through it. Two days later he had stopped talking.

**What this changes in what is there:** the note "Six coats" keeps its text, but its name and its line become "Coats on hooks" and "The name tags are cut out", and its model shows five coats and the handle. In February of the fourth year there were six. The doorway from the stalls gets the knot, and the desk stands beside it.

## 7. Nobody is stuck in silence

**The journal** has one line about the cave under the goal. The first is there as soon as the state is reached. The second takes its place after 8 minutes of play without a new step, counted only while the player is in that cave or has been to one of its stations that day. It is never an order.

| State | At once | After 8 minutes |
|---|---|---|
| **Tidewell** 1 | There is a gun safe in the store, and its lock is dead. | A yellow cable runs from the lock to the way in. |
| 2 | The breaker drops back. No power comes into this cave. | The cable goes on outside. Something out there has not been cleaned for years. |
| 3, at night | The panels are clean, and it is dark. | The panels need daylight. |
| 4 | Something is humming outside the Tidewell. | The breaker in the Tidewell might hold now. |
| 5 | The safe asks how many lamps burn. | Some lamps in the Tidewell are broken. The safe wants only those that burn. |
| **Rootcellar** 1 | Somebody stands in the doorway and lets nobody through. He does not mean any harm. | He taps the same thing with his spoon, again and again. |
| 2 | There is a supper bell on the long table. It is dead. | The cable from the bell goes to a box near the way in. |
| 3–4 | The fuse is burnt. Inside the lid is a drawing: four legs and a ladder. | There is one thing on the island with four legs and a ladder. |
| 5 | A box hangs from the tower. The winch has no handle. | Six hooks in the Rootcellar, and five coats. |
| 7–8 | You have spare fuses. | There is a gap in the box where the old one burnt. |
| 9 | The bell works. It has a long and a short ring. | The man in the doorway has a rhythm of his own. |
| **Sump** 1–2 | Something shines at the bottom of the basin. | The pumps are off, and the water comes from somewhere. |
| 3–4 | The board carries 9, and both pumps are too much. | One lever takes more than all the others. |
| 5 | That lever has the mark that you have been following. | It has wire around it. Wire can be unwound. |
| 6–8 | The water stops half way, because more runs in. | The wheel of the sluice lies where somebody threw it. |
| 9 | You have the wheel of the sluice. | A pipe goes into the hill below a house on stilts. |
| 10 | The sluice is shut. There is still water in the pit. | Nothing runs in any more. The pumps would do it now. |
| 11 | The screen asks who is on shift. | Somebody has stood there since the water came. |
| **Choir** 1–2 | The root has shut the last door. The man at the radio lets nobody near it. | All of them still have a coat. He does not. |
| 3–4 | Five coats hang in the Rootcellar, without names. | Somebody rubbed the place where his name was, for two days. |
| 6 | The desk can hear, but not speak. A part is missing. | It went into the beacon. |
| 8–9 | The beacon is silent, and the crystal is in your hand. | There is an empty socket at the desk. |
| 11 | The root follows the note, a little behind. | Go lower only when it has caught up. |

**The rhythm, the count and the coats** that somebody has looked at stay in the journal as pictures, so that nobody has to write anything down, and the next survivor has them.

**The signal** goes on leading to the cave whose gear is still to be had, and inside it to the thing itself, now in its safe, its cellar or its pit. It never says what that is. In the Choir it leads to the knot. It never leads to a station, inside or outside: that would solve it.

**The map** gets a small mark for each station that somebody has looked at: a ring while something is to be done there, a full dot when it is finished.

## 8. On the phone

One page for all stations: a dark panel, the thing itself on the side away from the thumb, its controls on the thumb's side, mirrored for left-handed play. "Back" is always in the same corner. Sizes are for 915x412; at 568x260 nothing that is touched is below 48 px, and nothing that is read below 16 px.

| Page | In words |
|---|---|
| Count (Tidewell) | Three drawings side by side, 150 px wide. Under each a figure 40 px high between two arrows of 64x56. "Report", 200x64, below on the right |
| Bell (Rootcellar) | Above, four empty places. Below, a wide button with a long bar and a narrower one with a short bar, 180x96 and 120x96. The fourth ring sends it. Shape tells them apart, not colour |
| Board (Sump) | Five levers of 72x150, each with a picture above it and a bar below it. Along the top one long bar with a thick line at 9 and the sum as a figure. A lever is tapped, not dragged |
| Shift (Sump) | Six names, two rows of three, 200x64 |
| Desk (Choir) | The scope takes the upper half. "Lower", 180x110, under the thumb. "Stand up", 120x56, away from it. Five notches show how far down it is |
| To read | As the notes, but green on black with a coarse frame, 17 px, contrast above 7:1. With "less flashing" the lines do not flicker |

Wiping, winding, fitting and unwinding are done with the context button, held, with its usual ring that fills up. There are no gestures to discover.

| What is heard | What is seen instead |
|---|---|
| The hum of the panels | A needle, a line on the screen, a mark at the edge towards the mouth |
| The lever that drops back, the bang | It moves; smoke. No flash with "less flashing", no jolt with "less shaking" |
| Hugh's spoon | A high or a low swing, a wide or a narrow ring |
| The bell, the supper | Rings from the bell; the Kept come |
| The thin note | The two waves of the signal's mark, thin and broken, without the arrow, for as long as it lasts |
| The ticking lever | It trembles, and a bar beside it runs out |
| The silence | The mast goes dark from the top. The mark is an empty circle |
| The song | The two lines. It can be played without any sound |

## 9. How it is kept

**State.** The next free version when it is built (18, unless another change takes it first), with a migration and a fixture:

```
puzzles: {
  tidewell?: { steps: string[], since: number },   // names of what is done; tick of the last step
  sump?: { steps: string[], since: number, water: 'full'|'half'|'dry', mast: number, up: string[] },
  ...
}
parts: { [part]: 'held' | 'fitted' }               // not in it: where it belongs
thin: { until: number, gone: boolean } | null
```

What the seed decides (lamps, rhythm, order of the coats) is worked out from it and not saved. Backups are games of an older version and go the same way.

**Games that are already on their way.** The rule is: *what somebody has reached stays reached.* What a puzzle guards stands open if any of this is true: the gear is not at its source any more, or is there again after somebody has had it; the cave behind it has been opened; somebody was told that they have no room for it; the player stands behind the gate or within reach of the gear; for the Choir, room 5 has been entered or Vale has been met. Then:

| Game | What it finds |
|---|---|
| Has the machete | The safe is open, with the rifles in it. All else can still be played, for the pages and the button in the cell |
| Has the pick | Hugh sits at the table from the start. The bell still wants its power |
| Has the mask | The case in the pit is empty. The pit still has the pages, and Judith |
| Has seen the last room | The knot is open. Stefan still sits at the desk |
| Mask laid out but not taken | It moves to the pit, and the goal says "There is something in the Sump that you will need", as now |
| The story is over | All gates are open, and the thin note does nothing any more |

**Nothing required can be lost** has a check today (`required.ts`, and on its own `gearWrong` in the bot). Both learn one thing: gear behind a gate is within reach if every step that is still to do is. The steps with what they need are data, so one test goes through *every* order of all steps, with a death after each, and asks that the end can still be reached. That is a few thousand states and takes no browser.

**Water in the Sump** is the one hard piece. Maps never change while they are played. The Sump gets three versions of its map (full, half, dry), made from the same plan by a table of replacements, and the state says which one counts. They change behind a slow movement of the surface. Ways of the Kept are worked out anew with each.

**The automated player** gets a layer of its own, `puzzles`, between `needs` and `goals`. It uses the same buttons and may know only what `view.ts` gives it, which grows by: stations in sight and what they show, lamps in sight and whether they burn, a swing of the spoon that it sees or hears, the open page, the two lines. The chains as such it may know, as it knows today that a machete cuts growth. It counts the lamps by walking round, and picks the coat by its words. It goes on finishing 20 of 20, also with a death forced at a random step.

**Statistics (#202):** the name of each step and the time since the last one, nothing else. That shows where people stop.

## 10. What it costs

| | New | Shared by |
|---|---|---|
| Simulation | `systems/puzzles.ts` (steps, parts, thin note), one more source of targets in `context.ts`, three calm people who are not fought, supper, water levels, song | The first three things by all four |
| Data | `data/puzzles.ts`, `data/terminals.ts` (9 pages) | All |
| UI | One panel page with six contents, the ring in the bag, the line in the journal | All |
| Models | Box with lever (3 caves), screen (3), cable, panels, safe, bell and table, winch with tin box, board, pump desk, wheel, case, radio desk, hatch, knot, apron, headset; about 18 | Box, screen, cable |
| Sounds | About 12: clack, bang, hum, wipe, winch, bell, safe, pumps, tick, headset, crystal, knot. The hum, the bell and the song are made live | |

**Budgets.** Caves now draw 20 to 28 calls and the last room 55 to 63, of 180, so there is room inside. Outside there is not: the heaviest scene has 177. So everything outside goes into the mesh of the landmark that it belongs to, also if it stands 20 m away from it, as the panels and their cable do. Memory for sounds stands at 13.3 of 16 MB, so new recordings may have 10 s together, and whatever is a tone is made live. Download size has to be measured with the first issue.

**In the order of work:** the shared part with the Tidewell is about a third of everything, the Sump the largest of the others because of the water, then the Choir, then the Rootcellar.

## 11. How long it takes

**These are estimates.** Only the metres are measured. No person has played any of this. Minutes for a first time, for somebody quick, in the middle, and slow:

| | Straight way | Looking for the way | Hands and waiting | Thinking | Trouble with the Kept | Together |
|---|---|---|---|---|---|---|
| Tidewell | 1.3 | +0 / 1.3 / 4 | 1 / 1.5 / 2 | 1 / 3 / 7 | 0.5 / 2 / 4 | **4 / 9 / 18** |
| Rootcellar | 2.3 | +0 / 2.3 / 7 | 2 / 3 / 4 | 2 / 6 / 14 | 1 / 4 / 9 | **7 / 18 / 36** |
| Sump | 2.6 | +0 / 2.6 / 7.5 | 3 / 4 / 6 | 3 / 8 / 16 | 1 / 4 / 9 | **10 / 21 / 41** |
| Choir | 2.5 | +0 / 4 / 11 | 2.5 / 4 / 7 | 2 / 7 / 16 | 1 / 4 / 10 | **8 / 21 / 47** |
| All | 8.7 | | | | | **29 / 69 / 142** |

The straight way is at a quiet walk (2.2 m/s) in caves and at a walk outside. About a tenth goes away again, because people do things on the way that they would have done anyway. With that the first playthrough grows from about 1.5 / 2.6 / 4.8 hours to about **2.0 / 3.6 / 6.9 hours**. The middle then lies in the 3 to 5 hours of the brief.

An hour more is about eight more days. That means eight more nights, more food, and later raids for the same place in the story. So #40 has to look at raids by day once more when the Rootcellar is in, or the puzzles make the island harder without anybody having wanted it.

## 12. The hardest critic

I went through all four as five people. This is what did not hold, and what I changed.

**Somebody impatient who reads nothing.**
- They would have been lost at every lock with a password. So no answer stands *only* in a text: lamps are seen, the rhythm is seen, the sum is bars, Judith stands there.
- Stefan's coat was the weak place, because without the note nothing pointed to it. Now he sits in his shirt among people in jackets and rubs the place. The second line in the journal says the rest. It is still the hardest step of all, and I would watch it in the statistics first.
- They will ring the bell at random. Ten patterns, a noise each time: faster to look at Hugh. Good.
- They will tap through the six names. That takes ten seconds, and then she turns her head all the same. I left it: the name is there to be understood, not to keep anybody out.

**Somebody who comes with the wrong thing first.**
- Winding with the handle before having seen the breaker burn: works. In the Rootcellar the old fuse burns all the same, but the new one is in the hand already. The panels, the coats and the crystal are another matter since #235: what stands where everybody comes past waits until the need has been met (section 2, "The need comes first").
- Taking the crystal out just to see: would have set the island on somebody who had no idea. Now it waits until the desk was seen.
- Hugh could have been killed or lured away. Now he can be neither.
- The handle at the sluice, the wheel at the winch: each says in a sentence why not.
- Coming to the Tidewell at dusk: a wait of up to 150 s, which is the one place where the game makes somebody wait. It says so at once, and the machete helps nobody at night.

**A second survivor.**
- The wheel would have gone back into the water, and the pumping would have begun again. Now parts go back to where they *belong*, and the wheel belongs at the sluice. So here a death even helps.
- Whoever died with the crystal would have left an island without a beacon. Now it is in the mast again, and the journal says so.
- They know nothing, but the journal does: count, rhythm and coats are in it.

**The owner**, who knows the caves and wants to be surprised.
- Panels, hum, breaker, spare parts and terminals were Noah's. If they came in that order in one cave, nothing would be new. So they are spread over two, and the fuse burns exactly when somebody believes that they know how this goes.
- What nobody has told Noah: the lamps as an answer, the supper, Judith and her wheel, whose power it was, the coats that they have walked past, the handle that is needed again, the silence, the song.

**Somebody with the sound off.** Hugh had only tapped, and the song had been for the ear only. Both have pictures now that suffice alone (section 8). The hum needed a needle.

**And two things that I found in the numbers.** A Watcher with a quarter more speed would have been faster than a run, which means a sure death: so there is a cap at 5.4 m/s. And on the page about tools Judith had come for the pick at a time when she had long stopped speaking; now it is Renn.

**What I am still not sure of:** whether the thin note is noticed as something that *they* did, in the Tidewell already; whether five coats are fair or a nuisance; whether the song is a fine end or one trick too many after the run. Only people can say that. The questions for the playtests ask it.

## 13. Thought of and thrown away

| Idea | Why not |
|---|---|
| A code from the seed jars (one, three, nine nights) | It would be the same in every game, and it is a lock without an idea: find a number, type a number. The jars also mean something too sad for a door |
| Two uses of the power, lights or loud fans | A choice that nobody can judge before it is made. The supper does the same job, getting past the Kept, and is worth telling |
| Draining the basin as a race against the warming root | A clock over somebody who is thinking for the first time is not tense, it is unkind. The lever that goes up again gives the pressure and takes nothing away |
| Turning a dial until two notes match | The heart of it is kept. But matching is over in five seconds and works without understanding. Leading somebody down to sleep needs the sentence "always a little behind" |
| Help in the last fight as the reward of the Choir | The engineer is tuned to be beaten by anybody (section 11 of the design). Sleepers on the way back help those who lose, which are the ones who need it |
| Passwords on every terminal | One is a puzzle, four are a chore |
| Fuel for a generator, wire to be crafted | That is gathering, and the days are full of it already |
| Fighting Hugh, Judith or Stefan | They are the three who want nothing from anybody, and that is what makes them worth meeting |
| Terminals as further notes that count | Vale asks for 10 of 15. The pages stay outside that number, and the paper stays with the castaways |

## 14. Questions for the owner

Without spoilers. Each has a recommendation, and work can start on it without an answer.

1. **Games that are under way, yours and your friends':** may everything that somebody has already reached stay open for them, with the puzzles there to be played but not required? *Recommended: yes. Nobody should lose something they had.*
2. **When somebody makes no progress for about 8 minutes of play,** may the journal say one sentence more, still not the solution? *Recommended: yes, without a setting.*
3. **The last cave asks for a walk back across part of the island,** about half a minute each way. Is that in your spirit of the old quest games? *Recommended: yes. It is the only one.*
4. **A first playthrough grows to about three and a half hours in the middle,** by estimate. Is that what you want before the release? *Recommended: yes. It was the reason for the puzzles.*
5. **Do you want to be surprised?** Then do not read the pull requests of the last two caves, and we ask you only after you have played them. *Recommended: yes.*

## 15. What became different when it was built

### The shared part and the Tidewell (#205)

Where this section and those above differ, this one is right.

**What the player finds**

| Design | Built | Why |
|---|---|---|
| Panels beside the path, 7 m from the mouth, as a mesh of their own | First on the ledge of rock at the left of the mouth, about 3 m from it, in one rack with a meter, and a part of the mesh of the landmark. **Since #235 on a rock in the water, see below** | At 7 m the ground belongs to the map, and in a game that is under way somebody may have built there. The ledge was solid already. But everybody came past it on the way in, and the panels were cleaned only because they were there |
| "Needle at zero" on the panels | A round meter with a needle beside them | On a phone it could not be seen on the panel itself |
| The lamps of the Kept burn in the counted rooms | There are embers in tins now | Somebody who counts "lamps that burn" would have counted them, and would have been right. What is to be counted is now one kind of thing: white, high on a bracket of its own, always with a frame, and dark with broken glass if it is dead |
| 12 lamps | 12 that are asked about, and 3 more at the way in that are always whole | The wave has to begin right beside the one who throws the lever. In the first version the nearest lamp was out of the picture, and the best moment of the cave could only be heard |
| The lamps come on | The picture draws back for it, to about 0.6 of its size and some of the way towards the middle of the lamps, for as long as they come on (about 9 s), and comes back at once when somebody walks on. Not with "less shaking" | Without that 4 of the 15 lamps could be seen, and the moment told nobody how large the cave is. It is the only time that somebody sees it |
| Rooms that nobody has entered are black | One in which a lamp of the expedition burns is not, from the moment that it comes on, and for good. The map still shows only rooms that somebody has entered. Whoever stands in the light there is seen, as in any other room, and whoever stands in the dark there is not | The shortest way leads from the panels straight to the box. Whoever takes it knows one room, and saw and understood nothing of the largest moment of the cave. To go black again with the lamps still burning would be odd |
| Each lamp is heard | Only those in the picture, and so all that are heard are seen | A sound from outside of it needs a mark at the edge, and nine marks in a row looked like an attack |
| "Wipe" is held for 3 s | One press is enough, and it goes on by itself. Walking off or a blow ends it. A thumb that stays down goes on to the next panel | Holding a thumb still for 3 times 3 s is the kind of work that wiping is, but not one that a phone should ask for. Whoever holds the button, as everywhere else, notices no difference |
| The lever can be thrown again at once | It takes a press of its own, and for 1.2 s after it a press does nothing but strike, if somebody has come | The box was beside the way out at first. Somebody who tapped twice stood outside, while inside the lamps came on. Now there is no place from which both are in reach |
| The count, with "Report" | The same, and "Read again" above it | Who had tapped through the first page could never see it again |
| After the right count the safe opens | It opens when the page is closed | Behind the page nobody had seen or heard it |
| Afterwards Renn's page can be read | At the screen, with "Older" and "Newer" between the two pages | |
| The thin note is the signal's mark with three broken arcs | The two waves of the mark alone, thin and broken, at the edge where the beacon is | The mark of the signal has been an arrow with two waves behind it since #200. The arrow says "go there", and nobody is to go anywhere now. So the waves are what stands for the beacon, also in the picture on the lever of section 5 |
| The mouth room | A little wider, for the box that stood there at first. One post of a Hollow in the store moved by three tiles | The box needs room to walk around it, and a Hollow on top of the screen was no fair place |
| The count stays in the journal as a picture | It shows lamp by lamp what somebody has looked at since there is light, from within 8 m in the same room. What nobody has looked at is an empty place | Whoever asks the journal before they have looked learns nothing from it |
| The map has a mark for each station | Small rings and dots under the pin of the cave, and one sentence | There is no map under the ground. What stands away from its place has its mark where it stands (#235) |

**Games from before.** As section 9 says, and on the generous side: the safe is open for whoever has ever had the machete, also if it has been put back since, for whoever was told that their bag is too full for it, and for whoever was saved within reach of it (2.4 m). That it was put back can be told by its number: the lantern and the guards, which came into the cave right after it, have lower ones. Only if neither of them is left and nobody is known to have died with it is that missed. The screen that is dead does not take the button from a machete in an open cage.

**Two more lines.** The step between the lever and the count, reading the question, had no line of its own. It has one now (`tideLit` in `data/puzzles.ts`).

**How it is kept**
- `steps` is a record from step to tick and not a list, because the wave, the wait for the sun and the statistics all ask *when*. Besides that a puzzle keeps which stations somebody has touched (`seen`, for the map), the seconds since the last step (`idle`), the day on which they were last there (`day`), the lamps that they have looked at (`lamps`, and `noted` since #206, because each puzzle has something of its own to note down), whether it stood open from before (`open`) and who told the right number (`by`).
- `tideAsk`, the question has been read, is a step of its own: the picture in the journal begins with it, and it shows whether people stop before the question or at it.
- `thin` also has `from`, because the first 2 s are different. Everybody who has died keeps what was on their ring (`ring` in `fallen`), for the sentence in the journal.
- Each finished step is one event, `solved`, with the cave and the name of the step.

**Budgets.** Section 10 says that sounds stand at 13.3 MB. They stood at 15.3, because that number was old, and stand at 15.5 now. So the other caves have room for about 4 s of recordings together and not for 10. Everything that is heard a few times in a game is made live (`LIVE`), not only tones.

**The ring on the main screen** stands where the names of places do, and a name waits until it has gone. On phones narrower than 860 px it shows only the part that has just come or gone, because all five do not fit between the thumbs.

**What was left open and is decided:** the lever makes no noise that the Kept would come for. The lifted heads are a warning, and an attack right after it, in the first puzzle of the game, would teach people never to touch a lever again. Somebody without a radio sees and hears nothing of the thin note, only the Kept.

**Still not sure** whether the Hollow in the store comes too often while somebody stands at the screen. It is the one who has always watched the machete, but now people go there three times instead of once. The automated player is hit there once in every other game. The station is not offered while it is after them, so it has to be fought or led away first.

### The room under water and the long room (#241)

Noah did not see the third room as the one under water, because both it and the hall had a pool, nor the second drawing as a long room.

- The room under water is half a metre lower than its ways in and has water over its whole floor. That is only how it looks. Lamps, numbers, the way the lamps are counted and the map in saved games are the same.
- The second drawing is a passage now, longer and narrower, open at both ends. The other two have stayed.
- No drawing shows lamps. Noah: "I think adding the lamps to the drawings would make it way to easy. Having the symbols be vague is totally fine".

### The panels and the box are moved (#235)

| Before | Now | Why |
|---|---|---|
| The panels beside the mouth | On a rock in the shallows north of it, 17 m away and 19 m on foot, 4.5 s at a walk. The cable leaves the mouth on the side away from the landing and runs there over the ground | From the landing by the signal and along the shore they came into view in 20 of 20 walks, now in none, whichever way the picture is turned. From the north it is otherwise: a later survivor who lands in the Pinewood or the Orchard passes them at 6.8 m on the shortest way to the cave, and so does whoever walks the western shore from there. If nobody has met the reason by then, they can only look |
| | The rock lies in water, so nothing that somebody has built is there, and nothing that grows has moved. It belongs to the mesh of the landmark and costs no draw call | A game under way goes on, with one or two of them clean too |
| They could be cleaned at any time | Only when somebody in this world has flipped the breaker in vain, looked at the dead lock, or stood in the room with the safe, where the journal says that the lock is dead. In older games also if one of them is clean already | See "The need comes first" in section 2 |
| The box in the room at the mouth | In the passage behind it, 8 m from the way in, in a niche that the cable runs past | It was the first thing that anybody touched in there |
| The wave of lamps ran from the way in | It runs from the box to both sides, back to the room at the mouth and on to the safe | It has to begin beside whoever flips the breaker. Every lamp is still the same one, whole or broken, in a game under way |
| "Throw", "Nothing comes in from outside." | "Flip", "You flip the breaker. Nothing happens." | It says what it was, and that nothing came of it |
| The spare part was called a breaker too | It is a fuse | One word for two things in one box helps nobody |
| The hum came from the mouth | It comes from the panels, and in the cave from the way out | That is where they are |

### The store and the safe (#239)

Noah could not tell why there was a cage in the middle of a room. So the room is the store of the expedition now, and what it guards is locked in a gun safe at its wall. That was Noah's idea, with the guns that are rusted.

| Before | Now | Why |
|---|---|---|
| A cage of wire with the machete in it, to be seen from the first visit | A safe, shut: "A gun safe. Its lock is dead." With power: "A gun safe. Its lock has power, and stays shut." | People hope for a gun. Nothing tells them before it is open: no glint, nothing in the journal, on the map or on the button, no word about a bag that is too full, and the safe is a solid block while it is shut, also where the picture is cut open around the player |
| The door of wire was open when the page had been closed | The bolt, then the heavy door, 1.65 s together. In that time there is nothing to do at the safe or at the screen, for a thumb that taps on: it would have the letters in front of the door again. Then the button says "Look" and opens a page with a large drawing of the safe: three rifles, brown with rust, one of them in pieces, and the machete, clean, on its oiled cloth. "Three rifles, rusted solid. And a machete that somebody has kept oiled." | The moment that they have worked for should be seen first and read after that. In the world the rifles are too small to be made out from where somebody stands at the screen |
| Whoever walked by took the machete | It is taken on the page, "Take the machete", and nowhere else. The page never comes by itself, and like every page of a station it takes no tap in its first moment. With a full bag it says so and stays | It would have been in the bag before anybody had seen it. Somebody may be fighting when the door opens |
| | Looked at again: "Three rifles, rusted solid. The list in the door: Boars only. Oil the machete. H. Lomax." The drawing has the rifles and the empty cloth then. The rifles are a part of the safe and nobody can take one. A machete that is put down later lies where it was put down | That is all there is to the story of it, see below |
| An empty room | Shelves with tins and with coils of cable, a board for tools with little more than their outlines on it, flat cases. All of it stands at the wall and is straight and painted, and none of it has the shape or the colour of a crate or of wreckage | It should be told for a store by the light of a torch, and not as something to pick up |

**Why there were rifles.** There are boars on the island, and Hugh Lomax kept the stores. He locked the rifles up and let them out for boars only. The machete was used and looked after. Then he changed (fourth year), and in the fifth Renn took the power, so nobody has had the lock open since. In the salt air of a sea cave steel rusts that nobody oils. No note says anything else, and there is no gun in the game that works.

**Why the safe stands where the cage did.** The rock has come to it: two tiles behind the screen and the safe are filled in. So the machete is still where every saved game has it, no save had to get a new version, and the ways that the lamps and the right count go by are as long as they were. Both are the same as before for the first 300 seeds. Somebody, or a bag, or a thing that lay where there is a shelf now is moved to where there is room when the game is opened, as after any change of a map.

**From behind** the door cannot be seen. There the star that marks the safe stands above its edge as long as there is something to be had from it, and in reach the safe has its outline like every station. The machete has neither.

**For the automated player** nothing is harder in there: of 120 games 116 come out with the machete at the first go and 117 did before, in 162 and 159 s, with 93 health at the end of both. Those that do not go home hurt first, as they did.

### The Rootcellar (#206)

**What the player finds**

| Design | Built | Why |
|---|---|---|
| The box near the mouth | At the north wall of the room at the mouth, in the picture as soon as somebody is in | Behind the way in nobody saw it |
| A table laid for thirty | Six metres of it, with twelve places at the sides, the head of it and the bell at the other end. Stools stand under it until somebody sits down | There is room for no more between the two Watchers. Eleven is more than this cave has Kept, and one place stays free |
| Five coats on six hooks beside the table | A rail at the north wall of the same room, close to the table | On the other side their backs would have been in the picture |
| A light over the table | A string of bulbs on two poles along the whole table | One bulb showed one plate. The supper has to be seen |
| The power comes back | As in the Tidewell the picture draws back and the lamps come on one after another from the box to the table. All of them are whole, and nobody asks about them | Whoever took the shortest way sees now where the cable goes |
| *Bang* | It makes no noise that the Kept come for | Nobody is to be punished for the first thing that everybody does |
| Fit the new fuse | Only when the old one has burnt, also for somebody who went to the tower first | Otherwise they would pull out a good one |
| The winch | One press is enough for the 4 s, as with the panels. It has its mark on the map under the pin of the tower | As in the Tidewell |
| He taps and it is heard | Only while he is in the picture | From farther off it needs a mark at the edge, and a mark says that somebody is coming |
| | What somebody has seen of his rhythm is a picture in the journal, with an empty place for each stroke that they missed | Nobody has to hold a phone with a pencil in the other hand, and it works without sound |
| The bell has two wide buttons | Each ring is heard at once and takes the next of four places. The last one tells. With the right one the page closes by itself and the rhythm rings once more in the room | Behind a page nobody would have seen them come |
| A wrong rhythm is a noise of 14 m | It is, and it counts as soon as the page is closed. The world stands still behind the page | |
| Hugh comes last | He listens for 5 s and walks slowly | If he had walked like the others he would have been the first, because he is nearest |
| They sit down | With a gap between any two as long as there is room, from the head of the table on | Six Hollows side by side were one green heap |
| A blow goes through him | It does. The button is for him only when there is nothing else, only for a press of its own, and is not red | A red button says that he is a danger. Whoever wants to try can |
| Hugh at the table afterwards | He sits there for good, and the supper after this one finds him there | |
| The desk | The line above it is "Stores. Just read it. I have nothing to hide but the sugar." Two pages, the newer one first | |

**Two more lines in the journal:** with the handle on the ring and nothing wound yet (`rootPin`), and with the new fuse in the box and the breaker still down (`rootNew`).

**Parts that go back.** Whoever dies with the handle or the fuse on their ring leaves it where it was: on the hook, or in the box under the tower, which hangs up there again. A fuse that has been fitted stays. Once it is, nobody needs the hook any more.

**What happens to those who are called.** Whatever they were at is over, also a blow on its way: hunting, circling, hurt, carrying somebody. Only those who lie on the ground stay there. Each goes round those who sit already. Leaving the cave or dying ends the supper, and they stand at their posts again. Striking one of them ends it for all but him.

**Who means no harm.** Hugh, and everybody who comes to the table, until they are struck or go back to their posts. They are in the same list as all others, and `isPeaceful` goes by their mode. They count for nothing that asks whether somebody is in danger: fights, building, sleep, the radio, the marks at the edge. Nor do they ever give up and go away like visitors at a fire (#216), and the quiet of a night does not come from them, also not after the supper. The button is for them last of all.

**As a shield** Hugh is in nobody's way. Measured with each of the four dangerous kinds from all sides, a dodge, and again with his body and his hand taken away: 1.5 s after a dodge without a direction the attacker is never near, with him or without. Whoever rolls straight away from it with the stick has it near again in 6 of 86 tries at the doorway and in 4 of 86 without him, and never at the table (114). It is the rock that stops them there, and the doorway, which is shut.

**What the steps need.** A part that a step fits has to be had first, so whatever asks what is still left (`leftFor`) counts the hook and the winch as well, until the fuse is there. A mere tile (`Cave.keeper`) shuts the doorway, whatever his body does, and `state.supper` says since when and until when they sit.

**Games from before** (save version 20, from any version before): the doorway is free in every game in which somebody has ever been in the north cellar, had the steel pick, or cleared the mouth of the Sump. That holds also for whoever was told there that the bag is too full, put the pick back, died with it, or was saved in there, since one room leads to it and that is noted down. For all others he stands there, and nobody can be shut in behind him.

**Outside** nothing can be built within 4 m of the foot of the tower's winch, nor right at the panels of the Tidewell. What stood there before stays, and the button still finds the station. The panels stand in shallow water, where nobody could ever build.

**Sounds.** All surroundings at once had stood at 15.5 of 16 MB. Now only those are kept that can be heard or were heard last (`BEDS_KEPT`), and the next one is asked for as soon as somebody comes near enough for it to begin, before it can be heard. Measured along a way through all places it is 14.7 MB at the worst. None was late.

**The automated player** needs 121 to 141 s for all of it, from the mouth and back to it, and 20 of 20 careful stories come to the end, on day 11 in the middle (9 before) and after 48 minutes (43). After a death for good right after the bang, the hook, the winch or the lever somebody else finishes it in every case.

**Still not sure**
- Whether people see that he taps the same thing over and over, or take him for a guard with a habit. The second line in the journal says it.
- Whether the sixth hook is seen. The button finds it from 1.7 m, and it glints.
- Whether anybody sits down. Nothing tells them that it is good for something, because it is not.
