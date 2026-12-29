# The stone by the forest pool in 东极青木域

With the [originals](../README.md#originals) present, run these from the repository root. The first makes the nine AVIFs in
half a minute, or puts them into the folder given to look at them there first. No painter is called.

```bash
packages/world-map/tooling/ginseng/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look ginseng 0 2.6 5 6.62 7 7.5 21.7 30.6 36.62 48 51.4 at=3035.5,-284,22
pnpm exec tsx packages/world-map/testing/stage/stage.ts film ginseng -1 58 1120x700x1 at=3035.5,-283.5,22
```

| Sheet | What it holds |
| --- | --- |
| `ginseng-far.avif` | The shore as a quiet map shows it |
| `ginseng-land.avif` | The land around it, for whoever comes closer than the tiles are made for |
| `ginseng-bank.avif` | The shore itself, as fine as the map ever shows it |
| `ginseng-lie.avif` | What of that land gives way to the wind, how far the waterline is, and where mist hangs |
| `ginseng-rest.avif` | The stone as it lies there and tipped over to the back, both leaves, the bump, and what is loose: soil, clods and three pebbles |
| `ginseng.avif`, `ginseng-later.avif` | The root in 185 drawings: those of the first visit, and those of the other three |
| `ginseng-props.avif` | The stone and the pot from all sides as they turn over, the charm, and the hands of the root where they lie before both |
| `ginseng-dust.avif` | Sixteen puffs of dust, from full billows to the last veils |

Nano Banana 3 painted all of them, and all but the dust over a picture that says where everything is. GPT Image only made the designs:
[a concept](paintings.toml) with the beach that the shore was painted after, and eight creatures, of which one was chosen.

## The shore

A painter takes whatever is crisper than the rest for finished and only goes over its outlines. The first shore was drawn in
clean shapes on the blurred tiles and came back as an island with ink lines round every pebble. So
[`collage.py`](collage.py) blurs the [drawn shore](guides/shore.svg) as much as the tiles are blurred at this size. Then the
painter resolves both alike, and what it paints lies in its place to a tenth of a map unit.

1. `around`: 192 by 128 map units with the falls and the wood, and the shore in their middle.
2. `bank`: the middle half of that once more, from close by. The [burrow](guides/burrow.svg) is drawn into it first, for no
   painter puts a hole where nothing asks for one.
3. `mend`: three spots of that once more. Two clumps of reeds had come out as stiff as they had been drawn, and a dark hole
   hung at the end of the crown. For the new reeds the painter was shown soft copies of the third clump, which was good.
4. [`ground.py`](ground.py) lays the third into the second [where that was bad](guides/mend.svg), the second into the first,
   and matches all to the colours of the tiles, softly enough to lose no brushwork.

[`lie.svg`](guides/lie.svg) was traced on the result. The falls were painted with the rest and are not shown: those of the map
flow, and look finer at every distance. The [outlines of the pebbles](../../src/ui/art/ginseng.ts) were traced as well, so that they can jump when the
stone comes down.

## The root

It has to keep its face, its size and its place through 185 drawings, and no painter does that by itself. So the drawings
exist before anybody paints:

- [`acts.ts`](acts.ts) has the poses, as keys with in-betweens: soles, hands, crown, where it looks and what its mouth does.
- [`root.ts`](root.ts) makes a body of each, and [`flesh.ts`](flesh.ts) draws that on the graphics card as one soft solid.
  Arms and legs grow out of the trunk, the light stays right in every turn, and rings, spots and face are bound to the
  skin, so nothing swims.
- `draw.ts guides` lays them out on eight sheets of 24, and the painter goes over them with the [model sheet](paintings.toml)
  beside it. Sixteen were changed after that and painted on a ninth sheet (`AGAIN` in [`painted.ts`](painted.ts)).
  `draw.ts study` shows every pose with its name.
- [`cels.py`](cels.py) lifts the painted drawings off the magenta and moves each by one shift and one scale until it covers
  the rough one. It took less than a pixel. Leaves, pot and berry are held where the rough drawing says
  ([`ginseng-holds.ts`](../../src/ui/art/ginseng-holds.ts), written by `draw.ts`).

**The guide decides how good the painting gets.** Over an earlier rough in flat shapes with a clean outline the painter made a
neat sticker. It adds brushwork, light and edges, but charm has to be there before: the tilt of the eyes, the crooked mouth.

These went wrong, so look for them in a new take:

- A face on the back of its head while it turns. Another take left it out.
- A tear where the light of a half shut eye stood out beyond it. Lights are clipped to the eye now.
- Hair-fine rootlets that are not in the guide, other ones in every drawing. Whatever is to be seen has to be drawn first.
- A wide open mouth above a berry in both hands, as if it ate that. It holds the berry out with its mouth shut now.

### Its hands, painted later

The first poses only let the arms hang there. Next to a berry, a pot and a strip of paper, which the map drew over them, that
looked as if everything floated, and folded arms were one bar with rootlets at both ends. The painter had done as it was told.
So 23 drawings got better arms (`LATER` in [`acts.ts`](acts.ts)): elbows that stand out at the sides, and rootlets that close
round things. Everything else of those drawings stayed as it was.

- The painter was shown whole figures again, on three more sheets (`grips`, `folds` and `holds`). The first two came through
  `agy -p` at 1248 by 832 pixels, with five or six drawings on each, and are as crisp on the map as the rest.
- [`cels.py`](cels.py) takes only the arms from them, along a soft mask that follows the old and the new ones with a little
  skin and their shadow. The light on that is made the light of the old skin around it. Face, legs and all other drawings
  are the same to the last bit.
- The berry is painted into the hands. Pot and paper belong to the map, so the painter saw them as flat blue shapes. What it
  painted before the blue comes off as cleanly as from the magenta, and the map lays those hands over its own pot and paper.
- The paper goes with the hand from one drawing to the next. The pot would leap that way, for it is the largest thing there. So
  while it is before the body it rises evenly and takes the hands at its rim along. Behind it nobody sees the arms anyway.

## Everything else

The stone and the pot turn in space. [`solids.ts`](solids.ts) has both as solid bodies and looks at them as the map does, obliquely
and without perspective, once for every step of a turn. The painter went over these views with the painted ring beside
them, so the stone is of the same rock and lies in the same light. A first stone was paler than the ring and lit alike all
over, and looked like a sticker. One view of its turn shows it tipped over to the back, which is how it rests on a head.
The leaves are painted once each and bend along their rib on the map. Soil and pebbles were
[drawn with a ruler](props.ts) and given their living shape by the painter. The bump came out as red and shiny as the berry
that is held right below it, so [`cels.py`](cels.py) gives it the skin of the root and leaves only its tip flushed. It also
takes the magenta out of the thinnest rootlets, for nothing on the root has more blue than green.

**Dust has no outline that one could draw first.** A cloud was modelled, laid out and painted over, sharp at first and then out
of focus, and came back as plaster and as bones. Asked for sixteen single puffs with no layout at all, the painter made dust.
What of it is transparent [`cels.py`](cels.py) works out from its colours: dust has four fifths as much blue as green, and all
the blue beyond that belongs to the magenta behind it.

The berry, the brush strokes of the charm, its embers and the drops are drawn by the map itself.

The root and all things are painted 4992 pixels wide and kept half as wide, which is twice as fine as the map shows them.
All originals of the scene are 7 MB. The takes that were not chosen [stay out of the repository](../README.md#originals).
