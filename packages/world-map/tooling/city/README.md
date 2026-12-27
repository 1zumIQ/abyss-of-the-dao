# The buried city

The city that the southern dunes of 西漠佛国 have buried: what is left of it, what it was, and when each stone of it
returns. What the map does with these three sheets stands in the [README of the
package](../../README.md#the-buried-city). This makes them anew, in ten seconds:

```bash
city/make.sh
```

| Step | From | To |
| --- | --- | --- |
| `ruins.py` | `ruins`, `lamp`, `paving`, the map | `city-ruins.avif`: the stones, the old roads and the sand around them, to be laid over the dunes |
| `restored.py` | `city` | `city.avif`: the city, cut out of its painting. Below it lie the travellers, eight steps of three pilgrims and a camel, which `travellers.py` draws |
| `times.py` | the cover of that city | `city-time.avif`: in red when each spot returns, in green the shadows of what stood there, and in blue how high above the ground that was |

All three lie on the same ground (`CITY` in `art/city.ts`) and have the same pixels (`CITY_SHEET`), the last of them
half as many each way. `traced.toml` holds what was traced on the paintings in these pixels: what of them goes into the
map, which parts of the city return together, what stands in the ruins, and what threw the shadows. `sheet.py` turns
that into masks, and `shapes.py` draws them.

**The tiles of the map know nothing of the city.** All of it lies on them with soft edges. So `ruins.py` can take the
land from the published map at any time, to give the painted sand its tone.

## The originals

`kit/fetch.sh city` fetches them, and **none of them can be made again**.

| Original | What it is |
| --- | --- |
| `city` | the dunes with the whole city in them |
| `ruins` | the same dunes with what is left of it |
| `lamp` | the ground between the pillars, more than four times as large, with broken paving and a lamp on it |
| `paving` | that painting without the lamp |

GPT Image painted them in this order, and [`paintings.toml`](paintings.toml) holds the prompts. For the `city` it was
shown a plan, simple blocks over the dunes, and for the `ruins` pieces cut out of the finished `city`, faded and laid
where they are still to stand. `plan.py` draws both and puts them where `kit/paint.py` finds them, so the plan can be
changed and painted over once more:

```bash
uv run city/plan.py city
```

```bash
uv run --env-file ../../../.env kit/paint.py city city 2
```

After that all has to be traced anew: `traced.toml`, the numbers in `times.py` and `restored.py`, and in the map's code
the line around the ruins and the last lit window (`art/city.ts`) and the courses and streets (`render/city.ts`).

## What was learnt

- **The ruins have to be the city.** They were painted over pieces of it, so the gate, the wall and the pagoda return
  exactly where their stones lie. One window under the eaves of the eastern pagoda is even in both paintings, and there
  the last light burns. A lamp on the road was painted for that at first. Nobody needs it while a tower stands there, so
  only its paving stayed.
- GPT Image moves the land a little and gives it another tone. So nothing of its land is used beyond a few steps from
  the stones, and there the sand takes on the tone that the map has around it.
- An outline that is generous around the roofs shows the painted dunes behind them as a bright fringe. One line along
  every roof and spire (`skyline`) took that away.
- The streets were painted empty, for whoever walks in them moves.
- Whatever is built has to return from below. A piece of the palace wall once stood there before its foundation, and at
  the seams of two courses thin slivers showed. So each part has a time of its own that goes up with its height, the
  bodies of the towers rise with the town and their spires come last, and `arrivals` smooths the seams.
- The masks were blurred in small whole numbers, and with some widths what was full comes out at 250 of 255. The factors
  in these programs were found with that, so keep `soft` as it is.
