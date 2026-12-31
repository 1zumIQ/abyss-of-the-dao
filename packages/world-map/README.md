# @daoyuan/world-map

The world map: one painting of the mortal world and the immortal realm above it, zoomed
without a break from the whole scroll to a single hall, and a location selector over it.
The Wiki's version galleries filter characters with it, by land, sect or secret realm.
It has no Workshop counterpart, because Workshop characters carry nothing that places them.

[Preview the map locally](#local-preview) or [find all 45 hidden scenes](#hidden-scenes) in the painting.

| Entry | Holds |
| --- | --- |
| `./atlas` | Lands, places, recorded distances and `characterLocations`. No artwork, no React |
| `./ui`, `./styles.css` | `WorldMap`, small or full screen, controlled by a set of location ids of which it chooses one at a time |
| `./ui/opening` | `MapOpening`, the compass that stands in for the map until `WorldMap` is ready. It is small, so a page has it before the map's code arrives |
| `./ui/tooling` | What [the programs behind the art](tooling/README.md) have to know of the wonders. Nothing else imports it |

`WorldMap` fills the element that holds it, a `.c-world-map` with `data-size`: `folded`, `mini` or `full`.
That element belongs to the page, which draws the folded button without loading the map. At full screen the
chosen place is told on the picture; what the atlas records beyond that, such as distances, shows only as lines.

## Map details

The lower-left information button works on the minimap and the full map, including during opening.
It requests a single snapshot from the active renderer. Refresh for new readings. The picture cache
reports the map's estimate for loaded pictures, not total GPU memory. Browser API availability
and the renderer actually in use are shown separately.

**Run checks** starts a temporary worker. It decodes and transfers the two public overview tiles,
uploads them, tests the active packing path where supported and reads back exact and filtered samples.
On WebGPU it also compares encoded blocks with the bytes in the compressed texture.
Stop or close the dialog to terminate the check. **Copy diagnostics** copies the browser, runtime
and numerical results, including failures. It sends no image, page URL or account information.

## Switching it off

The boolean `world-map` in the environment's Workshop Flagship app (the Wiki's `WIKI_FLAGS` binding) offers the map.
Off, missing or unreadable, a gallery has no map, no entry to it in the phone's filter sheet, and ignores `?place=`.
The gallery's stored page is the same either way. As it loads it asks `HEAD /api/v1/world-map/visibility`, which
answers 204 while the map is on, so a change needs no deployment and no purge.

Local development has a flag store of its own, which starts empty. To see the map there, run this once in `apps/wiki`
with the Preview `app_id` of its `wrangler.jsonc`:

```bash
pnpm exec wrangler flagship flags create <app-id> world-map --default on --local
```

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Pointer input and the other `Orders` and `Reports` of the stage | Same build | `stage/scene.ts` loads its dedicated worker by a bundler-generated URL or calls the map on the same thread. The worker decodes the canvas and orders. The page decodes reports, including the ids of started encounters handed back if the worker loses graphics and how the reader stands with the login, which goes to the map that takes over. What the login says comes from the page, with a sheet on which it is written. No call survives the map instance. |
| Encounters found | independent browser Envelope v1 (`daoyuan_world_map_encounters`) | The ids in the order in which they were found, how many of those the reader has seen on the chart, and whether it shows every name. An id of another release is kept. Writes re-read storage first, so another tab's finds survive. Malformed or future bytes are preserved, and the page then goes on in its own memory. `ui/chart/finds.ts` |
| Runtime snapshot and on-demand terrain checks | Same build | The stage replies on a one-shot port. The page loads the optional check worker by its bundler-generated URL. `details/contract.ts` validates the snapshot and worker messages. No port or worker survives the dialog. |
| Picture requests, cancellations and bitmap replies | Same build | `render/decoding.ts` loads its dedicated decoder by a bundler-generated URL. Each receiver checks its messages with `render/bitmap.ts`. No message survives the session. |

## Where positions come from

The atlas follows the latest game version's lore. Every scene and distance it shows is
quoted verbatim, and `atlas.lore.test.ts` checks the quotes and measures the positions
against them. When a new version changes an entry, that test names the place to revise.

Coordinates are in 亿里 (a hundred million li) from the centre of 中央神州, a square
3000 on a side. The four outer lands keep their recorded extents and borders. 神都洛阳
lies on the world's middle meridian, because 须弥山 is 1920 to its west, which is the
sum of 300 to the sand sea, its width of 120 and half of 中央神州. It lies 1800 south of
星道宗, over the ice chasm. The other places follow from their distances and bearings.

Some statements cannot all hold. The position follows the statement that more entries
repeat, or that satisfies more of the others:

| Statement | Lore | Map | Kept instead |
| --- | --- | --- | --- |
| 符韵门 to below 星道宗 (248) | 500 | 1200 | 600 from 神都, and 星道宗's own 1800 |
| 桃花宗 to 万法宗, to the north (302) | 300 | 350, southeast | 850 from 神都 |
| 万法宗 to 无尽山脉 (189) | 800 | 403 | 灵墟宗 400 from 万法宗 and 3 from the range (27, 246) |
| 湮丹宗 to 烬骨荒原 (245) | 300 | 417 | 800 from 神都 |
| 尸魔宗 beside 烬骨荒原 (35, 114) | adjacent | 190 | 幽林血沼 300 from it and still outside 中央神州 |

The lore leaves these open:

- 蓬莱仙岛 and 陨圣乱墟 have no latitude, 广寒宫 and the places below it no longitude.
  They stand on their land's middle line.
- 万宝楼, 五行碎层, 无垠沙海镜像, 星辰塔 and 天渊起源地 have no position, only a
  surrounding. They are painted inside it under a hollow mark: 万宝楼 in 中域腹地, 五行碎层 at its
  recorded 1500 from 神都, 无垠沙海镜像 in 叹息沙海, 星辰塔 over 北冥雪原 and 天渊起源地 in the
  wall of heaven that wraps the world. 天机阁 has no fixed place, so it drifts.
- 仙界 records five directions and no distances. 云上瑶池 is its highest place.
- 南梁古国 is both south of 神都 and in the southeast, so it stands between the two.
- 柳蛇族 is level with the northernmost stretch of 无尽山脉, taken as its last tenth.
- 建木 is only rumoured in 东极青木域. It is painted in haze at the land's heart and has no mark.
- 上古妖族圣地 is placed at 万妖古界 and 先天仙族 at 先天仙灵域, which the lore describes
  as those peoples' seats without repeating the names.

Places that share one spot are drawn by height: 陨圣乱墟 above 蓬莱仙岛, and 黄泉冥河引,
水晶龙宫 and 琉璃净月宫 below the places they lie under. `src/ui/art/sites.ts` holds those offsets.

Characters are placed by faction. Guardians are placed by the secret realm that names
them. Named characters can also match a region or place through family, teachers,
travel, or past encounters. These links support gallery filtering and do not establish
a current residence or change the character’s faction.

## How it was painted

The map was never generated as one picture. It is stitched from 156 windows. The process
borrows from
[isometric-nyc](https://github.com/cannoneyed/isometric-nyc) and
[isometriccity](https://github.com/Julian194/isometriccity) (each window sees its finished
neighbours), and from [Generative Powers of Ten](https://powers-of-10.github.io) (levels that
stay consistent through a zoom):

1. A height field with eroded ranges, rivers and coasts was computed from the recorded extents,
   borders and positions, and rendered obliquely without perspective, so the ground plan stays
   true to scale and any two windows meet.
2. One small overview per realm set colour and light. It only guides the windows, except for the
   outermost clouds of the immortal realm, which are the overview itself.
3. `gpt-image-2.6-sunburst` painted each window over that render, with the finished neighbours
   in the same picture. Places were painted into their ground from their lore entry and, where
   one exists, the lore's own painting.
4. Each window was laid back onto its guide, matched in tone to its surroundings, cut along the
   least visible path through the overlap and joined band by band. From level 4 on a window is
   moved and scaled as a whole and never bent, so halls and towers stay straight. The wider ones,
   which show only land, follow their guide by optical flow.
5. Every closer level was painted over the one above it. The coarser levels are the closest one
   shrunk, so zooming never swaps the picture. A closer level fades out over the coarser one, so what
   stands there has to be on both, or it turns to glass. From afar small contrasts fade, as distance
   does, and places keep a little more colour.
6. Small counts from the lore were checked and corrected by hand: 万宝楼's nine storeys, 血神宫's
   twelve pillars, 大雷音寺's nine rings. Large ones, such as 太阳神宫's thirty-six chains, 昆仑's
   thirty-six falls and 星辰塔's ninety-nine storeys, are suggested rather than exact.
7. The faults still left were repainted one by one: towers that leaned, roads and banks that
   missed each other, things cut off where a window ended. Each faulty spot was emptied before the
   model painted it from words, from the old view and from its finished surroundings, so it could
   not copy the fault. A crooked building was first built as a plain solid model, turned and seen as
   it was painted, and the model was painted over: straightened by words alone, it came back as a
   flat front view. The repaint was laid back by one scale and one shift and joined like a window.
   Only what changed inside its outline was added to the painting; everything outside stays as it was.
8. Apart from the [wonders](#wonders) and the walkers on the bank of 黄泉冥河引, what moves by itself was cut out of the finished painting,
   exactly along its outline, by a segmentation model that runs locally, and the ground behind it was
   continued from its surroundings: beasts, boats, banners, bells, hanging lamps, floating land. Of the
   wheels of 万法宗 only rim and teeth turn, rebuilt from their own sharpest sector.
9. Everything else that is alive is marked in maps. A small classifier on the features of the same
   model tells water, mist, leaves, lamps and stone apart. Streams follow from one table of springs
   and mouths for the whole world: Laplace's equation between the banks gives the way of the water,
   so it parts round islands and never runs against itself, and no window contradicts another.
10. The line around each place, which says what of the picture belongs to it, comes from the same model where
    a place is one body, and was drawn by hand where it is spread over its land. All of them were then widened
    by about a fourteenth of the place's size and smoothed, because paint has no exact border.

| Level | Pixels per 亿里 | Covers |
| --- | --- | --- |
| 0 to 3 | 0.08 to 0.64 | Everything |
| 4 | 1.28 | Every land and domain |
| 5 | 2.56 | 中央神州, the surroundings of every other place and of the dragon ruin, and the market tree |
| 6 | 5.12 | Every place, immortal seat, the dragon ruin, the glacier over the host and the roots of the market tree |
| 7 | 10.24 | Every place, immortal seat and the hollow under the roots |

The tiles under `src/ui/art/tiles` are cut from the painting itself, never from one another, and
exist where their level has paint of its own. They decide how far each spot can be enlarged. Those under `src/ui/art/changed` take their place on
[land that a wonder has changed](#wonders).
`art.test.ts` checks that every place has its closest level and stands where the atlas puts it.

[`tooling/map`](tooling/map/README.md) keeps the painting itself, without loss, and the programs that cut it into tiles and mend a
spot of it. [`tooling/map/maps`](tooling/map/maps/README.md) makes the pictures and maps of what moves.

## Local preview

After [local setup](../../docs/development/local-development.md#1-install-dependencies), run this from the repository root.
The preview needs the map's Git LFS artwork under `src/ui/art`. The preview works without access to the [private originals](tooling/README.md#originals) or a running Wiki server.

```bash
pnpm --filter @daoyuan/world-map preview
```

Open the loopback URL printed by Vite. The default is [the local stage](http://127.0.0.1:4173/?lang=zh&scene=veins).
Search by scene, place or id. The URL follows the scene, mode and language, so a visit can be bookmarked.

- **Playback** uses [the CLI's scripted gestures](testing/stage/sequence.ts) and the map's camera.
  Click a diamond to jump to a selected moment, drag the timeline, or step through the drawing with the arrow keys.
  Seeking backwards replays the preceding motion and video from the beginning. Switch to a fixed view to hold
  the current camera, or click the coordinates below the picture to set a position and scale.
- **Interact** opens [the map loop](src/ui/stage/map.ts) at the scene. Use the hint to trigger it yourself.
  The outline button shows fixed targets. Recenter keeps progress, while Reset visit clears it.
  The deer, the army and the explosion can also start on the changed terrain. This stage omits the gallery and its filters.
- **Capture** downloads the canvas alone. A screenshot is a PNG. Recording starts at the current frame,
  runs in real time and saves when stopped or at the end of playback. The browser chooses MP4 or WebM.
  For deterministic 60 fps exports, use [the command-line stage](tooling/README.md#running-them).

The [preview](testing/stage/preview/main.tsx) is a development entry. It reads the [working views](tooling/studies/views.toml)
and uses the same graphics devices and local artwork as the map. No app imports the preview.

## Hidden scenes

Follow any of the **45 scenes** below for directions and timing.

The first 29 are [wonders](#wonders). Hover for the clue, then tap to see the action in the last column.
The remaining 16 [encounters](#other-encounters) play out up close or respond to a moving hand.

| Scene | Where to look | Clue or gesture | What happens |
| --- | --- | --- | --- |
| [`veins`](#the-nine-dragon-veins) | nine dragon veins that meet beneath 神都洛阳 (lore 77) | touch three distinct ridges outside the walls | each touch sends a pulse toward the city. On the third ridge the lamps go out, all nine currents run under the walls, and the lamps come back together |
| [`city`](#the-buried-city) | a city that the southern dunes of 西漠佛国 have buried | the wind turns, and the ruins cast the shadows of what stood there | the city stands again for one evening, until a gust sweeps it away |
| [`monk`](#the-monk-at-大雷音寺) | an old monk sweeping the road below 大雷音寺 | the leaves scatter | on the third press he looks up and a single stroke of the broom turns the sand of 西漠佛国 |
| [`dragon`](#the-dragon-of-南离火洲) | the skull of a dragon whose bones lie across 南离火洲 | its eyes take fire | the fire runs through all of its bones and sinks back |
| [`kun`](#the-kun) | a Kun under the sea off the north-eastern cape of 北冥雪原 | one amber eye opens | it leaps over the northern peaks and dives into the western sea |
| [`deer`](#the-beast-under-东极青木域) | a beast of earth and rock under the north-east of 东极青木域 | the wind falls silent, and an eye opens under the lake | it rises, stands, and lies down as a mountain of bare rock until the map closes |
| [`army`](#the-host-in-the-glacier) | a host of demonic cultivators, frozen in the glacier under 北冥雪原 as they climbed to it (lore 41) | a patch of the ice gets clear before a torn banner, and later light gathers in it | the outer ice breaks off and lays all of them bare until the map closes. From then on light runs through the ice and over their spears |
| [`alchemy`](#the-alchemy-house-in-杏临谷) | the little alchemy house beyond the eastern ridge of 杏临谷 | the stove brightens and the blue smoke thickens | the roof lifts in a rush of soot. Two seconds later a blackened disciple runs out, looks both ways and nudges it back into place |
| [`moons`](#the-nine-moons-of-青音湖) | a moon reflected between the three boats on 青音湖 | a stroke across a reflection breaks it, and one more appears as the water settles | a tap does the same. At nine a carp leaps, swallows eight and leaves the first |
| [`web`](#the-web-in-south-eastern-东极青木域) | 千里蛛网 between the peaks in the south-east of 东极青木域 | mist gathers on the silk and drops run down it | the touched strand trembles, and a single great claw stirs behind the far ridge |
| [`tenth`](#the-forgotten-tenth-storey-of-万宝楼) | one more storey of 万宝楼 in the light of distant lightning | the wick burns brighter | a shadow at the lamp stops short, then draws the curtain |
| [`bargain`](#the-bargain-at-万宝楼) | two traders under the second awning on the lowest terrace of 万宝楼 | the jade bottle catches the light | both turn to look. The buyer bundles up the goods and escapes on a sword, with the shopkeeper close behind on an abacus |
| [`sunset`](#the-frozen-sunset-北冥冰川--冰封的日落) | a setting sun held in the glacier on the west coast of 北冥雪原 | the amber disc brightens behind the ice | the sun sinks, gilding the fractures and the snow before the bay turns cold again |
| [`fox`](#the-fox-cub-in-青丘国) | a fox cub practising under the lone pine in 青丘国 | it tips its head | each tap brings another attempt at a human shape. First a second tail, then two enormous shoes, then a girl with ears and tails to hide |
| [`rabbit`](#the-rabbit-at-广寒宫) | a white rabbit pounding medicine beneath the ice tree at 广寒宫 | each blow shakes loose one or two ice flowers | it hides the pestle until the hand leaves. Three quick taps and it pulls the mortar over its head |
| [`shed`](#the-snakeskin-at-碧玉温泉) | a scrap of snakeskin on the south bank of 碧玉温泉 | light catches on the scales | a little snake takes it back into the grass. The pool settles, a much larger empty skin floats up and a single ripple crosses the pool |
| [`falls`](#the-cleft-waterfall-昆仑神山--一剑断瀑) | the broad jade fall below the star pool at 昆仑道门 | a glint lengthens across the water | a sword cuts the fall in two. The upper curtain gathers in mid-air, then comes down in a rush of spray |
| [`hundred`](#the-hundredth-storey-星辰塔--第一百层) | six stars above the needle of 星辰塔 | the stars and the tip brighten | the stars draw one last storey in the air. Its lamp goes out and the eaves scatter into stars |
| [`bottle`](#the-drift-bottle-off-蓬莱仙岛) | a green glass bottle in the swell south of 蓬莱仙岛 | sunlight catches the lip | a folded crane flies to the cottage. Only when its wings are folded again does a lamp come on |
| [`feather`](#a-feather-in-the-weak-water-玄冥仙域--弱水沉羽) | a white feather on the first bend below the palace of 玄冥仙域 | it turns slowly in the current | it sinks past wrecks, broken halberds and a ruined hall to an immortal's fingertip. His fingers close and the river clears |
| [`ape`](#a-star-for-the-young-ape-万妖山脉--神猿摘星) | a young ape on the red peak in 万妖山脉 | the star glints above the reaching fingers | a great hand reaches out of the cloud, plucks the star and gives it to the little one |
| [`desk`](#the-unfinished-map-界壁之外--画不完的地图) | a brush dipping into a map of 玄天界 beyond the south-eastern wall | the ferrule catches the lamplight | the brush stops, draws a hand and steps aside. The hand reaches out of the paper and rolls the map shut |
| [`chest`](#the-glutton-coffer-of-陨圣乱墟) | a pair of boots in the mouth of a red chest under the third of the giant ribs in 陨圣乱墟 | the boots stop swinging and fingertips drum under the lid | her sister pulls, gives up and slaps a talisman on it. It spits the girl out, and she cannot leave the gold alone |
| [`explosion`](#the-explosion-over-the-river-bend) | 苏灿灿 on the ridge west of the pavilion, between 神都洛阳 and the river bend to its north-east | she looks up and points at herself, and the first runes on her sword wake | streams of black and violet light wind themselves into a great seal beyond the river, a tower of burning seals rises over it, and the whole foothill goes up. Where the meadow was there is a crater, into which the river falls. The spell takes all her strength, and a lotus catches her |
| [`ginseng`](#the-stone-by-the-forest-pool) | a flat stone in a ring of pebbles on the left bank below the falls in 东极青木域 | the two leaves under it prick up | hold the stone up and a ginseng spirit thanks its rescuer. Let go and it is back underneath, each time better prepared |
| [`gourd`](#caught-at-灵墟宗) | a small round beast and a berry on the grass below the stone bridge of 灵墟宗 | the beast pricks up its ears, and a straw hat in the silver grass ducks | a gourd takes the beast in, shakes twice and a half and bursts open. The beast turns it round, and this time there are three shakes |
| [`suns`](#the-pilgrim-of-炎极仙域) | nothing but the three suns of 炎极仙域, and deep in the mist south-east of its gate the hands of a pilgrim of stone | a glint goes round the rim of the sun | the sun goes into eclipse, the mist parts and the pilgrim wakes to praise it. After all three, one pair of arms is not enough |
| [`duel`](#blades-against-gold-at-庚金剑冢) | the great blade that leans against the cliff west of the sword heap | a glint of blue light slides up its edge | the canyon turns to sunset. Gold weapons rain out of rings in the sky, and the buried swords rise to meet them |
| [`link`](#the-rift-in-the-northwest-wall) | the wall of heaven north-west of 北冥雪原, across the sea | a streak of light lies out of line, and its edges part for a pointer | the rift tears open, the reader flies through it, and the map logs them in. It cannot be closed after that until the rift is found again |
| [`market`](#the-market-under-the-tree) | four lamps among the roots west of the falls above 建木 | hold a finger or the pointer over the hollow, then move away | the lamps go out and relight one by one as animals visit the stalls |
| [`skiff`](#the-skiff-south-of-the-buried-city) | a boat below the white stupa south of the buried city in 西漠佛国 | move close to the boat or touch it | the boatman draws in his paddle and sinks into the sand, hat last |
| [`wedding`](#the-wedding-outside-luoyang) | the arched bridge outside the south-west wall of 神都洛阳 | tap the red chair as the bearers cross | one corner of the curtain lifts |
| [`peak`](#the-late-mountain-spirit-in-中央神州) | a low peak with two pines east of the last bridge of 蜀山 | drag the valley back and forth, then tap the lagging peak | the peak sprouts stone feet and dives into the clouds |
| [`isle`](#the-falling-island-at-五行碎层) | the red streamer above the eastern gate of 天陨坑 in 五行碎层 | hold the view still | an island falls through a crack and reappears below the falls |
| [`cranes`](#the-two-cranes-in-杏临谷) | the long bridge below the falls at 湮丹宗 in 杏临谷 | tap either crane as the pair circle the rock | a stolen fruit drops into a traveller's basket |
| [`fishing`](#fishing-outside-jiankang) | the willow downstream of 建康's south-west arch | tap the red float as it dips | the angler reels in one of seven catches, sometimes another angler |
| [`caravan`](#the-caravan-at-the-western-pass) | the pale road above the sandfall north of 庚金剑冢 | tap a moving shadow | the camels and their shadows trade places |
| [`ferry`](#the-empty-ferry-黄泉冥河--无人摆渡) | the east bank of 黄泉冥河 opposite the ghost in a red scarf | tap the hull or lantern as the ferry arrives | three reflections board the ferry and leave their owners behind |
| [`tails`](#the-tenth-tail-青丘国--第十条尾巴) | the bamboo grove north of the white halls of 九尾天狐族 in 青丘国 | brush or drag through the pink mist | a tenth tail follows the hand |
| [`practice`](#sword-practice) | the ledge left of the old pine below the falls of 蜀山 | wait for the floating peak to settle | a pupil tries to fly a sword across the valley |
| [`woodcutter`](#the-rusty-sword-庚金剑冢--锈剑寻主) | the ford above the lantern bridge at 庚金剑冢 | watch the path on the far bank | a sword offers its hilt to a woodcutter who plants it by the stream |
| [`peaches`](#the-peach-grove) | the path behind the blue roof east of 桃花宗 | hold the view still for the fall of a petal | two young cultivators grow old together |
| [`dunes`](#stars-under-the-sand) | the sunlit ridge on the south rim of 无垠沙海镜像 | sweep quickly between the pavilion and the black rocks | the sand parts to reveal a patch of stars |
| [`ghosts`](#the-wrong-way) | the west bank below the white lilies at 黄泉冥河引 | follow the red scarf | one ghost runs against the procession as the others step aside |
| [`footprints`](#footprints) | the snow shelf above a shard of ice on the west coast of 北冥雪原 | wait for the first print, then pan left past the edge | the tracks continue in mid-air until snow fills them in |

## Encounters

Every hidden scene is an **encounter**, from the traders under the tree to the ice breaking over the army.
[The encounter list](src/ui/art/encounters.ts) gives their paint order and the outlines of fixed targets.
[createEncounters](src/ui/render/encounters.ts) builds one instance per id for the open map.
Each instance supplies only the [callbacks](src/ui/render/encounter.ts) it needs.

- Keep progress that must outlive the graphics device in the encounter. For example, the lake remembers its
  reflections and the ridges remember which crests have been touched. Each graphics session calls `mount` again
  to obtain the [drawings](src/ui/render/drawings.ts) and their device resources. Set `still` on an encounter
  whose resting picture should also appear with reduced motion.
- A drawing can ask for pictures (`needs`), place cutouts (`lay`) and draw below, within or above the scene
  (`ground`, `paint`, `over`). The `weather` callback draws in front of the scenery, just before the land's snow, leaves or sand.
  Use [inSight and watchPath](src/ui/render/walkers.ts) for a scene that begins
  when the reader comes close or holds the view still.
- A moving figure answers through `under` using its last painted pose. A fixed target can refine its outline with
  `part`. The same input path handles both. A drawing can also respond to `approach`, `brush`, `lift` or `drag`.
  A brush can return a hit to play the same action as a tap, as on 青音湖.
- Something can be held. `holds` says after how many seconds a resting finger or the mouse takes hold of it. From then on that
  finger moves the camera no more, and the click as it lifts off does nothing else. The press says that it is `held`, and
  `loosen` whether the hand was lifted or lost to a second finger, another window or the edge of the picture. One that moves
  before pans as always, and a quick tap arrives as an ordinary press. Only the page knows how a touch has ended, so
  [the gestures](src/ui/stage/gestures.ts) tell the map of it with `grasp` and `loosen`. A course that `covers` the map sets
  down what is held, and a finger that is on it at any time does nothing more until it has lifted off.
- Say what it takes to find it, as [below](#finding-an-encounter), and without an outline also its `sight`: the ground from which it can begin.
- For a timed action, attach a [Course](src/ui/life/course.ts). A press starts it by default. A custom `press`
  can wait for more gestures or react during playback. The [stage](src/ui/stage/runtime.ts) advances the clock
  when resources are ready, lends the camera for a shot and updates the land when the action ends. Each encounter owns its
  own timing decisions and handles cancellation or completion through `end` when needed.

### Finding an encounter

The first time an encounter plays to its end, a slip on the full screen tells its name, and its star lights up on the
[star chart](src/ui/chart/chart.tsx). The encounter decides what counts as finding it:

| It has | Found |
| --- | --- |
| a `course` | once a playback has run to its end. Most wonders are found like this |
| a `course` with `discovered` | once a playback has for which that holds. Only the ninth moon counts on 青音湖 and only the third quick tap on the rabbit, and a stone that was hardly lifted does not |
| no `course` | when its drawing calls `discover`, which comes with its [palette](src/ui/render/painter.ts). It may do so in every frame. One with a course can as well, if `discovered` never holds |

A drawing that tells of itself waits until all it has to show is over as well: the fruit has landed in the basket, the sand has closed, the first guest is at the counter of the market,
the woodcutter has shouldered his load and turns to go. What a hand has done there is forgotten once the scene is out of sight, so that nobody is told of an end that they have not seen.

The [runtime](src/ui/stage/runtime.ts) counts each encounter once for one open map and tells the page with `onFind`, which
[keeps it in the browser](src/ui/chart/finds.ts) at once. The page shows one slip at a time. While a shot has the camera or a scene covers the
map (`onShowing`) none comes up, and one that is there makes way. So nothing ever lies over what is being shown.

**The minimap has no encounters.** It is to find the way by: nothing on it answers the pointer, no scene begins, nothing is
found and it has no way to the chart. A course that has begun on the full screen plays to its end and counts,
and its slip waits until the map is back there. A scene without a course is out of sight then, and starts afresh. The same goes for the map under the open chart. [The map](src/ui/stage/map.ts) alone decides that
(`isAttended`): a hand then reaches no painting, and every frame is `passing`, as on a flight. A drawing only has to heed that, which `inSight` and `watchPath` do.

**The star chart** draws every encounter as a star of a [real constellation](src/ui/chart/sky.ts). A new encounter needs a star there and a name,
a place and a hint in [the catalog](src/ui/chart/messages.ts), which the local preview reads as well. *Go there* has [the camera](src/ui/stage/camera.ts) `meet`
the `sight` of the encounter or its outline, near enough for it to answer or to begin, even on a phone.
[A test](src/ui/stage/finds.test.ts) plays all of them by script and expects each to be found once, at its end. It also has those without an outline begin where
*Go there* leads, and measures the others from there.

Only transforms and opacities move on the chart and the slip, so the compositor plays them without the page. The [slips](src/ui/chart/slip.tsx) keep their state to themselves,
so that React has nothing to do for the rest of the map as a scene sets out. Measure both over the running map after a change.

## Wonders

A **wonder** is an encounter hidden in the painting that the reader can wake. It has no name, mark or button on the map. Waking one leaves the reader's
choice of places and the gallery filters alone.

**Finding a wonder.** The pointer becomes a hand where a wonder can wake. A name or mark comes first, as does a place in
front of it unless that place itself wakes the wonder, as the spire of 星辰塔 does up close. The default threshold is 110 CSS pixels across.
A small figure can set its own threshold with `meantFrom`. A figure that first appears under a fingertip gets
extra room for touch along its outline. Once awake the scene runs to its end, even if the reader turns the phone.
A still map shows the painting alone.

**The camera belongs to the reader.** A [course](src/ui/life/course.ts) can specify a camera shot with four times.
They mark when the camera sets out, arrives, turns back and returns to the original view.

1. Large scenes use a shot to show the whole action. These are the veins, the city, the monk, the Kun, the deer, the army,
   the web, the explosion and the duel.
   Small scenes play where the reader found them. The feather and the desk have their own paintings and need a close view every time, and the rift is flown through.
2. [`closestAt`](src/ui/art/index.ts) limits magnification for both the reader and the camera. A shot with its own painting supplies its density in `paint`.
   An encounter can lay finer ground of its own over the tiles. A reader comes closer to it only if it is listed in [`BEDS`](src/ui/art/beds.ts), and beside it only for as long as it stays in sight.
3. `shotFor` gives the camera to a scene on its first playback in this map. Only the feather, the desk and the rift set `always` for repeat shots.
   The [runtime](src/ui/stage/runtime.ts) counts an encounter once its clock advances. Cancelling while the first frame loads leaves the shot available.

Dragging, zooming or visiting another place takes the camera back at once. Folding the map clears the playback history.
Only [the login](#the-rift-in-the-northwest-wall) takes it elsewhere, which nobody sees while it covers the map.

**How one is built.** Each has a module of its own name in every part of the map:

| Module | Says |
| --- | --- |
| `art/<wonder>.ts` | where it lies: the line around it, the ground of its pictures, and whatever was traced on them |
| `life/<wonder>.ts` | what happens when, in seconds since the press, and its `Course`: how long it lasts, whether and how the camera goes with it, and how it shakes and darkens the ground around it |
| `render/<wonder>.ts` | its painter: which pictures and films it takes at a moment, and what it draws under, into and over the land |
| `render/shaders/<wonder>.ts` | any shaders of its own, by the pipeline that draws with them (`STAGES`), which `wonders.ts` puts together. The monk and the rabbit share `poses` in `monk.ts` |
| [`tooling/<wonder>`](tooling/README.md) | the programs that make its art |

To add a fixed target, give it an outline in `TARGETS` and register its encounter with `createEncounters`.
The art tools read the same outlines as `WONDERS`. Some effects reach beyond the encounter itself.
The ground over the deer breathes and swells in the scene shader, and the wind over the city blows against the weather.
Move the name of its land if that stands on the drawing (`LAND_NAMES`).
**The programs that make its art come with it**, so that it can be changed later.

**Land changes.** The [encounter runtime](src/ui/stage/runtime.ts) owns the land for one open map.
The deer, the army and the explosion have replacement land, listed in [CHANGING](src/ui/art/lands.ts). During a shot
the drawing describes the transition with `lies`. A shot cancelled before playback leaves the land untouched.
Switching between the minimap and full screen keeps the land. Folding the map ends the instance.
Opening it again starts with the original land.

All combinations share a base index of tile paths. The first view of a square computes its geometry and
edge mask. Each land adds its replacements from `art/changed/<id>` and recomputes neighbouring masks
where it fills a gap. At coarse levels a joint replacement in
`art/changed/<id>-<id>` takes precedence. The same state selects the motion maps, zoom limits and hit outlines.

**What is loaded when.** At rest a map loads only what of a wonder belongs to the picture that it shows (`asleep` of a painter), and no larger than that. What answers the pointer comes
with the pointer. What is large comes only for a reader who stays over it for 0.7 seconds or presses it, as fine as the camera will show it, and so do the pipelines that draw it. Its time then goes by
only as long as that is there (`Pace` in `life/course.ts`): it waits for what is on its way or has fallen behind, and the ground that it shakes stands still with it. The map goes on, and after half a
second it answers the reader as always. Where something cannot be had without which it cannot begin, it goes back to sleep and the camera flies back.
Sheets are painted finer than the map shows them, so they are loaded only as large as the view needs (`fitted` in `render/contents.ts`), and once more when the reader comes closer.

**Films.** What is too much paint for a browser to draw was drawn before: the sea of the Kun, all of the deer, and the ice that falls off the army. `FILMS` in `art/films.ts` lists these films, and `render/films.ts` plays every one
of them: the first of them loads first, the browser decodes a few pictures ahead beside everything else (`VideoDecoder`), and begins while the rest of the file is still on its way. The map has
the clock and asks for the picture that is due, so whatever goes with a film keeps to it.

- A codec knows no cover. So every picture is a sheet: the colours on one part of it, and on others how much of the map they cover and what else a shader has to know of each spot, all of that in
  green, which a codec keeps best. `SHEETS` says how a sheet is laid out. The shaders read it by that (`render/shaders/films.ts`), and the programs in `tooling` write it by that.
- Every film comes in AV1, and in HEVC for Safari where the graphics card knows no AV1, and each of them in two sizes: a phone loads about a third. A browser that can decode neither never wakes
  what is filmed: a press goes to the land. That is found out only once a film is wanted.
- The graphics card reads each picture where its decoder left it (`webgpu/screens.ts`). **Do not make a bitmap of it, and do not copy it**: Safari takes a bitmap through the processor, and Firefox
  copies none into a texture at all. A picture is kept no larger than the canvas shows it, and only the one or two that show are kept.
- On that way a browser converts colours from what a film says they are, and would bend the numbers. So **a film has to be marked as sRGB with the primaries and the matrix of bt709** (`COLOURS`), in
  the file as well: `ffprobe` shows `bt709,iec61966-2-1,bt709`. Otherwise the deer grows a little lighter or darker where a painting takes over from it.

### The nine dragon veins

The capital of 大周仙朝 stands where the nine veins converge. Zoom in until the ridges outside the walls are clear. A thread of gold
occasionally shows in the west or east pass. Touch a crest to send light towards the walls. Its seam stays lit and other ridges glimmer
in turn. Touching it again repeats the pulse. The walls and the city still choose Luoyang.

On the third distinct ridge, in any order, the wards darken in turn. The first time, the view draws back as all nine currents run inwards and follows
them under the walls. The ground beats once. The lit ridges belong to this open map and survive panning and zooming. If a drag interrupts
the wait for the paintings, the first two stay lit. After the shot all nine can be found anew.

The nine paths follow the crests and watercourses of the original painting, and each dragon takes its shape from the slope. At the far wall a fork of rock suggests a pair of horns. On the near slopes the
viewer looks down along overlapping plates of stone. The original tiles stay in place. [The programs in `tooling/veins`](tooling/veins/README.md) find the light in the paint and cut out the stone.

- At rest only the western and eastern passes need light. They share `veins-hint.avif`, two rows cropped from the light map at the same resolution (`VEIN_PASSES`).
- The [nine exposed crests](src/ui/art/veins.ts) guide both touch and the small crops of light. The second ridge prepares the rock faces.
  In `veins.avif` red holds seams picked out of the painted rock, green the light diffused around them and blue
  the order in which the current reaches each spot. The water and lamp maps of the land tell the shader where the gold goes under a stream and where each window shines.
- In `veins-stone.avif` the nine outcrops were painted over two local studies of the same hills, cut along their contours and feathered into the old stone. The sheet covers the centre half of each axis of
  the light map. The lamps go out only once both sheets are there, for nobody is to wait in the dark.

### The buried city

Southwest of 须弥山 the road runs out among broken pillars. A press brings the stones back into their courses, then the palace, markets and towers return, and the streets fill for two and a half seconds in the evening
light. A gust sweeps the city away. One window under the eaves of the half-buried eastern tower stays lit a little longer, a small light far off in the dunes.

The two paintings follow a plan drawn over the same crop of the dunes. Soft masks join them to the original ground at every scale, leaving the tiles alone. [The programs in `tooling/city`](tooling/city/README.md) make three sheets of them, which share the coordinates of `CITY_SHEET`.

- `city-ruins.avif` holds the exposed stones and paths from row 320 through 831. Only this inset loads at rest.
- `city-time.avif` loads under the pointer. It records when each part returns in red, the cast shadows in green and the distance along them in blue.
- `city.avif` holds the restored city, and below it eight steps of each traveller and pack camel. The stones in `render/city.ts` take their faces from this sheet and their arrival times from the same map as
  the standing walls.

A press asks for the restored city and prepares the masonry and the travellers on successive frames. The first stone waits for the sheet, whose paint then fades in. The last airborne grains still take
their colour from it. Once they settle neither of the two sheets needs to stay.

### The monk at 大雷音寺

Follow the long stair down from the gate of 须弥山 to the bend beside the golden trees. A pointer over the monk or a tap on the paving stirs the leaves.
Three presses in succession wake him. He looks up and sweeps once towards the north-west before the eyes of the reader, wherever these are. The first time the camera then draws back far enough to see the sand
going the way of the broom and comes back in time to see him lower his head.

- [The drawings](tooling/monk/README.md) share one sheet, `monk.avif`. The closer view of the steps, `monk-gate.avif`, fades into the ground under the same light and mist.
  Both stay as they showed when he was woken, through the wide shot. No film is needed.
- `sweptAt` turns the ground sand and the foreground grains together. The wind lifts longer plumes from the dune lips traced in `CRESTS`.
  `createKnocks` in `life/monk.ts` counts presses on the monk, so a second click elsewhere still zooms. The first two leave the camera alone.

### The dragon of 南离火洲

What died long ago has to look as if it had been there before the map was drawn. So it is a ruin, and never a model of itself:

1. Its form was built as plain geometry and seen as the map is seen, so that its size, its bends and its foreshortening are right.
2. `gpt-image-2.6-sunburst` drew over that what ages of wind, ash and lava have left of it. This is only the design. It has a grain that the next
   model would take for a weave and paint as one, so the grain was taken out first.
3. Dunes were laid over it by hand, and what they cover is gone. Where a stretch still looked regular it was taken away, the old ground came back,
   and worn pieces from the finished parts were laid there one by one: turned, sunk and with gaps.
4. `gemini-nano-banana-3` finished it window by window, with a finished part beside it to go by. It leaves everything else where it is to a fifth
   of a pixel. The windows were laid back and joined like those of a repair, and only what changed was added to the painting.
5. In the maps lava and mist were held still wherever bone or dune lies now.

What is left in so old a ruin is faint. So its fire stays on the bones, low and slow; it throws no sparks, nothing leaves the body, and the bones never move. While nobody is there a faint glimmer comes into the
eyes now and then.

`art/dragon.ts` says where its eyes are and along which edges of bone fire stands, `life/dragon.ts` how late the fire gets to a spot. Each fire is a light on the bones and flames over it, from four pictures:

- `glow` is the skull as `gemini-nano-banana-3` painted it with its eyes alight, cut down to what this changes: the hollow, the cracks and the edges
  that face it. `lit` lets it creep out from the depth of the eye. It is there wherever the skull is in view, so it covers the wait for the others.
- `embers` is the light in all other bones, painted and cut out in the same way. Where bones are gone, threads of light draw them, which flash up as the
  fire passes. Under it, in the west, lies a small map: how late the fire gets anywhere, and how much of the light there belongs to what is gone.
- `eye` and `flames` are fires that were worked out in three dimensions, frame after frame on one sheet (`FIRES`): the one in the eyes, with the skull
  before and behind it, and one along an edge of bone that comes round again. Red is the root of their light, green their heat and blue what burns
  farther back. Cells under the frames say how the fire moves, so the shader can draw what burns along from one frame to the next, and fifteen frames a
  second are enough. `blaze` plays the first over the skull. `flames` lays the second along each edge, straight up however steep that is.

These fires are sheets and no films, because they come round again and are small enough to be there as soon as somebody points at them.

### The Kun

A few strokes show through the water off the cape. After a press the Kun breaks the surface, rolls over the northern peaks and dives into the sea off the western cape.

The silhouette was drawn by hand against a crop of the coast. An image model painted the creature, and [the programs in `tooling/kun/body`](tooling/kun/body/README.md) lay it on two sheets. The tiles, the sea map and the clouds are unchanged.

- `kun-deep.avif` holds the shadow in red and the few glints on it in green. This is the only sheet that the Kun needs at rest.
- `kun.avif` wraps the side and crown paintings around the body and holds the crest, pectoral fin and flukes separately.
- `kun-breach` and `kun-dive` are the films of the sea from which it leaps and of the sea into which it dives.

`life/kun.ts` gives the poses, the camera path and when each film begins (`WATERS`). The head, back and tail turn at different times along a spine of fixed link lengths, and the fins turn at their roots. The
first press builds the meshes in steps during the stroke under water. While the first film has not come the Kun waits there.

**Its sea is designed wave by wave.** [The program in `tooling/kun`](tooling/kun/README.md) draws every picture of it anew, in the strokes of the map: the crowns through which the Kun breaks, the ring of waves that
it leaves behind, and the burst after its dive. The sea under them has a body too: it swells up over the head, sinks where the body goes down, closes over that and rolls away. **The program does not know the leap**: after a change to that its waves have to be designed anew by hand before both films are
made again, or the water no longer fits the body. Besides its colours a sheet tells of each spot:

- How much of the map the water covers. Between two rags of foam and in the strokes at its foot one sees the sea of the map, whatever that shows there: clouds from afar, none from close by.
- How far it lies within what is before the Kun. All of the water is drawn first, then the Kun over it, and then what is before it once more. As a distance this keeps a crest as sharp against the fish as the
  screen is, at every zoom.
- The way of the water to the next picture. The shader carries each of two pictures along by that to where the water is now, for a film has 30 pictures a second and a screen shows many more. Where one wave
  passes another only one of the two shows what is seen there now, and the sheet tells which.

### The beast under 东极青木域

**What it is.** Roughly a deer, and no animal: a range of earth and rock that comes up out of the ground. The top of its head *is* the ground, so only there anything grows.
While nobody has woken it, two ridges with their spurs hint at its antlers, and a little lake lies over its eye.

**What it does.** The land over it rises and sinks with its breath, the streams around run fuller as it breathes out, and now and then a flock leaves the trees. When a
reader comes near, the wind falls silent, birds start up, rings run over the lake, and under the water a deep green opens with a rift across it. After a press it grows dark, the
ground swells and tears open along its back, and clods of forest lean over to both sides. What comes up between them is the top of its head: the ground itself, with a wood and a lake on it. Two old trees grow out of
that as its antlers, and neck, shoulders and back follow under falling earth. Its leg breaks through the coast, which leans over and goes down into the sea piece by piece, and the lake in its eye spills over and falls. It looks out over the
eastern sea and shakes pollen from its crown, which drifts along the valleys. Then it lies down as any heavy animal does: it draws breath, its foreleg gives way, its breast follows and strikes the ground, and last it lays down its
neck and its head, chin in the sea.

**After the deer settles**, the coast is broken, the old lake is dry, and the beast lies there as a mountain of bare rock, which is nothing but its own body. From the changed land it can be woken
again and again. Then it breathes in, lifts its head out of the sea, gathers itself and gets up.

**It is one body, and nothing else moves.** The mountain that sleeps there, the beast that stands, and all that lies between them are the same stone on the same joints. It is never exchanged for another picture, never
built up out of pieces, and never faded in or out. Stone only ever falls: the one time that anything goes up besides the beast is when it lifts the forest off its back as it breaks out. The ground gives way under its
weight and goes along a little as it gets up. The land around it changes while the beast, dust, rock or water hides that very spot.

**Nothing so large moves without dust, and dust hides the seams.** It bursts out of every crack that opens, fills the holes, breaks out along the line on which the body goes into the ground, rolls away from under it where it strikes, and
hangs about the joints in which stone grinds on stone. So whatever could give the movement away lies behind it. The valley before the beast fills with it, and the range on the near side cuts it off, so that it belongs to the land. At
every moment at least three quarters of the beast itself are seen.

A film gives way to a picture, and a picture to a film, only while it is at rest: the new one comes over the old one, and only then that goes from under it (`HANDS_OVER` and `filmsOf` in `life/deer.ts`). Both at once while it moves
would show every branch twice, and neither is left out, for at its soft edge one sees through to what lies beneath.

**How it is moved.** The beast is filmed and the land is not. The map paints the land as always, lifts it where it swells, and lays the beast over it:

- The films `deer-rise`, `deer-lie` and `deer-wake` (`SCENES`) hold the beast, the clods of forest that it throws off the first time, its dust, the surf around its leg and chin, and the water that runs down its cheek.
- `deer-standing` is the beast between two films, finer than these.
- `deer-open` and `deer-asleep` are the land without it: with the foam around the leg on which it stands, and as it was before it stood there.
- `deer-times` says when each spot of the new land takes the place of the old one: in red while it rises for the first time, in green while it lies down, in blue while it wakes again.

**The films were made over a ground that swells exactly as `SWELLS` says**, so neither can change without the other. [The programs in `tooling/deer`](tooling/deer/README.md) make them anew.

**How it was painted.** `gpt-image-2.6-sunburst` drew the design. For everything that shows, the old ground was smoothed and the lines of the rock were drawn by hand before `gemini-nano-banana-3` painted over them: the
beast as it stands. That painting lies over real volume, which has a back that bends at the loins, a neck of plates that slide over each other so that none of them ever stretches, and a leg with a hip and a knee. All three films are
that one body in motion. Where it comes to rest its neck, its throat and its leg were painted once more, and this paint belongs to the same pieces of stone. The ground that it throws off is its own painting in some hundred
clods that fall as a simulation of their weight says. The dust is no simulation: every billow of it was given a place, a way and an end. What stands before the
beast, such as a great tree, the crests and the pillars of a ruin, was outlined by hand and stays before it at every moment. How all of that is done, and what was learnt on the way, stands
with [its programs](tooling/deer/README.md).

### The host in the glacier

**What it is.** Five hundred years ago the demonic sects marched on 北冥雪原, and 瑶汐 of 广寒宫 froze a million of them within a single moment. They still stand in the ice where the snowfield falls off towards
中央神州: rank behind rank up a steep wall, all spears raised, three torn banners before them, and the foremost of them a spear's length below the edge. While nobody has touched it that is one glacier among others. Only who
comes close finds dark streaks deep in the wall, slanting upwards and spaced far too evenly: the spears of two of their ranks.

**What it does.** The wind drives snow over the wall. When a reader comes near it blows once and lets go of the ice, and a patch of that gets clear until a banner is seen in it, with helmets and spears below its pole. As the
pointer leaves the wind comes back and covers it. That is a clue and changes nothing. After a press a fissure runs along the edge of the snowfield, some lumps break off and roll down over the ice, and then the whole front goes, the
middle first: pillar after pillar leans out and is lost in the snow that it throws up. That rises until it hides the wall and what lies above it. The camera goes into it, and when it clears the first banner is right before the reader.
Then the camera draws back, slowly, past the second banner and the third, until all of them are seen.

**In all of this nothing of the host moves**, not a fold of a banner. What falls is the outer ice, and what holds them never breaks. So the land has a gap there from then on, with ruins of ice at its foot, and the wind drives snow
over that as it did before.

**Later the cold in the ice answers.** Under the pointer the snow parts and a cold light gathers in the ice, and the blades near it catch that as iron does before a
lamp. A press lets go of it: it runs out from there between the ranks, blade after blade flashes and is dark again, and the faces on the banners wake for a moment. Where it comes to the edge of the snowfield loose snow trickles down the
wall. After five seconds the wind has closed over all of it. It is light and snow that move, and still not one of the host.

**How it is moved.** The map paints the land as always, and lays over it what falls:

- `army-fall` holds the ice in its slabs and blocks, their shadows and all of the snow. It begins 0.6 seconds after the press.
- `army-bared` is the land behind it. `army-times` says when each spot of that takes the place of the old one: where a block stood as soon as that goes, and everything else once snow hides it. After 7.3 seconds snow hides
  everything (`FALL.hidden` in `life/army.ts`). There the tiles of the changed land take over, which are fine enough for the camera to stop right before a banner. They are asked for long before that.
- `army-glimpse` is the piece of the same wall that one sees through the ice. The shader (`CLEARING`) lets the ice get clear where it is blue, and keeps the snow on it, so the glacier stays what it was. First only a shadow falls into
  it, and then one sees what throws it.
- The snow in the wind is no film: a thin veil and two thousand flakes, each of which follows from its number and the time (`DRIFT` and `FLAKES`). The quick ones
  among them only show in a gust. A scene takes the wind over from the one around the pointer and gives it back in the end, so nothing jumps for a reader who presses in the middle of a gust (`driftIn` in `render/army.ts`).
- The light needs no picture and no film, so nobody waits for it. `GLEAM` lifts only what is painted there: the blue of the ice, but not the men before it, so that one sees every rank by its outline, the fine edges of armour, and the red
  of the banners. `GLINTS` lays it on every single blade: `art/army-spears.ts` knows where all of them are, for the painter kept each where it had been laid out. A press starts it where the reader touched the wall (`pressed`), and
  `LIGHT` in `life/army.ts` says how fast it goes.
- The snow that comes loose (`LEDGES`) is no film either. Every bit of it keeps its place among the rest as it falls (`TRICKLE`), so what one sees somewhere follows from when it left the edge, and it never slides as a picture would.

**When what happens stands in `life/army.ts` alone.** The film was made by these numbers, so whoever changes `FALL` or `FALL_FROM` has [the programs in `tooling/army`](tooling/army/README.md) make it anew.

**How it was painted.** `gpt-image-2.6-sunburst` drew the designs. The glacier was made wider and the wall painted by `gemini-nano-banana-3`, over ice, ranks and ruins that had been laid out by hand: a painter asked for a million soldiers paints a crowd, so 2,668
of them were put into their places one by one, and all others are the dark behind them. The ice falls along the very clefts that are painted in it, so every slab is a pillar of this glacier with its own light on it. How the slabs go was designed, and only the lumps
and splinters fall by their weight. The snow is made of towers and rolls that each have a place, a way and an end, as the dust of the deer is.

### The alchemy house in 杏临谷

Follow the ridge east of the chained tower of 湮丹宗. The lone house between it and the pine already stands in the tiles.
Zoom in and press the smoking roof or the herb terrace. A [small inset](tooling/alchemy/README.md) resolves the house
nearby. Only a lingering pointer or a press asks for the rafters, the tiles and the disciple.
The clock of the wonder drives the blast, the two seconds of silence and the jump that sets the roof straight.
The house stays as it was, ready for another batch.

### The nine moons of 青音湖

At 青玉宗, look just west of the mark, where rings already spread from the middle of the lake. Pass the pointer across any moon or tap it.
Only a reflection answers. A stroke counts even between pointer samples, at most once while the water is disturbed. The camera stays with
the reader, and the count lives only on this open map. With reduced motion just the first moon shows.

The moons share a draw. The water breaks their light into short strokes and the painted wakes shine through them. WebKit can hold up
the map while it compiles several pipelines together, so one is prepared as each of the fifth through eighth reflections settles.
Only the eighth stroke calls for the [carp's sheet](tooling/moons/README.md). The fish's shoulder follows an arc, the head leads
the turn and the tail follows it. Each of the eight lights lifts from its spot on a curve ending at the moving lip.
Drops carry part of the velocity of the joint beneath them when they leave the scales.
The first reflection never leaves its place.

### The web in south-eastern 东极青木域

Follow the grey peaks east from 五色谷. Just before the river loops around a wooded hill, rain crosses the pass. It shows only the wet stretch of the web.
The drops hang from the same curves as the silk, slide downhill and fall from the low points. Neither the rain nor the web needs a picture of its own.

A press stays at its spot on the ground as the camera moves. From the nearest knot, `weave` in `life/web.ts` measures the way along the silk to every other knot.
The two ends of each strand tell the shader which way the tremor reaches any part of it first. A second, weaker tremor starts where the claw touches the rock again.
Only the leg has a [sheet](tooling/web/README.md). It loads on a lingering hover or a press while the first tremor is on its way.

### The forgotten tenth storey of 万宝楼

Keep the top of the nine-storey tower in a close view, with space above the gold spire. When lightning
flashes in the valley to the right, press the amber window just above the old eaves. There are about
seven seconds to do so. A late press still leaves time to see the whole gesture. Miss it and the
spire stands alone until the next flash.

The valley catches the light of a strike on the map's [storm timetable](src/ui/life/storm.ts). The first
one after the view settles and the room is ready reveals the window. Only then can it take a press.
The [drawings](tooling/tenth/README.md) share the spire and roof tiles of the nine-storey painting.

### The bargain at 万宝楼

Follow the stairs down to the lowest row of shops. Count two pale awnings from the left and look
for a customer in white holding up one finger, then two. Tap the stall while the shopkeeper shakes
his head. Keep watching the low gold ridge after the two disappear behind it.

The [drawings](tooling/bargain/README.md) follow the counter and the roofline. The shop takes a tap
at any time between chases. The window at the top of the tower still waits for lightning.

### The frozen sunset (北冥冰川 · 冰封的日落)

North of the [footprints](src/ui/life/footprints.ts) the coast folds around a dark inlet. Zoom in and tap the amber sun in the blue wall at its head.
The ice needles cut into the disc, the last arc sinks behind them and the snow loses its colour.
Only then does a faint sun form in the ice again. A still map keeps that first view.

The [two studies](tooling/sunset/README.md) of the bay and its ice sit below the moving mist, water and snow. A lingering pointer or a press
loads the light map. The fractures stay fixed while they bend the light of the moving sun. Only the slopes facing it
catch the gold, and the reflection ends at the two spurs that enclose the bay.

### The fox cub in 青丘国

At 九尾天狐族, follow the water south to the stream that runs out between two banks of peach blossom. Zoom in on the
round paving beneath the pine. The cub sits between the trunk and the stone lamp. Tap it once for each try.

The cub waits with its two tails, then in its shoes, for as long as the reader likes.
The third time it discovers its ears, takes a tail in both hands and dives into the flowers. A single tail comes out
again. The cub keeps waiting through a small pan. Once the terrace leaves the view or fades into the distance, the next visit starts with a single tail.

The [drawings and the edge of the blossom](tooling/fox/README.md) share a sheet. Each wish stirs the same petals that
fall over the lake. Only the little seated fox loads on approach.

### The rabbit at 广寒宫

Look to the right of the trunk, on the short bridge between the low pavilion and the tall one. Follow the falling flowers
to the mortar. Press the rabbit once and keep the pointer there. It looks straight at you until you leave. On a touch
screen it goes back to work by itself. Press three times in quick succession and it pretends to be a stone.
Watch for the eye under the rim just before it gets up.

The [drawings](tooling/rabbit/README.md) share one small sheet. A flower already loose finishes its fall even when
the pestle stops. The next flower waits for the first blow after the hand leaves. The reader keeps the camera and the
choice of place throughout. With reduced motion the rabbit sits still with both paws on the pestle.

### The snakeskin at 碧玉温泉

At 柳蛇族, follow the near bank to the low pine. Just to its right, a pale skin lies across the white stones with its tip in the water.
Tap the skin. The snake slips out between two tufts of grass and backs away with it. Watch the water behind the small island after the last scale has gone.

Both skins carry the [same drawing](tooling/shed/README.md). The little one follows the snake's lip. The two edges of the larger one
rise separately, with the rocks and branches in front of them. The water ahead of the ripple briefly shows the still painting.
The larger snake never appears. With reduced motion only the grass and the scrap remain.

### The cleft waterfall (昆仑神山 · 一剑断瀑)

Follow the water south-east from the round pool of stars to the last drop before the pines. Just west of the lone pavilion,
two thin cascades flank a broad one. Zoom in and tap the cold glint halfway down the broad curtain.

As the last threads run out, the [wet rock](tooling/falls/README.md) shows through. Water piles up along the cut until the middle gives.
The ledge splits the returning sheet and the spray rises behind the pines.
On a still map the original water remains unbroken.

### The hundredth storey (星辰塔 · 第一百层)

Follow the white tree of 广寒宫 north to the tower. Come close to its tip. The snow falls past six stars that stay where they are.
Tap the silver needle below them. A shadow climbs above it, then the stars trace the balcony, the arches and the roof.
A sliver of night separates the pendant under the balcony from the old needle. Watch the eaves after the lantern goes out.

The [drawing and its light map](tooling/hundred/README.md) load only on a lingering hover or a press. Snow passes in front.
The tower keeps its usual mark and selection. A still map keeps the original painting.

### The drift bottle off 蓬莱仙岛

Below the southern arch bridge a white tree grows on a rock of its own. Zoom in just south-east of the rock.
Tap the red-tied bottle where the white line of a wave breaks against it. The cork falls back into the sea.
A paper crane rides the wind up the face of the rock, brushes past the blossoms and settles on the sill.
After the last fold a lamp burns behind the wooden lattice.

The [paintings](tooling/bottle/README.md) leave the surf to the map. With reduced
motion the bottle stays corked and the window dark.

### A feather in the weak water (玄冥仙域 · 弱水沉羽)

Zoom in below the palace. To the right of the bridge with two arches, steps lead straight down to the water.
Follow it to the first bend, just above the pine that leans out from the right bank. The white feather turns
under the pointer. Tap it once. The shaft slips under first, leaving a few beads of air behind.

The [close painting](tooling/feather/README.md) keeps both banks in front of the long descent. The camera
goes down with the feather every time, for the ruins and the hand cannot be seen from the map. On a still map
the feather rests on the water.

### A star for the young ape (万妖山脉 · 神猿摘星)

At 神猿族, look up and left from the bridges to the red and gold seams on the main peak.
Zoom in on the single red spur between the hanging roots of the pine and the two grey teeth.
The little ape stands on tiptoe and jumps three times. Tap the ape.

The index finger appears first behind the ridge. It closes against the thumb, lifts the star a little
and lowers it into the two waiting palms. The cheek and the ore catch its light. The hand slips back
into the cloud while the little ape draws the star to its chest. The place and its selection stay as they were.

Only the [small sheet](tooling/ape/README.md) loads on approach. With reduced motion the ape
looks up at the star and the great hand stays behind the mountain.

### The unfinished map (界壁之外 · 画不完的地图)

Follow the south-eastern cape of 东极青木域 out across the blue arc. Keep the cape at the upper left and
look for a tiny lamp in the dark at the lower right. Each time the unattended brush touches the scroll,
a pine-covered rock comes into being off the cape. When the ink recedes the sea is empty again.

Press the brush. One line runs from the wrist around five fingers. A blue sleeve rises through the ink
and the fingers take the right roller. A red cord binds the scroll. As the camera draws back the paper
opens for another stroke. With reduced motion the brush rests above a dry page. The [drawings and replay](tooling/desk/README.md)
use the same world coordinates for the patch of water on paper and the island in the sea.

### The glutton coffer of 陨圣乱墟

Follow the giant ribs down to the hall with the lit windows. Under the third rib, beside a crooked board that says
勿开, a pair of boots dangles from the mouth of a red chest. 温小暖 has climbed in after the gold again. Her elder
sister 温月清 waits next to it with her hands in her sleeves. A pointer makes the boots stop and the fingers drum.

A tap wakes them for half a minute. An arm works its way out with a coin and the tongue takes it back. The sister
pulls at the boots, gives up, slaps a talisman on the lacquer and walks off without looking back while the coffer
swells and bursts open behind her. The girl turns a somersault over her head. Then every coin rolls home by itself,
a thread of gold light shows under the lid, and the round ends where it began.

- [`life/chest.ts`](src/ui/life/chest.ts) is an exposure sheet, as for a drawn film: which of the 329 drawings is seen
  for how many twenty-fourths of a second. Nothing is blended and nothing is bent. Only the way of the sisters, the
  somersault and the coins follow the clock of the screen.
- `ground` lays the [repainted turf](tooling/chest/README.md) under the light and mist of the map. The blades before
  the paws hide them, because the shader lets that ground show through.
- The boots go on swinging from the drawing with which the scene ends, and so does the breath of wind in which the
  sister stands. Pressing again plays the same round.

### The explosion over the river bend

East of 神都洛阳 a ridge with a small pavilion looks over the river. On a ledge at its western end 苏灿灿 waits beside a sword
that is far too large for her. A pointer makes her look up and point at herself: watch this. Nothing else gives her away. Grass
has long grown over the burns of her earlier attempts on the meadow beyond the river, and only from close by is it a little drier
there.

Tap her, or the glint at her feet. She heaves at 修罗魔剑 twice before the ground lets go of it, staggers under it, gets it upright
and throws herself into a lunge behind it. A circle bursts into light under her boots, the runes draw the light out of the day, a red
ray leaves the tip, throws her back and races over the river, and where it strikes the meadow a great seal burns itself into the
ground. Streams of black and violet light come over the hills from all sides, wind themselves around it and run together in its middle,
and what they bring climbs up as a tower of seals. It draws together, the last of the streams is gone, everything holds its
breath, and she strikes. The seals fly to pieces, and for a moment there is nothing but black land, red air and
one white line. Then light, fire, shock wave, dust and smoke cross the valley, each in its own time, and the wave reaches her last.
The wind takes the smoke away, and the camera bends over what is left: a glowing crater, into which the river falls. It stays there for as
long as the map is open. By then the lotus of her mother 慕清弦 has opened behind her. She looks back at it, takes two tiny steps and lets herself fall, and the
flower has to hop a step to catch her. Only after that does the sword fall over as well.

**Everything over the far bank is computed as the map runs**, from the seconds since the press. There is no film, no sheet of
effects and no simulation behind it.

- [`life/explosion.ts`](src/ui/life/explosion.ts) has the clock, the camera, the dusk and the one light, which grows once and from
  then on only falls. Trees fly past bright mist while the camera leaves her and comes back. Only because the dusk has fallen by
  then nothing flickers.
- [`life/explosion-spell.ts`](src/ui/life/explosion-spell.ts) builds the tower (`TOWER`): how high each seal hangs, how wide it is, which way it turns
  and when it opens. Each lifts off from the one below it. Their [shader](src/ui/render/shaders/explosion-spell.ts) knows their figures of
  rings, petals, stars and talisman script. It lays every stroke down as heat, so strokes that cross run into each other, and paints that
  in flat tones from red to pale gold (`toned`). The brush presses here and hardly touches there, and two brushes draw a rim from both its ends.
- [`life/explosion-streams.ts`](src/ui/life/explosion-streams.ts) says from where each stream comes, how high it flies and how often it goes
  around. It is black where it is broad and violet along its rims, and the nearer it gets to the seal the more of it is light and the less
  of it is left, so that the seals stay in sight. All of them, the spiral on the ground and the sparks go by
  [one way](src/ui/render/shaders/explosion-streams.ts) (`drawnIn`). What passes behind the tower is drawn before that, and what comes round after it.
- [`life/explosion-fire.ts`](src/ui/life/explosion-fire.ts) says where every billow, flame and stone is. The billows roll about a ring that
  climbs. Their [shader](src/ui/render/shaders/explosion.ts) looks for the nearest surface of all of them in each pixel, so they grow
  out of each other and meet in creases. What burns within is painted tone by tone, so that it is one fire.
- The crater is [painted](tooling/explosion/README.md#the-crater), and its tiles take the place of the meadow while fire covers all of it. Until then
  they are drawn only as far as that has run (`UNEARTHED` in the [shaders](src/ui/render/shaders/explosion-traces.ts)). `COOLING` makes it
  glow, by a small picture that knows how deep each spot lies, where a crack was painted and where water runs.
- [`shaders/blast.ts`](src/ui/render/shaders/blast.ts) is what a blast does to the land: before it the mist and the trees are drawn in a little, then the wave drives the mist before it, plants bow,
  and the air shivers, but no roof and no rock ever bends. Slopes that face the fire are lit and others lie in shadow. While there is none, and again as soon as day is back, the map only looks at one number. The heights
  come from [crests that were traced by hand](src/ui/art/explosion.ts). From these `render/explosion-relief.ts` works out a relief in
  small steps once somebody has woken her, and the line of fire runs over the same hills.
- [`life/explosion-girl.ts`](src/ui/life/explosion-girl.ts) says which of her [drawings](tooling/explosion/README.md) (`CELS`) is seen when. Her
  sword, her ponytail, the ends of her sash, her pouches and the lotus are drawn by shaders and follow the numbers that come with
  each drawing. Whatever hangs on her goes its way in steps of one length, so a second always looks the same.

### The stone by the forest pool

Below the falls in the south of 东极青木域 an old tree leans out over the left bank. Under it a flat stone lies out of place in a
ring of mossy ones. The reeds lean with the breeze, and two leaves under the stone twitch against it. Zoom in, hold the stone
for a moment and it rises. Whoever sits under it believes to be saved for as long as it is held. A quick tap lifts it too, and
another drops it. The answer to being crushed gets better with every try, up to the fourth. Then it begins again.

- [`life/ginseng.ts`](src/ui/life/ginseng.ts) has the stone: how it rises, what stops it on its way down and which answer waits.
  A drop counts as soon as the spirit has come out, so nobody has to wait for the joke. Whoever lets go before the pot is on
  sees it snatched at the last moment. A hand that is lost sets the stone down, and nothing is counted.
- [`life/ginseng-scene.ts`](src/ui/life/ginseng-scene.ts) has everybody else, by the seconds since the lift and since the drop.
  The root is [drawn](tooling/ginseng/README.md) and timed like the coffer. Its two leaves are strips that bend along their
  rib. They spring back to how they stand and lag behind its head, so every movement ends in them. The stone rests on whatever
  has stopped it, a pot or a bare head, and never on nothing. Where it has the charm or the pot in its hands, these are drawn
  once more before that.
- The dust is painted in sixteen puffs. Each shoots out from under the rim and swells, and meanwhile a full billow gives way
  to an airy one and that to a veil. In the colour of foam, small and quick, the same puffs are the spray in the pool.
- The shore was painted over the tiles in three finenesses, the last of them for the closest view. A quiet map loads only the
  small one, and as far as the map lets a reader come without it (4.35 pixels to a map unit) no more of that is shown than what
  is new there, in the green shade of the wood. The sun comes out on it for whoever comes closer, which
  [`BEDS`](src/ui/art/beds.ts) allows around the stone. So close the maps of the land have a pixel for every thirty of the
  screen, so the painted land brings its own water, wind and mist (`SHORE` in the
  [shaders](src/ui/render/shaders/ginseng.ts)). The falls stay those of the map at every distance.
- Time waits for the pictures of the first lift. Later nothing may stop the stone in the air, so what the next lift takes is
  asked for as soon as the stone is up ([`render/ginseng.ts`](src/ui/render/ginseng.ts)).
- With reduced motion the stone lies there with its two leaves.

### Caught at 灵墟宗

On the trodden turf below the stone bridge a small round beast sits before a berry and wonders where that has come from. A
straw hat looks out of the silver grass, and beside it lies the end of a red cord. Tap the berry or the beast, once. A red
and white gourd tumbles out of the grass, light comes out of its opening, winds the beast into long strokes of the brush
and swallows them. Count the shakes: left, right, and in the middle of the third the stopper flies. The hat, which has
jumped up a little with each, droops.

The beast looks at the gourd, then at the hat. One leap, a paw on the base, half a turn, and the same light runs the other
way: a few blades of grass, a sleeve, and last of all the hat, which sticks. On the same spot the gourd shakes three times.
Then come three gold stars. The beast parks the hat on its tail, hangs the gourd under its chin, has the tail throw the
hat over and struts off into the grass. There it lies in wait under the hat, as the tamer did, until the thing at its own
neck begins to shake: left, right, and the grass with it. Light bursts out between the blades, and up comes a sleeve that
holds the beast by the scruff beside the hat. It tries a smile. It lands at its berry. That is the end
(`GOURD_ENDS`), and no second tap is needed.

- [`life/gourd-beast.ts`](src/ui/life/gourd-beast.ts) has the timetable by which everything goes, in twenty-fourths of a second, and
  the exposure of all drawings of the beast and the sleeve (`GOURD_SHEET`). Most are seen for two or three of these, fast ones for one.
  Nothing is blended. The gourd, the beast that wears it and the grass around both shake by [one curve](src/ui/life/gourd-shake.ts).
- The [gourd, the stopper, the hat and the berry](src/ui/life/gourd-things.ts) are no drawings. A round base has to roll, so a shader works
  them out for every pixel and gives them three tones and a line of ink. The smaller they are on the canvas, the more often
  it looks within each pixel. The bead at the waist lights up as long as a shake lasts. Over what the beast wears its own
  drawing is laid once more, in tufts, so hat and gourd lie in the fur and not on it.
- The silver grass is [computed blade by blade](src/ui/life/silver-grass.ts), each bent from the root on. So it can be parted, pulled out
  and blown apart, and tufts on the turf shiver where something comes down. Each blade belongs to one of five tufts whose
  tone outweighs its own, so the clump lies on the slope as calmly as a painted bush. Its roots take their tone from the ground.
- [`shaders/gourd.ts`](src/ui/render/shaders/gourd.ts) draws a drawing out into `STRANDS` along the pull. What lies nearest to the opening
  goes in first and pulls the rest out behind it, and the thinner the paint gets the more of its bristles shows. The
  ribbons of light are single strokes of a full brush in the two colours of what they have got hold of. They race into the
  opening one after the other, but turn slowly, for up close pale strokes that whirl over dark grass would count as flashing.
- The slope is [repainted finer](tooling/gourd/README.md), so a reader can come four times as close as elsewhere in the sect. The dragon that
  sleeps behind the clearing still breathes in its cutout: two draws multiply that by the ratio of the finer painting to a
  coarser copy of itself.

### The pilgrim of 炎极仙域

South-east of the gate lies a valley full of mist. Nothing there tells of the scene: the map is as it was painted. Only
whoever comes very close makes out two dark shapes in the mist beside the spires on the ridge, and whoever looks twice sees
that they are hands.

Tap a sun. A dark disc slides over it from that side until nothing but its rim burns. The sun sends a band of light over the
ridges down to the valley, so the eye goes along, and its hot wind blows the mist out of there. Below, the two hills meet in
a low saddle, and on that stands a pilgrim of stone, with his back to us and both arms thrown up. The stone cracks and falls
off him. Some of the light stays with him for as long as that sun waits for its praise. Who comes close sees that his shadow
draws a perfect Y on the ground.

He drops both arms, trots over with high knees and praises the sun that was touched. Light answers him: shafts through the
mist, and the slopes that face the sun. Every sun gives him back some of the gold on his armour and the red of his cloak. If
he has praised another before, he looks back at it first, and one of his arms goes up by itself. Tap the same sun once more
and he rises to the tips of his toes, but that does not count. Neither does the pose in which he was found. The order is
free, there is no time to keep, and dragging or zooming loses nothing.

With every sun that is covered it grows a little darker. After the third the two suns beside the one that he faces open
their eclipse a little, in turn, and the light in the valley swings over with them. He goes towards the one, then the
other, stops with his arms half up, looks at his left hand and at his right, and sits down cross-legged. Night falls, the
sun on his cloak begins to glow, and melt breaks out all over the saddle, in cracks like those in the cliff above the
palace. It wells up behind him, lights the hills on both sides and cools to a colossus of black rock with worn gold leaf,
four times as tall as he is, while the mist that it pushes out of the valley pours over the crest at its foot: his own
likeness with three heads, each turned to its own sun. It lifts one pair of arms from its breast, then the two others
spread like a fan. All three eclipses end at once. After two quiet seconds the light runs down over it and flies back to
him, into the sun on his cloak. What is left is stone. Hands and helmets break off, then all of it, and dust rolls over
the hills. He gets up, raises his arms in the light of the middle sun, turns to stone, and the mist closes over the
valley. It can begin again.

- [`life/suns.ts`](src/ui/life/suns.ts) keeps what has been touched and what the pilgrim makes of it. Its time runs from the
  first touch until he stands there as he was found, however long the reader takes, so the course has no end before that.
  Whatever he is asked for waits its turn, and he only begins it while he can be seen. On a phone the suns are too far apart
  for both, and the light of a sun out of sight still comes from its side.
- He is an exposure sheet like the coffer: 199 [painted drawings](tooling/suns/README.md), shown for so many twenty-fourths
  of a second. He gets on only with a new drawing, so the boot on which he stands never slides. For the right sun the same
  drawings are shown in a mirror.
- Nothing solid rises or fades in. `saddle` draws [ground that carries on both hills](tooling/suns/README.md#the-saddle) and
  lets the mist go from it, first around him and then farther out, before the wind of the sun that was touched. In the end the
  mist wells up from below and from both sides. Its colour comes from the mist of the map around it.
- The shadow is worked out and not painted. `saddle` lays the drawing that the sun sees of him on the ground, away from
  that sun. It begins under his soles, the swells and strokes of the ground bend its edge, and it takes away light and
  never colour. It falls away from the sun that was touched, already as that wakes him, and when he is torn between three
  suns he throws three. From far away it is no more than a breath, or it would read as a bar, while he is drawn a little
  bolder, or he would be lost between the pixels.
- `pilgrim` keeps him in the darks of the land, for he stands against the light. Only his edges catch it, in short strokes,
  and the mist lies around his boots.
- `golden` has one front of melt that wells up, a crust that grows over it, and haze and a thin rim of embers that keep
  its black arms apart from the night behind them. In the blaze the haze turns to dark smoke, so that their gold is not
  lost before the golden roofs, and the figure throws its own shade over the saddle. The arms go up in 48 drawings of
  their own.
- All of this happens in the valley. `nearer` takes from `front`, in which the map keeps what stands before its mist, the
  hill in the west with its spires and the foot of the one in the east. The golden figure, the falling blocks, the dust
  and the light mist behind him stay behind these. What stands beyond the valley is in `front` as well and must not
  count.
- Its stone breaks along the borders of crooked columns, which `golden` and `stones` work out alike. As soon as a block is
  loose the one leaves it out and the other draws it by itself, with the paint that it had in the figure. It turns as it
  falls and is lost in the dust. A few small ones roll down the saddle and lie there until the mist comes back.
- `daylight` finds the slopes that face a sun by what is bright and what is dark beside a ridge. Its light lifts the paint
  that is there and lays nothing over it, so dark rock stays dark. The same picture carries the band of light from a sun and
  the glow of the melt. The dusk and the blaze end in the mountains around the realm.
- Safari holds the page up for about a fifth of a second for every shader that its driver does not know, however small it
  is. So `draws` only lists those that one praise takes. Those of the golden figure are in `later` while the pilgrim stands
  there with both arms up. When night falls `draws` lists these as well, and the story waits if one of them is still missing.
- A quiet map loads one picture of 5 KB, the pilgrim in stone. All that a praise takes comes when the reader stays over the
  scene, and the golden figure once two suns are praised. With reduced motion the stone stands in the mist and nothing answers.

### Blades against gold at 庚金剑冢

West of the sword heap a great blade leans against the cliff. Tap the light that slides along it. The wind dies, the
light on all other swords goes out until the end, and the far end of the canyon turns red. Two armouries fight over
the heap: one opens in the air, the other rises from the ground. Neither owner is seen. Gold rains down first and
drives the line on which the weapons meet down to the top of the heap. Then the field itself answers and drives it
back up. When the daylight has come back and all is quiet, one golden blade arrives too late, and the smallest and
rustiest sword of the field sends it home.

- [`life/duel.ts`](src/ui/life/duel.ts) is the choreography. A flight is a list of places, each with the second at which
  the weapon gets there. Sparks may only fly where the edges of both sides touch at that second. On an upright phone the
  camera goes closer for as long as they fight and follows the clashes down to the heap and up again.
- The eight swords that rise first are the painted ones. A drawing takes over from each of them before it stirs, bare
  ground shows for as long as it is away, and in the end it stands where it stood. The land keeps no trace of the duel.
- The dusk lights the [paint of the map from behind](tooling/duel/README.md#the-dusk) and stays within the canyon. The
  caravan and the woodcutter walk through it as on any other day, and no weapon crosses their way.
- The light between the gears is worked out along rays from the sun (`RAYS` in [`shaders/duel.ts`](src/ui/render/shaders/duel.ts))
  and not for every pixel: behind the gears it is the same all along a ray.
- The sheets come as fine as they are needed at the nearest that the camera and a weapon get (`NEARS`, `NEAREST`), so that none
  is loaded again in the middle of the fight.

### The rift in the northwest wall

Follow the wall of heaven across the sea between 西漠佛国 and 北冥雪原 to where one streak of light is out of line. Close by
it is a hairline between the strands of the wall, and what shows in it runs against them. Tap it and the map logs its
reader in. Nine seconds later it shows its ordinary view of 玄天界 again, with a seal on the close button. The only way
out is the way in: find the rift a second time.

The rift tears open under the hand and the camera flies into it. Behind the wall hang six more sheets of the same threads,
each torn like the wall and lighter than the one before, and they part one after the other until only the white is left. Out
of that comes the title, and the reader logs in as in Sword Art Online: Link Start, a dive between bars of light, one check
for each of the five senses, and a login that leads to 玄天界. It folds into a level line of light, and from that line the world
is woven again: sea and sky first, then bare land that takes its ink, then the names.

- [`life/link.ts`](src/ui/life/link.ts) has the times of the way in and of the world that is woven again, by name, and puts those of
  [the login](src/ui/life/login.ts) between them. [`render/link.ts`](src/ui/render/link.ts) draws in lengths of the shorter side, so that a phone shows the same composition. The camera does the flight up to the wall. As its lips
  leave the picture the [passage](src/ui/render/shaders/link.ts) goes on without it from the same distance, `aheadAt`, so that
  nobody sees the camera leave.
- **The login speaks English** to every reader (`SPOKEN` in [`render/login.ts`](src/ui/render/login.ts)). Beside it stand, in
  the reader's own language, the names of the senses that have been found and the language itself, and 玄天界 is always written
  so. The page writes these in its own faces on [a sheet](src/ui/stage/legend.ts) as soon as the reader comes near the rift.
- The login itself was never painted, filmed or keyed. [`life/login.ts`](src/ui/life/login.ts) says where everything is at a moment,
  [`render/login.ts`](src/ui/render/login.ts) lays it out for the shape of the screen, and [its shaders](src/ui/render/shaders/login.ts)
  work out bars in true perspective, rings, plates and letters for every pixel. The letters are
  [strokes and quarter circles](src/ui/art/login-type.ts), sharp at any size. What they cannot write comes from the page's sheet.
- **So much light must not flash.** Every broad bar keeps to one of a few `DIRECTIONS` from the middle, and in each of these they come
  at least `APART` seconds after each other. Silver bars are as bright as the void. The turning rings of a disc differ in hue and not in brightness. The sheets
  behind the rift only ever grow lighter. What changes its size or crosses the picture is small or nothing but thin lines. Run
  `tooling/kit/flashes.py` over a film of the login after every change, in landscape and portrait and in both languages.
- [`life/stay.ts`](src/ui/life/stay.ts) says how the reader stands with the login: free, entering, held or leaving. The encounter
  owns that for as long as the map is open and tells the page every change. The page then shuts every way out: the close button,
  Escape, the minimap and the button that shows the characters. It leaves the browser's own navigation alone. A try to leave
  lights the hairline in the seal and sends a spark towards the rift.
- A course that `covers` the map takes no input until it is over, not even the rest of the tap that began it. If the map
  shrinks just as it begins, it waits until the page has given it the whole screen again. Unseen, the camera goes to the view with which the map opens. While the white hides the
  map (`hides` in [`render/link.ts`](src/ui/render/link.ts)) none of it is painted. That begins again a moment before the login folds, so that
  the whole map is there to be woven from.
- No reader on a phone hovers over the rift, and nothing may hold up the rings. So the driver finishes the shaders of the login, and the page's sheet
  goes to the graphics card, while the title stands still. The sheet is given back as soon as the login is over.
- While it holds the reader, two streaks of the wall run together in the rift, the wall around it takes a tap as well, and a key can
  touch it once it is in sight. A first login that cannot begin holds nobody, and neither does a map that has lost its graphics
  for good or on which the rift cannot be entered, whatever the reason. On a still map there is no rift.

## Other encounters

These scenes start when the reader comes close, holds the view still or moves a hand over the painting.
They leave the camera and selection alone. On a still map only the lamps of the market remain.

### The market under the tree

South of 青丘, just west of the falls upstream of 建木, four lamps hang between the roots of a great tree. They show only
up close. Passing the pointer over the hollow or holding a finger there puts them all out. After the hand moves away they come back
one at a time, starting at the back. Hold the view still and a field mouse brings an acorn down the steps. A fox, a rabbit
and a raccoon dog come along the ledge from the falls and turn in between the stalls.

The market has no mark, selection or camera move, and keeps nothing itself. It follows the map's clock. `stage/map.ts` tells how long
the hollow has been left alone, `life/market.ts` sets the pace and `render/market.ts` asks for the [two sheets](tooling/market/README.md)
separately. A still map shows just the burning lamps.

### The skiff south of the buried city

Zoom in near (-2340, -1185) in 西漠佛国. Below the white stupa a boatman poles west against the wind, from behind
the sunlit ridge towards the lone tree in the mist. Move the pointer close to the boat or touch it. He draws in the
paddle and the skiff settles into the sand, hat last. Two fine lines almost meet and stay until the reader leaves
the valley or zooms out. Left alone, the boat passes behind the tree and comes round again.

The [crossing](src/ui/life/skiff.ts) holds the blade in the sand through each push. The [brush drawing](src/ui/render/skiff.ts)
and the [two ridges](src/ui/render/shaders/skiff.ts) use the same notch at (-2340, -1220) as their origin.
Approaching leaves the camera and selection alone. A still map keeps the original valley.

### The wedding outside Luoyang

Look close at the arched bridge beside the double eaves below the south-west wall of 神都洛阳. A lantern leads four bearers
out of the pavilion. They step aside for an old man with two baskets, then carry the red chair up to the gate.
A tap on the chair lifts one corner of its curtain. The procession repeats every thirty seconds.

The [drawings and foreground](tooling/wedding/README.md) share a sheet. The stage checks the chair where it was last
painted, after the names and before the nine veins. The rest of the road still answers as it did. Like the market,
the procession leaves the camera and the gallery selection alone. On a still map the bridge stays empty.

### The late mountain spirit in 中央神州

Look east from the last stone bridge of 蜀山. Between the pavilion with a waterfall and the tall cliff,
two pines stand on a low peak in the mist. Drag the valley back and forth. On the second drag the little
peak falls behind. After a beat it takes three steps back to its place. Tap it, even mid-step, to see four
stone feet. It dives into the cloud and one pine peeps out before the rest follows.

The camera takes the full drag. Only the [peak](src/ui/life/peak.ts) counts single-pointer drags, and it
misses one in three. The [cutouts](tooling/peak/README.md) share the ground and mist passes with the
painting. The [painter](src/ui/render/peak.ts) checks taps against the last pose. Nothing is marked or chosen,
and it keeps nothing itself. At rest and on a still map the ordinary tiles show through.

### The falling island at 五行碎层

Look above the eastern gate of 天陨坑, between the twin halls and the two upright shards. A red streamer flies from
the little lit roof. Loose stones fall first. The last thread of blue light snaps and the whole island turns over.
Just above the gate it slips through a crack and comes down again in the spray below the falls.

The [island](src/ui/art/falling-isle.ts) borrows stone and eaves from the cutout sheet already in view.
The [fall](src/ui/life/falling-isle.ts) runs straight through the crack. The [painter](src/ui/render/falling-isle.ts) shows the part
still above the gate and the part already below the cloud from the same pose. It starts when the reader settles
nearby, with no press, and leaves the selection alone. A still map shows the original painting.

### The two cranes in 杏临谷

At 湮丹宗, look below the waterfalls for the long span between two small, lit pavilions, west of the alchemy house.
Follow the red fruit beneath the bill of the first crane. Tap either bird as they circle the hanging rock and
skim the bridge. The thief flinches and lets go. A traveller walks on with one more herb in the basket.

The [crossing and flight](src/ui/life/cranes.ts) share an eighteen-second round. The fruit leaves the bill for
the future position of the moving basket. The traveller keeps the same stride. Only the birds take a tap, after
the map's names and marks. The camera and the selection stay put. The [original brushwork](src/ui/render/cranes.ts)
uses the valley's existing foreground and adds no pictures to load. A still map keeps the bridge clear.

### Fishing outside Jiankang

Follow the channel downstream from the south-west arch of 建康. Just beyond the pink tree, a man in a straw hat
sits under the willow, across from the narrow field banks. Zoom in and tap the red float when it dips and rings
spread over the water. The line can lift a fish, a worn shoe, a struggling sword or even a star. A little river dragon
dives back in. A meditating cultivator floats up without opening his eyes. Once in each shuffle of sixteen catches,
the man at the other end is fishing too.

The scene clock drives the [dips and poses](src/ui/life/fishing.ts). The stage tests the float in the last
painted frame. Only a successful strike draws from the shuffled catch. A tap on the float leaves the camera
and the gallery selection alone. Like the wedding, this scene has no mark, keeps nothing itself and stays off a still map.
The [brush strokes](src/ui/render/fishing.ts) are the original drawings. The [waterline and willow](src/ui/render/shaders/fishing.ts)
hide the submerged parts and the back of the cloak. [Replay all seven catches](tooling/README.md#running-them) on the map.

### The caravan at the western pass

North of 庚金剑冢, follow the great leaning sword up to the pale road above the sandfall, where the dunes meet
the wooded hills. Zoom in between the rocks. Three camels walk east and their shadows head west. Look for the
forked pennant, wine jar and bamboo poles. Both guides raise a staff together. Tap the moving shadow to trade
places in a gust of sand. Each line keeps its course and can trade again.

The [two tracks](src/ui/life/caravan.ts) share one set of [brush drawings](src/ui/render/caravan.ts).
The hand tests the strokes of the last frame, behind the same [rocks](src/ui/art/caravan.ts) that hide the walkers.
The crossing leaves the camera and selection alone, starts afresh on returning and stays off a still map.

### The empty ferry (黄泉冥河 · 无人摆渡)

Across from the ghost with the red scarf, two white lilies grow above a black point on the east bank.
Zoom in and wait for a lantern to drift up to the three travellers. Tap the hull or the lantern.
The shadows rise from the water, file over the stern and weigh the boat down just a little.
When the fog lifts the travellers still stand there, without reflections. Leave the bend or zoom out to see it again.

The [crossing](src/ui/life/ferry.ts) starts on a close, steady view. The [same brush strokes](src/ui/render/ferry.ts)
draw each traveller and their reflection. The [waterline](src/ui/render/shaders/ferry.ts) stays with the river as the boat settles.
Like the cranes, the ferry leaves the camera and selection alone. A still map keeps the original bank.

### The tenth tail (青丘国 · 第十条尾巴)

North of the white halls of 九尾天狐族, look just above the flowering ridge of the bamboo grove, to the right of the
waterfall. Nine tails occasionally unfold behind the trees. Brush the pink mist with the mouse or drag a finger
through it. A tenth tail follows even while the nine are hidden. Hold still and it disperses.

The [strokes](src/ui/life/tails.ts) share a [brush](src/ui/render/shaders/tails.ts) and the map's own outlines of
the blossom and pines. The hand bends the last stroke by its travel on the screen, so a drag still pans the map.
The [replay](tooling/README.md#running-them) crosses the hollow twice. The fox on the southern terrace keeps its own three wishes.

### Sword practice

Below the falls of 蜀山, zoom in on the ledge to the left of the old pine. Leave room to
the west for the flight. Once the view and the floating peak settle, the pupil has a go every 28 seconds.
`life/practice.ts` measures the steps from the moving ledge. `render/practice.ts` draws pupil, sword and
cloud together in brush strokes, using the painted mist and the outlines of the far pines to hide them.
Following him across the valley keeps the lesson going. Leaving the valley or zooming out resets it.

### The rusty sword (庚金剑冢 · 锈剑寻主)

From the sword heap follow the slanting ridge down to the ford
just above the lantern bridge. Hold a close view of the pale path on the far bank. A woodcutter comes down
from the right. A sword works free of the heap, clears the ridge and offers him its hilt. He plants it by
the stream, shifts his firewood and walks on. The sword stays there until the reader leaves or zooms out.
The [walk and flight](src/ui/life/woodcutter.ts) meet at the grip. The [brush drawing](src/ui/render/woodcutter.ts)
passes behind the [traced stone and blades](src/ui/render/shaders/woodcutter.ts) in one draw.

### The peach grove

East of 桃花宗, follow the lower of the two stone bridges to a blue roof. Zoom in on
the path behind its left finial and hold still. Two young cultivators chase each other into the mist. By the time
the petal tossed from the vermilion sleeve lands in the same palm, both have white hair and walk hand in hand.
The scene repeats every 28 seconds. The [paths and gestures](src/ui/life/peaches.ts) follow the bend behind the
roof. The [figures](src/ui/render/peaches.ts) share the brush of the sword lesson, and the [mist and figures](src/ui/render/shaders/peaches.ts)
share the outline of the eaves.

### Stars under the sand

On the south rim of 无垠沙海镜像, sweep quickly across the sunlit ridge between the pavilion
and the black rocks. A finger can do it in a single drag. `life/dunes.ts` traces the stroke in the view where it began
so the map can still pan and glide. The sand parts along the stroke and runs back over the same patch of sky, last
over the star at (-1555, -237). The [drawing and replay](tooling/README.md#running-them) use the mirror's own tiles.

### The wrong way

Close to 黄泉冥河引, below the white lilies on the west bank, one ghost runs back through the
procession. In `life/ghosts.ts` the distance to that ghost tells each walker when to turn aside. The last walker
of one group leads the next, so the red scarf never has to jump back to the start. The [sheet of poses](tooling/map/maps/README.md)
loads only where the walkers can be seen. [One draw](src/ui/render/ghosts.ts) paints the whole line and its reflections.

### Footprints

Follow the west coast of 北冥雪原 to the snow shelf above a lone shard of ice. Hold a close view on the
snow until the first print appears, then pan left across the lip. The prints continue in the air. Once seen they remain
visible as the reader pans back, until a gust of snow fills them in. [The walk](src/ui/life/footprints.ts) belongs
to the open map. [Its drawing](src/ui/render/footprints.ts) uses the same snow as the surrounding weather.

## How it is drawn

The code under `src/ui` has four parts. Each builds only on those above it, except that `life` says what a cut-out is:

| Folder | Holds |
| --- | --- |
| `art` | The painting: its tiles, maps, outlines and cut-outs, where each place stands on it and what of it belongs to the place |
| `life` | What lives on it, as data and as functions of the clock |
| `render` | What a frame shows, written against `device.ts`. Only `webgpu` and `webgl` in it know a graphics API |
| `stage` | The encounter runtime, camera, names and paint loop, plus gestures, layout and lettering on the page |

`math.ts` beside them holds the numbers that all of them share, such as the chance that is always the same for the same keys, and
`art/ground.ts` how pieces of the ground lie to each other. `index.tsx` renders the page's part and tells the scene who lives where and
what is chosen (`Scene.heed`); the scene never reads that back from the page.

**Threads.** The stage runs in its own worker (`stage/worker.ts`). A second worker decodes pictures
(`render/decoder.ts`). The page sends `Orders` and receives `Reports` through [the stage contract](src/ui/stage/contract.ts).
Add a method there by defining its argument tuple. The receiver checks the method and arguments before dispatch,
and TypeScript derives the method signatures from those schemas. When a browser draws on the page's own
thread, direct calls use the same types without repeating the message checks. A lost graphics device pauses
active courses until their drawings are ready on the replacement. If the worker cannot recover graphics,
`onBare` hands the ids of started encounters to the page once. The new renderer uses them to restore the
camera history and replacement land. It cannot resume an animation. Shots still waiting to start have no effect.

**A bitmap goes to another thread only through `sendBitmap`** (`render/bitmap.ts`), be it a decoded picture or a sheet with letters.
WebKit may paint the next bitmap of the same size over one that was moved, and a tile then shows other land. There a copy goes instead, and everywhere
else the bitmap is moved: a copy holds up the map's own thread in Chromium for about 2.5 ms with every tile and 15 with a sheet of 37 MB, and takes up
to twice the memory. In WebKit on Linux it held the thread up no longer than a moved one, which comes to the graphics card more slowly.
`e2e/bitmaps.spec.ts` checks both ways between the threads in both browsers.

What the page keeps is what readers read or press beside the picture: the inscription, the tools, and **a button for every location, unseen, for
the keyboard and for readers who hear the page**. The buttons come to their places when the map rests. What a pointer presses the map
finds out by itself (`Names.under`), so it is right in the middle of a movement as well. Without any graphics the buttons are shown, on a dark ground.

`render/painting.ts` puts a frame together. It draws the tiles, leaves out those that finer ones hide, and passes them
through one scene shader. The ground and the moving pieces share the loaded windows and their positions.
Each window records where its finer neighbours begin in one list of opaque interiors.
`contents.ts` says which pictures a view needs, and how many pixels of a map or an outline show
in it: a file is loaded only as large as that, and once more when the reader comes closer. A map is soft, so it may show a third larger than it is
(`ENLARGED`), which takes a quarter of the memory wherever it saves the next size. A flight loads the painting it
passes and the pictures at its destination. Interrupting a flight drops requests and unstarted uploads that the new view no longer needs. 天机阁 is loaded only while it drifts through the view. `pictures.ts` loads them and keeps
those that are out of view as long as all together fit a budget of graphics memory, counted in bytes. `decoder.ts` loads many files beside each other but decodes
only as many as there is `ROOM` for until the map has taken them, for a decoded sheet can take 60 MB.
`stage/labels.ts` names a place only where its name stands right beside it with air around it, the places with the
most characters first. The others are small points, which name themselves under the pointer and grow into marks as
the reader comes closer. The minimap names no places until then, but for the chosen one and the one the reader points at.

**Marks and names are drawn by the map** (`render/signs.ts`), over the painting and always with all pixels of the screen. Their letters are the
page's own: `stage/letters.ts` writes every name once with the fonts and sizes that the stylesheet gives its button, on a sheet with
the letters in red and their shadow in green, and the map draws them from there. So **the stylesheet still says how large names are and how they are
written**; colours, labels and the ways in which they come and go are in `render/signs.ts`. What is on the sheet says `render/lettering.ts`. That is all
that the page's own script takes from the renderer, which the worker loads for itself.

**A place is either a light or a mark, never both**: on top of its light a mark looks as if it had a coloured shadow. From afar the painting
has a light for each place, to find it by. Coming closer, the light draws together into a point and the mark grows out of it.
`markedness` in `life/atmosphere.ts` says when, for `render/scene-lights.ts` as for `stage/names.ts`. The chosen place keeps its mark at every
distance, and has no light. The minimap is to find the way by: it stops where a place still shows whole among its neighbours (`MINIMAP_CLOSEST` in `stage/scene.ts`), and the closer levels are for the full screen.

**Where nobody lives, or nobody whom the other filters leave, the map shows no name**, neither of a place nor of a land, and those that have one get
the room. A light or a quiet point stays. The name appears for a reader who points or taps there, and fades after. `stage/names.ts` alone decides
whose name shows.

While the map goes from one size to another, `stage/camera.ts` moves the picture exactly as far as its
frame has come, to the same ground at the new size; `stage/overlays.ts` looks ahead at the layout it will have by then, and at the course of
the page's transition, which the map follows by the clock.
The artwork loads when a reader opens the map, tile by tile. Each tile is compressed on its own, so its tone never quite meets its
neighbour's. It therefore shows 12 pixels beyond its square, where the two hand over to each other,
and it fades out towards ground without a tile of its level. No edge of a tile shows.

**Pointing.** What lights up is what a click chooses, be it a mark, a name or the picture itself. `art/precincts.ts` holds
the line around each place. The spotlight and hit test share its bounding rectangle. `stage/bounds.ts` only
tests the precise outline of a place or wonder when the pointer is inside its rectangle. Any other spot stands for its land as
long as the lands are named, and for nothing once the reader is closer: a click there lets go of the choice.
So does a click on the mark or name of the chosen place, while one on its picture keeps it.
`render/spotlight.ts` lets light fall on the place. It only lifts the colours that are there, swells from the mark and thins
out into the ground around. A [wonder](#wonders) answers in its own way instead. **It has no outline and no edge on purpose**: the lines are not exact, and a place is to stay a
part of its land.

**Graphics.** `render/graphics.ts` opens WebGPU, and WebGL 2 only where the browser has no WebGPU, no graphics card
for it or no way to bring a film into it. A reader loads the code of one of them. Both work from the same parts:

- `pipelines.ts` is the one table of everything that can be drawn: on which target, how it blends, which numbers
  and textures its shader reads, and where each number lies. The types of every draw, the layout of the buffers and the declarations at the head
  of every WGSL shader follow from it. To add a way of drawing, add it there first.
- `recorder.ts` records a frame: all numbers go into one list and all moving vertices into another, so each reaches the
  graphics card in one piece. A backend gets the finished recording in `Device.submit`. The recorder compares it with the
  last one: what rests on a target, such as its tiles, stays as long as it is recorded alike, and only the squares of the canvas
  that something moves through are painted anew. Whatever rests is drawn through areas (`instances: 'area'`), so no second copy
  of a target is kept to restore them from: the squares are laid bare, and the same draws fill them again. A frame recorded just like the last one is not drawn at
  all, so a map that keeps still costs nothing while the camera rests. It does so with reduced motion, and where the
  browser has no graphics card and says so (`Device.software`).
- `shaders` holds the shaders in WGSL: `source.ts` puts together what the map begins with, and `wonders.ts` what only a reader needs who comes close to something.
  Those are loaded once the first of them is asked for (`render/on-demand.ts`), which the first picture never waits for. Where they cannot be had, a scene ends before it has begun and none can be woken until they are asked for anew.
  A shader that the driver refuses never comes. `Device.missing` tells of both, and a scene that is drawn with it cannot be woken again on that device.
  The GLSL of WebGL is generated from them with
  [naga](https://github.com/gfx-rs/wgpu/tree/trunk/naga). After a change to a shader or to `pipelines.ts` run
  `pnpm --filter @daoyuan/world-map generate:webgl-shaders`; a test fails while `shaders.generated.ts` or `wonders.generated.ts` is out of date.

**Time.** At 240 frames a second one has 4.2 milliseconds. What takes longer is cut into steps, of which a frame takes one or two:
`Device.texture` brings a picture to the graphics card strip by strip, and the layers of the places and their lights are prepared one by one, most of
them while the first pictures load (`createPainting`). **New work of that kind has to be a generator as well.** Once a frame has spent five milliseconds on
pictures it begins no further step (`TAKING` in `render/painting.ts`): Safari goes through a whole picture for each strip of it. A frame is painted as often as the screen
asks for one. Where the device cannot keep up while the map moves, the painting is worked out with fewer pixels until it rests
(`SWIFT` in `stage/map.ts`); shaders go on counting in pixels of the canvas, and `frame.grain` says how many of them one of the painting stands
for. While the map changes its size only the part that shows is painted, and while something hides all of it (`Drawing.hides`) nothing but that.
Safari finishes a shader only as something is drawn with it for the first time, which holds the page up. `render/warm-up.ts` therefore draws once with each that a scene names (`draws`, `later`), out of sight and while the reader still points at it.

**Sharpness.** The canvas has every pixel of the screen, and the page lays each on one of those: `stage/scene.ts` sends the pixels to a CSS pixel along with the layout,
again whenever the reader zooms the page or takes the window to another screen, and moves the canvas by the part of a pixel that its corner is off. What is held in the hand gets
no more of them than can be told apart there (`MOST_IN_HAND`). A denser screen shows the same view, only sharper: `finestRatio` in `stage/camera.ts` keeps a reader from having to stay farther away there, and a shader
has to give the same picture for every `ratio`. Compare one at 1, 2 and 3 with `testing/stage/stage.ts`, which takes sizes such as `960x600x3`. Safari before 26.4 does not tell a page how far it is zoomed, so there the map stays softer while it is.

**Memory.** Pictures take most of it. `Picture.keeping` says how each may lie on the graphics card. The card itself packs it
there, with all its levels, into blocks that it reads directly: `render/packing.ts` says what a block holds and `shaders/packing.ts` works it out, in a compute shader for
`webgpu/packing.ts`, and for `webgl/packing.ts` as a drawing whose pixels are the blocks. The painting is `packed` into a quarter of its size
(BC7 on desktops, ASTC on phones). In a map every colour is a number of its own, so they are packed `apart`, one by one and side by side
(BC4 or EAC), into three eighths. **Do not pack a map like the painting**: it is enlarged on the screen, and the water then shows
bubbles of four pixels. **Do not pack what is transparent either**: a block has too few colours for an inked edge, its cover and what lies behind it, and drawn figures lose
their outlines. Cut-outs and drawn sheets stay `exact`. Where WebGL reads nothing that is packed, only the colours of a map still stand side by side, so that `apart` reads it the same way.

A page that has been out of sight for a while (`DOZES_AFTER`) lets the map doze (`Orders.doze`). It gives back all that the painting is made on and every picture that the last frame did not show.
The canvas keeps its last frame, and the next one is made without loading anything.

Of a [film](#wonders) only the picture that shows is a texture, and the next one where the shader draws it along to that. The few after it wait where their decoder has left them.
Meshes sharing the same immutable rows share one buffer per device, including the strips of water that run off the Kun and the drops that leave them.

Rows are counted from the south on every target. WebGPU counts them from the north, so `source.ts` turns the targets
upside down there and the canvas not. In WGSL both sides of `select` are always worked out: use `if` where one of them
reads a texture. The scene and the mist also run as compute shaders, where the driver cannot tell the level of a texture,
so everything they call has to give it.

**What is kept.** While the view rests, WebGPU works out only the parts of the scene that have changed enough to be seen.
`webgpu/kept-scene.ts` cuts the canvas into tiles of 8 pixels and measures by how many of the 255 steps of a colour each
has moved since it was last worked out. From that follows for how many frames it can be left alone, so what a
tile shows is hardly ever more than two steps off. Unless a reader watches something they have woken, a screen with more than a hundred frames a second gets that in every second or third one (`BEAT`), and only what lies over
the scene goes with every frame there. A tile is due at once when the painting under it changes or lightning strikes beside it.
An effect that begins suddenly would come late in a tile that has been still for long. Every part of the scene therefore
says with `stir` that it goes with the time, `SUDDENLY` or `SLOWLY`; **a new effect has to do so as well**, right after
the line that returns where it has nothing to do. While the camera moves, the scene is drawn straight to the canvas.
Every render pass has a cost of its own, however little it draws, so the mist, the scene and the coarser levels of the
targets share one compute pass. Windows of the maps lie deep over each other, so each is left out wherever a finer one hides it.

The shaders are commented text, which no minifier shortens. The Wiki's build takes the comments out
(`apps/wiki/tooling/build/performance/map-shaders.ts`).

**Zoom.** `render/look.ts` projects the ground once for both the painters and the shaders. Use `scale` for lengths in 亿里.
For a fine stroke or halo sized in CSS pixels close up, use `detail`. Below the scale of level 6 in CSS pixels it shrinks
with the painting. The grain of streams, surf and sand takes its size from `patternLevel`, so it shrinks too.
Gusts, glades, veils of sand and the light in the wall of heaven take their size from `level`, so they are as broad
on screen at every zoom. The waves and glints on open water follow the same scale as the wind
that bends the waves. At a whole level a single surface suffices. Between levels the two blend so the waves
stay visible throughout a zoom.
All noise comes from one small picture that repeats. Whatever covers more than two repeats of it reads it with `endless`
([`shaders/numbers.ts`](src/ui/render/shaders/numbers.ts)), as `grain`, `grainOver` and `noiseAt` do, or its repeats lie
side by side like tiles. That costs about half as many samples again, so what is narrower reads the picture itself.
Check whole windows of lava, desert, snow and sea at several zooms with `tooling/kit/repeats.py`: a small crop hides a grid.
Use `ratio` for things that keep their size on screen, such as names and foreground weather. A distant place's light
combines a halo on the ground with a small point that stays visible until the mark takes over.

After a lost device `begin` is called again with a new one, and everything is loaded anew.

What moves is the paint itself, or light that lies in it. Solid things never bend: a tower stands
still while mist passes before it.

- **Maps.** `art/motion` holds three small squares for each window, one under the other. The first
  gives the way and pace of the paint: blue is at its middle where it stands still, below it on water,
  the lower the farther from the shore, and above it where lava, fire or cloud runs. The second says how
  much mist hangs over a spot, where falling water breaks into spray and where dry sand runs. The third
  says how far leaves and soft things give way to the wind, and marks lamps and edges that can flash.
  From afar, where no window is loaded, `effects.webp` says where water, fire and mist may move, and
  `sea.webp` how far the coast is.
- **Shore.** Both the maps and `sea.webp` take the shore from the finished painting. On ice and sand water
  floods in from the open sea up to the sharpest edge; on dark rock, where it would leak, the stone is told
  from the water by its colour. So mist over the sea is sea, and every stack and floe keeps its own outline.
  `sea.webp` is lossless, for a lossy one moves the coast by up to 6 亿里. The maps go on for an 亿里 into the
  land, by which a shader finds the line between two of their pixels. Surf breaks on the water side of it,
  only where a window knows the shore and `sea.webp` gives it surf: none where mist or a peak hides the foot
  of the coast, and none at land that floats. How far mist hides the waves follows the paint, because the
  maps tell its kind in steps, which would cut the waves along a line.
- **Outlines.** The maps are coarser than the paint. `art/fronts` therefore outlines, as finely as the paint,
  what stands before water and mist in a place: eaves, chains, posts, boats, and the trees of the beast where it has
  lain down (`art/changed/deer/fronts`). No effect touches what stands there. Between the places the maps have to do.
- **Scene.** `render/shaders/scene.ts` calls one part after the other for every pixel: `movement.ts` the
  wind, `water.ts`, `sand.ts`, `light.ts` with lamps and glints, and `air.ts` with mist, clouds, the
  aurora and the wall of heaven. A small pass before it gathers the mist without what stands in it, so
  that thin mist keeps its colour beside towers. Patterns are tied to the ground, so nothing swims under
  the camera.
- **Cut-outs.** `art/cutouts` holds one sheet for each place. `life/movement.ts` says where a piece is at a
  moment and `render/cutouts.ts` paints it over the tiles before the scene is drawn, so water, mist and light
  lie over it. It also writes its outline into the maps and outlines, wherever it is by then.
- **Layers.** `life/atmosphere.ts` lists what else lives over each place, beside the words of the lore that
  call for it. `living.ts` describes the kinds and `render/living-layers.ts` draws them. Most of them change
  the paint: light runs through painted strands, painted rings turn, painted fire licks.
  `painted-light.ts` holds the lines they follow, traced from the painting. `ways.ts` holds the paths of
  what flies, and how near it is, so that it passes behind a tower or before it. `storm.ts` holds one
  timetable for the storms of the whole map, so that no view ever flashes more than twice in a second.

The scene clock drives these movements. A close view can start a local sequence, and the clock stands still for a
reader who asks for less motion.
