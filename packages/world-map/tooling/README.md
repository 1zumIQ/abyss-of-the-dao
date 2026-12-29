# The programs behind the art

The public repository contains the art in `src/ui/art` and the programs that make it. Running the map, its
preview or the tests needs only the finished art. Rebuilding the art also needs the [private originals](#originals).

| Folder | What it makes |
| --- | --- |
| [`map`](map/README.md) | the painting itself, cut into tiles, and the maps of what moves in it |
| [`market`](market/README.md) | the canopy, the hollow and its motion window, the four lamps and the traders on the steps |
| [`wedding`](wedding/README.md) | the wedding chair, the travellers and the stone in front of them outside 神都洛阳 |
| [`peak`](peak/README.md) | the pine peak east of 蜀山, the valley behind it, its feet and the mist they stir |
| [`veins`](veins/README.md) | the light in the nine dragon veins of 神都洛阳, and the rock that shows them |
| [`city`](city/README.md) | the buried city, as it lies there and as it was |
| [`monk`](monk/README.md) | the monk sweeping below 大雷音寺 and a closer view of the paving |
| [`dragon`](dragon/README.md) | the ruin of the dragon and the fire in it |
| [`kun`](kun/README.md) | the Kun, and the sea from which it leaps and into which it dives |
| [`deer`](deer/README.md) | the beast under 东极青木域: its body and its three films, its dust, and the land that it leaves behind |
| [`army`](army/README.md) | the host in the glacier under 北冥雪原, the film in which the ice over it falls, and the land that this leaves behind |
| [`alchemy`](alchemy/README.md) | the little alchemy house in 杏临谷, its loose roof and the disciple who puts it back |
| [`moons`](moons/README.md) | the skin and translucent fins of the carp in 青音湖 |
| [`web`](web/README.md) | the jointed leg behind the far peak of the web in 东极青木域 |
| [`tenth`](tenth/README.md) | the extra storey of 万宝楼, the shadow in the window and the silk curtain |
| [`bargain`](bargain/README.md) | the traders at the foot of 万宝楼, their goods and the low eaves that hide the chase |
| [`sunset`](sunset/README.md) | the glacier on the west coast of 北冥, the light inside it and the snow that catches it |
| [`fox`](fox/README.md) | the peach boughs, the clearing under the pine and the fox's three attempts in 青丘国 |
| [`rabbit`](rabbit/README.md) | the rabbit, mortar and falling ice flowers on the east gallery of 广寒宫 |
| [`shed`](shed/README.md) | the little snake, the grass on the bank of 碧玉温泉 and both empty skins |
| [`falls`](falls/README.md) | the wet cliff and the quiet pool under one of Kunlun's jade falls |
| [`hundred`](hundred/README.md) | the room that six stars draw above 星辰塔, its lamp and the night behind it |
| [`bottle`](bottle/README.md) | the drift bottle, cottage, white blossoms and lamplight off 蓬莱仙岛 |
| [`feather`](feather/README.md) | the bend of the weak water at 玄冥仙域, the drowned palace and the hand that catches the feather |
| [`ape`](ape/README.md) | the young ape, the hand behind the ridge and the light on the ore in 万妖山脉 |
| [`desk`](desk/README.md) | the painting table beyond the wall, the ink island and the hand that rolls up 玄天界 |
| [`chest`](chest/README.md) | the coffer that swallows treasure hunters in 陨圣乱墟, both sisters and the ground under them |
| [`explosion`](explosion/README.md) | 苏灿灿 and the ledge on which she stands, north-east of 神都洛阳, and the crater that her spell leaves in the river bend. All that burns there is computed by the map |
| [`ginseng`](ginseng/README.md) | the shore by the forest pool in 东极青木域, the ginseng spirit in all its drawings, its leaves, its pot and the stone |
| [`gourd`](gourd/README.md) | the round beast that catches its tamer at 灵墟宗, his sleeve, and the slope and the sleeping dragon behind them |
| [`suns`](suns/README.md) | the pilgrim who praises the three suns of 炎极仙域, the saddle under the mist on which he stands and the colossus behind it |
| [`duel`](duel/README.md) | the red dusk over the sword heap of 庚金剑冢, the weapons of both armouries, their dust and the clouds behind them |
| [`studies`](studies/README.md) | earlier views beside the current map, details for tracing, key frames and films of the hidden scenes |
| `kit` | what they share |
| `originals` | the accepted paintings, their guides, hand drawings and the map sheets used by other programs. What was not chosen stays [out of the repository](#originals) |

Some scenes are drawn as the map runs. They need no separate picture to fetch or pack.

- On 蜀山, change the pupil's [poses and flight](../src/ui/life/practice.ts) or the [brushwork](../src/ui/render/practice.ts).
- At 庚金剑冢 the [original strokes](../src/ui/render/woodcutter.ts) share that brush. The [path, poses and sword](../src/ui/life/woodcutter.ts)
  and [foreground edges](../src/ui/render/shaders/woodcutter.ts) are measured east and north from the ford at (-1496, -40.5).
- South of the buried city in 西漠, the [original brush strokes](../src/ui/render/skiff.ts) draw the reed shelter, boatman,
  paddle and two cuts in the sand. The [course and stroke](../src/ui/life/skiff.ts) and [foreground ridges](../src/ui/render/shaders/skiff.ts)
  were traced on a 1232 by 720 view at `-2340,-1185,2.176` with the notch at (-2340, -1220) as origin.
- On 北冥雪原, change the [steps on the slope and in the air](../src/ui/life/footprints.ts) or the
  [snow under each sole](../src/ui/render/shaders/footprints.ts).
- North of 青丘国, the [nine curves and the banks of the mist](../src/ui/life/tails.ts) are measured east and north
  from the flowering ridge at (2993, 1156). The [brush](../src/ui/render/shaders/tails.ts) draws the rose undercoat,
  pale tips and escaping wisps of all ten tails. These are the originals.
- In 无垠沙海镜像 the [traced crests and stroke](../src/ui/life/dunes.ts) shape the opening. The
  [falling sand](../src/ui/render/shaders/dunes.ts) frames the original galaxy, aligned on its white star
  in [the painter](../src/ui/render/painting.ts).
- At 桃花宗 the [steps and the flight of one petal](../src/ui/life/peaches.ts) are measured from the bend
  behind the roof. The [brush strokes](../src/ui/render/peaches.ts) are the original drawings.
- At 五行碎层 the [tracings](../src/ui/art/falling-isle.ts) use pixels of the individual pieces on the
  [cutout sheet](../src/ui/art/cutouts/suiceng.avif). The [painter](../src/ui/render/falling-isle.ts) joins the paving to
  the cliff along their common rim and draws the two tails of silk from the same knot. If a piece is cut anew,
  check its tracing in the [fall](../src/ui/life/falling-isle.ts) and at both edges of the [crack](../src/ui/render/shaders/falling-isle.ts).
- In 杏临谷 the [bridge tracing](../src/ui/art/cranes.ts) follows a 1344 by 816 view at `-29,-1116,16`.
  The [flight and stride](../src/ui/life/cranes.ts) pose the [original drawings](../src/ui/render/cranes.ts).
  The [foreground](../src/ui/render/shaders/cranes.ts) keeps the cliff, eaves and bridge posts in front.
- South-west of 建康 the [two rods and their catches](../src/ui/life/fishing.ts) move from the stone under the willow.
  The [drawings](../src/ui/render/fishing.ts) use the brush of the sword lesson. Only the [willow and waterline](../src/ui/render/shaders/fishing.ts)
  need a shader of their own.
- North of 庚金剑冢 the [guide, camels and loads](../src/ui/render/caravan.ts) are drawn in strokes, using the
  [city camel](city/travellers.py) as a study. The [road and rocks](../src/ui/art/caravan.ts) were traced on a
  1920 by 1008 view at `-1584,105,16`. The [two walks](../src/ui/life/caravan.ts) use the same poses.
  The [shadow](../src/ui/render/shaders/caravan.ts) takes its colour from the sand under each stroke.

- At the rift in the north-west wall the reader flies through the wall, and in the end the map is woven again. Both follow [the login's times](../src/ui/life/link.ts)
  in [shaders of their own](../src/ui/render/shaders/link.ts). `stage.ts` takes `en` for a reader of English, `at=` for where they stand when they touch the rift, and with
  `changed` it shows the wall as a reader sees it who is held there.

The walkers on 黄泉冥河引 have a [sheet drawn with the other maps](map/maps/README.md).
Across from them, the [boat and the travellers](../src/ui/render/ferry.ts) and
the [queue and the crossing](../src/ui/life/ferry.ts) use map units east and north of the black point at `-315,-2168`.
The [water and fog](../src/ui/render/shaders/ferry.ts) share the grain of the map.

There are three kinds of files, and each has one place:

- **Originals** live in the [private Git LFS submodule](#originals) at `originals/`.
- **Art** is what comes out in the end. A `make.sh` writes it into `src/ui/art`, or into the folder that it is given, to
  look at it there first. Those of the deer and of the army are given stages instead, and their single programs take the
  folder. From the same originals the same art comes out, byte for byte on the same machine.
- **Everything on the way** goes to `.daoyuan/world-map/<folder>`. Git ignores it, and it can be deleted at any time.
  Then all steps of a `make.sh` have to run once more, and not only the one that is wanted. All of it together takes
  about 55 GB, of which 45 are the pictures of the deer and the army before they are packed into films. **So nothing may
  lie only there that no program makes**, no outline and no chosen take, and just as little in a folder for scraps.

## Running them

All commands are written for this folder:

```bash
cd packages/world-map/tooling
```

```bash
dragon/make.sh
```

They need `pnpm install`, [uv](https://docs.astral.sh/uv/), which gets Python and its packages by itself, and the Chromium
of Playwright. Films need an ffmpeg with SVT-AV1 and x265, sheets of numbers `avifenc` from
[libavif](https://github.com/AOMediaCodec/libavif), and what falls by its weight, the ground that breaks under the deer
and the ice over the army, [Blender](https://www.blender.org). The fire of the dragon, the sea of the Kun, the dust of the
deer and the snow of the army need a Mac: a browser works them out on the graphics card through Metal (`kit/browser.ts`),
and so far only ever on Apple silicon.

- **Python** works on pictures. All programs have the very same packages (`pyproject.toml`, `uv.lock`):
  `uv run deer/look.py lie 3.0 3.8 16`. Programs import what lies beside them by its name (`from body import Body`) and
  everything else by its folder (`from kit.pictures import blur`, `from dragon.skeleton import body`). Check them with
  `uv run ruff check` and `uv run ruff format`.
- **TypeScript and WGSL** work where a graphics card is needed, on a page in Chromium that `kit/browser.ts` opens:
  `pnpm exec tsx dragon/fire/bake.ts`.
- The sheet makers use the workspace's `sharp`. Packing the market and the wedding, cutting the drawing studies
  and making the glacier guides also need ImageMagick. Unpacking the gate needs `dwebp` from libwebp.
- [`testing/stage`](../testing/stage/stage.ts) shows a wonder as a reader sees it who has pressed it, in the views
  through which the map's camera goes with it the first time, or from as close as a reader comes to a small one: pictures of single moments, a film, or how smoothly it plays, in Chromium
  and in Safari's engine.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts look kun 2.6 10.5
  ```

  With `way` and `again` it films a whole visit: a pointer that comes, presses, goes on over the land that is left, and
  presses once more. `kit/recording.py` then looks through that for jumps:

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film army -2.5 32 at=-766,1545,2.2 way=-1.5:-1015,1430 way=0:-850,1560 way=26:-640,1600 again=27
  ```

  ```bash
  uv run kit/recording.py
  ```

  At `ginseng` the stage holds the stone four times, each time until a little after a berry was offered. `hold=FROM-TO`, once
  for each time, holds it otherwise. This goes straight to the third drop:

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts look ginseng 14.2 15.8 16.9 at=3034,-284,20 hold=0-1.2 hold=3-4.9 hold=7-14
  ```

  For an unpressed map use `map` with a fixed view. This follows the red scarf on the bank of 黄泉冥河引 for one round.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film map 0 18 1280x720x1 at=-332,-2145,16.5
  ```

  At `footprints` the camera rests on the snow, crosses the cliff after seven seconds and, in portrait,
  turns back to take in both ends of the trail.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film footprints 0 18 1280x720x1
  pnpm exec tsx ../testing/stage/stage.ts look footprints 4.5 9.52 13.2 15 390x844x2
  ```

  At `ferry` the pointer approaches the lantern at five seconds and taps at six. The wider view keeps
  the red scarf across the bend in sight too. Use `map` in that view to leave the boat waiting.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film ferry 0 25 1032x664x1
  pnpm exec tsx ../testing/stage/stage.ts look ferry 5.79 9.3 11.5 14 19 1584x990x1 at=-327,-2159.5,15.4
  ```

  At `dunes` the hand passes over the buried star one second in, from the pavilion towards the rocks.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film dunes 0 5 1920x1080x1 at=-1561,-223,12
  ```

  At `tails` the hand crosses the pink mist from the west at 4.5 seconds, then from the east at 11 seconds when
  the nine have gone. Use `map` to watch the hollow undisturbed.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film tails 0 14 1600x960x1
  pnpm exec tsx ../testing/stage/stage.ts look map 0 5.6 1600x960x1 at=2993,1177,10.9
  ```

  This follows the walk at 桃花宗 from the first pause until both travellers disappear behind the tree.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film map 0 24 1152x720x1 at=961,-663,17.4
  ```

  This keeps the heap, ridge and ford in view from the woodcutter's arrival until the sword stands alone.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film map 0 33 1440x900x1 at=-1500,-20,15
  ```

  At `skiff` the hand approaches from the north as the boat passes the notch, about eleven seconds in.
  The second view follows an undisturbed crossing and the start of the next one.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film skiff 0 21 704x396x1
  pnpm exec tsx ../testing/stage/stage.ts film map 0 33 704x396x1 at=-2340,-1204,2.176
  ```

  At 五行碎层 keep the waterfall and the gate in view for two falls.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film map 0.7 16 1600x1080x1 at=67,1244.3,14.25
  ```

  The two cranes at 杏临谷 drop the fruit on a tap at 7.6 seconds. Use `map` in place of `cranes` to see them
  skim the far parapet undisturbed. At zero the view is clear for tracing.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film cranes 0 18 1152x720x1 at=-29,-1115,17.4
  pnpm exec tsx ../testing/stage/stage.ts look map 0 1344x816x1 at=-29,-1116,16
  ```

  At `fishing` the stage strikes at every bite, so a longer film shows more of what the shoal holds. Use `map`
  with the same view to watch the undisturbed float.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film fishing 0 59 768x432x1
  pnpm exec tsx ../testing/stage/stage.ts look map 0 768x432x1 at=114.02,-864.65,17.4
  ```

  At `caravan` the hand taps the first pack camel's shadow at 5.1 seconds. Use `map` to let the two lines pass.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts film caravan 0 17.6 1120x630x1
  pnpm exec tsx ../testing/stage/stage.ts look map 0 5 10 1920x1008x1 at=-1584,105,16
  ```

## The kit

| File | Holds |
| --- | --- |
| `paths.py` | where everything lies. `original()` finds an original or says how to fetch it, `made()` finds what another program has made or says which one that is, `TAKES` is where all that was painted goes, and `art_folder()` is where the art goes |
| `facts.py`, `facts.ts` | what the map knows, straight out of its own code: where a wonder lies, when what happens, how films and sheets are laid out, and how its maps code what they tell. **A number that stands in two places will differ one day** |
| `chart.py` | any piece of the published map at any size. As a program it cuts one out, to trace on it or to have it painted over. `ruled` puts a ruler in map units along it, and `changed=army` shows the land as a wonder leaves it |
| `painting.py` | the same of the painting from which the map's tiles are cut, the light in which the map shows it, and the way back into its sheets |
| `piece.py` | the piece of the painting that a wonder changes: the land there as it was before, and what is new on every level. **As a program it keeps that land, once, before anything new gets into the painting** |
| `joining.py` | how a painted window is laid over the land and joined to it, so that nobody sees where |
| `pictures.py` | how pictures are read and kept, and what is done to them everywhere: how bright they look, how a mask grows, how paint goes on into a hole |
| `cels.py` | how drawings come off the plain ground on which a painter put them, and how they get onto the sheets of the map: in a grid, or cut close and side by side |
| `twins.py` | finds what a painter has painted twice, for he copies what he is shown. **Run it over whatever has been painted anew**: over a take before it is chosen, and over the map after that |
| `films.py`, `pops.py` | packs the sheets of a film into the files that the map plays, and compares these with what was packed; and finds what appears or vanishes in a film from one frame to the next |
| `recording.py` | looks through a film of the stage: how much moves in it from second to second, and where it jumps |
| `flashes.py` | counts how often a film of the stage flashes in a second. **Run it over every scene that gets bright**: the map allows two, because flashing light can harm readers |
| `repeats.py` | finds a pattern that lies side by side like tiles in what moves. **Run it over every shader that spreads noise over broad ground**, at several zooms |
| `sheet.py` | lays pictures side by side, such as the takes of a painting or moments of a scene |
| `raster.py` | draws painted triangles with a depth of their own |
| `physics.py` | moves things by their weight, in Blender |
| [`clouds`](kit/clouds/plan.ts) | dust and snow in a film: billows that a program places and times, drawn on the graphics card before and behind what is there |
| `windows.py` | the maps of what moves, for a wonder that changes them |
| `brush.ts` | the brush used for the monk, the rabbit and the two apes, with one enlarged cell to draw on |
| `svg.ts` | what drawings in SVG have in common |
| `browser.ts`, `gpu.ts` | a browser with a graphics card for the other programs, and what they do with that |
| `paint.py`, `draw.ts` | has an image model paint what a `paintings.toml` describes, and draws the outlines that it is shown. **Every take costs money**, is known by all that its painter was told and shown, and goes to `originals/takes` |
| `choose.py` | puts the chosen take among the originals, and a sheet of drawings only as fine as the map needs it |
| `fetch.sh` | fetches originals |

## Originals

The `originals/` submodule pins a commit of the private GitHub repository `1zumIQ/daoyuan-art-sources`.
The public checkout skips this submodule even during a recursive clone. To rebuild art, sign in to GitHub
with read access to that repository and set up Git LFS. From `packages/world-map/tooling`, run the following
to check out the pinned commit and download only the dragon folder. Omit the folder to fetch all 1.7 GB.
Each download counts against the owner's Git LFS bandwidth allowance.

```bash
kit/fetch.sh dragon
```

The `before/` folders keep the views used to paint or trace a scene. A new frame from the same spot can already
show a traveller, different mist or a repainted ledge. [The working views](studies/README.md) list these originals
and put them beside the current map. A `paintings.toml` names the guides for another take. Rebuilding the art from
accepted paintings never calls a painter.

When saving a new transparent original, use lossless WebP with `-exact` in `cwebp` to keep colours under zero alpha.

**Keep only the inputs needed to rebuild the art in the private repository.** `kit/paint.py` puts all takes into
`originals/takes/<folder>`, which Git ignores, and `kit/choose.py` puts the chosen one among the originals:

```bash
uv run kit/choose.py chest lick originals/takes/chest/lick-413eab08-3.webp
```

A sheet of drawings is painted many times finer than the map shows it. With `keeps` in its `paintings.toml` only so many
pixels of its width are kept, as an AVIF. The 39 paintings of the [`chest`](chest/README.md) take 17 MB that way, and
with all their takes it was 1.4 GB. So give every new `paintings.toml` such a line, about four times as fine as the map.

The other takes were paid for, and whoever comes back to a painting may find a better one among them than a new one would
be. They stay on the machine that asked for them until somebody deletes them. This shows some of them side by side:

```bash
uv run kit/sheet.py originals/takes/chest/lick-*.webp
```

A take can be laid in as it is as long as its painter would still be told and shown the same: then `kit/paint.py` asked
for as many takes of it says that they are there, and paints nothing. `kit/choose.py` puts it over the original that it is
to replace. What a finished painting has under it now, or what was read from it by hand, has to follow.

## What follows from what

- The ruin of the dragon, the land over the deer, the glacier over the army and the market tree are painted into the painting
  (`dragon/ruin`, `deer/untouched`, `army/untouched`, `market/tree`). The tree also supplies its own flow, mist and sway.
- The tiles are cut from the painting, and what moves is cut out of the tiles (`map`, `map/maps`).
- The market's lamps and travellers are drawn and packed separately from the same hollow and four pose sheets (`market`).
- Everything else begins with the tiles as they are published: the city, the veins, the coast before which the Kun
  leaps, and the land that the deer, the army and the explosion change. **So whoever renews tiles there runs their `make.sh` once
  more.** Where nothing has changed they write the same files. The changed lands have to follow wherever in the mortal
  world that is, for from afar their tiles show all of it (`deer/make.sh land`, `army/make.sh land`,
  `explosion/make.sh`).

**`make.sh` in this folder makes all of it in this order**, from the originals to the last film, in half an hour, and
lists what has come out otherwise than it is committed. In an empty checkout that proves that nothing is missing here:

```bash
kit/fetch.sh
```

```bash
./make.sh
```

## Adding the next one

1. Give it a folder with the name it has in `WONDERS`, a `make.sh` that runs all steps in their order, and a `README.md`
   with the way it is made and what was learnt. Name the folder in the `make.sh` that makes all of them.
2. Before it changes any land, keep that as it was: `uv run kit/piece.py <folder>/untouched`. The painting forgets what it
   covers. The same goes for whatever else it corrects by hand, such as the mist (`army/untouched/mist.py`): **keep what
   was there and the outlines, and let a program lay these over that.**
3. Take what the map knows about it from the map (`kit/facts.py`): where it lies, when it begins, how it moves.
4. Keep the numbers that shape it apart from the code, by name (`deer/traced.toml`, `dragon/fire/eye.ts`).
5. Save the exact frame used for a tracing in `originals/<folder>/before` if later paint will hide or change it.
   Record the camera in [the working views](studies/views.toml). For a repeatable crop, keep the cutting instructions.
6. If it leaves replacement land after its shot, its `land.py` writes that down as a `Changed` (`map/changed.py`), and all else about
   its tiles is there already, also where they meet those of another wonder.
7. Create a branch inside `originals/` before editing. Commit and push the originals there, keeping
   [unselected takes](#originals) local. In the public checkout, stage `originals` to record the new submodule
   commit alongside the programs and finished art. Rebuild from an empty working folder under `.daoyuan/world-map`
   and check that both repositories stay clean.

What holds for all of them:

- They have to look painted by the hand that painted the map, and old. What looks like a model or a museum piece is
  wrong, and so is what outshines the map. Under the pointer something small answers, and a press does the rest.
- **What is new in the land is painted by Nano Banana**, which keeps everything else in its place. GPT Image shifts what
  it should keep and leaves a grain that makes land restless. So it is for designs, and for what is cut out of its
  painting and gets a sheet of its own: the rock of the veins, the buried city, the Kun and the wanderer. It can also paint
  over a collage in the tones of the land, if that is laid back over the land afterwards: [the saddle](suns/README.md#the-saddle)
  of the suns and [the crater](explosion/README.md#the-crater) of the explosion, for which it had a mask.
- **What moves is designed, and drawn anew for every picture**, in the hand of the map: neither simulated nor a painting
  that is moved. A simulation has no composition, and a painting that is stretched, bent or faded looks like a toy. Only
  how it looks counts, not whether it could be. The fires of the dragon are older than this rule and were accepted.
- Look at it early with the map's own camera, and measure in Safari too. Film the whole of it before calling it done, and
  look through that with `kit/recording.py`.
