# The gourd at 灵墟宗

With the [originals](../README.md#originals) present, run these from the repository root. The first makes the five AVIFs,
or puts them into the folder given to look at them there first. No painter is called.

```bash
packages/world-map/tooling/gourd/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look gourd -1 1.05 2.3 5.35 8.05 9.9 13.35 15.1 at=1475.4,-806.2,64
pnpm exec tsx packages/world-map/testing/stage/stage.ts film gourd -1 21 1440x900x1 at=1475.4,-806.2,64
```

| File | What it holds |
| --- | --- |
| `gourd-quiet.avif` | What a quiet map shows of the beast: 12 drawings of its waiting, and 3 for a pointer |
| `gourd.avif` | The 121 drawings of the scene, the sleeve of the tamer among them. It comes when somebody lingers or presses |
| `gourd-wide.avif`, `gourd-near.avif` | The slope at 20 pixels to a map unit, and the clearing in it at 40 |
| `gourd-dragon.avif` | The dragon that sleeps behind the clearing, for the closest views |

The gourd, its stopper, the hat, the berry, the cord, the grass, the ribbons of light and the stars are
[worked out](../../src/ui/render/shaders/gourd.ts) as the map runs. They have no pictures.

## The beast

It is a 朏朏 of the 山海经, a round one: a coat of dusky violet and a white mane like the feathers of the dragons beside which
it lives, ears that hang to the sides, amber eyes, and two dots for brows. The outline, the ears, the eyes and the tilt do
all of the acting.

1. **The pose is a program.** [`rig.ts`](rig.ts) draws the beast from some twenty numbers: where the ball is, how far it leans, where the
   face looks, both ears, four paws, the eyes. [`poses.ts`](poses.ts) has every drawing of the scene as such numbers. As flat shapes they
   were packed straight into the map, and the whole scene was timed with them before anything was painted.
2. **One painter designs the animal.** GPT Image painted it over four large roughs, with the sleeping dragon beside them as the
   model for fur and light. That is [`model`](paintings.toml).
3. **The other paints every pose of it.** [`layout.ts`](layout.ts) lays the poses out as the blue construction lines of an animator, twenty to a sheet, on
   plain green. Nano Banana 3 cleans them up and paints over them, and sees the model as its second picture.
4. **Back over the rough.** [`cels.py`](cels.py) takes the green out and moves and scales each drawing until it covers its rough, mostly by less than half
   a pixel of a sheet 2496 pixels wide. In motion one would see even a few pixels as a tremble.
5. **A third has painted the sleeve.** Its three sheets came from `agy -p`, called by hand with the two pictures that
   [each of them](paintings.toml) shows. It gives back 1248 pixels, so there are only six drawings to a sheet. The second and the third
   had the first as their model, and so it stayed one piece of cloth.
6. [`sheet.py`](sheet.py) packs them and gives the coat one tone on all sheets. [`sheets.ts`](sheets.ts) says which of the painter's sheets has
   which drawing, and which drawings the map leaves out. If `GOURD_SHEET` in the [map's own code](../../src/ui/art/gourd.ts) counts otherwise, it
   refuses.

What the painters taught, after many takes that were good for nothing:

- **The rough decides more than any word.** A circle for the face came back as a plate, a ring of equal tufts as a
  sunflower, legs like capsules as sausages, a smooth ball with a line all round. So the rough has no line around the
  face, no lock of its mane is like the next, and a leg is open where it leaves the coat.
- **To each what it can do.** GPT Image paints the livelier animal, but changes its build from one drawing to the next.
  Nano Banana keeps every pose to the pixel, and takes over how the model is painted.
- **The order of the pictures.** The rough comes first and is called an animator's rough, for the clean-up. The model comes second.
  The other way round every sheet turned into variations of the model.
- **A few drawings on the model, and large.** From a full sheet it copied the poses as well.
- **The corners of the mouth.** With the eyes squeezed shut, an open mouth laughs unless they point down.
- **A movement stays on one sheet.** The hand changes a little from one sheet to the next.
- What nobody holds is not drawn. The beast grasps at empty air, and the map puts the computed gourd, hat and cord there.
  `HOLDS` in the [things](../../src/ui/life/gourd-things.ts) has the spot for each drawing. After a change of the poses, `layout.ts worn` tells
  where crown and mane are now.

All originals of the scene are 7 MB. What was not chosen [stays out of the repository](../README.md#originals).

## The ground

`before/slope` is the published view at 52 pixels to a map unit. `bed` restores it without moving anything. `clearing` shows that again with the
[lines of the guide](guides/clearing.svg) over it, and has the trodden turf, the hollow in which the gourd rocks and the foot of the silver
grass. [`ground.py`](ground.py) lays each into the one before along seams where one sees that least, and gives the whole the tone of the map.

Three things the painter did not get right are put right there. The hollow lay a little beside the spot on which the gourd
stands, and its floor was as pale as a plate. And he grew a thicket of his own where the map grows one that moves. Of that
only the dark inside is left, and turf from higher up lies before it in the shade.

The dragon lies in a [cutout](../map/maps/README.md) that breathes, so nothing painted into the ground can show it finer. `gourd-dragon.avif` is the
restored dragon with a soft border. The map divides it by a coarser copy of itself and lays only this ratio over the
cutout, moved by the same breath.

If the slope is ever repainted, take `before/slope` anew with the [chart](../map/README.md) of the map and paint `bed` and `clearing` again.

## What to watch

- **Before the tap nothing stands out.** The white of the fur stays darker than the stones of the path, the reds are madder,
  and among the blades of the clump there is no more contrast than in the meadow behind it.
- **Flashes.** A white mane on a dark coat that somersaults, or ribbons that whirl, count as flashing in
  [`kit/flashes.py`](../kit/flashes.py) once they fill enough of the picture. A reader comes as close as 68 pixels of the canvas to a
  map unit. On laptops and phones that makes one flash in the worst second. In a narrow window on a plain screen,
  390 x 844 at 68, it makes two, which is the limit. Count there again after every change of the timing, at 1472.6, 1474.4,
  1476.4 and 1478.4 east. What helps is time: the beast hangs in the air until a full second after the light, and it
  lands before it reaches for the hat.
- **The pauses.** The gourd stands upright for ten beats after each shake, and for sixteen before the stars. In the grass
  it shakes by the same curve and with the same pause, or nobody would know it again. Nothing else in the scene may be as
  still for as long.
- **Both hands on one thing.** The hat is never on the gourd and in the air at once, and what the beast wears moves with
  its drawings. [The tests](../../src/ui/life/gourd.test.ts) hold the first, and that nothing skips a step.
