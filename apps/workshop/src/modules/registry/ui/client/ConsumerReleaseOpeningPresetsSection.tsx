import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { ConsumerReleaseEntryButton } from './ConsumerReleaseEntryButton';
import type { ConsumerReleaseContentV1 } from '@/modules/registry/domain/release-document-presentation';

export function ConsumerReleaseOpeningPresetsSection({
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
  return (
    <section className="c-pub-showcase__section" id={`${regionId}-opening`} aria-labelledby={`${regionId}-opening-title`}>
      <div className="c-pub-showcase__head">
        <h2 id={`${regionId}-opening-title`}>{t("opening_presets")}</h2>
        <span className="c-pub-showcase__count">{t("total")} {presets.length} {t("items")}</span>
      </div>
      <p className="c-pub-note">{t("search_for")}{packageName}{t("in_the_workshop_presets_of_daoyuan_opening_settings_to_select_it")}</p>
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
