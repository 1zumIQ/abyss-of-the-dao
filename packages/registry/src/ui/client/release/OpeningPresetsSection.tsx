import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { entryKindLabel } from '@daoyuan/release-presentation/domain/entry-kinds';
import { ConsumerReleaseEntryButton } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseEntryButton';
import type { ConsumerReleaseContentV1 } from '@daoyuan/registry/domain/release-document-presentation';

export function OpeningPresetsSection({
  presets, packageName, presetOnly, pending, regionId, onDetailShow,
}: Readonly<{
  presets: NonNullable<ConsumerReleaseContentV1['openingPresets']>;
  packageName: string;
  presetOnly: boolean;
  pending: boolean;
  regionId: string;
  onDetailShow(entryId: string): void;
}>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  return (
    <section className="c-pub-showcase__section" id={`${regionId}-opening`} aria-labelledby={`${regionId}-opening-title`}>
      <div className="c-pub-showcase__head">
        <h2 id={`${regionId}-opening-title`}>{entryKindLabel('openingPreset', locale)}</h2>
        <span className="c-pub-showcase__count">{t("total")} {presets.length} {t("items")}</span>
      </div>
      <p className="c-pub-note">{t("openingPresetSelection", { value1: packageName })}</p>
      {presetOnly ? <p className="c-pub-note" role="status">{t("contains_only_presets_and_no_installable_content_selected_presets_are_")}</p> : null}
      <ol className="c-pub-entry-list" aria-busy={pending}>
        {presets.map((preset) => (
          <li className="c-pub-entry" key={preset.entryId}>
            <ConsumerReleaseEntryButton
              label={preset.displayName}
              pending={pending}
              onShow={() => onDetailShow(preset.entryId)}
            >
              <span className="c-pub-entry__state">{preset.scope === 'complete' ? t("full_opening") : t("partial_combination")}</span>
            </ConsumerReleaseEntryButton>
          </li>
        ))}
      </ol>
    </section>
  );
}
