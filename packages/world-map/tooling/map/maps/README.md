# What moves in the painting

The painting stands still. What the map moves in it, water and fire, mist and sand, leaves, lamps, boats and floating
rocks, it finds in the pictures that are made here. What it does with them stands in the [README of the
package](../../../README.md#how-it-is-drawn). This makes all of them anew, in about four minutes on an M-series Mac:

```bash
map/maps/make.sh
```

| Step | What it makes | What that follows from |
| --- | --- | --- |
| `coast.py` | how sea, lakes and land lie in the whole mortal world, for the other steps | the coast |
| `sea.py` | `sea.webp`: how far the coast is, and how much surf runs up it | the coast, and the tiles |
| `effects.py` | `effects.webp`: where water, fire and mist may move, seen from afar | the lands of the atlas, and the ruin of the dragon |
| `cutouts.py` | `cutouts/*.avif` and `cutouts.ts`: what was cut out to move by itself, the ground behind it, and where all of it lies | [`things.toml`](things.toml), the outlines of these things, and the tiles. For wheels the painting as well, for boats the flow of their window, and for what has `spares` the outlines of what stands there |
| `fronts.py` | `fronts/*.avif`: what stands before water and mist, as finely as it is painted | the outlines of what stands, without what moves by itself |
| `motion.py` | `motion/*.avif`: for each of the 102 windows the flow, the mist, and leaves and lamps | the maps of the windows, the coast, the ruin, and what moves by itself |
| `over_deer.py` | fits two of these to the land over the deer, which is newer than they are | both, `solid`, and the tiles |
| `ghost-sheet.ts` | `ghosts.avif`, the walkers along 黄泉冥河引 | the brushwork in `ghosts.ts` and the poses in `GHOST_SHEET` |

To draw just the walkers, run `pnpm exec tsx map/maps/ghost-sheet.ts`. Each of the first three rows shows one
walker in stride. The next three show them drawing their sleeves in to make room. The last four belong to the
one with the red scarf. The map draws their reflections in the water below their hems.

A step that needs what another leaves in `.daoyuan` says so where that is missing. **What lies there is always from the
last run, also from one into another folder.** So whoever takes a change back first runs `coast.py` or `cutouts.py` once
more, whichever has read it.

`ground.py` says where everything lies, `shore.py` brings the coast into a window, and `ruin.py` keeps lava and mist off
the ruin. A thing is cut out in `cut.py`, all boats of a place together in `boats.py` and wheels in `wheels.py`. They
build on `things.py`, which reads the table, `matting.py` for the rims, `behind.py` for the ground and `seen.py` for the
painting as a reader sees it. `moving.py` tells the maps where something is gone.

**The coast is told in one place**, the squares in `coast`. `sea.webp` and the shore in the maps of the windows both
come from them, or the surf of one would run up the shore of the other.

## The originals

`kit/fetch.sh map` fetches them with the painting. North is up in all of them, and one of a window covers exactly its
square. Most were drawn once. [The market tree](../../market/README.md) remakes `windows/market/{flow,mist,sway}.webp`
from the two wider windows and its own outlines. The ruin supplies its own maps as well.

| Original | What it is |
| --- | --- |
| `windows/<window>/flow` | red and green: the way and pace of what runs, to the east and to the north, 128 at rest. Blue: 128 where nothing runs, below it water, above it lava, fire and cloud |
| `windows/<window>/way` | the same for dry sand and for steam. At rest it is half as long as at full pace, so that it always has a direction |
| `windows/<window>/mist` | how mist hangs there, as a code, see below |
| `windows/<window>/spray`, `sand` | the feet of falls, and where dry sand runs or blows |
| `windows/<window>/sway` | how far leaves give way: nothing at the trunk and on all that is solid, most at the free ends |
| `windows/<window>/lamp`, `shine` | lamps and lit windows, and edges of metal, crystal and ice that can flash |
| `fronts/<window>` | what stands before water, mist and spray, for the windows of the places |
| `things/<place>/<thing>` | the rough outline of what is cut out, on the piece of the painting that `things.toml` gives it. `-shore` is what stands before the water beside a boat |
| `coast/<west>_<north>` | the coast in 67 squares: white is the open sea, grey a lake. `rest` says much more coarsely where water is beyond them |
| `solid` | what stands in the mist on the land over the deer, its ridges with their trees |
| `ruin/cover`, `ruin/glow` | what the ruin of the dragon covers, and where lava glows in it. **[Its programs](../../dragon/ruin/README.md) make these two**, so they are not to be patched here. In the same way [those of the glacier](../../army/untouched/README.md) write the `mist` of `ground-g3` and `ground-g4` |

They came to be in three ways, and were looked at over the painting before they were kept:

- **Nets that outvoted drawings, and decisions by eye.** An image model coloured each window by what is there: water,
  falls, fire and mist. These drawings were uneven. So one small net for water and one for mist learnt from all of them
  at once, on what SAM 2 sees in the painting, and judged each window without having seen its own drawing. What was
  still wrong was put right by eye in lists: 484 outlines of roads, roofs, flower beds and ice that are no water, and
  springs, mouths and divides for the streams. The way of the water was then worked out from these for the whole map at
  once, between its banks and from each spring to its mouth.
- **A segmentation model** (Grounding DINO and SAM 2) that was asked for trees, flowers, banners, boats and birds. From
  these outlines and the colour of leaves follows how far each spot gives way to the wind. The outlines of what stands
  come from a net that learnt from all of these maps where they are sure, and from strokes for the chains, poles and
  rims that it missed.
- **The paint itself.** A lamp is a small warm spot much brighter than what lies around it, without the leaves, blossoms
  and statues that look the same, and those were found by eye. The coast was read as the sharpest edge of the paint: on
  ice and sand from the smooth sea inwards, on rock along the shore that the maps knew. Then each square was looked at,
  and where haze hides the coast it was drawn by hand, from tree to tree and from peak to peak.

The nets, what they learnt from and the models are not here. **Correct a map, and never read one anew as a whole:** a
new reading decides otherwise in some hundred places that were right.

## When the painting changes

Where everything still stands as it stood, cut the tiles and then run `sea.py` and `cutouts.py`, and over the deer
`over_deer.py`, for they take their colours from these. If something else is there now, correct the originals of that
spot by hand as well, and make what follows from them.

1. See which windows show the spot, and where on them it lies:

   ```bash
   uv run map/maps/ground.py -690 -240
   ```

2. Cut out the painting of such a window, as large as the original that you correct, to have something to draw on. `mist`
   has 1440 pixels a side, nearly all others have 1024, and each of the `fronts` has its own size. So for the mist of
   `shushan`, whose middle is -690, -268 and whose half is 136, the scale is 1440 / 272:

   ```bash
   uv run kit/chart.py -826 -404 -554 -132 5.29412 ../../../.daoyuan/world-map/map/maps/shushan.webp
   ```

3. Draw over the original in any program for pictures, in **every** window that shows the spot, and save it as WebP
   without loss.
4. Run the steps of the table that follow from it, first with a folder, and look at it in the map.

| What is there now | What to correct | What to run |
| --- | --- | --- |
| rock, a house or a road where water, fire or cloud ran | `flow` to 128, 128, 128, and `spray` to black | `motion.py`. Where boats lie, in `jiankang` and `qingyinhu`, `cutouts.py` and `fronts.py` before it |
| water where none was | `flow`: red and green its way, 128 for a pond. Blue is 89 at the bank, 21 ten map units out and 0 far from it | the same |
| more mist, or less | `mist` | `motion.py` |
| another lamp, tree or golden edge | `lamp`, `sway`, `shine` | `motion.py` |
| another coast | the square in `coast`, and nothing in the windows | `coast.py`, `sea.py`, `motion.py` |
| something solid before water or mist, or no longer | `fronts` | `fronts.py`. Where something moves close to what stands, in `yanji`, `xinglingu` and `yaochi`, `cutouts.py` before it and `motion.py` after it |
| a thing that moves has another form or place | its entry in `things.toml` and its outline in `things` | `cutouts.py`, `fronts.py`, `motion.py` |
| a new thing is to move | the same, with an entry of its own | the same |

- **The value of the mist is a code**, and two codes that are mixed mean a third thing. So draw it without soft edges,
  and let no border of it cross a post or something that moves by itself.
  - 0 to 56: none hangs there, but a dense bank may lap so far up what stands in it.
  - 102 to 168: painted cloud, which rolls and takes the paint along. It is the higher the farther it is from anything
    solid: 102 beside a rock, and 168 from 16 map units on.
  - 194 to 255: low mist between things that stand in it. The paint holds still, and the denser it is the higher.
- An outline in `things` need not be exact, only within two pixels of the closest tiles. `cut.py` finds the rim in the
  paint. If a thing is missed or taken for too much, tell it with `add`, `less` and `keep` instead.
- `cutouts.py --only <place>` makes a single sheet, and `cutouts.ts` keeps what it has of all others. Look at what it
  says of the worst thing: what is far off at rest jumps when it begins to move. Some are off on purpose, because they
  go on under what stands before them.
- **After `motion.py` the deer has to follow.** Its land is newer than the two wide windows over it, so they lie in
  `.daoyuan` until `over_deer.py` fits them to that. The maps of the land that [the deer](../../deer/README.md) leaves
  behind start from both. If one of them came out otherwise, run `deer/make.sh land`, or `deer/make.sh body land` where
  `.daoyuan` is empty.
- The sea of the Kun ends at the coast that `sea.webp` tells, and is packed into its films. So after another coast there
  run [`kun/make.sh`](../../kun/README.md).

Something as large as the ruin of the dragon is told as that is: one picture of what it covers, for flow, mist and
effects alike (`ruin.py`).

## What was learnt

- **Still paint is better than bad motion.** Five wheels of 万法宗 stand still again, for they smeared when they
  turned, and of the largest only rims and teeth go round.
- The strokes of a stream show along which line it runs, but not which way. Guessed from them, one half of a stream ran
  against the other and falls climbed. It needs a spring and a mouth.
- A fall keeps its paint. Only light runs down in it, where it is painted lighter than its rock.
- Mist must never carry what stands in it. Once swords swam through the sword mound and wings bent beside a beast. So
  the map tells cloud, which may take its paint along, from low mist, which may not.
- The maps are coarser than the paint, however well they are made. Whatever stands before water needs an outline as fine
  as it is painted.
- A shore that is off by a few map units puts white shards on rock and grey patches into the sea. `sea.webp` is without
  loss for the same reason: packing it moved the coast by up to six.
- Where a window fades into a wider one, the wider one's mist has to be there already. **So pack all windows once a mist
  has changed**, not only that one.
- What is cut out leaves a pale line in the air, for painters draw one around things. The line belongs neither to the
  thing nor to the ground (`without_halo`, `edges_of`).
- A boat carries its shade and the light of its lamps with it. So these were taken out of the painted waves first, and
  the waves stayed where they are.
- The ground behind a thing is completed from the paint beside it, never by an image model. The search for patches runs
  in several threads, and once it depended on which of them was faster, so no sheet came out twice the same. Now it
  does.
- A picture packed with one thread is another file than one packed with several. The programs always take two.
