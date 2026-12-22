import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { ModalEntryLayout } from '@daoyuan/modal/entry';

import {
  scriptEntrySchemaV1,
  type ScriptEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';
import { entryKindLabelForLocale } from '@daoyuan/registry/domain/presentation';
import { registryMessages } from '@daoyuan/registry/messages';
import { entryEnabledBadgeVariant } from '@daoyuan/release-presentation/ui/entry-badge-tones';
import { EntryModalSummaryHead } from '@daoyuan/release-presentation/ui/EntryModalSummaryHead';
import { ScriptEntryDetails } from '@daoyuan/release-presentation/ui/ScriptEntryDetails';
import { Badge } from '@daoyuan/ui/badge';

import type { RegistryEntryKind, RegistryEntrySourceModalProps } from './behavior';
import { parseCompleteSource } from './source';

function ScriptSourceModal({
  detail,
  onClose,
  script,
}: RegistryEntrySourceModalProps & Readonly<{ script: ScriptEntryV1 }>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  return (
    <ModalEntryLayout
      ariaLabel={script.name}
      resetKey={detail.entryId}
      onRequestClose={onClose}
      dialogClassName="c-workshop-modal"
      summaryClassName="c-workshop-modal__summary"
      summary={(
        <EntryModalSummaryHead
          kindLabel={entryKindLabelForLocale('script', locale)}
          title={script.name}
        >
          <div className="c-pub-entry-modal__badges">
            <Badge variant={entryEnabledBadgeVariant(script.enabled)}>
              {script.enabled ? t("enabled_by_default") : t("disabled_by_default")}
            </Badge>
          </div>
        </EntryModalSummaryHead>
      )}
    >
      <ScriptEntryDetails
        fragmentIdPrefix={`workshop-modal-${detail.entryId}-`}
        script={script}
      >
        <div className="c-facts__row">
          <dt>{t("entry_id")}</dt>
          <dd><code>{detail.entryId}</code></dd>
        </div>
      </ScriptEntryDetails>
    </ModalEntryLayout>
  );
}

/** Script details are parsed as data only; oversized or malformed sources stay paginated text. */
export const scriptRegistryKind: RegistryEntryKind = {
  sourceModal(props) {
    const result = scriptEntrySchemaV1.safeParse(parseCompleteSource(props.detail));
    return result.success ? <ScriptSourceModal {...props} script={result.data} /> : null;
  },
};
