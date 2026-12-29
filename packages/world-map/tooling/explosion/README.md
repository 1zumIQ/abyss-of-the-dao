# The explosion over the river bend

The fire, the seals, the streams, the wave and the light on the valley are [computed by the map](../../README.md#the-explosion-over-the-river-bend).
Only 苏灿灿, the ridge under her feet and the crater that she leaves behind are painted. With the [originals](../README.md#originals)
present, run these from the repository root. The first makes everything below in about a minute. Given a folder, it puts the
first six there, to look at them first. No painter is called.

```bash
packages/world-map/tooling/explosion/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look explosion 2.3 4.4 5.4 6.75 7.9 8.9 9.4 10.25 10.7 12 13 15.6 17.8 18.8 22 26
pnpm exec tsx packages/world-map/testing/stage/stage.ts film explosion -1 34 1440x900x1
```

| File | What it holds |
| --- | --- |
| `explosion-waits.avif` | What a quiet map shows of her: twelve drawings of how she waits and how she answers a pointer |
| `explosion.avif` | The other 94, which a press loads |
| `explosion-cels.ts` | Where each of them lies, and where on her the hair, the sash, the pouches and the sword are held |
| `explosion-ridge.avif` | The ridge between the big pine and the pavilion, 20 pixels to a map unit |
| `explosion-ledge.avif` | The ledge once more, 104 pixels to a map unit |
| `explosion-crater.avif` | What is known of the crater while it glows: how deep each spot lies, where a crack is, where water runs |
| `changed/explosion` | The land with the crater in it, on the levels 0 to 6, and how that moves |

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

## The crater

It is new land, so it has to lie in that as if it had always been there, and nothing around it may change. GPT Image painted it, and only
within a mask.

1. **Its form comes first.** [`crater.py`](crater.py) has a height for every spot of the ground, from the numbers in
   [`crater.toml`](crater.toml), and looks at that from where the map looks at its land. So rim, slides and floor are in the right
   perspective before anything is painted. The bend of the river lies within its rim, and there is no way around that: the river breaks
   in over the rim, falls down over rubble and gathers on the lowest of the floor, and below the rim its old bed begins anew.
2. **The layout is that form in the tones of the land**, laid into the published map, `crater-guide.webp`. The [plan](guides/crater.svg)
   is drawn over it by hand and says what no height tells: where slabs have slid in, how the floor has burst, which trees lie flat. The
   painter is shown both, and two pieces of rock from close by, enlarged, to take over the hand that painted them.
3. **It may only paint where `crater-mask.webp` is transparent**, which is as far as earth has been thrown, not quite half as far again
   as the rim. Two things gave the first craters away. A wall with even ledges all around is a quarry, so whole pieces of the rim have slid
   in (`[[slides]]`), and what is left of ledges lies at another height each time. And stone was brown and violet, where every crag on this
   land is cool slate. That it was blasted a moment ago is said by what is seen: nothing grows on the rim, trees lie flat, and rays of
   earth and soot point away from the middle.
4. **[`land.py`](land.py) lays it back over the map**: shifted and toned by what both show alike, and faded out between its rays, fine
   detail over a few pixels and broad tone over many. Grass and leaves near the rim are singed there. Beyond that the meadow is the
   published one. The last of the tone is measured and not judged by eye (`[tones]`, `reddest`): next to so much green, stone that is a
   little less blue than the crags looks brown, and earth that is a little redder than all else looks like rust.
5. **The same form tells the rest.** `crater.png` finds the painted cracks, the depth and the water, by which the map lets it glow.
   [`maps.py`](maps.py) stops the river where stone lies now, lets it fall where it breaks in, and keeps the mist off the new land. Two
   windows of these maps meet over the crater, and both have to say so, or old mist drifts across it.

`before/valley` was only shown for the three designs in `paintings.toml`, which say how the valley is composed and lit. They are not
kept, and nothing of them is in the map.
