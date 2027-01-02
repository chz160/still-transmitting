# Architecture

```
src/data      typed content and tuning. No logic.
src/sim       the game. Pure TypeScript, headless, deterministic. Imports only data.
src/bot       automated player. Reads the sim, returns Input frames like a person's.
src/render    Three.js view. Reads the sim, never writes to it.
src/ui        HTML/CSS HUD, menus, touch and keyboard input.
src/audio     WebAudio synthesis driven by sim events, and the music.
src/platform  full screen, storage, backup, page lifecycle.
src/start.ts  the title, inside index.html, before anything else has arrived.
src/main.ts   wires them together and runs the loop.
worker        Cloudflare Worker: static files, /api/backup and /api/plays.
```

ESLint enforces that `data`, `sim` and `bot` never import the client, use the DOM, `Math.random` or `Date.now`.

## Data flow

```
touch/keyboard ─► Input ─► sim.step(input) ─► state + events ─► render / hud / audio
bot ───────────────┘                                     └─► autosave (platform/saves.ts)
```

- **One `Input` type** (`src/sim/types.ts`). `move` is in world axes; the UI turns screen direction into world direction using
  the camera's yaw. Menu actions are `commands` in the same frame. The bot has no other way to act. `view` says how the picture is turned, if it is as wide as
  a phone's: a Kept that watches by day wants to stand in it, and clear of the controls (`COVERED` in `src/data/tuning.ts`). `layout` says for which hand they lie there and how large they are; without it they are taken for the right hand and of normal size. Nothing else in the sim knows of the camera, and a game without it works the same.
- **While the bag is open** the game is paused, and its commands go through `applyNow` (`systems/commands.ts`): they take effect at once, no tick passes, and
  the result is the same as if they had come with the next tick. A test compares the two.
- **Fixed step:** 30 ticks a second. The client accumulates real time, runs whole ticks, and interpolates `prevX/prevY` to
  `x/y` when drawing. At most 5 ticks run in a frame, then time is dropped.
- **`Sim`** owns `state` (plain JSON, exactly what is saved), `world` (static map, never saved), and `rt` (caches rebuilt after a
  load: occupancy, paths, ids). Anything that must survive a reload belongs in `state`.
- **Systems** are functions `(sim, …) => void` in `src/sim/systems/`, called in a fixed order by `Sim.step`.
- **Time** is `state.tick` and nothing else (`systems/time.ts`: `dayTime`, `phase`, `isNight`, `darkness`, `dayNumber`, `untilDawn`). Sleeping is
  `sleep`, below. `skipTime` only moves the tick on, for tests.
- **Light** (`systems/light.ts`, numbers in `data/light.ts`): `lightsAround` is the one list of lights, and the renderer draws exactly that.
  `isLit` asks about daylight, fires and torches; `inSight` adds how far the player sees without them. Standing lights go in `sim.lamps`,
  a cache that structures fill. There may be any number of them: `LampMaps` (`render/lighting.ts`) draws them all into two small maps of the
  ground, and the shader looks a place up there. Only the player's own light is worked out per pixel.
- **Sight** (`sees` in `systems/light.ts`): the one answer to whether the player sees somebody at a point: enough light, or near enough (`inSight`),
  and nothing in between (`inTheOpen`). Drawing, health bar, context button, the call to dodge, the marks and the outline that makes room
  for a fight (`hardPressed`) all ask it, so none gives away what another hides. Animals need nothing but a position, and an angry boar makes room as well. Fog shortens `sim.clearFor`, how far one sees in full daylight, and nothing is in sight beyond it then, in whatever light.
  Only the picture softens the answer: `ActorView.show` bridges short gaps and fades, and `engine.shows(id)` says what it came to.
  Walls, gates and roofs take part through `sim.base.tall` and `sim.base.pinched`, which arrows ask too. `seesPlace` (`systems/structures.ts`) is
  the same question about a place where a tall piece may stand, which hides its own middle: any side of it will do.
  What is only marked out or not finished hides nobody and gives no light. A piece that is being taken down does both until it is gone, and
  the outline (`engine.outline`) is only a drawing: nothing asks it.
  Landmarks take part by the letters of their plan (`Area.solid`): `#` hides, `o` is looked over. `tests/unit/landmark-sight.test.ts` compares that with
  the blocks that are drawn, so run it after every change to a plan or a model.
- **Cover from the camera** (`render/cover.ts`): the camera stands elsewhere than the player, so a tree, a slope or a wall can cover on the screen what the
  player has in plain view. `engine.covered` answers that for the marks. Whatever new thing is tall enough to cover a person has to be handed to it, as
  `PropsView.tall` and `StructuresView.tall` do, and its outline made in `ModelQueue`. Landmarks are too large and too open for an outline:
  `LandmarksView.tall` hands over their blocks.
  The lines of a piece that is only marked out are too low to count, and one that is begun counts as far up as it has come. Dead trees and reeds are left out, because one sees a body through them. `engine.buried` asks about the ground alone, for the
  health bar.
- **How much is shown** (`data/difficulty.ts`, #231) goes by `sim.state.difficulty`, which the UI changes with the command `{ type: 'difficulty', to }`. `SHOWN` is the table of rows and difficulties. `SOUND_ROWS` gives every sound its row and `SIGNAL_ROWS` everything else that is drawn only to tell the player something; a new one without a row does not compile.
  Whoever draws such a thing asks `tells(difficulty, name)`. Marks at the edge go through `Game.playAt`, which asks `marks`, or through `Game.point`, and nothing else calls `hud.cue`. Every buzz in play goes through `Game.buzz`, which asks `feels` (`FELT_ROWS`). `tests/unit/difficulty.test.ts` holds both. `byEar` is true where the player goes by ear: then `Mixer.play` gets `behind`, which takes away what is high in a sound (`BEHIND`), and the signal is panned farther (`SIGNAL.byEar`).
  What the world shows of a blow on every difficulty, if the body does not show it in time, is `STIRS` and `Engine.stir`. Browser tests play on Easy (`NO_SCENES`), through `localStorage.difficulty`, which production builds do not know; `difficulty.spec.ts` is about the other two and about the choice.
- **Cues** (`data/cues.ts`): every sound has an entry in `SOUND_CUES`, either the look of its mark or what says the same on the screen. A sound
  without one does not compile. Those with `far` get a mark even in plain view when they are some way off. Whatever has a direction is played through `Game.playAt`, which also makes the mark (`ui/marks.ts`). Those who wake a sleeper do not: `Game.start` marks them however far off they are, for 4 seconds.
  **The one exception to "what is heard is shown" is fog:** where `lostInFog` (`systems/weather.ts`) says yes, `playAt` makes no mark and plays the sound with `dull`: without a side, as loud from anywhere, and through a filter (`DULLED`). An event that must be marked all the same goes into `THROUGH_FOG`, a sound without an event asks for it by hand, as the flash of the beacon does. Nothing else may tell where somebody is out there: a new picture or a new
  sound that points at one asks `lostInFog` too. An event is taken for somebody
  else's doing, and so marked at any distance when unseen, unless it is in `OWN_EVENTS`. The marks make room for the bars, messages, buttons and the words at the outline (`TAKEN` in
  `ui/marks.ts`). Whatever moves or changes one of these sets `marks.stale`, before `Hud.update` in the same frame. A button may not grow into its place, only the
  picture on it: the marks measure it as soon as it is there. `audio/signs.ts` finds the small sounds of Kept that are near and hidden, or in the fog (`IN_FOG`), those who come out of it (`LOOMS`), and the plants that they brush through. It reads the state and is never saved.
- **Sound** (`src/audio`, numbers in `data/sounds.ts`, `data/music.ts` and `data/levels.ts`). A sound is a recipe of tones and noise (`recipes.ts`). After the first tap the `Bank` (`clips.ts`), which lets go of the surroundings that have not been heard for the longest time as soon as there are more than `BEDS_KEPT` seconds of them, renders
  all of them into memory, a few at a time and off the main thread, and the `Mixer` only plays pieces of that: 3 or 4 nodes for each sound, gone when it is over. What is not ready yet is built on the spot.
  - `Sound` (`sound.ts`) decides whether there is any sound at all: not before a tap, not while the page is hidden, not on a page that was left open. Whatever is played meanwhile is dropped. `log` has the names in any case.
  - `Game.playAt` is for everything with a place. `partsOf` (`parts.ts`) says what exactly is heard for an event, for instance `with/steel` and `on/rock`; the name in the log and the mark stay those of the plain sound.
    A new kind of ground, node, piece, animal or item does not compile, or fails `tests/unit/scape.test.ts`, without its part in `data/sounds.ts`.
  - The mixer has three volumes, a limit on voices (the least urgent goes first, by `URGENCY`), a limiter, and the ducking: music and surroundings step back for every cue of others (`DUCK`). What has no mark but matters as much says so with `like` in `SOUND_CUES`: the hum before a raid, the warning of a need.
  - Sound is stepped in `Game.listen`, only in a call that gets a picture, with the time since the last one. So a skipped call costs nothing, and music, surroundings and traces run equally fast with the cap and without. Something that comes
    again and again must count from when it was due, not from the picture that noticed (`Score`), or it falls behind when there are fewer pictures. A new part of the sound with parts of its own has to be named in the test of `pace.spec.ts` that watches every method.
  - `own: true` is for what the player does: nothing steps back for it. `playAt` gets it from `OWN_EVENTS`, everything that the bag or a box plays has it, and a plain `sound.play` for a deed of the player must say it itself.
  - `Scape` reads the game with every picture and says what is around the player: the beds (`BEDS`: sea, wind, fire, beacon, rain, fog, cave), the mood and the stage. `Score` turns mood and stage into notes and figures. Neither knows about WebAudio, so both run in unit tests. While `Scape.hums` the figure waits, unless the effects are off.
    When it plays is `RADIO`, what it consists of is `FIGURES` (`data/music.ts`): the recipe `received` and the trace in `ui/wire.ts` are both made from the same strokes, so they cannot differ. `ui/radio.ts` decides which words of `RADIO_SAID` go with a figure, and `platform/told.ts` keeps on the phone what has been said. The words about the blind are kept there too, by survivor.
    `tests/e2e/heard.spec.ts` plays the game and looks at what reaches the browser's audio, so a part that is no longer joined to the rest fails there.
    A bed must come from something that is seen, and nothing in one may be alive.
  - `LOUD` in `data/levels.ts` is how loud a sound is meant to be on a phone's speaker, `LEVELS` the factor that gets it there. After a change to a recipe `tests/e2e/listen.spec.ts` says which factor is right.
  - **To hear it without playing** (preview builds): `__game.setWeather('rain')` or `'fog'` (seen as well), `__game.scape.pretend.under = true`, `__game.scape.pretend.stage = 'raid'`, `__game.sound.play('tread', { pan: -1 })`. `__audio` renders single sounds and minutes of music for the tests.
  - `Game.listen` hands the weather and its strength from the state to `Scape`, so it is heard for as long as it is seen. Rain and fog take their share of the rest (`WEATHER`). **Caves:** nothing to do. Every area with a `cave` is under ground, with its own music, bed and echo; put
    `cave` and `growth` on its floor for the steps. The player's own steps go through a way of their own in the mixer (`feet`), with less echo (`ECHO.feet`), and are quieter there (`FEET_UNDER`). The two multiply for the echo, which has to stay above the bed; a new ground in a cave needs a number that `tests/e2e/feet.spec.ts` agrees with. **For raids:** a new event needs a sound with an entry in `SOUND_CUES`, a recipe and its loudness; the stage is read from `state.attention`.
- **Settings** (`platform/settings.ts`, page in `ui/settings.ts`) belong to the phone, not to the game: they are not in the save. `settings.now` has what counts, `settings.set` keeps it, and `Game.obey` does what it says, at once.
  Only what the player chose is kept, each part is checked by itself, and the rest goes by the phone (`prefers-reduced-motion`). Volumes and the smoother picture keep their own, older places (`volumes.ts`, `smooth.ts`).
  A new one needs a line in `Chosen`, `VALID` and `count`, one in `TABS`, and what it does in `obey`.
- **What is explained** (`data/teaching.ts`; the order of all that speaks is in `DECISIONS.md`, "Who explains what, and when"). `FirstSteps` (`ui/firstSteps.ts`) decides which prompt is there, `SignalWords` (`ui/signalWords.ts`) which signals of the beacon are explained, `Cards` (`ui/cards.ts`) when a card stops the game and whether anything else may be said now. Both only look at the game, run without a browser, and keep what was
  said in `platform/told.ts`. `Game.guide` asks after each tick, `Game.teach` shows it with each picture.
  - **To say something else only once:** ask `cards.mayTalk` first, and call `Game.instruct`, or `cards.spoke` after a message of its own. Then nothing else explains anything for a while.
  - **A new card** is a line in `CARD_IDS` (by what matters most), its words in `CARDS`, and in `Cards.due` when there is something to explain. If the radio says the same, `SAYS`. **A new prompt** is a line in `PROMPTS` and its moment in `FirstSteps.choose`; `tests/helpers/pupil.ts` has to understand it, or the scripted first run fails.
  - Whatever stops the game sets `Game.mode`, and that tells `Hud.still`. So messages with the class `once`, `radio` or `ear` wait behind anything that will ever be opened.
  - Browser tests play without all this (`NO_SCENES` in `tests/helpers/address.ts`), except `tests/e2e/tips.spec.ts`.
    There, **messages go by the clock on the wall while the test counts seconds of the game**, and cards and lines wait for messages. On a fast machine a minute of the game passes within one message. So go on with `TAKEN_DOWN`
    where the line about taking down is not what the test is about, and call `read` before a stretch in which nothing may come, or the test only proves that it waited.
  - The size of the buttons is `--buttons`, and `--u` in `style.css` is what a px of the pad's drawing measures then, never so much that the pad would leave the screen or no room for a name between it and the joystick. Where that leaves no larger buttons, the page finds out by trying (`hasRoom`) and says so. `less-shake` and `less-flash` are classes on `<html>`.
  - **Whatever flashes, flickers or swells asks `flashes.steady` first** (`render/flashes.ts`), and then has to tell what it told in another way. `tests/e2e/flashing.spec.ts` has a list of the moments: add yours. In caves
    that is the flicker of lamps, the light of the root that breathes, the glint on key gear, a room that opens and the change of map, which fades in through `Game.shade`. What only moves, like the jerk of a struck figure (`flinch`), stays.
  - Vibration goes through `vibrate(moment)`. The moments and their lengths are `FEEL` in `data/feel.ts`. None of them may be the only sign of anything.
- **Every screen is on one list**, `tests/helpers/screens.ts`: a line with a name and how to open it. `screens.spec.ts`, `contrast.spec.ts` and `flashing.spec.ts` go through all of them. What the pages of the backup can say besides is in `BACKUP_SCREENS`, for the phones with the least room only. A page that is missing (`PAGE_NAMES` in `ui/pages.ts`) and a rule in
  `style.css` that none of the lines uses make the test fail. `audit` in `tests/helpers/audit.ts` is the one check of a layout, for every other test too.
  For a cave there are `s.mouth(place)`, `s.cave(letter, place)`, which goes in by the mouth and then to a letter of the plan (of the Tidewell, if no place is named), `s.before(at)` and `s.play(ticks, held)`. `s.breath(seconds)` sets the root in the Choir to a moment of its breath, and `s.hush()` takes away what was said on the way. A cave with a page, a button or words of its own needs lines for them, in `CAVE_SCREENS`.
  While the list is open, messages and marks do not go away by the clock: on a slow machine they would be gone between two looks.
- **Needs** (`systems/needs.ts`, numbers in `data/needs.ts`). `warmthTarget` is the only place that knows what warms and cools; `surroundings` gathers its
  inputs from the sim, and is where roofs, regions and rain plug in. What a low need does is asked for by the player system (`pace`, `staminaCap`, …).
- **The bag** (`src/sim/pack.ts`) is the only place that knows how things stack, wear and fit. `settle` (`systems/commands.ts`) runs before the player acts and
  makes the hands agree with what is still carried, so whatever takes an item away only has to take it out of `player.pack`.
  How many drinks fit (`mostDrinks`, `GEAR.carries`) is asked in there too, wherever something goes into a player's bag: `stow`, `stowAll` for a whole pack, `turnInto` for what is made. `keepsOut` says why something does not fit, and `add` is for boxes, which do not ask.
- **Crafting** (`systems/crafting.ts`, `data/recipes.ts`): `recipeList` tells for every recipe what is missing, which station it needs and whether that is
  near. The bag screen and the bot read it, and the `craft` command obeys the same answer. Stations are asked for only through `stationNear`: workbenches
  and racks from `sim.stations`, fires from `sim.lamps`, both caches that structures fill.
- **The bag page** (`ui/menu.ts`) is a frame around tabs: `ui/bag.ts` for things, `ui/craft.ts` for recipes, `ui/blueprints.ts` for what can be built and `ui/map.ts` for the map (`ui/names.ts` finds room for its names, without any DOM). A tab
  gives a list and a panel, reads the sim and only acts through `Shell.send`. `ui/roll.ts` is the list that scrolls. Where there is no room, the words of a panel scroll as well: they go into
  its `.scroll`, and the buttons into `.acts`, which always stays on the screen. How many places are beside each other is decided in `style.css`. What the recipes say and their order are in
  `ui/recipes.ts` (`atStation` tells which ones go first). The page of a storage box (`ui/box.ts`) is a page of its own that uses the same link to the game.
- **Placing, moving and taking down** (`ui/placing.ts`, numbers in `PLACING` in `data/structures.ts`) is a small machine without any DOM, so it is tested headless. `main.ts` asks
  it before each tick what the thumb wants (`step` gives a command or nothing) and lets it aim after the tick, so a press does what the outline showed.
  `hardPressed` decides when it makes room for a fight: for one that is coming, and for one that is near and seen. Around somebody who is shut in by what is built only a blow
  does (`awayFor` in `systems/danger.ts`, which the bot asks too). `ui/tag.ts` has the words that stand next to the outline: a new `PlaceProblem` needs a text there. The
  outline is drawn by `render/ghost.ts` from `engine.outline`, over everything else and with its own light. None of this is in the save.
  A piece that is being moved (`lifted`) is only in the player's mind: the sim learns of it from the one command `relocate` that puts it down, so nothing can be lost in between. `canLift` and `canMove`
  (`systems/relocate.ts`) answer the screen and the command alike. Which kinds can be moved is `movable` in `STRUCTURES`. `systems/danger.ts` says who is a reason to wait.
- **Items without a source yet** are listed in `AWAITED` (`data/recipes.ts`) with the issue that brings one. A test fails if an item has neither or both.
  It knows nodes, animals, water and recipes. A new kind of source (caves) has to be added to that test too.
- **Events** (`sim.events`) are cleared at the start of each step. They are the only way that the view learns that something happened
  (a hit, a call, a stage change). Never needed to reconstruct state.
- **Structures** (`systems/structures.ts`, numbers in `data/structures.ts`) are plain records in `state.structures`; whatever runs in them is kept as ticks, so
  skipping time needs no extra work. `sim.base` answers what stands on a tile and fills `sim.lamps`, `sim.stations` and `sim.breakables`. It is rebuilt from the state: call
  `sim.base.refresh()` after changing `state.structures` by hand. That also turns gates in line with the walls beside them. `canPlace` only reads and says yes or why not, for screens, bot and command alike.
  `systems/build.ts` has what the player does: `jobAt` (the button) and the commands `place`, `dismantle` (`relocate` is in `systems/relocate.ts`), `mend`, `feed`, `stash`, `fetch`. The event `openBox` asks for the screen of a box, and `openCook` for the recipes
  with one of them chosen (`cookFirst` in `systems/crafting.ts`) and the fire that was pressed. `cook` is a verb of the button but not a `WorkVerb`: nothing is done at the fire itself.
  How a piece looks in each stage and state is in `render/models/structures.ts`, which also gives the blueprints their pictures (`ui/pictures.ts`).
  For attackers: `breakable` lists the pieces, `hurtStructure` does damage.
- **Sleep** (`systems/sleep.ts`, numbers in `data/sleep.ts`): the button at a finished shelter is the work `sleep`. When the player has lain down, `sleep` lets the
  whole night pass inside one tick, in steps of a second: structures, needs at 60%, and perhaps attackers. What runs by the clock needs nothing more.
  What runs per tick has to be added there. `stageNow` is the only place there that asks how interested the Kept are.
  The event `woke` carries the news of the night. `main.ts` then stops the world, shows them and saves.
- **Who is walking matters**: `blockedTile`, `canStand` and `Paths` take `'player'` or `'kept'` (the default), because of gates. `Paths` numbers the patches of ground
  that hang together, so a search for someone behind closed walls ends at once. `mayReach` asks only that, and costs next to nothing. `shutOff` says whether it is
  what is built, and not the ground, that keeps someone out. Whatever opens or shuts a tile must call `sim.paths.changed`; structures and nodes do.
  All 208×208 tiles are then numbered anew at the next question, in about a millisecond (`BUDGETS.md`).
  A search calls `cost` and `accept` for up to thousands of tiles: work out beforehand what is the same for all of them, but keep nothing for the next search, because fires change within a tick.
- **The Kept** are split by question: `kept.ts` runs the modes that all types share, `keptRoles.ts` those of the Caller, Breaker and Hollow,
  `keptBrain.ts` what one knows and when it may attack, `keptGroup.ts` what they do together, `keptMove.ts` how they get around and
  `keptArrive.ts` how they come into the world, and `keptLeave.ts` when visitors have enough of somebody whom a fire or closed walls keep them from. `isHeldOff` is the one
  answer to that, for them and for the button at the bed. They leave as a group with `broken`, and `visits.gaveUp` keeps others away until dawn, or until the player goes out into the dark (`endsQuiet`), and remembers that they have told of the fire (`ATTENTION.told`). A group is `state.groups[id]`; put one together with `bind` or `arriveTogether`.
- **What things do** (`systems/gear.ts`, numbers in `data/gear.ts`): what a meal, drink or medicine gives is `ITEMS[…].use`, for everybody
  the same. `softened` is what a padded vest leaves of a blow. The coat is in `needs.ts` and `weather.ts`, the satchel in `pack.ts`, the lantern in `light.ts`, the mask in `hazards.ts`.
  **`tests/sim/gear.test.ts` goes over all ids:** each must be good for something (used up by a recipe or a piece, eaten, a tool, ammunition, or found in play to change the game), and each has a test for what its text promises. Whoever adds an item adds its promise there.
- **The decoy** (`systems/decoy.ts`): `state.decoys` has those that fly or rattle. Each beat is the event `rattle`, which `noise.ts` turns into a noise, so the Hollow need nothing of their own but the blow (`beatDecoy`). Those who see have the mode `lured`, entered only through `fallsFor`,
  and `k.wise` says that one has fallen for it. A guard does not take the rattle for a noise like any other (`hearFrom` with a kind to leave out), or it would go there without `fallsFor`. What the player is told are the events `fooled` and `unmoved`: `isAfter` knows who is on their way,
  the blind included, who are never `lured`; `leavesAllCold` whether that is settled for good, by what each of them is (`seesThrough`) and never by what it happens to be doing; `told` keeps it to one word for each tin, whichever that was. Which tin one fell for is known by its spot (`k.heard`), so no two are thrown to the very same one. `stepDecoys` runs before the Kept. Whatever skips time calls `runDown`.
- **Animals** (`systems/animals.ts`, numbers in `data/animals.ts`) are plain records in `state.animals`, and those that are to come back wait in `state.gone`. Only
  those within 38 m of the player do anything. They need no routes, because nobody has to get anywhere, only away: `pickWay` tries sixteen directions. Their modes have the names
  of the Kept's where they mean the same (`strike`, `recover`, `down`), so aiming, the lit buttons and the health bar work for a `Foe` (`systems/foes.ts`), whichever it is. `incoming`
  there is the one answer to whether something is about to hit the player, and `dodgeWay` to where a dodge without the stick goes: it tries the ways out with the same steps as the dodge itself. `populate` has its own dice, and is not called for `peaceful` games and the test
  map; tests put animals there with `spawnAnimal`. `audio/animalSigns.ts` finds the sounds of those that feed. The figures are in `render/models/animals.ts`, their poses in `render/animals.ts`.
- **Noise** (`systems/noise.ts`, loudness in `data/noise.ts`): `state.noises` holds the last tick's sounds with the radius that each carries. It is
  worked out from the events at the very end of a step, so whatever happens in it counts, and saved, because the Kept hear it in the next step.
  Hollows ask `hearFrom`; attention takes the place of the last loud one from the same list.
- **What is worn** (`render/models/worn.ts`) is cut to whoever wears it. `wornGeometry(items, outfit, masked)` asks the blocks of that body itself (`trunkVox` and `headVox` in `people.ts`) where there is room: `put` fills only what is free, `off` finds the place right in front of or behind
  whatever lies there already, and straps go under the small things of their own (a coil of rope, binoculars). So a new build, haircut or hat needs nothing here. A new piece in orange needs its height in `RIM`, below which a coat or padding shows.
  Everything hangs on one of the seven bones that every two-legged figure has (`B`). `dress(body, worn)` puts it and the body into one new geometry, so the figure stays one mesh, one shadow and one draw call. `PlayerView.wear` (`render/actors.ts`) does that only when the bag changes what shows, and gives the old geometry back.
  A new piece needs an entry in `SHOWN` and a function there. The orange must stay in sight: a coat goes under it, and what covers it from the side has orange cloth of its own. The lantern hangs from a stick, because at the hand the body hid it from the other side.
  `tests/unit/worn-looks.test.ts` looks at the blocks of **every** combination of build, hair, orange, own thing and gear: none inside the body, none that hangs in the air. It then draws eighteen people without a browser, in which every part of a look meets every piece at least twice (`SOME_LOOKS` in `tests/helpers/looks.ts`), and measures
  each piece, the orange and their own things from four sides. `tests/e2e/gear.spec.ts` does the same with fewer of them in the game itself, by day, at night and in a cave. Look at a sheet of them as well: a strap that looks like the brim of a hat passes every test.
  **No two faces in one plane.** Blocks on one bone share a grid and cannot lie in each other's faces, but those on two bones can, and then they flicker all the time (long hair with a scarf or a fur collar did). So head and arms stand a little off the grid of the trunk (`OFF_GRID` in `people.ts`), and nothing that is
  worn has to mind it. `tests/unit/ties.test.ts` holds every head against every trunk, with everything that can be worn, and the parts of the Kept against each other. A new bone, or a model in blocks of another size, may need a place off the grid too.
  Decoys on the ground are drawn by `render/decoys.ts`: tins, their shadows and their rings, one draw call each however many there are.
- **Weather** (`systems/weather.ts`, numbers in `data/weather.ts`): `state.weather` has what there is now, the ticks at which it began and ends, what comes next once that is decided, and the number of the spell.
  Each spell has dice of its own, by the seed and that number, so weather never shifts anything that `sim.rng` decides. `stepWeather` comes first in a step and goes by the clock, over as many spells as have passed: it is right after sleep, after
  `skipTime` and after a load. `until: null` means that it stays, as in `peaceful` games and on the test map. Rules ask `raining`, `inTheRain`, `rainedOn` (chilled, too), `carries` (noise), `stepsCarry` (steps, for animals that run) and `sim.clearFor`; pictures and sounds ask `strength` and `comingUp`.
  An area with a `cave` has no sky (`skyOver`). The weather goes on outside, and whatever puts the player on another map sets `sim.clearFor` anew (`putDown`).
  Whatever fills at a rate that depends on the weather must be brought up to date before it changes, as `fillCollectors` does. In preview builds `__game.setWeather(what, soon?)` sets it for good, or only announces it.
- **Attention** (`systems/attention.ts`, every number in `data/attention.ts`): `state.attention` has the hidden value and the stage. `stepAttention` comes after the
  noises: `gainOf` says what an event adds, `fade` what time does, and `turnStage` decides the stage at dusk and dawn (`turnOf` counts these). Behaviour asks for
  `stage` and never for `value`. A new way to raise it is a case in `gainOf`, one to lower it (a decoy that rattles, `ATTENTION.decoy`) a term in `fade`. The value may only be shown in the
  performance readout of preview builds.
  - `sim.home` (`systems/home.ts`) is the base, worked out from the structures whenever they change. Ask through `homeNear` or `homeHere`.
  - `systems/islandVisits.ts` brings who the stage sends. `giveErrand` (`systems/keptErrands.ts`) sends a group round the base (`scout`) or to its walls (`probe`):
    `group.errand` says where, until when, and how many flags or blows are left. Afterwards they are ordinary Kept.
  - `systems/raid.ts`: `state.attention.raid` exists from dusk to dawn on the night of a raid. `group` is 0 until they are there, `over` is true once they have had enough. Only `turnStage`
    takes it away, or there could be two in one night. `since` is where the glow and the hum begin to grow: whoever moves a raid does it with `putOff`, so that they
    never fall back. `attention.came` says that somebody has got to the base or come for the sleeper since the last turn: then `unseen.ts` adds nothing. Finer
    rules for what they attack belong in `preyFor`, not here.
  - `systems/traces.ts`: what lies on the ground is `state.traces`, always through `leaveTrace`, which keeps to the limits. `systems/unseen.ts` leaves the signs of a night that nobody
    saw. What those could get at is asked with `canGetAt`, as for those who are seen. `systems/theft.ts` has what goes missing. A new kind of trace needs its numbers in `TRACES` and a model in `render/models/traces.ts`.
  - Birds and the hum are only sound and picture (`audio/omens.ts`, `ui/gathering.ts`) and not in the save. Both ask `gathering` and `hushed`. The
    sounds of animals at their food (`audio/animalSigns.ts`) ask `hushed` too. Their alarms and small feet are events of the sim and ask `raidNight`, because by day they are what warns of a Kept.
    A boar that may hurt the player is never silent. On the night of a raid no animal strolls (`MODES.feed`), but it runs from whoever comes near.
- **Structures as targets** (`systems/quarry.ts`): `sim.breakables` has every finished piece that stands in the way. A Breaker that is in a fight picks the nearest
  one that it could get to (`preyFor`), stays with it (`k.prey`) and hits it through `hurtStructure`, however far away the player is. One that only watches
  leaves it alone. Distances go to the nearest edge (`gapTo`), because a piece can be two tiles wide. On a raid
  `preyFor` prefers what opens a way to the player (`paths.joins`), by distance and the blows that it still takes (`RAID`). Where others stand to strike is not free (`placesHeld` in `keptMove.ts`).
  `paths.shutOff` and `joins` also answer for somebody beside a trunk or rock, whose tile has no number of its own.
- **Damage in the picture** (`render/structures.ts`): whole pieces are instances, damaged ones one mesh. `strike` and `collapse` move a single piece in either of them, and cost no draw call. The engine calls
  them for `pieceHit`, `pieceGives` (the blow that leaves a piece about to fall) and `pieceGone`, only if the place can be seen. The sim emits none
  of the three for a piece on another map than the player's (`tell` in `structures.ts`), and `setSim` clears whatever still moves or flies when they change maps. How far and how fast is `STRUCK` and `COLLAPSE` in `data/cues.ts`.
- **The context button** has one source of truth, `pickTarget` (`src/sim/systems/context.ts`): the sim acts on it, the HUD draws its icon and
  `render/marker.ts` rings it. A new kind of target is one more function in `SOURCES` there. `player.aim` remembers the last choice, so
  that two things about as near do not take turns. Water is all one there, so the marker keeps to its bank by itself: `main.ts` hands the last one back as `bank`. Sources only offer; whether the player means a harmless animal is decided at the end (`means`), because it depends on what else is in reach.
  So is what has to wait in a raid for a damaged piece that they are on their way to (`toRescue`), also while `raid.left` is on its way back, and what need not because it stands in their way (`inTheWay`).
- **How far the player is heard** near the blind: `ui/loudness.ts` reads `state.noises` after every tick and says how wide the ring is, whether it is there, and when the words are due. A new thing that the player does and whose noise does not carry their id has to be added to `isOwn` there. `render/earshot.ts` draws the ring, one mesh in one draw call, and
  `Controls.hush` shows the quiet part of the stick, whose size comes from `PLAYER.quietTilt`. When it comes and goes is `EARSHOT` in `data/cues.ts`. `tests/helpers/prisoner.ts` has simulated people in the cell, who know no more than a player does.
- **Randomness** comes from `sim.rng`, whose state is saved. The map uses its own fixed seed.

## Areas

The island and each cave are separate `Area` grids (`src/sim/world/`). Entities have an `area`. Caves are written as text maps.

- **The island** is drawn by hand in `data/island.ts`: a picture in letters (one for 4×4 tiles), then hills, ponds, a stream, trails, clearings, sites for a base
  and groups of things to find. `data/places.ts` holds the landmarks with their plans. `sim/world/island.ts` turns both into an `Area`, always the same one:
  its noise has a fixed seed and only roughens edges and scatters plants. Look at the result with `npx tsx scripts/draw-island.ts map.png`.
- `Area.region` names the region of each tile, `Area.solid` what landmarks stand on, and `Area.places` where they are. What must be true of the map
  (everything can be reached, what each region gives, ways into the sites) is in `tests/sim/island.test.ts`. Run it after every change to the drawing.
- **Regions** (`data/regions.ts`): names, what each is good for, who watches there, and how often somebody comes (`systems/islandVisits.ts`).
- **What the player has seen** is `state.known` (`systems/places.ts`): a bit for each 4×4 m square, the landmarks found, and the region last announced.
- **`Area.doors`** are the cave mouths and landing points, around which `canPlace` keeps the ground free (`BUILD.keepFree`). A new way in or out belongs in there.
- **Cave mouths** are a target of the context button (`enter`). From outside each has an `obstacle`, the barrier in `data/places.ts`. The Tidewell is
  `open`; #25 takes the others away for whoever has the right gear. Somebody whose pack still lies in there gets past it in any case. From inside there is none.
- **The test island** stays for tests. `newGame` takes the area. In preview builds `?map=test`, or `map` = `test` in local storage, opens the game on it;
  Playwright sets that for every test, and `test.use(ON_ISLAND)` gives a file the game as players get it.

- **Never assume the size of a map or how many areas there are.** Read `w` and `h` from the `Area`, ask it for what it holds (`area.cave`, `area.places`, `area.doors`), and go through the areas that the state names instead of a list in the code.
  The world is to grow after version 1 (#105), with more caves and perhaps a larger island. A saved game names tiles by their number, which depends on the width, so whoever changes the size of a map has to move them in a migration (`MIGRATIONS[7]` does).

### Under the ground

A place under the ground is an `Area` like the island, so walking, bumping into things, sight, the search for a way, drawing and saving are the same code. What is
different hangs on one field, `area.cave`: whoever asks "are we in a cave?" asks for that and never for a name.

- **Map.** `data/caves.ts` draws each cave as rows of letters, one for each square metre, north at the top, and says what the letters mean. `sim/world/cave.ts` builds the `Area` out
  of that and puts rock all around, more than any phone shows. **A room is added by drawing it**: change the rows, and the tests in `tests/sim/caves.test.ts` and `capture.test.ts` say if something cannot be reached.
  A new thing to stand there is a node (`data/nodes.ts`) and a letter in `CAVE_THINGS`; a new light is an entry in `data/light.ts` and a letter in `CAVE_LIGHTS`.
- **Another cave** is an entry in `CAVES` with its rows, what lies there (`gear`), what can be looked at (`clues`, with an entry in `data/clues.ts`), its colours (`look`), music and bed, and `cave: 'open'` or a barrier in `data/places.ts`. Nothing else has to
  know about it: a test builds one of another size and walks through it. The order of the letters and what they stand for is at the top of that file.
  The four of the game are there; `tests/sim/caves.test.ts`, `barriers.test.ts`, `hazards.test.ts`, `bot-caves.test.ts` and `tests/e2e/cave-views.spec.ts` go over all entries, whatever their number and size.
- **Rooms.** Each has a digit somewhere on its floor, which is its bit in saved games, so it must never change. `:`, a door and a boulder part two rooms, and belong to both; a gap in a wall without one is refused. `cave.rooms` holds the bits of each tile.
  `openRooms` (`systems/caves.ts`) adds those that the player stands in to `state.caves[id].rooms`. `isOpen` says whether a place is in one of them, or in one that has light of its own (`shownRooms`; the map does not know of those); `inSight` asks it, so `sees`, marks, the target of the button and the bot all go by it.
  The picture gets it from `RoomMap` (`render/lighting.ts`): a small texture that every material multiplies its colour with last of all, so neither a lamp nor a glow comes through. It fades in over `ROOM_OPENS`.
- **What lies there** is laid out once (`layOut`), as ordinary drops. `state.caves[id].laid` says what has been, item by item: a later version may add something to a cave that has been explored. From then on `required` items (`data/items.ts`) look after
  themselves: no way to drop them, no thief takes them, a broken box and a full bag leave them on the ground, and the bot's `keygear.ts` fails any game in which one is nowhere.
  They glint (`render/glint.ts`). Whatever lies on the floor needs floor on all eight sides, or rock hides it from the camera: `caves.test.ts` checks that for every plan, and `cave-views.spec.ts` counts the pixels of each find and clue from all four sides.
- **Clues** are solid things with a target of their own (`look`). `state.known.clues` has the ids that were found, in order, and the event `looked` says which and whether it was the first time.
  The words, the look (`CLUE_MODELS` in `render/models/caves.ts`), writer and date of each are in `data/clues.ts`; who the people are, when they came and when they were kept is in `data/story.ts`. `tests/unit/clues.test.ts` holds the two together: number, places, length, names, dates and words that must not occur.
  **Another clue** is an entry there and a letter in the plan of its cave.
- **Reading** (`ui/note.ts`): `looked` halts the game and opens the page `clue`, which takes no taps for a moment, because it comes up under the thumb. The journal (`ui/journalTab.ts`) is a tab of the bag and opens the same page over itself. Its list is made of `sections()`; a section with no rows is left out, heading and all, so the journals of the dead (`journalLines` in `sim/journal.ts`, #30) are one more entry there.
  `state.story.noted` is how many clues there were when it was last opened; the command `noted` sets it.
- **Puzzles** (`systems/puzzles.ts`; the rules and all solutions are in `docs/PUZZLES.md`, so that file is the only one that gives them away).
  - **Steps are data** (`STEPS` in `data/puzzles.ts`): what each needs, which part it gives or takes, and where it is done. `canDoIn` and `doIn` work on any such table, so `tests/sim/puzzles.test.ts` goes through every order of them with a death after each, also on a made-up one with parts. `STATIONS` are the things that the button is for, `GATES` what a cave keeps and which step opens it, `PARTS` what goes on the ring.
  - **People in a puzzle** (`systems/supper.ts`) are in the list of the Kept and have modes there like all others. Where somebody belongs follows from the state of the puzzle alone and is set whenever the player comes in, so no saved game can have them in the wrong place. A tile can be shut by the state (`isBarred`), and the map underneath stays as it is. What goes on for a while has its first and last tick in the state. Who they are and what they do is in `docs/PUZZLES.md`.
  - **Ground that changes** (`systems/water.ts`, `systems/sump.ts`): the map of a cave is never written to. The height of the water there follows from `state.sump.water` (where it stood when something last changed, and when) and the clock, so a reload, a night or a day in the cell need nothing. Whoever asks what is under somebody asks `groundNow`, or `groundsNow` for many tiles at once; `groundAt` is for what the map has. What cannot be walked on for now is `isBarred`, as with the tile of a person, and `sim.paths.changed` is called when that ends. `TerrainView.flow` moves the one water mesh by its height and makes it anew only where ground comes out of it or goes under. `render/sump.ts` has all that moves in that cave.
  - **State:** `state.puzzles[cave]` (when each step was done, what was touched, what was seen), `state.parts`, `state.thin`. What the seed decides is worked out each time and never saved. Whoever has died keeps what was on their ring in `fallen[].ring`. Each finished step is one event, `solved`; whoever wants to know how long people took reads the ticks in `steps`.
  - **A step that is done** emits `solved` with the cave and the name of the step, once. Whoever wants to know how far people get listens to that and needs nothing else.
  - **Stations** are in the plan of a cave (`stations`, a letter each) or beside its mouth (`outside` in `STATIONS`), and end up in `area.stations`. `openStations` offers them to `context.ts`, none while somebody is after the player. What is locked up (`safe` in `GATES`) is an ordinary drop that `inSafe` keeps from every hand and every eye: the button, the glint, the bot. It is only drawn once the safe is open, and the button at the station takes it then (`inOpenSafe`).
  - **Pictures:** `render/stations.ts` draws what stands there by its state and what changes as it changes; what is outside is part of the mesh of the landmark, because the heaviest scene has no draw call to spare. That holds also for what stands some way off from it (`OUTWORKS` in `data/puzzles.ts`, `Area.outworks`), so the landmark is drawn as soon as either of them is near enough. `Engine.drawBack` takes the camera back for a moment that is larger than the picture.
  - **Pages:** `ui/station.ts` has one frame for all of them, in which the screen is away from the thumb and "Back" is always lowest; what is said of a station, as a line in the world, is chosen in `ui/stationSays.ts`; the texts are in `data/terminals.ts` and pass the same checks as the notes (`tests/unit/terminals.test.ts`). A page sends one command and never writes to the state.
  - **Another puzzle** is its steps, stations, lines and pages in the two data files, a case in `stationJob`, `useStation` and the line of the journal, its models, and what the bot does there. Ring, map, journal, death, capture and `required.ts` follow from the data.
- **The signal** (`systems/signal.ts`, numbers in `data/signal.ts`): `leadOf` goes backwards from the last cave (`LAST_CAVE`) over what shuts each and which gear opens that, down to something the player can get to now; `heardFrom` says where that is on the map they are on, `goalOf` puts the same lead into a sentence for the journal. `closeTo` and `withoutRadio` say where the signal is quiet for as long as nobody moves, and both go by them: a sentence in `GOALS` that sends the player after the signal needs one for there (`…Near`).
  All of it follows from `ITEMS`, `CAVES` and `PLACES`, so another cave needs nothing here. `stepSignal` emits `signal` when `state.story.next` is due and nothing else matters more. `signalIn` brings it sooner; whatever changes where the player is calls it.
- **Walls** are ground of the kind `G.wall`, three steps (1.5 m) higher than the floor. Nobody climbs that, and it blocks sight, blows and arrows. It is low enough that the cut-away
  that opens hills in front of the player opens rooms as well: nothing is special about a wall in front. `tests/helpers/cave-views.ts` (run from `cave-views.spec.ts`, `choir-views.spec.ts` and `rootcellar-views.spec.ts`, so that the machines of CI share the work) looks at the player from all four sides at places all over every cave, with and without the cut-away.
  A ledge, a pit or a pool is ground of another height.
- **Doors** are nodes with the harvest `force`: strokes of the context button, no tool, no drops. That they are broken is a node change in `state.nodes`, like a felled tree. A door that
  opens in another way is another node.
- **Dark and light.** `darkness` is always 1 there, so everything that goes by it (sight, marks, what is drawn) works as at night. `cave.lamps` are lights that belong to the place. They are
  not in `sim.lamps`: nobody can put them out, the Kept do not mind them, and nothing can be cooked on them. Bare eyes see `CAVE_SIGHT`. `render/environment.ts` has the air, `render/fittings.ts` the
  lamps, the clues and the way out. How dark and in which colour is in `look`; what is left of an open room without light is `CAVE_DIM`. The lantern (`ownLight`) needs no hand: having it is enough.
- **Warmth** settles at `WARMTH.cave`, whatever the hour. **Nothing can be built** (`underground`). Animals, visits and the fog of the map page belong to the island and do not happen.
- **Ways** (`systems/ways.ts`). `putDown` moves the player to a place on any map and leaves everything behind that was after them. `goThrough` uses it for the mouth of a cave, in both
  directions: inside it is `area.spawn`, outside the `mouth` in `area.places`. It emits `entered`, on which the view starts afresh and the game is saved. Stairs between two caves would be
  one more caller of `putDown`. After it the button does nothing until the thumb has come up (`pressed` is `moved`).
- **Guards** are Kept with a `post` (`manCave`): at the first visit, and whenever somebody is brought in, everybody whose post is empty is put there. They wander only close to it and go back there, so the way past them stays where it was. `postGuards` puts them back there, out of any group, and takes away whoever has no post (those that a Caller brought in) whenever the player comes in or is carried off.
- **Time** goes on outside while the player is in a cave, by the same rules as anywhere: structures count in ticks. Nobody comes to a camp that the player is not on the map with.
- **Attention from in there** (GAME_DESIGN section 5). `stepAttention` takes no events and no noise from a cave, but time and the turn of the stage go on. `missRaid` ends a raid that is due while the
  player is a captive (`player.held`). `goThrough` calls `loseSight` on the way in, for a raid that has already come, and `sendOff` for everybody around. Those who were still standing are kept in `raid.left`, and `comeOut` brings just them back after
  `RAID.regroup`. `comeOut` also sets `state.quiet`, until which `islandVisits.ts` brings nobody, but only for a captive or if the last one is `QUIET_AGAIN` old. A raid is put off with `putOff`, so its glow and hum never fall back. Whatever acts on the camp works on the area of the camp (`sim.home.area`) and never on `sim.area`: `unseen.ts`, `theft.ts`, `leaveTrace` and `keptErrands.ts` take it as an argument.
  An event that has a place, such as `pieceHit`, is only for the player who is on that map.
- **What is heard and seen there.** `Scape.under` follows `area.cave`; `Omens` begins anew on coming out; `Game.leaveMap` takes the glows, the trace of the radio and the marks of the other map off the screen. A new sign of the island that stays on the screen
  belongs in `leaveMap` too. `tests/e2e/capture-heard.spec.ts` listens and looks all the way from the fall to the coast.
- **Barriers** are nodes with a `barrier` (`data/nodes.ts`): `G`, `R` and `S` in a plan, and `MOUTH_NODES` for the mouth of a cave whose place has `cave: 'growth'` or `'rubble'` (`shutMouths` in `world/island.ts`). `keyTo(pack, barrier)` (`sim/pack.ts`) is the only place that says
  what opens one, by `tool.clears` in `data/items.ts`. Each stroke is one `hp`. At none, the node change is `{ cleared: name }` for good. The name is the id of the cave for a mouth, and the digits of the two rooms for one inside (`4-5`), so a saved game finds it again when a map has changed (`fitToMap`).
  Spores are never cleared: `passes` (`sim/move.ts`) lets a body with the mask through, and the search for a way asks the same function. `shutBy` (`systems/ways.ts`) says what bars a mouth, and lets in whoever has a pack in there (`leftInside`). `barredBy` asks for both. `sim.masked` is worked out in each tick and not saved. A thing that is thrown down
  (`shed()` in `systems/drops.ts`) only lands where nothing is in between, or a key could end up behind what it opens. `Drop.shed` marks what was put down on purpose; it goes only when the thing is taken up. `context.ts` ranks it after all work, and `isLasting` there says what makes way for somebody who stands on it. A new thing that the button offers for ever belongs in there.
- **Spores without the mask** (`systems/spores.ts`, GAME_DESIGN section 10). Nobody gets past them, because they are solid. This is only what happens to whoever tries: `meetSpores` sees somebody who leans or dodges into them, a press on a target that is `intoSpores` is the same, and `choke` hurts, starts `sim.cough` and may end in `defeat`. `stepCough` drives them back with `moveBody`.
  `sim.tried` is the direction of the last try for as long as the stick still points there, and keeps a held stick from being another one, also after a blow or another action. `sim.choked` is the tick of the last loss. None of it is saved: whoever opens the game again stands on their side of the spores and has lost what it cost. `isStopped` (`context.ts`) says whether a press would do nothing: the button and the mark on the ground are dimmed by it.
  What is said and shown of growth and rubble is in `BARRIERS`. The icons `growth` and `rubble` stand on the button in place of those of the tools.
- **A room under water** is `sunk` in the look of a cave: which room, how much lower, how much water. Only the renderer knows of it. The map keeps its dry floor, so saved games, ways, noise and speed are what they were. Everything that the renderer puts on the ground has to ask `groundY` or `floorOf` in `render/sunk.ts` and never `area.height`, or it floats over the floor; what is small and lies there asks `lieY`, which keeps it at the surface.
- **Hazards** are ground: `CAVE_HAZARDS` has the letters, `HAZARD_GROUND` the kinds of ground, `data/hazards.ts` the numbers, `systems/hazards.ts` the rules, `render/caverns.ts` the looks. A cave has one kind at most. `tell` emits `hazard` before anybody gets there, and `ui/hud.ts` has the words. The breath of the
  root goes by the clock of the world (`breathAt`), so it needs no state, and the picture, the sound and the rule read the same number.
- **Things that only stand there** (`CAVE_DECOR`: trunk, pump, heart of the root, shelves) are solid tiles with a model in `render/models/underground.ts` or `store.ts`. Those with `wall` in `DECOR` turn their back to the rock beside them.
- **The last room of the Choir** (room 5) has three places in its plan: `V` for Vale, `K` for the Warden, `Z` for the way out to the sea cave. They are in `area.cave.later` under `vale`, `warden` and `wayOut`. See "The last room" below.
- **Guards who see** (mode `guard`) stand at their post, turn, and believe what they see after `GUARD.believes`. `heard` sends them to a place and back.
- **Not there:** more than one way out of a cave. The one behind the last room is only in the endings.

### The last room: Vale and the Warden

What is in it and why is in GAME_DESIGN section 11. The numbers are in `data/warden.ts`, her words in `data/vale.ts`, the rules in `systems/warden.ts`.

- **What the game remembers** is `state.finale`: `stage` (0 nobody has woken him, 1 to 3 the phase reached, 4 he sits), `met` (whose entrance has been), `talks` (what she has said, the last one at the end) and `relays` (until which tick each of the four runs; empty is all of them, for good).
  It belongs to the world and not to a survivor. Only `stage` counts for how far the fight is. There is no way back from a stage.
- **He is one of `state.kept`**, of the type `warden`, without a `post`. Whatever takes him from there (a defeat, coming in anew, a map that has changed) does no harm: `stepFinale` runs before the Kept and puts him to the root again, with the health that belongs to `stage`. So nothing about a lost fight has to be cleaned up anywhere.
  He has modes of his own (`WardenMode`) and a table for them in `systems/warden.ts`; `recover`, `stagger` and `down` are those of the others.
  Nobody in the room for 3 s sends him `back`, and from there only `wake` leads into the fight. So every phase begins in `rise`, which is what lets the relays fail.
- **`depthIn` is the one answer to what a blow of his hits.** The rule, the mark on the ground (`render/blows.ts`), the lit dodge button (`incoming`) and the way of a dodge without a direction (`dodgeWay`) ask it. A new blow is an entry in `BLOWS`, a case there, a way to stand in `render/warden.ts` and a sound in `BLOW_SOUNDS`.
- **He is always seen** where nothing is in between (`glows` in `systems/light.ts`), because he shines himself.
- **Nobody else comes in** as long as the player is in the room (`keepOut` in `systems/kept.ts`).
- **Events:** `wardenWindup`, `wardenStrike`, `wardenCrash`, `wardenStep`, `wardenTurn` (another phase, `to`), `wardenBack`, `relay`, `met` and `talk`. `keptHit` has `bark` if the blow only met bark.
- **The picture** is `render/chamber.ts` (her, the relays that go out, the roots that hold him, the root itself), `render/warden.ts` (his figure) and `render/blows.ts` (the mark: one draw call). Its models are in `render/models/chamber.ts` and wait in the queue.
- **The entrances** are `data/valeScene.ts` and `data/wardenScene.ts`. `Game.meet` plays them on the event `met`, which the sim emits whether anybody shows a scene or not. `Game.interlude` is for any scene that comes in the middle of play and goes back to it; that before the first raid uses it too. A shot `without` somebody of the room leaves out the real one, because the scene has them itself.
- **Her pages** are `ui/talk.ts`. `Game.talk` opens them on the event `talk`, and they go on, close and go back like a note.
- **The bot** (`layers/ending.ts`) hears her out, fights when it is fit, and goes home once he sits (`Mind.won`), or decides first if it was told what.

**The choice** (#34) hangs on `state.finale.end`, which is null until somebody has decided and never again after that. `systems/ending.ts` has everything up to the shore, `systems/after.ts` what is different from then on, `data/after.ts` the numbers.

1. `rootAt` gives the heart its target (`decide` in `systems/context.ts`) once `finale.stage` is 4. The action only emits `root`. `Game.choose` opens the first page (`ui/choice.ts`), and the page sends `choose` or `seek` as a command; `canChoose` is asked again by the sim. While the page is open the world stands still.
2. `end.at` says how far they are: `leaving` (the scene is due), `away` (it has been shown) and `back`. As long as it is not `back`, `isAway` is true and `Sim.step` runs nothing but `stepAway`, which takes `left` and `return`. No tick is counted. `Game.sail` goes on wherever the game was closed: every way into play asks `isAway` first.
3. `endingScene(end, facts)` in `data/endings.ts` makes the scene. `SILENCED` and `TRANSMITTED` are one of each, for the queue and the tests; the models are the same at every hour. They are rehearsed when the player is in that cave and nothing has been decided.
4. **Whoever adds something that the Kept do, that adds to their attention, or that shines in the last cave** asks `isSilent` and `isHaven` there, and adds a line to `tests/sim/ending.test.ts`. That test also has the same thing done in a world in which nobody has decided, or it could not fail. `inLastRoom` says which part of the cave goes dark. `interest` is the factor for attention, `muster` the size of a raid.
5. Where the modulator is, is `holdsOf` (`whereabouts` and those of the Kept who carry it) and in words `tellWhere`. `finale.seeks` makes `leadOf` lead there and the journal say so.
6. **The bot** decides by input alone: `play({ end: 'silence' })`, or `npm run bot -- --end silence`. It hears Vale out, presses the button at the root, answers the page (`Chamber.asked`), and sends `left` and `return` (`View.away`). Without the modulator it asks once, and leaves it to the other layers to fetch things (`finale.seeks` leads the signal there). With no `end` it leaves the root alone. `Result.end` says what came of it.

### Being taken, and lost packs

`systems/capture.ts` has the first defeat. `defeat` (`systems/needs.ts`) only makes the player fall. `Player.captured` says what that means: `isFinal` is true for somebody who has been taken
before. For the others `stepFallen` counts the seconds of the fall in the state, so closing the game then changes nothing, and `takeAway` does the rest in one tick, with half a day in steps of a
second for the camp, as `systems/sleep.ts` does it. Then comes the event `captured`, and `main.ts` opens the page (`ui/captured.ts`). `Player.waking` is the cause until the first tick after it, so `Game.start` opens the page again if the game was closed on it.

The order in `takeAway` matters. First the turn of the stage that may be due in this very tick; then `loseSight(sim, true)`, which ends a raid; then everybody is sent off; then the player is put into the cell, and only then do the seconds pass
(`stepStructures` and `passTime` for each). So the camp is treated as one that nobody is at, dusk and dawn turn once each, and `nightVisit` leaves the signs of the night at the turn, by the same `came` as for any unseen night.
What runs per tick on the island and has to go on without the player belongs in that loop, and in the one of `sleep.ts`.
After that half day `bringBack(sim, withinReach(sim))` sends key gear that the captive could never get to again back to its source ("Required things", below).

`state.packs` holds what a survivor lost: one `LostPack` is everything that they carried, with what was in the hand. `takeBack` gives it back with one press (`recover`), as much as fits. It can lie
on any map, so the remains of the dead are the same thing. The door is whole again each time that somebody is brought in.

Everybody is brought to the same cell, so a heap there may hold the things of several people (`throwDown` puts the new ones on top). Whose is whose is kept by the people: `player.lost` is a `Bag`, the id of the heap and what of it is theirs,
and `takeBack` strikes out what they fetch. It is null once they have everything back.

If the bag has no room for anything in a heap, its target has an `obstacle`, but it is none that the button only explains: `opensPack` (`systems/context.ts`) is true, and a press sends `openPack`, which opens the page of a box (`ui/box.ts`) on the heap. The page sends the same commands
`stash` and `fetch`, because heaps and pieces are numbered together, and `swap` (`systems/capture.ts`) does what `transfer` does at a box. How much a heap takes is `heapRoom`. `LostPack.opened` says that somebody has been at it since the last pack was put there, and `lootPacks` (`systems/ruins.ts`) goes by it at a death. The picture (`render/remains.ts`, in the one mesh of all heaps), the button and
the words go by it. What goes over first is decided by `byWorth` in `sim/pack.ts`, and how one speaks of a pack by `ui/packs.ts`.
Nobody may be told that a bag is theirs which they have never seen: `notTheirs` (`systems/ways.ts`) gives the events `packBack` and `entered` the name of whoever left it (`of`), and the button goes by `player.lost`.

### One survivor after another

`isFinal` (`systems/capture.ts`) is true for somebody who was taken before and has fallen again. From then on no tick changes anything but the clock, until the command `next`, which `main.ts` sends from the button on the page and the
bot by itself. `nextSurvivor` (`systems/survivors.ts`) then does all of it in one tick: ends the hunt, lays down the bag, writes the record, makes the new `Player`, sees to what must stay within reach, and clears the shore. There is
no state in between that could be saved, so whoever closes the game at any moment finds either the page or the next survivor. `endingOf` says what the page tells; it only looks.

- **World or person.** All that belongs to the person is in `state.player`, and `freshPlayer` (`sim/person.ts`) writes out the whole of it, so a new field there begins anew by itself. Everything else in the state stays, except for the few
  fields that `nextSurvivor` names. A decoy that rattles belongs to the world, too: no time passes at a landing, so it just goes on. `tests/sim/survivors.test.ts` has the list of every field with "world" or "person" (`WHOSE`, `KNOWN`, `PERSON`) and fails for one that is not on it.
- **Where they land:** `Area.landings`, which `sim/world/island.ts` makes from the landing points on the drawing, each with its region. Give one to every region of a new map that has a shore. `nextLanding` picks by the seed and the number of the survivor.
- **What stays within reach** (`systems/remains.ts`): `reachFrom` (`systems/required.ts`) floods the map from the landing, or from the mouth of a cave, over what can be walked with bare hands. It asks `sim.base.shuts` and not `blocks`, because a piece that somebody still stands in is no way to anything, and `nextSurvivor` calls `sim.regrow` first: nothing may close after it has looked. `restingPlace` finds the nearest tile of that for a heap.
  `rescue` does it for all heaps. A required thing out of reach, loose or in the box of a ruin, goes back to its source instead (`bringBack`).
  Those that are still where the cave had them from the beginning stay, because the way to them is meant to be opened.
- **`state.fallen`** has one record for each of the last `REMEMBERED` who died (12): name, look, when and where they landed, when, where and of what they died, the camp, `deeds`, and
  `bags`: each heap with things of theirs (an id in `state.packs`) and which things. That is what they had with them, which lies with the remains, and what they never fetched from the cell. So somebody can have two, or none, and `area`, `x` and `y` are the place of the
  remains and not always that of a bag. `rescue` moves that place together with the heap. When one is forgotten, what is theirs in those heaps goes too, and their ruin if it still stands (`fade`), but for required things; things of others in the same heap stay. The ruins, the remains and the journal are made from this.
- **`player.deeds`** (`systems/deeds.ts`) counts what this one did, from the events of each tick and after all other systems. What a page can do while the game stands still is not among those events (`applyNow`), so it is counted where it is done, as `reclaim` does. `since` is later than the landing only in games from before version 12: say nothing about the time until then.
- **Ruins** (`systems/ruins.ts`, numbers in `data/ruins.ts`). `leaveRuin` runs in the tick of the landing and gives each piece that is left `ruin`, the number of its owner. A piece without it is of whoever is alive. `isRuin` is what every system asks that means "a piece that works": `sim.home`, `lamps`, `stations`, sleep,
  traps, raids and repairs in a raid. A new system that looks through `state.structures` has to ask it too. `reclaim` (`systems/build.ts`) takes the mark off. In the record are `left` (`ruin`, `grave` or null), `home` with its kinds, `dwellers` and `journal`. `stepRuins` posts the Kept who live there
  (`kept.ruin`) and says when somebody comes to one. The dice are of the ruin alone, so nothing that is added to a landing changes them.
- **Required things** (`systems/required.ts`): `whereabouts(sim, item)` lists every place where one is: bag, box, heap, loose, or `source` for one that nobody has come upon yet. In a sound game there is exactly one. `sourceOf` and `backToSource` know where it came from.
  `bringBack` sends back whatever a test of places turns down. There are two such tests, because two people can get to different things: `rescue` asks for bare hands and leaves every wall and tree as it is, for somebody who has just come ashore. `withinReach` is for somebody alive who can get out of their
  cave: it takes one thing after another and opens the next way with it, and only barriers are in the way. It asks `shutBy` for the mouths and `inArmsWay` for what a hand gets over spores.
- **Journals** (`sim/journal.ts`, words in `data/journal.ts`): `journalOf(record)` makes the sentences from the record alone, every time. `journalLines(record)` gives plain lines for any other list of them. For a new fact: a number or a name in `deeds`, counted in `stepDeeds` (or where it is done, if a page can do it), a line in `JOURNAL` and its place in `TELLS`, how to
  fill it in `facts`, and in `tests/helpers/ledger.ts` how it can be checked: that file writes down what the bot really does and reads each sentence back out of its words. `restsOf` says where the remains and bags are, for the page and the map, and whether a bag of somebody else lies there (`other`).
- **What ruins look like** (`render/models/ruins.ts`): `overgrow` takes the finished piece and makes it lower, grey, mossy and hung with vines, in three ways; `leanOf` says how crooked it stands. It works for any new kind of piece by itself; `STANDS` has how much of it is left. `render/remains.ts` lists everything else of the dead as parts
  of the one mesh `StructuresView.worn`.
- **Looks** are names in `data/survivors.ts`; `outfitFor` (`render/models/people.ts`) turns them into a figure and `engine.become` puts it on the screen. How tall somebody is lies on the bones and not in the geometry; only broad people have a trunk of other blocks. Gear is cut to it, see "What is worn".
  For a new part, `tests/unit/survivors.test.ts` draws all combinations without a browser and measures the orange and how unlike two in a row are. `MANY_LOOKS` (`tests/helpers/looks.ts`) are those that the pictures of the island and the caves are tried with.
- **The bot** goes on by itself. It keeps what it knows of the island, as whoever plays would, and forgets only what the last one was about to do (`Mind.forget`).

Tile coordinates: `x` right/east, `y` down/south, floats for entities, tile `i` spans `i … i+1`. Height is an integer in half metres.
In Three.js: `x → x`, `y → z`, `height/2 → y`.

## The bot

`src/bot` plays the game as a person would: `bot.think(sim)` is asked once for every tick and gives back an `Input`. Nothing else it does reaches the game, and tests
check that it changes nothing by thinking. `npm run bot` plays many seeds at once, and `npm run bot -- --seed 7` tells what one of them does and why.

- **What it may know.** Only `view.ts` (this moment) and `memory.ts` (what it has seen) ask the sim what is there, and they go by the functions of the screen: `sees`,
  `inSight`, `pickTarget`, and what fits in the picture of a phone. Everything else asks `Mind`. A Kept that nobody can see does not change what the bot does. The
  memory keeps each piece of the camp as it was last seen, so the bot learns only on its return what happened to it. One thing is left that a person would not know:
  a search for a way goes by what stands there now, also out of sight. The small sounds of hidden ones are made in `src/audio/signs.ts`, which the bot may not import,
  so whoever makes a bot hands them over as `ears`, together with those of the animals.
- **Animals** go by the same rule: `view.animals` has those in plain view, and a boar is heard when it grunts or scrapes the ground. `memory.boars` keeps for a minute where one was. `Legs`
  goes around those places and finds no way to anything beside one, so every layer looks for something else. The fight layer backs off from one that comes near, waits for the lit Dodge button when
  one charges, and hits it while it pants. Other animals change nothing, but one that has the button in front of a plant is hit.
- **How hard it is** decides what it perceives, as for a person. What has no mark it only hears: one of eight directions and one of four distances (`BOT.ears`), and the signal as one of sixteen directions, because one can turn the picture and hears it again. On Hard it does not see the lit button or the marks of the Warden, goes by the bodies, takes a quarter longer to notice a blow
  (`BOT.unwarned`) and keeps a little more room from what the Warden hits. **These numbers are guesses:** nobody has measured how well people do that on a phone. `--level easy|normal|hard` chooses, Normal without it.
- **Layers** (`layers/`) are asked in turn, and the first that has something to do gets the thumbs: ending, escape, fight, needs, bag, sleep, loot, puzzles, hunt, goals, explore. Each works on its own,
  and has a test that lets it play alone.
- **Puzzles** (`layers/puzzles.ts`) has one `Solver` for each cave (`tidewell.ts`, `rootcellar.ts`, `sump.ts`), which knows how the steps hang together, as it knows recipes, and nothing about this game: the answer comes from what the journal shows of what was in its own picture. Under the ground `escape.ts` asks it what to do next, and it goes out and in again for it.
- **Escape** (`layers/escape.ts`) has the thumbs for as long as the bot is under the ground: it breaks the door, looks for the pack, creeps around guards that it has seen or heard, and leaves. If it
  went in by itself, it looks around for what lies there and for clues, and leaves with the machete and the lantern, when it is hurt, after `BOT.visit` seconds or at dusk. The memory keeps each map by itself.
  The goal `tidewell` takes it there: from the third day on in the styles with `cavesFrom`, in the morning, healthy and fed. It knows only that the mouth is somewhere on the Wreck Coast and looks for it.
- **Goals** (`layers/goals.ts`) are a list, the most important first: tools, camp, supplies, walls. A new one is an entry with a `step` that says what to do now, or null if
  it is reached or has to wait. `obtain` gets any item with all that goes into it, `workAt` and `workOn` walk up to something and hold the button, `goNear` walks.
  `standBeside` and `standClear` (`places.ts`) say from where, because the button may be for something else that is in reach there too.
  When no goal is left and everything is seen, the bot walks about.
- **From cave to cave, and after a death** (`layers/quest.ts`). It goes into a cave once it has what opens it (`CAVE_AIMS`), and to the last room as often as it takes. At the root it learns that it needs the modulator, and
  fetches it from the box at home. The hands on the phone stay the same when somebody else comes ashore, so `Mind` keeps the map, where the last one fell (`bags`), and what somebody has had already (`had`). The next one builds a camp, goes for that bag,
  also into a cave, then looks into the boxes of the old camp, and if it is in neither reads the journal and follows the signal.
- **Styles and numbers** are in `data/bot.ts`: careful, careless, wakeful, who is careful but never sleeps, and reckless, who sees no blow coming and treats no wound until somebody has died of it, and plays carefully from then on.
  Two are there for the balance (#40): the settler puts up a ring of stone before any cave (`settles`), hunts (`hunts`, `layers/hunt.ts`) and sits by the fire in the evening (`sitsUp`), and the newcomer does the same with wood and is slower and less careful in everything.
- **Whole games.** `npm run bot -- --story --seeds 20` plays until the story has ended and two days on, one ending by odd and the other by even seeds. A game counts as broken if it is not there in 40 days (`--days`), if the clock stands still, or if a
  process takes longer than `--patience`. At the end `play` puts all inputs into a new game once more, without the bot and without loading anything, and both have to take the same way: the states are compared every 30 s and at the end, so whatever the bot had done by another way would show, also if it was undone again.
  `diary.ts` keeps what the table and `--json` say of each game: days and minutes to each cave and to the end, deaths, raids, health lost by cause, meals, hits by weapon, who was met, what the minutes went into (`spent`), and how interested the Kept were at each dusk (`evenings`). The job `story` of CI plays 26 of them on every merge, and `tests/sim/story.test.ts` two, which also have to meet all
  that the game is said to have. Whoever adds a kind of Kept, an animal, a weather or a cave has to see to it that it turns up there.
- **Scales.** `npx tsx scripts/scales.ts` puts every weapon into the same fights, every base under the same raid, and works out what a minute spent on each food brings. `tests/helpers/scales.ts` has the parts, `tests/sim/scales.test.ts` holds what `docs/BALANCE.md` says each is for.
- **`keygear.ts` says whether the game can still be finished** (`gearWrong`). It is the only check of that, for the tests, for `npm run ordeal` and for every game of the bot: every 10 s, and at every defeat,
  capture and landing. It uses nothing of `systems/required.ts` or `systems/remains.ts`, or it would share their mistakes.
  - It goes through the whole state for anything that is `{ item, n }`. A thing in a place that it does not know is an error: whoever adds one says in `HOLDS` how a player gets at it.
  - Then it walks the maps with what can be had, one key opening the way to the next, up to the end of the Choir (`reach.ts`). Spores stop a body and not a hand, so what lies right behind them can be had (`overSpores`).
    Walls and trees are in nobody's way there, because whoever is alive can take them down.
  - `landed` asks for more: everything that is not at its source is within reach of bare hands. `play.ts` asks that at every landing.
- **`npm run ordeal`** looks for ways to break it, and prints the seed of whatever fails. The `danger` job of CI has a long run, `tests/sim/required.test.ts` a short one.
  - `tests/helpers/ordeal.ts`: games in which everything happens in any order. It also takes each thing with the button, so it does not only rely on what the check calls within reach.
    Only the ways are skipped, and only those that somebody could walk: it stays behind spores without the mask, and looks at what the button says before it presses.
  - `tests/helpers/heir.ts`: a death anywhere, with the gear in the bag or in a box at home, which then stands or has fallen. A bot that knows nothing of the island has to get into the next cave.
    It has the page about the death, the map, the goal in the journal and the signal. Of that it gets only the direction, and it does not search the island on its own. Nobody is about in these games: they show that the way can be found, not that it can be survived.
- **`check.ts` holds what must always be true**: proper numbers, a bag that is not too full, no person or animal inside a wall or a tree, and a game that goes on the same after it was saved and
  opened. `play.ts` also ends a game when an error is thrown, or when the bot walks or works for a minute and gets nowhere. `Rut` finds the one that is
  busy for five minutes and only repeats itself: nothing new in its bag, camp and map, whether it walks to and fro or stands there. An act that is meant to be a wait says so with `rest`. The table calls
  that `STUCK` and not `BROKEN`, because the bot may be at fault as well as the game; the log of `--seed` shows which. An issue that adds state adds its rule here.

### The playthrough in the browser

`tests/e2e/playthrough-*.spec.ts` play the game from the title to both endings, by touch alone. Each file has a machine of its own in CI, on every pull request and every merge.

- **Who plays** is the bot, with a wish of its own on top (`tests/helpers/playthrough/person.ts`): to be loud, to be taken, to hunt, to go somewhere. It runs in the page (`agent.ts`) and only says what
  the thumbs should do. `hands.ts` does that with real touches of several fingers on the stick, the buttons and the pages, so that the page has to make the `Input` out of them, and counts the ticks in which
  it did not. **Nothing in there may send a command, call the game or write to its state.** A new `Command` needs its taps in `Hands.command`, a new page its button in `Hands.leave`.
- **What is stepped:** the test gives the page its frames, of one tick or two each, and nothing is drawn but for pictures.
- **Two chapters begin with a saved game** (`tests/fixtures/playthrough`): the evening of a raid, and the mouth of the Choir. `npx tsx tests/helpers/playthrough/record.ts` plays the days before without a browser
  and writes them anew. That is only needed if `tests/sim/playthrough-saves.test.ts` fails. They get older with the game like those on phones, and are migrated.
- **Pictures** of every chapter, on phones of three sizes and with both hands: `PICTURES=<folder> npx playwright test playthrough --workers=1`. Look at them after a change to anything that is seen.

## Rendering

- Terrain is meshed per 16×16 chunk with ambient occlusion baked into vertex colours; chunks near the player only. Equal tops are merged.
- Water with no shore beside it is merged into large pieces too, because most of the island's map is sea.
- Landmarks are one voxel model each (`models/landmarks.ts`), built on their plan so that picture, walls and sight agree. `ModelQueue` makes them ahead of time.
- Each region tints the light a little (`render/air.ts`), blended while walking from one into the next.
- Darkness hides everything beyond the player's light. The beacon must be seen from afar, so its lamps are drawn without the shared shader, and
  `ui/beacon.ts` puts its glow on the edge of the screen on the side where the mast stands.
- Props (trees, rocks, plants, structures) are `InstancedMesh` per model. `PropsView.cull` keeps only what the camera sees, plus things
  just outside that throw a shadow into view. It runs again when the view has moved by 0.7 m or turned.
- **The ground is drawn after everything else that is solid** (`GROUND_ORDER` in `terrain.ts`), so it is worked out only where it shows. three.js sorts solid things by `renderOrder`, then by
  material, and only then by distance. So leave `renderOrder` alone on anything solid, and let it write its depth, or the ground is painted over it. Lift what lies flat on the ground a little, as `traces.ts` does.
  See-through things come after all solid ones and have an order among themselves: water 1, halo 2, the mark around a target 3 to 5, the outline of a piece 6 to 9. `tests/e2e/draw-order.spec.ts` checks all this.
- One index buffer holds up to three parts of a model (`rangesOf`): what the camera can see, faces it never can (the camera's angle is
  fixed; shown only when a tree falls), and a coarse stand-in for the shadow map.
- Characters are voxel parts merged into one rigid skinned mesh each: one draw call per character.
- All world materials share one shader patch (`render/lighting.ts`): light radius, fog, darkness, cut-away around the player.
  `Cut` says how a material takes part: `scene` opens fully, for the player and for a Kept that is winding up; `ground` opens for the
  player only; `figure` only thins out; `none` is left alone.
- `render/weather.ts` dims that light under clouds and haze, and has the rain: one draw call of thin streaks that the vertex shader moves by `uTime`, so they fall equally fast at any frame rate. They keep their places in the world, and at night they
  show only where light falls. Drops on ground and water are part of those shaders (`SPLASHES`). `uClear` is the fog of the rules: beyond it everything has its colour, and what stands in front of the player there is left out, or it would be a pale shape before what is near.
- **Wet and cold** (`PlayerView.chill`): how much they shiver follows from the warmth (`shivering`), and how wet they look from `chilled`, which is also what the thermometer and the words go by. The wetness is only for the eye and is not saved: whoever is loaded in the rain is wet at once.
  It is a darker colour on the figure's own material, so it costs no other program. `Engine.drip` has the drops and the steam.
- `render/environment.ts` blends sun, sky and fog colours through the day. How far one sees at night is not there: it comes from the sim.
  `SteadySun` moves the drawn sun on only while the player walks.
- `Swing` (`render/direction.ts`) turns the camera. Its angle is never wrapped, so quick taps add up instead of taking the short way back.
- Quality levels scale resolution, shadows, view distance and particles from measured frame time.
- **At most 60 pictures a second** (`render/pace.ts`): `Game.frame` asks `Pace.draws` first, and a call of the screen that gets no picture returns there. So everything else in the
  loop sees only the time between two pictures, and nothing may be put in front of that line. `Pace` measures the rate of the screen from the times that the browser gives, and `Pace.step` tells
  `AutoQuality` how far apart the cap puts the pictures. `platform/smooth.ts` keeps the player's choice, and `ui/smooth.ts` is its switch, one button that can stand in any row.
- A new window size or quality level takes effect with the next picture (`Engine.fit`), because resizing a canvas wipes it.
- The paused game draws only while `Engine.stale` is set. Whatever changes how the paused picture looks must set it.
- The renderer and its canvas can be replaced while the game runs (`Engine.renew`, after a lost context), and are missing if
  the browser refuses a picture from the start. Never keep a reference to either.

## Scenes

Short scenes that are told by pictures (#134, #135, #136, #34): the opening, waking up on the shore, being taken alive, the end of a survivor, and both endings of the story. All that is in one is data, in `src/data/scenes.ts` or in a file of its own beside it (`captureScene.ts`): `Scene` is a list of `Shot`s. The player for them knows no scene by name.

- **`Stage`** (`render/scenes/stage.ts`) shows a shot. `set` is either a stage of its own out of `SETS`, a small made-up piece of land and water (`set.ts`) in a `Scene` of three.js of its own, or `world`, the map of the game around the player (`Engine.act`).
  Places are in metres. On the map of the game they count from the player and "south" is toward the nearest sea, so the same data fits every landing. A shot with a `way` has its south there instead.
- **A piece of the real map** that is somewhere else than the player, or that has to change, is a `Plot` (`plot.ts`, a third kind of `set`, named by a `PlotId`). It cuts the ground, the plants, the landmarks, everything built, what lies loose and what the dead have left out of the map around a point, with the models of the game,
  and leads from one state of the world to another while `growth` goes from 0 to 1. Nothing opens in it as it does in front of the player, so `Plot.plant` leaves out the trees that stand before what is to be seen, and `viewOf` finds a side from which no slope hides it. It is there for one scene: `Stage.lay` takes it in and `Stage.end` gives it back.
- **A scene can depend on the game.** That of the end (`ending.ts`) looks up the facts and has `data/endScene.ts` make its shots of them, so it is not in `SCENES`. `Engine.foreseeEnd` begins with its models when the survivor falls, and `Engine.endOfSurvivor` hands the scene over when they lie there.
  What will be there afterwards is worked out by the game itself on a copy (`Aftermath`): never by a second set of rules, and never on the state that is played. `tests/unit/ending.test.ts` holds both.
- **`Cast`** (`cast.ts`) puts people, things, lamps and waves where they are at a moment. **Everything follows from the time in the shot alone**, so a shot can begin anywhere, looks the same every time and can wait at any moment. Only what flies up (`bursts`) and what is heard depend on having come by.
- **`ScenePlayer`** (`ui/scene.ts`) has the clock, the dark, the words, the sounds and the buttons. `Game.tell(scenes)` plays some of them before play goes on, in the mode `scene`, in which no tick is run. `Game.carryOff` plays the one of the capture and `Game.passAway` that of the end, which lead to a page and not into play. **Nothing of a scene may write to `sim.state`**; `tests/e2e/scenes.spec.ts`, `taken.spec.ts` and `ending.spec.ts` compare the hash before and after.
- **How far this phone has got** is in `platform/scenes.ts`, by the seed and the number of the survivor. It is no part of the save.
- **No graphics program is built for a scene.** It uses the materials of the engine, and `Engine.lend` moves the sun, the sky, the rain and the bits that fly into the scene that is drawn, so the lights are the same. Whatever needs a new material needs an example in `Engine.looks` like everything else.
- **Models** come from `Stage.pieces`. `Engine.rehearse` puts them at the front of the queue behind the title for whoever is new here. With `'later'` they go behind everything else: that is for a scene that may come at any moment of play, or never. Once a scene is over or skipped, what is left of it goes there as well (`ModelQueue.later`), so the Kept come first.
  They are made for the look that the survivor has if the survivor is in one of the pictures (`Stage.keyOf`), so ask again when somebody else comes ashore. What is missing is made in the dark before the first picture (`Engine.rehearsal`), with "Skip" on the screen, so nobody waits for a scene that they do not want. While a shot is on
  the screen nothing is made at all. What a stage took of the graphics memory is given back at the end (`Stage.end`).

**The scene before the first raid** (#137) comes in the middle of play and goes back into it, like the entrances of Vale and the Warden ("The last room"). It depends on the game too: `gatheringScene(side, …)` in `data/raidScene.ts` makes it for the side that they come from. `GATHERING` is one of them, for making the models and for the tests.

- **When it comes** is decided by `RaidScene` (`ui/raidScene.ts`), which is asked before every tick and only looks at the game. The rule is in `DECISIONS.md`. It runs without a browser, so the bot can play evenings with it.
- **Whether it has been seen** is `raidScene.stands(sim)`: `open`, `seen` or `missed`. **Whatever else wants to stop the game for a raid, such as the card of #36, does so only when it is `missed`.** That it was shown is kept by `platform/told.ts` with the game's number, and not in the save. That a raid has been is also read from the deeds of the survivors, which are in the save.
- **Whether the hands are free** in the sense of the screen is `Controls.busy` (`ui/input.ts`): any button of the HUD or its key is down, also one that acts only when the thumb comes up. `Input` does not say that.
- **A scene that begins in play** starts from the picture of play: its first `dark` is 0, its camera starts at `[0, 0, 0]` with `near` 1, and the player goes from the pose `free` to `stands`. It must be made before (`Engine.has`), because there is no dark in front of it in which that could be done.

**The first time in each cave and at the beacon** (#138) is `data/placeScenes.ts`, played on the map of the game with `Game.interlude`. `PlaceScenes` (`ui/placeScenes.ts`) decides when, without a browser; the rule is in `DECISIONS.md`.

- **`Shot.there`** makes a picture about a place where the player is not: the light, the lamps and the dark that hides what is far off have their middle there, all rooms of the cave are open, and none of the Kept, no clue and, in a cave, no player is drawn. With `much` it goes there gently from the picture of play.
- **`Engine.foresee(scene, now)`** has the ground and the plants made that such a scene shows beyond what is around the player. On the way to the mast that is one piece in each picture (`Engine.laidOut` says when all is there); for a cave they are made in the same dark as the cave itself.

**To add one:**

1. Write its shots as a table like that in section 1 of `GAME_DESIGN.md`: what is seen, what moves, what is heard and who does it, the words, the seconds.
2. Add a `Scene` to `data/scenes.ts` and to `SCENES`. A value is either fixed or a list of moments, `[at, value]`, or `[at, value, 'soft']` to come to it gently.
   - *Camera:* `at`, `near` (1 is as in play) and `turn`.
   - *People:* `who` is `player`, one of the crew, a `Look` or `{ kept: 'watcher' }`, with an `id` for the clothes that the one with that number has. A `path` makes them walk, `face` turns them when they stand, `pose` is a list of names in `STANCES`, and `free` is as in play. `on` puts them on a thing. `carries` gives them something. With `faces` they look where `face` says also while they walk, backwards for example, and `asleep` keeps their eyes shut.
   - *Things:* any model of `SceneModel`, a landmark (`place:mast`) a plant or a door (`node:pine`, `node:cellDoor`) or a light that somebody has put up (`light:cageLamp`). What is not there from the beginning to the end has `from` and `to`; that is also how a tent turns into a fallen one.
   - *On the map of the game:* `alone` leaves out everybody but the survivor, `without` one of the two in the last room. With `way: 0` places count along the axes of the map. `there` is for a place that the player is not at.
   - *Light and weather:* `time`, `bright`, `rain`, `clouds`, `lamps`, and `dark` for fading. *Sound:* `beds`, and `heard`, where `by` names who is seen doing it. *Words:* `words`.
3. For a new stage add one to `SETS`, or cut it out of a real cave with `cave`: `from` is the tile of its map in the corner of the stage, `without` lowers the rock that would stand before the camera, and the light is that of the cave at every hour; for a new thing a model in `render/scenes/models.ts`; for a new way to stand a line in `STANCES`.
4. Play it with `Game.tell([IT])` where it belongs, and ask `Engine.rehearse(IT)` for its models some time before. A cave or a camp of the player is `world`: it is there already. The camera then looks from the player, so for something farther away use `there` and `Engine.foresee`, put the player there first or give the shot a place on its own stage.
5. `tests/unit/scenes.test.ts` goes through `SCENES` by itself: reading time, order, whether what is heard is in the picture. Add its lines to `tests/helpers/screens.ts`, and give it a test that it changes nothing.

Tests about play go past all scenes with `scenes=off` in the local storage (`NO_SCENES` in `tests/helpers/address.ts`), which only preview builds know.

## Getting ready

Three things take long on a phone: building the game, building graphics programs, and making models. None of them may hold up the title or come in the middle of a fight.

- **The title is in `index.html`.** The build writes `src/start.ts` with all its imports into the page (`vite.config.ts`), so it shows with the first paint. It makes the title and the page that asks
  to turn the phone with the same functions as the game (`ui/title.ts`), and `Game` takes over these very elements (`Pages.adopt`) and leaves them where they are. Keep what it imports small.
  A tap before the game is there is answered at once and remembered in `window.early`: the last one counts, and Play no longer does once the phone is turned or put away, or full screen is left. If the game cannot be loaded or fails while it starts, the title says so, and Play tries again.
- **The page is not always as it was built.** Cloudflare adds a script for its statistics to the start page of the live site, before `</body>`, and extensions add what they like. Ad blockers, some browsers and
  some home networks refuse such things. So only a file of the game's own (`own` in `start.ts`: what Vite puts into `/assets`) may say that the game is not there: its script with all that this imports, and its style sheet. And nothing
  may wait for `load`, which a script that never answers holds back for minutes. What the game itself fetches later, of which there is nothing yet, has to be awaited in `begin`, which tells a failure on the title, or be told by whoever asks for it.
  Whether the style sheet came is not told by its error, which may be over before `start.ts` runs, nor by `link.sheet`, which is there in any case, but by one of its values (`--ink`).
  Three things of others would still hold the game up for as long as they give no answer, because browsers keep to the order of the page: a style sheet; a plain script without `async` or `defer` before the game's or at the end of the body; and a module before the game's. Nothing
  adds one today: Cloudflare's script is a module at the end. `tests/e2e/foreign.spec.ts` adds such things to the page as Cloudflare does.
- **What the browser says only once must be heard before the first piece.** The page has loaded long before the game is there. So `hearBrowser` (`platform/offline.ts`) listens at the top of `main.ts` for the offer to install, `keepOffline`
  asks for a new version that has taken over meanwhile, `start.ts` stops the zooming and does what the settings say (`ui/dress.ts`), and a tap on Play makes the `AudioContext` that `Sound` takes over (`early.audio`). A listener that is new in `Game` or in
  `keepOffline` needs the question what happens to an event before that. Storing the game and looking for a new version wait until the game is there: they would compete with it.
- `begin` in `main.ts` builds the game in pieces: the renderer, the player's body, the engine with both (`Parts`), the programs that it hands to the browser, the map in a dozen parts and more (`areaInSteps`), what every game asks about its map
  (`prepareGround`, `prepareAnimals`), the noise of all sounds, a new game, the `Game`, and the models of its first picture. Between two
  pieces taps come through, and after one the next piece waits until the page has been painted (`shown`). A pause alone does not do that, so the answer would only show after the next piece. The pauses are messages and not timers, which come once a second in a tab in the background. After that
  every frame has a share of what is left (`READY`).
- **Graphics programs** (`render/prepare.ts`): `Programs` builds all of them, with the lights and shadows of the game, once with shadows and once without, a few in each frame, and again with every new
  graphics context. `Engine.ready` says when all are there, and `Engine.drawn` when there is a picture. Play begins only after both: `Game.soon` wraps every button that starts the world, and lets it say
  "Starting…" until it can.
- **Models** (`render/models/queue.ts`): `ModelQueue` makes one after the other, those of the Kept first. Several in a frame behind a page, one a frame in play. A view that needs one sooner makes it by itself.
  What a game shows when it is opened goes before all that: `Engine.setSim` asks each part of the scene for it (`models`, and `pieces` for the ground), and no page draws that picture before it is
  all there (`Engine.stocked`). If something in it has a program that the title does not need, such as rain or one of the Kept, it waits for all programs (`Engine.crowded`).
  The figure of another survivor is made right there (`Engine.become`), and what they wear in the queue. Ruins are in `LOOKS`, and what lies there of the dead, lost bags among it, in `allRemainModels`.
- **Another map in play:** what a cave shows is made when somebody goes in, a share in every frame. The world stands still in the dark until it is all there, and goes on from the same tick. The maps themselves, and the models that all
  caves share, are in the queue.
- **What to add for something new:**
  - *A material:* give it a `name`. If its mesh is in the scene from the start, also when hidden, nothing more is needed. If it is added to the scene later, put an example in `Engine.looks`.
  - *An old material on another kind of mesh* (`Mesh`, `InstancedMesh`, with colours for each copy or without, `SkinnedMesh`) needs another program, so it needs an example there too. So does a light, and
    a mesh that casts a shadow and is none of the three kinds in `Programs.restart`.
  - *A mesh whose model comes later* is prepared with one that has colours and `glow`, as all from `toGeometry` do.
  - *A model:* the tables in `src/data` are in the queue already, as are all outfits in `KEPT_OUTFIT` and all `LOOKS` of a piece. A new cache of models, or a new way for a piece to look, goes into the queue. `once` (`render/models/once.ts`) is a cache by name for those that have none.
  - *What the player wears* is one model with the figure (`PlayerView.wear`), made anew when it changes, because there are too many ways to combine it. `Engine.wanted` has it made before the first picture; in play it is made in the frame that puts it on.
  - *A new part of the scene* (a view with models of its own) needs a `models` that says what its first picture asks for, and a line in `Engine.wanted`.
  - Forgetting it is noticed: in preview builds `Programs.watch` writes an error to the console, and every browser test that holds the frames fails on it. `tests/e2e/start.spec.ts` compares the materials in
    the source with the prepared ones and plays through all that is in the tables, `tests/unit/queue.test.ts` does it for the models. In preview builds `toGeometry` leaves a mark `model` in the timeline of the browser's tools, and `begin` one for each piece. By these a
    test sees models that are made in the middle of the first picture. Put new things that a save can hold into the game that it opens.
- **In tests** `holdFrames` and `waitForGame` (`tests/helpers/page.ts`) make opening a page wait until the game is ready, with the first picture if the frames are held. `__game.play()` builds what is missing at once.

## Measuring on a phone

In preview builds `?scene=raid`, `?scene=forest` and `?scene=warden` open a game that stands ready in one of the three worst scenes, plays it for a minute and shows one page of numbers. `?scene` lists them, and "Measure this phone" on the
pause page leads there (#41). Everything of it is in `src/trial`, which only a preview build has: `TRIAL` is null in any other, so the build leaves the rest out, and `tests/unit/trial.test.ts` builds both and looks.

- **Nothing of the player's is touched.** `platform/apart.ts` is the first import of `start.ts` and of `main.ts`. In a scene it puts storage of its own, which forgets everything with the page, in the place of `localStorage` and `sessionStorage`, and there is no
  `indexedDB` and no `caches`. If a browser does not allow that, no scene opens. So no part of the game needs to know about scenes, and a new part that stores something is held off as well. The scene does not install the service worker, and takes a name of its own (`startPlace`), so another tab
  with the game does not think that it has been opened twice. `tests/e2e/trial.spec.ts` compares every byte.
- **The scenes** are made in `trial/scenes.ts` with the rules of the game (`place`, `work`, `arrive`), and `trial/player.ts` plays them through `Input` like everybody. `hold` keeps a scene as heavy as it is meant to be: whoever falls comes back, and the player does not die.
- **The minute** (`trial/run.ts`): three seconds to settle, 50 s of play as anybody has it, 10 s without the cap of 60 at the quality that it had come to, 5 s each with two and three times the pixels and the cap on again, and half a second with nothing to draw. Turning the phone or leaving the page ends it, and half a minute is never shown as a whole one.
- **The numbers** (`trial/meter.ts`, `trial/pages.ts`). The work of the game is timed as in the readout. The whole main thread is timed from the beginning of a frame to a message that comes after the browser has done its own part. The time of the graphics chip is
  asked of `EXT_disjoint_timer_query_webgl2`, which many browsers do not have. The page says what it cannot tell.
- **How fast the screen is** is not how often it asks for a picture in play: a phone that is too slow for 120 Hz is asked 60 times, just like one with a screen of 60. So it is looked at in the half second with nothing to draw, and `Pace` may have learned a faster rate before. The page then says which of the two
  held the pictures back, or that it cannot know, because many screens slow down by themselves when nobody touches them.
- **What the graphics chip has left** shows without any of that: if 60 still come with three times the pixels, there was room for them. It goes by the middle second of each step, so that one stop of the phone decides nothing. `Run` stands between the engine and `setPixelRatio` for it, so the engine knows nothing of it.

## Without a connection

`src/platform/sw.js` is the service worker, `scripts/build-sw.mjs` writes it to `dist/sw.js` with the list of built files at the end of every build, and
`src/platform/offline.ts` is the page's side.

- **A version is stored whole or not at all.** Every file has its hash in the list, so a server that still answers with files of the version before cannot mix the
  two. If one file fails, or the phone is full, the browser drops the new worker, and the old one goes on. The next start tries again.
  For the same reason nothing between the Worker and the phone may change what the worker fetches, or no version would ever be stored. Cloudflare's statistics do not: they add their script only to
  what is asked for as a page (`accept: text/html`), and the worker does not ask like that. Nor may a changed page keep its etag: the browser would then take it for the one that the worker wants.
- **The next start has the new version, a game that is played never changes.** A new worker takes over at once, but that means nothing to an open page: it has loaded
  everything already, and what it might still ask for has a hash in its name. `sw.js` finds such a file also among those of older versions, which stay until a page of the
  new one has started and no other page is open. So whatever the game loads later has to go through Vite into `/assets`, not into `public`.
- **A start always shows what is on the phone**, so whoever opens the game after a deploy sees the old version first, while the new one comes in. What happens then is decided in one place, `decide` in
  `src/platform/renewal.ts`, which gets plain facts and touches nothing. `ui/updates.ts` collects the facts, waits, and acts. `nextVersion` in `offline.ts` says what the next start gets. A version goes by the name of its script, which has a hash.
  - **Before play it is loaded by itself**, on the page that a start leads to: the title, or the pause page with the game as it was left (`atStart` in `main.ts`). Not over a note that has to be read, not after the screen was turned, and on the pause page not once
    another page was opened from it.
  - **Everywhere else it is offered** by "Update now" on the pause page, and never loaded without that.
  - **At most once per visit and version.** Every version that has run in this tab or was to be loaded is noted in sessionStorage *before* the reload. If that cannot be written and read back, nothing is loaded by itself. So neither a page that never matches the
    worker, nor a server that answers with old and new in turns, can make a circle. Do not call `location.reload()` anywhere without a tap or this note.
  - **A tap comes first.** Nothing happens while a finger is down or within a second after a touch. Then the button says "Wait…" for half a second and still works. A tap that comes even after `location.reload()` calls it off (`window.stop()`), and the version is offered from then on.
  - Whether play has begun is known from `chosen` in `main.ts` alone. A tap on Play that still waits for the game counts as well: the title is there some seconds before it. Do not lean on full screen for it: an iPhone has none for pages, and Chromium hides the mistake in tests.
  - **"Update now"** saves with `Saves.sure`, which knows whether this very state has arrived in one of the two places, and only then opens the new version, if it is still there (`startNext`). If the game cannot be saved, it asks first. If another tab takes the game meanwhile, it stops.
    While the page is about to go, no button and no key leads back into play.
- **A page says that it has started only if no version is on its way in** (`started` in `offline.ts`). The game registers its worker some seconds after the page has loaded, and if a new one is being stored by then, the browser answers
  just when it is about to take over. The message would wake the old worker, and Chrome then lets the new one wait for half a minute or so.
- **The version on the settings page** is the beginning of the commit that was built, seven characters: `git show 4b5c88c`, or `/commit/4b5c88c` behind the address of the repository; GitHub also makes a link of it in an issue. A `+` means that something was changed since that
  commit and not committed. "Version unknown" was built without git. `scripts/version.ts` finds it, for `vite.config.ts`. It needs only the last commit, so a shallow clone will do. It is part of the running script, so it is never that of a version that waits.
- `/api/` and everything else that is not a built file goes past the worker.
- **Without service workers**, or if any step fails, the game plays online and says nothing.
- **Tests:** Playwright blocks service workers, so that no test gets the files of another build. `tests/e2e/offline.spec.ts` allows them and has a server of its own
  (`tests/helpers/site.ts`, which runs `worker/site.ts`) that can publish a second version, refuse, break off in the middle, and add something to the start page.
  To ask whether the worker has a file, use `fetch(…, { cache: 'reload' })`: the browser keeps everything under `/assets` itself as well, and would answer in its place.
- To take the worker away for good, deploy a `sw.js` that deletes the caches and unregisters itself. Removing the file is not enough: phones would keep the last version.

The icons are drawn by `npx tsx scripts/draw-icons.ts`. The card about the home screen (`ui/homeGuide.ts`) stands on the title page if the page cannot ask for full screen
(`canFullscreen`) and is not running from the home screen (`isInstalled`). By the same rule (`needsHome`) the settings have an entry with the same words, which stays when the card has been closed. With a game open, `homeSteps` puts the backup above them, in other words if the backup is not of this game (`Backup.stalled`); it names buttons of `ui/backup.ts` and `ui/title.ts`, and `home-guide.spec.ts` looks for them there.
In tests, `s.noFullscreen()` of `tests/helpers/screens.ts` makes such a browser.

## Saves

`src/sim/save.ts` knows what a save looks like, `src/platform/saves.ts` gets it onto the phone and back, `main.ts` says when.

**When.** `Game.autosave()` is the one function to call. It runs after sleep, every minute of play or with the bag open, on every pause, when the bag opens and closes, when the page is
hidden, closed or left for another window, when a game starts, at a defeat, on waking in the cell, and on the way in or out of a cave. With `last` it also writes to
localStorage before it returns, because a phone may kill the page right afterwards.

**What.** A stored copy (`Saved`) is the state as text in a wrapper with a counter, the random name of the open page, the version, the build, a fingerprint of the
maps and a checksum. The wrapper itself must never change, or older versions could no longer tell a newer save from a damaged one. There is no time and nothing
personal in it. Which copy is the latest goes by the counter, because clocks get set.

**Where.** IndexedDB, or localStorage where that does not work. Each has two copies. `slotFor` picks the one to write over: never the best one there is, and none
at all if a newer version of the game or another tab has written since. `load` takes the latest readable copy of all four. All of it goes by a name:
`still-transmitting` for the game on the island, and `still-transmitting/test` for a preview page opened with `?map=test`. The two know nothing of each other.

**What cannot be read.** The number of the last save also lies in localStorage by itself (`still-transmitting/last`), written before each save. So when the database
fails, `load` knows whether a later game is in there (`silent`). The player can then try again, and nothing takes the place of that game before they have agreed.
New saves count on from that number, so they stay the latest once the database works again.

**When saving fails.** `Saves.trouble` says why. `Game.sayTrouble` compares it in every frame with what the player has been told, and says it wherever they are: in play,
on the pause page or on the page after sleep. In play the message goes by, and a small sign stays in the corner for as long as it is true. A failed save is known only later, so do not decide what to show at the moment of saving.

**Opening** migrates, checks that everything named in the state exists, fits it to the map if the map has changed since (`fitToMap`; the animals then come again elsewhere, one by one), and tries one step on a
copy. A save from a newer version is left alone. A game goes on exactly like one that was never closed: `tests/sim/saves.test.ts` compares the two.

**What is only in localStorage**, and what happens if a phone that goes off has lost the last seconds of it (Chromium lost up to twelve; the saves in IndexedDB are not touched by that):

| | |
|---|---|
| `/last`, the number of the last save | Harm only if the database also fails at the next start: a later game in it may then not be announced as `silent`, and what is played meanwhile may count as the earlier one |
| `/save/0` and `/save/1`, the quick copies | None as a rule: the same save goes to IndexedDB too. In a browser whose database does not work, the last seconds of play |
| `/aside`, the game put aside before another is loaded | The way back to that game, if the phone goes off within seconds of loading a copy. The game loaded is safe |
| `/settings`, volumes, the smoother picture | The last change has to be made again |
| `/told`, the guide to the home screen seen | Something is explained once more |
| `/scene`, how far the player has got with the opening | The opening begins a few pictures earlier, or from its beginning. Once the survivor has moved it does not come back |
| `/opening`, the opening has been seen here | The title does not offer it again until it has begun once more |
| `/open`, which tab has the game | None: no tab is open after that |
| `/backup` | None any more, see "Cloud backup" |
| `still-transmitting/versions`, which versions have run in this visit (`src/platform/renewal.ts`) | It is in sessionStorage, for one tab and one visit, and under this name for every map. A new version may open by itself once more, or wait on the pause page |

### If you change the shape of the state

Any field that comes, goes or changes in `GameState` or in a type it uses needs all of these. `tests/sim/saves.test.ts` fails until they are done.

1. Raise `SAVE_VERSION` in `src/sim/save.ts` by one, and add `MIGRATIONS[old]`, which changes an old state into a new one in place.
2. Give the field a value in `tests/helpers/richGame.ts`, so that the next migration is tried on it.
3. Run `npm run save:fixture`. It writes `vN.json` (a game on the test map), `vN.island.json` and `vN.shape.json` to `tests/fixtures/saves`. Commit all
   three. Never edit or replace the files of an older version: they stand for what players have on their phones.

More names in a list (an item, a structure, a mode, an area) need no new version. Run `npm run save:fixture` anyway to keep the stored list up to date. Taking
a name away or giving it another meaning does need one.

**Version 3 is the first that players have.** 1 and 2 (before `state.known`, the island) were never in a build that anyone was given. From here on there are no
exceptions, however small the change and however new the version.

**If two branches took the same number,** the one that merges second takes the next one: restore the files of the other from `main`, move its own migration up by one, and run
the script again. This also goes for branches that were open when saves were merged (#14). A change to a map needs no version.
Whatever changes the state while the game is paused, as the bag does, has to call `autosave()` when it closes.

## Cloud backup

An optional second copy of the game, reached from the pause page. `src/platform/backup.ts` is the phone's side, `src/ui/backup.ts` the pages,
`worker/backup.ts` the server. `backupCode.ts` (the code) and `backupBody.ts` (packing and sizes) in `src/platform` belong to both. The reasons are in `docs/DECISIONS.md`.

**The code** is made on the phone: 23 random characters out of 31 without look-alikes (114 bits), and one that shows a typing mistake. It travels in the
`authorization` header only. Never put it into an address, a log or a message. Cloudflare's logs hold every request with its headers and blank out this one by its name (`observability` in `wrangler.jsonc`).

**`/api/backup`**, the code always as `Bearer`. Errors are `{ "error": word }` with one of the words that `Failure` in `src/platform/backup.ts` knows.

| | |
|---|---|
| `GET` | the packed save (gzip). 404 `unknown` if there is none, and just the same for a code that cannot be one |
| `PUT` | keeps a packed save. `x-replaces` has the checksum of the copy that the phone knows. If another one is there: 409 `other` with its checksum. Also 413 `large`, 415 `type`, 400 `save`, 507 `full` |
| `DELETE` | deletes the copy |
| all | 405 `method`, 429 `busy` after 10 requests a minute from one line, 503 `away` if the limiter or D1 fails |

The server checks the wrapper, the checksum, the version and the rough shape of the state with the game's own `isSaved` and `sumOf`. It does not run the game: the phone opens
a copy with `openSave`, like one from its own storage. Both turn away a state with anything but plain words in it (`isPlain`), because a code may come from a stranger, and the
UI puts parts of the state into HTML. Text that a player can type, such as a name (none yet), needs a look at `isPlain`.

**In D1**: hash of the code, packed save, its checksum, and the day. Nothing else. Each `PUT` clears up to 20 copies that were not renewed for 183 days.

**By itself** a copy is renewed after sleep and on a pause (`Game.copyAway`), five minutes apart at least, or one after a try that got no answer, and only while the copy is of
the same game (`seed`) and one that this phone knows (`Backup.stalled`). If it is not, as after every new game, the pause page says so, because only the player can change that. Nothing
waits for a copy, and a request that fails is only told on the page for the backup. The service worker lets `/api/` through untouched.

No backup is ever asked for before the player has turned it on or loads a game by its code. What else goes to the API is under "Play statistics". `tests/e2e/offline.spec.ts` holds this, with the real worker in place.

**One code only:** `start()` never makes a second code while it knows of one, because the first may be written down already. A request cannot be called off: whoever leaves the
page meanwhile finds "One moment…" on the first page of the backup and is told there how it went (`BackupPages.change`).

**What this phone knows of its copies** (`Link`: the code, the checksums of the copies that it has sent, when) lies in two places: localStorage, which every tab reads anew each time, and the
database `still-transmitting/backup`, written with strict durability. Browsers write localStorage to the disk late, and a phone that went off in between took its own last copy for somebody else's (#145). So:

- `Backup.secure` makes both the same by the later one (`n`). It runs when the page opens and after every change, and the checksum of a copy is in both before the copy is sent. If both have the same code, what either knows is kept.
- A database that does not answer is waited for once, three seconds, and only by the backup itself. Until it has been read, a copy that goes out by itself does not make localStorage the later one.
- **The game comes first (#164).** `Backup.keep` puts the game on the disk (`Saves.firmly`) before the checksum of its copy is written down, and that before the copy leaves. A phone that knows a copy replaces it without
  asking, so it must never know one that is later than the game it may come back with. See below.
- **A new code says nothing about what lies under it (#176, #182, #187).** `Backup.start` writes the code down before the first copy leaves (`fresh`), and uses it again if the answer got lost. A phone that went off may have just that,
  while the backup is on and its copy is a later one: in localStorage, or in a database that took the new code and then hung. So the checksums of the copies that were sent under the code stand beside it, and the rule is that
  of any other copy: `start` replaces one that this phone knows, of the same game and not later. If there is any other, the backup is on with this code, stopped, and "Back up now" shows both games first. That never adds a
  wait, needs no database, and asks nothing where nothing lies under the code. Both places may hold such a code, so an empty database does not take it for forgotten, and no second one is made.
- A code that was made while the database was silent and localStorage was empty has the number 0. It wins over an older `{ n }` or another new code in the database, because the player may have been shown it, but never over a link.
  At worst a code that was forgotten in the same moment in which it was made is offered once more. A new code that an older version wrote down has no checksums, so a copy under it is asked about once.
- "Forget code" leaves `{ n }` in the database, without the code, so that an older localStorage does not bring it back. If the database fails just then, `{ n }` stays in localStorage instead.
- It is a database of its own because one that is being written keeps others waiting, and the game's saves must not wait for this.

`tests/e2e/backup-kill.spec.ts` kills a real browser before, while and after a copy is sent. That does not touch what the system holds in memory, so it would pass without strict durability too, and a phone
whose power goes would lose it. `tests/e2e/backup.spec.ts` therefore checks that each write is strict and complete before a copy leaves. `tests/unit/backup.test.ts` has the rare cases.

**Never over a later copy without asking (#164).** Ordinary saves go by themselves, as quickly as the browser does it, and nothing about them has to do with the backup. Only when a copy is due, `Saves.firmly` writes
the save that is there already once more, strictly, into its own place. So it takes nothing from another tab, and a game that has only been opened is not claimed. Then:

- If that takes longer than three seconds, or does not work, the copy goes out all the same. Its checksum is then only in the memory of the page (`Backup.loose`), whose game is the later one. It is written down
  once the game has arrived (`Backup.follow`). If the page ends before that, the next one asks once. A phone whose database never works is therefore asked once after each start.
- A page that was asleep does not take the time for its own: it waits another moment (`soon`), and `firmly` tries twice.
- Somebody new can play, and turn the backup on, before a slow browser has said that there is no game yet. `firmly` waits for that, and for the first save after it.
- `Link.tick` says when in its game the copy was made, and `Link.of` the same for each checksum. An earlier state of the same game is never sent without asking, also if the answer about the later copy got lost, and the
  pause page says that the backup is further on (`Backup.stalled`). When the player goes on with such a game, `Backup.goOn` drops the checksums of all later copies, or it would count as the later one after some
  play. This also goes for a game that was put aside and is loaded again.
- That is in localStorage at once, before it is known whether another tab has the game, because the page may be closed at any moment. If another tab has it, the note is put back.
- `Link.from` keeps an older note in the other place from bringing the dropped checksums back.
- **The database may not have answered yet**, which is the very case in which a phone offers an older game. It may then know of a later copy that localStorage never heard of. So the note keeps how far each game was when
  the player went on with it (`went`, the earliest counts), over as many visits as it takes. Once the database answers, `Backup.secure` first drops from its note every copy that is later than that.
- `Link.loaded` stands for a copy that was loaded while its game could not be written strictly. The words of the question, and of the note about an older game that has come back, go by it.

**A copy that this phone does not know** stops it (`failed: 'other'`), also if it is its own from before a restart: nothing on the phone can prove that. "Back up now" then fetches the copy and says
of both games who and which day. "Replace it" goes for that copy only: if yet another one has come by then, the question comes again.
That holds for a copy that cannot be opened and for one that was just deleted, too: `Backup.now` takes the checksum that may go, or an empty one if nothing may.

**Loading** asks first, puts the present game aside (`still-transmitting/aside` in localStorage, room for one), and goes on with the code that was typed. The order matters (#150):

1. `Saves.replace` writes the loaded game with strict durability. The open game is not saved any more from here on.
2. Only then does `Backup.adopt` write down that this phone knows the copy. The other way round, a phone that goes off in between comes back with the older game and renews it over the later copy.
3. The page waits three seconds for 1 at most. After that the game goes on, and the phone has the code without the checksum, so it would ask. The checksum follows when the game is written, and copies wait for that.

Only the database counts. If it does not work, the game goes to localStorage, but the browser writes that down seconds later, and one that is closed by force before that comes back with the older game.
So the checksum never follows then, nor if the phone is full, and the player is asked once before the copy is replaced. The one exception is a browser that keeps nothing at all: there is no older game to come back.
`tests/e2e/backup-kill.spec.ts` sees this order in a real browser, and kills it before, after, and while its database does not answer.

A game may be loaded before it is known what is on the phone, if localStorage has lost every trace of that. If a game is found then (`Game.look`), it is put aside and the loaded one stays. If there is no room for that, or
the one that was found is from a newer version, that one comes up, with a word about the loaded one.

A copy from a newer version leads to a page with "Reload", which gets that version first (`reloadNewest`): a plain reload would only start the one that is stored on the phone.

**Checking a deployment:** `BASE_URL=https://… npm run check:backup` goes through all of it with a made-up game and deletes it again. The unit tests run the server's code on
real SQLite (`tests/helpers/backupServer.ts`), and the browser tests answer the page with the same. To try the Worker itself without an account: `npm run build:preview && npm run embed`, then
`npx wrangler d1 migrations apply DB --local --env preview` and `npx wrangler dev --local --env preview`.

## Play statistics

How far games get and how long that takes, for whoever builds the game (#202). `src/platform/plays.ts` is the phone's side, `worker/plays.ts` the server, `src/platform/playsBody.ts` the list of what may be said, which both use. The reasons are in `docs/DECISIONS.md`.

**What is sent:** `POST /api/plays` with one JSON object, all that is known of one game on one phone. The next message has all of it again and takes the place of the last.

| Field | |
|---|---|
| `v`, `id`, `n` | version of the list; 128 random bits made on the phone for this alone; number of the message |
| `build` | the commit of the game |
| `began` | whether it was counted from the first moment. If not, `moments` says of what had happened before only that it had (day and time `null`) |
| `play`, `pages` | seconds in play, and on pages or in the bag. A page counts until nobody has touched the phone for three minutes, a hidden one not at all |
| `day`, `area`, `region`, `nth` | where they are now: day, island or cave, region, which survivor |
| `difficulty` | easy, normal or hard, as it is now. Only since version 2 |
| `quality`, `level`, `fps` | the setting, the level that came of it, pictures per second (over about the last minute at this level, 0 if unknown) |
| `moments` | at most 60 of `[what, which, survivor, day, seconds of play]`: `begun`; first time in each `region` and `cave`; key `gear` in the pack; first `raid` and `raidEnd` (held, fell); `taken` alive, `death` with its cause, `next` survivor; `choice`; `ending` |

Version 1 had no `difficulty`. It is still let in and read, for pages that were opened before the update and games that lie there since then, and the table shows `-` for them. The next message of the same game has the field. The difficulty says how somebody plays and nothing about who they are.

Nothing else fits: unknown fields and words are refused, and no field takes free text. There is no name, address, place, browser string, code of a backup or seed in it. The phone finds the game again by its seed, which stays on it. A game that goes on from
a backup on another phone gets another `id` there, and `began` is false.

**When:** ten seconds after something has happened, else every ten minutes of open game, and when the game is left or the page goes away with something new to tell. Four hours of play are about 50 messages. What does not arrive waits in localStorage (`still-transmitting/plays`, eight games at most, one record each) and goes
with the next start, when the phone is online again, and with another try after two minutes. With no game open, or for another game than the open one, each try that fails doubles that, up to an hour. The moments are found in the state of the game (`factsIn`), not in its events, so the simulation knows nothing about this and the save has not changed. Nothing in the game waits for an answer.

**Who sends:** only a page at one of the addresses in `LIVE`, not steered by a program (`navigator.webdriver`), on the island and without `?scene`. Everywhere else nothing is sent or written down. A test asks for it with `localStorage.stats = 'on'`, which production builds do not know. A new address for players has to be added to `LIVE`.

**The switch:** Settings, More, "Send anonymous play statistics", on at first, kept on the phone (`stats` in its settings). Off stops a message on its way, deletes what waits with its ids, and holds at once in every open tab. What had arrived before stays. On again begins with another `id`.

**Where it lies:** in a D1 database of its own (binding `PLAYS`, tables in `worker/plays-migrations`), one row for each game with the message and the hours of the first and the last one. `days` counts messages. A game goes 365 days after its last message, with the next new game that comes.

**What Cloudflare's own logs add:** `observability` in `wrangler.jsonc` has a line written for every request to the Worker, these too, for up to 7 days: address, time, status and the headers, and with them the IP address and the browser string. Never the body, so no `id` and nothing of the game is there. But who can read both could guess from the time which line
belongs to which game, within the hour that the row knows. The Worker itself writes no log about this, and stores neither.

**Limits:** 4 KB, POST with JSON from a page of the same address, 10 a minute from one line by a limiter of its own, 3000 messages and 100 new games a day, 1000 games (`MOST`). Anybody can send made-up games to an open address, also with a made-up `origin`. They can put wrong rows into the table and use up the day, so that real
phones have to wait until after midnight UTC, which loses nothing unless more than eight games wait. A table that is full of made-up games takes no new ones until somebody deletes them. They cannot change or read a real game without its `id`, which is never shown to anybody but its phone and `npm run plays`, and cannot get at the backups: the account's daily limit of D1
is shared, and on the worst day one Worker uses about 7% of what may be written and 5% of what may be read. The preview and production are two in one account, so 14% and 10%. The rest is for the backups.

**After a flood of made-up games:** D1's Time Travel puts the whole database back to any moment of the last 7 days (30 on a paid plan): `npx wrangler d1 time-travel restore PLAYS --env preview --timestamp=2026-12-31T20:00:00Z`. `--delete all` would take the real games too. What phones have sent since is lost until they send something again, which then has the whole game in it.

**Reading and deleting:** `npm run plays` with `CLOUDFLARE_API_TOKEN` prints a line for each game, its course, and all games together. It reads the preview, which is what players have; `-- --production` the other one, `-- --local` the one of `wrangler dev`. `-- --delete 1a2b3c4d` deletes one game, `-- --delete all` all of them. A phone that goes on with a
deleted game sends it again. Cloudflare can bring a deleted row back for those 7 days as well, and then it is gone. For good: the switch, or delete both databases and take the binding out.

**Setting it up:** both databases are there, and their ids are in `wrangler.jsonc` under `PLAYS`. In another account they are made once, before the first deploy, with `npx wrangler d1 create still-transmitting-plays-preview` and `npx wrangler d1 create still-transmitting-plays`, and the ids that it prints go there in place of these. The deploy scripts make the tables. Locally: as for the backup above, with `PLAYS` in place of `DB`.
