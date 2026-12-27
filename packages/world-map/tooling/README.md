# The programs behind the art

Much of what the map shows was worked out or painted by programs before it became a file in `src/ui/art`. They are kept
here, so that it can be changed later and made again.

**A wonder brings its programs with its art, in the same commit.** What they make on the way lies in
`.daoyuan/world-map`, which Git ignores: bakes of many gigabytes, takes of the painters, films to look at.

| Folder | What it makes |
| --- | --- |
| [`deer`](deer/README.md) | the beast that sleeps under 东极青木域: its body and its three films, its dust, and the land that it leaves behind |

What several of them need:

- `ground.py` cuts a piece out of the map as it is published, to trace on it or to have it painted over.
- `paint.py` has an image model paint what a `paintings.toml` describes. **Every take costs money.**
- `browser.ts` opens a page of this package with a graphics card, for programs that run in a browser.

All of them are started from the root of the repository. They need `pnpm install`, [uv](https://docs.astral.sh/uv/),
which gets the Python packages by itself, and the Chromium of Playwright. The films need an ffmpeg with SVT-AV1 and x265 as
well, and the ground that breaks under the deer [Blender](https://www.blender.org).

## Adding the next one

1. Give it a folder with the name it has in `WONDERS`, a `make.sh` that runs all steps in their order, and a `README.md`
   with the way it is made, where its paintings lie, and what was learnt.
2. Take what the map knows about it from the map (`src/ui/tooling.ts`): where it lies, when it begins, how it moves. A
   number that stands in two places will differ one day.
3. Keep the numbers that shape it apart from the code, by name (`deer/traced.toml`, the keys in `deer/motion.py`).
4. Let the last step write into `src/ui/art/wonders`, or into another folder if it is given one, to look at it first.
5. Say which paintings cannot be made again. A painter never paints the same picture twice, so those are originals.

What holds for all of them:

- They have to look painted by the hand that painted the map, and old. What looks like a model or a museum piece is
  wrong, and so is what outshines the map. Under the pointer something small answers, and a press does the rest.
- GPT Image is for designs alone. It shifts what it should keep and leaves a grain that makes land restless. Nano Banana
  keeps everything in its place, so what it paints can be laid into the map.
- Only the look counts, not what is physically right. What flows, as water, fire and smoke do, is designed as forms that
  move, and every frame of it is drawn anew. A flame or a wave that was painted once and is bent looks like a toy.
- Look at it early with the map's own camera, and measure in Safari too.
