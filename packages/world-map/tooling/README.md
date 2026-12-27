# The programs behind the art

Much of what the map shows was worked out or painted by programs before it became a file in `src/ui/art`. They are kept
here, so that it can be changed later and made again.

**A wonder brings its programs with its art, in the same commit.** What they make on the way lies in
`.daoyuan/world-map`, which Git ignores: bakes of many gigabytes, takes of the painters, films to look at.

| Folder | What it makes |
| --- | --- |
| [`kun`](kun/README.md) | the sea from which the Kun leaps and into which it dives: waves that are designed one by one, the program that draws them, and their films |
| [`dragon`](dragon/README.md) | the fire of the dragon: two simulated fires, and the light on its bones, which was painted |
| [`deer`](deer/README.md) | the beast that sleeps under 东极青木域: its body and its three films, its dust, and the land that it leaves behind |

What several of them need:

- `ground.py` cuts a piece out of the map as it is published, to trace on it or to have it painted over.
- `paint.py` has an image model paint what a `paintings.toml` describes. **Every take costs money.**
- `browser.ts` opens a page of this package with a graphics card, for programs that run in a browser.
- [`testing/stage`](../testing/stage/stage.ts) shows a wonder as a reader sees it who has pressed it, with the map's own
  camera: pictures of single moments, a film, or how smoothly it plays, in Chromium and in Safari's engine.

  ```bash
  pnpm exec tsx packages/world-map/testing/stage/stage.ts look kun 2.6 10.5
  ```

All of them are started from the root of the repository. They need `pnpm install`, [uv](https://docs.astral.sh/uv/),
which gets the Python packages by itself, and the Chromium of Playwright. The sea needs a Mac with Apple silicon and
Xcode as well, all films an ffmpeg with SVT-AV1 and x265, and the ground that breaks under the deer
[Blender](https://www.blender.org).

## Adding the next one

1. Give it a folder with the name it has in `WONDERS`, a `make.sh` that runs all steps in their order, and a `README.md`
   with the way it is made, where its paintings lie, and what was learnt.
2. Take what the map knows about it from the map (`src/ui/tooling.ts`): where it lies, when it begins, how it moves. A
   number that stands in two places will differ one day.
3. Keep the numbers that shape it apart from the code, by name (`kun/water/Breach.swift`, `dragon/fire/eye.ts`).
4. Let the last step write into `src/ui/art/wonders`, or into another folder if it is given one, to look at it first.
5. Say which paintings cannot be made again. A painter never paints the same picture twice, so those are originals.

What holds for all of them:

- They have to look painted by the hand that painted the map, and old. What looks like a model or a museum piece is
  wrong, and so is what outshines the map. Under the pointer something small answers, and a press does the rest.
- GPT Image is for designs alone. It shifts what it should keep and leaves a grain that makes land restless. Nano Banana
  keeps everything in its place, so what it paints can be laid into the map.
- **What moves is designed, and drawn anew for every picture**, in the hand of the map: neither simulated nor a painting
  that is moved. A simulation has no composition, and a painting that is stretched, bent or faded looks like a toy. Only
  how it looks counts, not whether it could be. The fires of the dragon are older than this rule and were accepted.
- Look at it early with the map's own camera, and measure in Safari too. Chromium played the sea of the Kun with 120
  frames a second when Safari played it with 4.
