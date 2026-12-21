import type { Fortune } from '@daoyuan/domain/opening/contracts';
import { openingRootBonus } from '@daoyuan/card-data/opening';
import type { OpeningDraft } from '@daoyuan/domain/opening/draft';
import { getOpeningEffectiveFortunes, getOpeningEffectiveSpiritRoot } from '@daoyuan/rules/opening';

// Derive the bonus at use time so a reroll or preset change cannot leave a stale bonus in the draft.
export function openingFortunes(draft: OpeningDraft, coreVersion?: string) {
  const fortunes: (Fortune & { remaining?: number })[] = getOpeningEffectiveFortunes(draft);
  const bonus = coreVersion && openingRootBonus(coreVersion, getOpeningEffectiveSpiritRoot(draft));
  if (bonus && !fortunes.some((item) => item.name === bonus.name)) {
    fortunes.push({ name: bonus.name, description: bonus.desc, remaining: bonus.remaining });
  }
  return fortunes;
}
