import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';


import type {
  LocalPreviewInteractionEntryV1,
} from '@daoyuan/previewer/view-model';

import type { LocalPreviewStatusPointTone } from './LocalPreviewStatusPoint';

type MessageTranslator = (key: keyof typeof localPreviewExplorerMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(localPreviewExplorerMessages, DEFAULT_LOCALE, key, params);

export function enabledLabel(value: boolean | null, t: MessageTranslator = englishTranslation): string {
  if (value === true) return t("enabled_109");
  if (value === false) return t("disabled_158");
  return t("unconfirmed");
}

export function enabledTone(value: boolean | null): LocalPreviewStatusPointTone {
  if (value === true) return 'positive';
  if (value === false) return 'negative';
  return 'neutral';
}

export function entryKindLabel(
  kind: string,
  t: MessageTranslator = englishTranslation,
): string {
  if (kind === 'worldbook') return t("worldbook");
  if (kind === 'character') return t("character");
  if (kind === 'regex') return t("regex");
  if (kind === 'script') return t("script");
  return t("unknown_entry");
}

function contentStatusLabel(
  status: LocalPreviewInteractionEntryV1['content']['nextStatus'],
  t: MessageTranslator = englishTranslation,
): string {
  if (status === 'exact') return t("matches_original");
  if (status === 'outdated') return t("earlier_original_version");
  if (status === 'modified') return t("local_content_modified");
  if (status === 'missing') return t("local_entry_missing");
  if (status === 'unverified-withdrawn') return t("withdrawn_content_cannot_be_verified");
  if (status === 'pending-verification') return t("checking_content");
  if (status === 'not-applicable') return t("content_available");
  return t("content_cannot_be_verified");
}

/**
 * Prefer the original PackageRelease entry's Workshop label (workshopEntryLabel). Otherwise
 * derive a title from the suffix after .<kind>. in entryId, then fall back to the full ID.
 */
export function entryTitle(entry: LocalPreviewInteractionEntryV1): string {
  if (entry.title !== null) return entry.title;
  const kindSeparator = `.${entry.kind}.`;
  const kindIndex = entry.entryId.indexOf(kindSeparator);
  if (kindIndex < 0) return entry.entryId;
  const title = entry.entryId.slice(kindIndex + kindSeparator.length);
  return title.length > 0 ? title : entry.entryId;
}

type EntryFact = Readonly<{
  label: string;
  value: string;
  summary?: true;
}>;

/** Show entry facts only for differences from default or original; collapse unchanged axes to one summary. */
export function entryFacts(entry: LocalPreviewInteractionEntryV1, t: MessageTranslator = englishTranslation): readonly EntryFact[] {
  const facts: EntryFact[] = [];
  const installed = entry.enabled.installed;
  const next = entry.enabled.next;
  const originalDefault = entry.enabled.default;

  if (installed !== next) {
    facts.push({
      label: t("toggle"),
      value: `${enabledLabel(installed, t)} → ${enabledLabel(next, t)}`,
    });
  }
  if (
    originalDefault !== null
    && originalDefault !== next
    && (installed === next || originalDefault !== installed)
  ) {
    facts.push({
      label: t("original_default"),
      value: enabledLabel(originalDefault, t),
    });
  }
  if (entry.replacesLocalContent) {
    facts.push({
      label: t("content"),
      value: t("local_changes_are_replaced_by_the_selected_version"),
    });
  } else if (entry.content.installedStatus === 'missing' && entry.content.nextStatus === 'exact') {
    facts.push({
      label: t("content"),
      value: t("local_entry_missing_save_to_restore"),
    });
  } else if (entry.content.installedStatus !== entry.content.nextStatus) {
    facts.push({
      label: t("content"),
      value: `${contentStatusLabel(entry.content.installedStatus, t)} → ${
        contentStatusLabel(entry.content.nextStatus, t)
      }`,
    });
  } else if (entry.content.nextStatus !== 'exact') {
    facts.push({
      label: t("content"),
      value: contentStatusLabel(entry.content.nextStatus, t),
    });
  }

  // Helper's character switch is the user's; an enabled script waits for it.
  if (entry.notRunning) {
    facts.push({
      label: t("running"),
      value: t("enabled_but_not_running_character_scripts_are_off"),
    });
  }

  if (facts.length > 0) return facts;
  return [{
    label: t("status"),
    value: originalDefault !== null && originalDefault === next
      ? t("matches_original")
      : t("content_matches_original"),
    summary: true,
  }];
}
