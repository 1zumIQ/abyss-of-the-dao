# Catalog v5.7

Wiki v57 selects card 5.7.0 as the default and supplies the latest Term Widget
index. The [source record](../../../cards/README.md) lists the verified hashes.

## Compatibility with 5.6.0

All 401 previous Manifest identities survive. Worldbook row 227 now spells out
the variable update rules in its title. The main MVU status bar, the alternative
by 吃鱼 and the opening creator retain their identities across Regex UUID changes.
Rows 369 and 370 describe faction defense and automatic fortune triggers.
The optional 绮月三景 status bar is a separate, initially disabled Regex.

The card's ZOD script and initial variables replace the two crafting records
with five spirit stone balances. The creator selects initial values by target
card version. Earlier cards retain their crafting defaults. The opening presets
and spirit root configuration are generated from the new card.

## Catalog inputs

The [upstream image index](https://github.com/YttriumCarbide/Daoyuan/blob/dfd9c09a97fe40b8393ca62f268456a019e2cef5/images.json)
matches v56 byte for byte. The same portrait overrides and historical images
apply. The term index reuses 290 summaries and includes 40 reviewed records.

## Opening rules

Ordinary heavenly roots account for 1.6% of draws. The two special pools
each account for 0.2% and contain ten attributes. A custom root uses the
same lookup as a rolled root, with the 玖柒 pool taking precedence. The
creator derives the one-use fortune from the active root at display and
start time. Replacing the root drops its bonus without editing manual picks.
The base card's ZOD script omits the remaining-use field, so the effect text
carries the one-use restriction. Hosts with a counter also receive the value 1.

Easy mode supports custom roots and unlimited draws in batches of 1, 10 or
100. Normal mode allows 20 draws with one optional batch of ten. Hard mode
allows five singles. A batch picks the highest grade first and allows choosing
another result. Only the final selection and spent attempts survive a reload.
Hard mode draws five fortune candidates total. When enabled, true fortunes
and the extra pool each have a separate 5% share of each draw.
