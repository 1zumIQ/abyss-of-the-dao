# @daoyuan/world-map

The world map: one painting of the mortal world and the immortal realm above it, zoomed
without a break from the whole scroll to a single hall, and a location selector over it.
The Wiki's version galleries filter characters with it, by land, sect or secret realm.
It has no Workshop counterpart, because Workshop characters carry nothing that places them.

| Entry | Holds |
| --- | --- |
| `./atlas` | Lands, places, recorded distances and `characterLocations`. No artwork, no React |
| `./ui`, `./styles.css` | `WorldMap`, small or full screen, controlled by a set of location ids of which it chooses one at a time |
| `./ui/opening` | `MapOpening`, the compass that stands in for the map until `WorldMap` is ready. It is small, so a page has it before the map's code arrives |
| `./ui/tooling` | What [the programs behind the art](tooling/README.md) have to know of the wonders. Nothing else imports it |

`WorldMap` fills the element that holds it, a `.c-world-map` with `data-size`: `folded`, `mini` or `full`.
That element belongs to the page, which draws the folded button without loading the map. At full screen the
chosen place is told on the picture; what the atlas records beyond that, such as distances, shows only as lines.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| What a reader has done to the map (`localStorage`, `daoyuan_world_map`) | browser Envelope v1 | Holds the ids of the wonders whose land has changed, and keeps those it does not know. Missing, invalid, future or refused storage means an untouched map. `stage/keeping.ts` |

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
them, and a few others by a home their own entry states.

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
8. Nothing was painted for the animation, except for the [wonders](#wonders). What moves by itself was cut out of the finished painting,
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
| 5 | 2.56 | 中央神州, and the surroundings of every other place and of the dragon ruin |
| 6 | 5.12 | Every place, immortal seat, the dragon ruin and the glacier over the host |
| 7 | 10.24 | Every place and immortal seat |

The tiles under `src/ui/art/tiles` are cut from the painting itself, never from one another, and
exist where their level has paint of its own. They decide how far each spot can be enlarged. Those under `src/ui/art/changed` take their place on
[land that a wonder has changed](#wonders).
`art.test.ts` checks that every place has its closest level and stands where the atlas puts it.

[`tooling/map`](tooling/map/README.md) keeps the painting itself, without loss, and the programs that cut it into tiles and mend a
spot of it. [`tooling/map/maps`](tooling/map/maps/README.md) makes the pictures and maps of what moves.

## Wonders

Of some land the lore says little more than what grows or burns there, and it looked alike from one coast to the other. A **wonder** is a great scene
painted there of which the entries tell nothing, or only that it happened. It is there to be found: it has no name, no mark and no button, it takes no part in filters or in what is chosen,
and nothing on the page speaks of it.

| Wonder | What lies there | Under the pointer | After a press |
| --- | --- | --- | --- |
| `veins` | nine dragon veins that meet beneath 神都洛阳 (lore 77) | light runs along two of them | the lamps go out, all nine currents run under the walls, and the lamps come back together |
| `city` | a city that the southern dunes of 西漠佛国 have buried | the wind turns, and the ruins cast the shadows of what stood there | the city stands again for one evening, until a gust sweeps it away |
| `dragon` | the bones of a dragon across 南离火洲 | its eyes take fire | the fire runs through all of its bones and sinks back |
| `kun` | a Kun under the sea off the north-eastern cape of 北冥雪原 | one amber eye opens | it leaps over the northern peaks and dives into the western sea |
| `deer` | a beast of earth and rock under the north-east of 东极青木域 | the wind falls silent, and an eye opens under the lake | it rises, stands, and lies down as a mountain of bare rock, for good |
| `army` | a host of demonic cultivators, frozen in the glacier under 北冥雪原 as they climbed to it (lore 41) | a patch of the ice gets clear before a torn banner, and later light gathers in it | the outer ice breaks off and lays all of them bare, for good. From then on light runs through the ice and over their spears |

**What holds for all of them.** A wonder shows a hand under the pointer, wherever on it that is, and gives a sign that it is there. A press wakes it, and leaves what is
chosen as it is. One that is awake goes on. A place in front of a wonder comes first, unless it is the place that wakes it, as 洛阳 does up close, and where a wonder is
smaller than 110 pixels the press goes to its land. The camera goes to where all of it is seen and comes back to the reader's own view, but only where there is something new to see: it stays where it is over the dragon, and over the host once that lies bare. Whoever drags, zooms or goes elsewhere
takes it back at once, and the scene goes on where it lies. What it does to the light and to the ground is felt around it and nowhere else, and names that stepped aside for a reader who
watched come back. A phone that is turned in the middle of it changes nothing of that. A map that keeps still shows a wonder as it is painted, and no more.

**How one is built.** Each has a module of its own name in every part of the map:

| Module | Says |
| --- | --- |
| `art/<wonder>.ts` | where it lies: the line around it, the ground of its pictures, and whatever was traced on them |
| `life/<wonder>.ts` | what happens when, in seconds since the press, and its `Course`: how long it lasts, how the camera goes with it, and how it shakes and darkens the ground around it |
| `render/<wonder>.ts` | its painter: which pictures and films it takes at a moment, and what it draws under, into and over the land |
| `render/shaders/<wonder>.ts` | its shaders, which have their rows in `pipelines.ts` like all others |
| [`tooling/<wonder>`](tooling/README.md) | the programs that make its art |

`WONDERS`, `COURSES` and `createWonders` list them. The rest of the map knows a single one only where that reaches beyond its own scene. The ground over the deer breathes, swells and grows dark in the
shader of the scene, and the wind over the city blows against the weather (`headwind`). `stage/waking.ts` keeps the time of each that is awake and takes the camera along;
`render/painting.ts` has their painters paint into the same passes as everything else. So there is one renderer, whatever a wonder is made of. To add one, give it these modules and
its row in the three lists, and move the name of its land if that stands on it (`LAND_NAMES`). **The programs that make its art come with it**, so that it can be changed later.

**Two of them change their land for good**, the deer and the army, and any other may. Each such land has two states (`Land` in `art/ground.ts`): `untouched`, and `changed` once the wonder has woken for the
first time. All that shows land goes by the set of those that have changed theirs (`Changed` in `art/lands.ts`): the tiles, the maps of what moves, how close one can come, and where a wonder answers. What one of them has
changed lies in `art/changed/<wonder>`, only the squares that differ. From afar one square shows the lands of several, and `art/changed/<wonder>-<wonder>` has it as it looks once all of these have. While such a wonder is up it says itself
how its land lies under what it shows (`lies` of a painter). The browser remembers which of them a reader has woken (`stage/keeping.ts`), so after a reload the land lies as it was left. A course only has to say `changes`.

**What is loaded when.** At rest a map loads only what of a wonder belongs to the picture that it shows (`asleep` of a painter), and no larger than that. What answers the pointer comes
with the pointer. What is large comes only for a reader who stays over it for 0.7 seconds or presses it, as fine as the camera will show it, and so do the pipelines that draw it. Its time then goes by
only as long as that is there (`Pace` in `render/films.ts`): it waits for what is on its way or has fallen behind, and the ground that it shakes stands still with it. The map goes on, and after half a
second it answers the reader as always. Where something cannot be had without which it cannot begin, it goes back to sleep and the camera flies back.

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

The capital of 大周仙朝 stands where the nine veins converge. Now and then a thread of gold shows through the mountains. After a press the wards darken in turn, the view draws back
as all nine currents run inwards, and follows them under the walls. The ground beats once.

The nine paths follow the crests and watercourses of the original painting, and each dragon takes its shape from the slope. At the far wall a fork of rock suggests a pair of horns. On the near slopes the
viewer looks down along overlapping plates of stone. The original tiles stay in place. [The programs in `tooling/veins`](tooling/veins/README.md) find the light in the paint and cut out the stone.

- At rest and under the pointer `veins-hint.avif` holds only the western and the eastern pass, in two rows cropped from the light map at the same resolution (`VEIN_PASSES`). Only a visible pass with
  light in it is drawn.
- A press loads the full light map and the rock faces once, for all zoom levels of the shot. In `veins.avif` red holds seams picked out of the painted rock, green the light diffused around them and blue
  the order in which the current reaches each spot. The water and lamp maps of the land tell the shader where the gold goes under a stream and where each window shines.
- In `veins-stone.avif` the nine outcrops were painted over two local studies of the same hills, cut along their contours and feathered into the old stone. The sheet covers the centre half of each axis of
  the light map. The lamps go out only once both sheets are there, for nobody is to wait in the dark.

### The buried city

Southwest of 须弥山 the road runs out among broken pillars. A press brings the stones back into their courses, then the palace, markets and towers return, and the streets fill for two and a half seconds in the evening
light. A gust sweeps the city away. One window under the eaves of the half-buried eastern tower stays lit a little longer, and the camera comes closer to that.

The two paintings follow a plan drawn over the same crop of the dunes. Soft masks join them to the original ground at every scale, leaving the tiles alone. [The programs in `tooling/city`](tooling/city/README.md) make three sheets of them, which share the coordinates of `CITY_SHEET`.

- `city-ruins.avif` holds the exposed stones and paths from row 320 through 831. Only this inset loads at rest.
- `city-time.avif` loads under the pointer. It records when each part returns in red, the cast shadows in green and the distance along them in blue.
- `city.avif` holds the restored city, and below it eight steps of each traveller and pack camel. The stones in `render/city.ts` take their faces from this sheet and their arrival times from the same map as
  the standing walls.

A press asks for the restored city and prepares the masonry and the travellers on successive frames. The first stone waits for the sheet, whose paint then fades in. The last airborne grains still take
their colour from it. Once they settle neither of the two sheets needs to stay.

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
it leaves behind, and the column after its dive. **The program does not know the leap**: after a change to that its waves have to be designed anew by hand before both films are
made again, or the water no longer fits the body. Besides its colours a sheet tells of each spot:

- How much of the map the water covers. Between two claws of foam and in the strokes at its foot one sees the sea of the map, whatever that shows there: clouds from afar, none from close by.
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

**It changes its land for good.** From then on the coast is broken, the old lake is dry, and the beast lies there as a mountain of bare rock, which is nothing but its own body. From the changed land it can be woken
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

**Later the cold in the ice answers, and the camera stays with the reader**, for by then they have seen all there is. Under the pointer the snow parts and a cold light gathers in the ice, and the blades near it catch that as iron does before a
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

## How it is drawn

The code under `src/ui` has four parts. Each builds only on those above it, except that `life` says what a cut-out is:

| Folder | Holds |
| --- | --- |
| `art` | The painting: its tiles, maps, outlines and cut-outs, where each place stands on it and what of it belongs to the place |
| `life` | What lives on it, as data and as functions of the clock |
| `render` | What a frame shows, written against `device.ts`. Only `webgpu` and `webgl` in it know a graphics API |
| `stage` | The camera, the names and the loop that paints, and the page's side of all that: the reader's gestures, the layout, the lettering, and what a browser remembers |

`math.ts` beside them holds the numbers that all of them share, such as the chance that is always the same for the same keys, and
`art/ground.ts` how pieces of the ground lie to each other. `index.tsx` renders the page's part and tells the scene who lives where and
what is chosen (`Scene.heed`); the scene never reads that back from the page.

**Threads.** The map runs in a worker of its own (`stage/worker.ts`), and its pictures are loaded and decoded in another (`render/decoder.ts`). So
nothing that the page does, such as filtering its gallery, holds up a frame. `stage/map.ts` is the map and knows no page. `stage/scene.ts` is the
page's side. They talk through the two interfaces in `stage/contract.ts`: `Orders` is what the page asks, `Reports` what the map tells. A call of
either goes out as a message; to add one, add it to the interface. Where a browser cannot draw in a worker, the same map runs on the
page's thread with the same calls.

What the page keeps is what readers read or press beside the picture: the inscription, the tools, and **a button for every location, unseen, for
the keyboard and for readers who hear the page**. The buttons come to their places when the map rests. What a pointer presses the map
finds out by itself (`Names.under`), so it is right in the middle of a movement as well. Without any graphics the buttons are shown, on a dark ground.

`render/painting.ts` puts a frame together. It draws the tiles, leaves out those that finer ones hide, and passes them
through one scene shader. The ground and the moving pieces share the loaded windows and their positions.
Each window records where its finer neighbours begin in one list of opaque interiors.
`contents.ts` says which pictures a view needs, and how many pixels of a map or an outline show
in it: a file is loaded only as large as that, and once more when the reader comes closer. A flight loads the painting it
passes, and all that its end needs. 天机阁 is loaded only while it drifts through the view. `pictures.ts` loads them and keeps
those that are out of view as long as all together fit a budget of graphics memory, counted in bytes.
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
- `shaders` holds the shaders in WGSL, put together by `source.ts`. The GLSL of WebGL is generated from them with
  [naga](https://github.com/gfx-rs/wgpu/tree/trunk/naga). After a change to a shader or to `pipelines.ts` run
  `pnpm --filter @daoyuan/world-map generate:webgl-shaders`; a test fails while `shaders.generated.ts` is out of date.

**Time.** At 240 frames a second one has 4.2 milliseconds. What takes longer is cut into steps, of which a frame takes one or two:
`Device.texture` brings a picture to the graphics card strip by strip, and the layers of the places and their lights are prepared one by one, most of
them while the first pictures load (`createPainting`). **New work of that kind has to be a generator as well.** Once a frame has spent five milliseconds on
pictures it begins no further step (`TAKING` in `render/painting.ts`): Safari goes through a whole picture for each strip of it. A frame is painted as often as the screen
asks for one. Where the device cannot keep up while the map moves, the painting is worked out with fewer pixels until it rests
(`SWIFT` in `stage/map.ts`); shaders go on counting in pixels of the canvas, and `frame.grain` says how many of them one of the painting stands
for. While the map changes its size only the part that shows is painted.

**Memory.** Pictures take most of it. `Picture.keeping` says how each may lie on the graphics card, and `webgpu/packing.ts`
packs it there, with all its levels, into blocks that the card reads directly. The painting is `packed` into a quarter of its size
(BC7 on desktops, ASTC on phones). In a map every colour is a number of its own, so they are packed `apart`, one by one and side by side
(BC4 or EAC), into three eighths. **Do not pack a map like the painting**: it is enlarged on the screen, and the water then shows
bubbles of four pixels. Cut-outs are transparent and stay `exact`. WebGL has no compute shaders to pack with and keeps all pictures as they are.
`shaders/source.ts` hides the difference: `apart` reads a map either way.

Of a [film](#wonders) only the picture that shows is a texture, and the next one where the shader draws it along to that. The few after it wait where their decoder has left them.
Meshes sharing the same immutable rows share one buffer per device, including the strips of water that run off the Kun and the drops that leave them.

Rows are counted from the south on every target. WebGPU counts them from the north, so `source.ts` turns the targets
upside down there and the canvas not. In WGSL both sides of `select` are always worked out: use `if` where one of them
reads a texture. The scene and the mist also run as compute shaders, where the driver cannot tell the level of a texture,
so everything they call has to give it.

**What is kept.** While the view rests, WebGPU works out only the parts of the scene that have changed enough to be seen.
`webgpu/kept-scene.ts` cuts the canvas into tiles of 8 pixels and measures by how many of the 255 steps of a colour each
has moved since it was last worked out. From that follows for how many frames it can be left alone, so what a
tile shows is hardly ever more than two steps off. A tile is due at once when the painting under it changes or lightning strikes beside it.
An effect that begins suddenly would come late in a tile that has been still for long. Every part of the scene therefore
says with `stir` that it goes with the time, `SUDDENLY` or `SLOWLY`; **a new effect has to do so as well**, right after
the line that returns where it has nothing to do. While the camera moves, the scene is drawn straight to the canvas.
Every render pass has a cost of its own, however little it draws, so the mist, the scene and the coarser levels of the
targets share one compute pass. Windows of the maps lie deep over each other, so each is left out wherever a finer one hides it.

The shaders are commented text, which no minifier shortens. The Wiki's build takes the comments out
(`apps/wiki/tooling/build/performance/map-shaders.ts`).

**Zoom.** `render/look.ts` projects the ground once for both the painters and the shaders. Use `scale` for lengths in 亿里.
For a fine stroke or halo sized in CSS pixels close up, use `detail`. Below the scale of level 6 in CSS pixels it shrinks
with the painting. The grain of water and sand takes its size from `patternLevel`, so it shrinks too. All noise repeats, so what is
broad must not shrink: gusts, glades, veils of sand and the light in the wall of heaven would lie side by side like tiles. They take
their size from `level` and are as broad on screen at every zoom. On the way out the strokes on open water are left only in the heart
of a gust, and from afar there are none. Check a change to any of this in whole windows of open sea and desert at every zoom: a small
crop hides a grid.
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

Everything follows from one clock, and a frame shows the same whatever came before it, but for those two steps. For a
reader who asks for less motion the clock stands still.
