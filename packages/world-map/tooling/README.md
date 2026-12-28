# The programs behind the art

Everything that the map shows was worked out or painted by programs before it became a file in `src/ui/art`. They are
kept here with all that they start from, so that **any of it can be changed later and made again from this repository
alone**.

| Folder | What it makes |
| --- | --- |
| [`map`](map/README.md) | the painting itself, cut into tiles, and the maps of what moves in it |
| [`veins`](veins/README.md) | the light in the nine dragon veins of 神都洛阳, and the rock that shows them |
| [`city`](city/README.md) | the buried city, as it lies there and as it was |
| [`dragon`](dragon/README.md) | the ruin of the dragon and the fire in it |
| [`kun`](kun/README.md) | the Kun, and the sea from which it leaps and into which it dives |
| [`deer`](deer/README.md) | the beast under 东极青木域: its body and its three films, its dust, and the land that it leaves behind |
| [`army`](army/README.md) | the host in the glacier under 北冥雪原, the film in which the ice over it falls, and the land that this leaves behind |
| `kit` | what they share |
| `originals` | what they start from and what no program can make: paintings, and what was drawn by hand |

There are three kinds of files, and each has one place:

- **Originals** lie in [`originals/<folder>`](#originals), in Git LFS.
- **Art** is what comes out in the end. A `make.sh` writes it into `src/ui/art`, or into the folder that it is given, to
  look at it there first. Those of the deer and of the army are given stages instead, and their single programs take the
  folder. From the same originals the same art comes out, byte for byte on the same machine.
- **Everything on the way** goes to `.daoyuan/world-map/<folder>`. Git ignores it, and it can be deleted at any time.
  Then all steps of a `make.sh` have to run once more, and not only the one that is wanted. All of it together takes
  about 55 GB, of which 45 are the pictures of the deer and the army before they are packed into films.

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
- [`testing/stage`](../testing/stage/stage.ts) shows a wonder as a reader sees it who has pressed it, in the views
  through which the map's camera goes with it: pictures of single moments, a film, or how smoothly it plays, in Chromium
  and in Safari's engine.

  ```bash
  pnpm exec tsx ../testing/stage/stage.ts look kun 2.6 10.5
  ```

## The kit

| File | Holds |
| --- | --- |
| `paths.py` | where everything lies. `original()` finds an original or says how to fetch it, `made()` finds what another program has made or says which one that is, and `art_folder()` is where the art goes |
| `facts.py`, `facts.ts` | what the map knows, straight out of its own code: where a wonder lies, when what happens, how films and sheets are laid out, and how its maps code what they tell. **A number that stands in two places will differ one day** |
| `chart.py` | any piece of the published map at any size. As a program it cuts one out, to trace on it or to have it painted over |
| `painting.py` | the same of the painting from which the map's tiles are cut, the light in which the map shows it, and the way back into its sheets |
| `piece.py` | the piece of the painting that a wonder changes: the land there as it was before, and what is new on every level |
| `joining.py` | how a painted window is laid over the land and joined to it, so that nobody sees where |
| `pictures.py` | how pictures are read and kept, and what is done to them everywhere: how bright they look, how a mask grows, how paint goes on into a hole |
| `twins.py` | finds what a painter has painted twice, for he copies what he is shown. **Run it over whatever has been painted anew** |
| `films.py`, `pops.py` | packs the sheets of a film into the files that the map plays, and compares these with what was packed; and finds what appears or vanishes in a film from one frame to the next |
| `raster.py` | draws painted triangles with a depth of their own |
| `physics.py` | moves things by their weight, in Blender |
| [`clouds`](kit/clouds/plan.ts) | dust and snow in a film: billows that a program places and times, drawn on the graphics card before and behind what is there |
| `windows.py` | the maps of what moves, for a wonder that changes them |
| `browser.ts`, `gpu.ts` | a browser with a graphics card for the other programs, and what they do with that |
| `paint.py`, `draw.ts` | has an image model paint what a `paintings.toml` describes, and draws the outlines that it is shown. **Every take costs money**, and is known by all that its painter was told and shown |
| `fetch.sh` | fetches originals |

## Originals

A painter never paints the same picture twice, and a line drawn by hand is drawn once. So these files are kept as they
were made, without loss. They are more than a gigabyte, and every download counts against the monthly quota of the
repository. Therefore nothing fetches them by itself, neither `pnpm bootstrap` nor CI. Whoever needs them asks for them:

```bash
kit/fetch.sh dragon
```

## What follows from what

- The ruin of the dragon, the land over the deer and the glacier over the army are painted into the painting
  (`dragon/ruin`, `deer/untouched`, `army/untouched`).
- The tiles are cut from the painting, and what moves is cut out of the tiles (`map`, `map/maps`).
- Everything else begins with the tiles as they are published: the city, the veins, the coast before which the Kun
  leaps, and the land that the deer and the army change. **So whoever renews tiles there runs their `make.sh` once
  more.** Where nothing has changed they write the same files. The changed lands have to follow wherever in the mortal
  world that is, for from afar their tiles show all of it (`deer/make.sh land`, `army/make.sh land`).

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
2. Take what the map knows about it from the map (`kit/facts.py`): where it lies, when it begins, how it moves.
3. Keep the numbers that shape it apart from the code, by name (`deer/traced.toml`, `dragon/fire/eye.ts`).
4. If it changes its land for good, its `land.py` writes that down as a `Changed` (`map/changed.py`), and all else about its
   tiles is there already, also where they meet those of another wonder.
5. Bring its originals, its programs and its art **in the same commit**, and prove that the one makes the other: empty its
   folder in `.daoyuan/world-map`, run `make.sh`, and `git status` shows no change.

What holds for all of them:

- They have to look painted by the hand that painted the map, and old. What looks like a model or a museum piece is
  wrong, and so is what outshines the map. Under the pointer something small answers, and a press does the rest.
- **What is new in the land is painted by Nano Banana**, which keeps everything else in its place. GPT Image shifts what
  it should keep and leaves a grain that makes land restless. So it is for designs, and for what is cut out of its
  painting and gets a sheet of its own: the rock of the veins, the buried city, the Kun and the wanderer.
- **What moves is designed, and drawn anew for every picture**, in the hand of the map: neither simulated nor a painting
  that is moved. A simulation has no composition, and a painting that is stretched, bent or faded looks like a toy. Only
  how it looks counts, not whether it could be. The fires of the dragon are older than this rule and were accepted.
- Look at it early with the map's own camera, and measure in Safari too.
