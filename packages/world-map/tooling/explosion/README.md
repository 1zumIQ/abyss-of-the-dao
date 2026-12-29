# The explosion over the river bend

The fire, the rings, the wave and the light on the valley are [computed by the map](../../README.md#the-explosion-over-the-river-bend).
Only 苏灿灿 and the ridge under her feet are painted. With the [originals](../README.md#originals) present, run these from the
repository root. The first makes four AVIFs and `explosion-cels.ts`, or puts them into the folder given to look at them there first. No
painter is called.

```bash
packages/world-map/tooling/explosion/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look explosion 2.3 3.5 5.2 7.42 7.9 9 10.2 11.6 13.4 17 20.45 22.9
pnpm exec tsx packages/world-map/testing/stage/stage.ts film explosion -1 29 1440x900x1
```

| File | What it holds |
| --- | --- |
| `explosion-waits.avif` | What a quiet map shows of her: twelve drawings of how she waits and how she answers a pointer |
| `explosion.avif` | The other 94, which a press loads |
| `explosion-cels.ts` | Where each of them lies, and where on her the hair, the sash, the pouches and the sword are held |
| `explosion-ridge.avif` | The ridge between the big pine and the pavilion, 20 pixels to a map unit |
| `explosion-ledge.avif` | The ledge once more, 104 pixels to a map unit |

## Her drawings

She is a child of twelve in a comedy: dressed for the mountains from chin to toe, in every drawing. 1.35 m are 2.33 map units, and
her head is a little less than a quarter of that.

1. **The dummies come first.** [`poses.toml`](poses.toml) says in map units where her hips, hands and feet are in each of the twelve
   sheets, how far she leans, which way she looks and where the sword is. [`poses.py`](poses.py) draws grey dummies from that.
   Change a movement there, never in words.
2. **Nano Banana 3 paints over them.** It is shown the model sheet and the dummies, and [told](paintings.toml) what her face does. It
   keeps to the dummies within a fiftieth of a map unit, so no drawing has to be measured or moved afterwards. The three sheets of her
   lunge came through `agy -p`, Google's own command line, which was given the same two pictures and the prompt word for word. Its
   image tool is the same painter but gives only 1248 x 832 pixels, so there are two drawings on each of these instead of twelve.
3. **Three marks stand for what the map draws itself.** She holds a blue rod instead of the sword, and wears a green dot where her
   ponytail begins and a cyan one at her belt. [`cels.py`](cels.py) takes them out again. Two of them are measured, for the painter
   turns her head a little further than planned now and then, and puts a standing rod where her arms really reach.
4. **No arm may bend the wrong way.** An earlier plan had her right elbow before her belly wherever that hand was down, and the painter
   followed it. [`arms.py`](arms.py) lays the same arm over it from another of her drawings, with the side of the coat behind it. `[arm]`
   in `poses.toml` says which, and nothing outside its outline changes.
5. [`sheet.py`](sheet.py) packs the drawings close together and writes down the numbers of each.

To add or replace one, change its cell in `poses.toml`, then:

```bash
cd packages/world-map/tooling
uv run python -m explosion.poses hoist
uv run --env-file ../../../.env kit/paint.py explosion hoist 2
```

Order one sheet after the other. Two uploads at once are cut off now and then, and so is an order that takes longer than about a
hundred seconds (`524`). Four large drawings are as fine in 2K as twelve are in 4K. A take that is there is never painted again.

## The ridge

`before/ridge` is the published view at `at=568,541,16`. `bed` restores it without moving anything. The [guide](guides/ledge.svg) says
where the ledge lies, and `ledge` has it, with only mist behind it: before dark bushes nobody would see her. [`ground.py`](ground.py) lays
[this much](guides/cover.svg) of that into `bed`, in the tone of the map, and cuts out the square that `stage` paints once more for the
view from closest by. If one of the three is painted anew, those after it have to follow.

`before/valley` was only shown for the three designs in `paintings.toml`, which say how the valley is composed and lit. They are not
kept, and nothing of them is in the map.
