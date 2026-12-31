import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';

import {
  configurationEntryTitleFromId,
  type LocalPreviewInteractionEntryV1,
} from '@daoyuan/previewer/view-model';

type MessageTranslator = (key: keyof typeof localPreviewExplorerMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(localPreviewExplorerMessages, DEFAULT_LOCALE, key, params);

export function enabledLabel(value: boolean | null, t: MessageTranslator = englishTranslation): string {
  if (value === true) return t("enabled_109");
  if (value === false) return t("disabled_158");
  return t("unconfirmed");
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
  if (status === 'modified') return t("local_content_modified");
  if (status === 'missing') return t("local_entry_missing");
  if (status === 'unverified-withdrawn') return t("withdrawn_content_cannot_be_verified");
  if (status === 'pending-verification') return t("checking_content");
  if (status === 'not-applicable') return t("content_available");
  return t("content_cannot_be_verified");
}

/** Prefers the original PackageRelease entry's Workshop label (workshopEntryLabel) to the title its ID carries. */
export function entryTitle(entry: LocalPreviewInteractionEntryV1): string {
  return entry.title ?? configurationEntryTitleFromId(entry.entryId, entry.kind);
}

type EntryFact = Readonly<{
  label: string;
  value: string;
  summary?: true;
  localEdit?: boolean;
}>;

function differsFromDefault({ installed, next, default: original }: LocalPreviewInteractionEntryV1['enabled']) {
  return original !== null && original !== next && (installed === next || original !== installed);
}

function contentChange({ content, replacement, replacesLocalContent }: LocalPreviewInteractionEntryV1) {
  if (replacesLocalContent) return 'replace';
  if (content.installedStatus !== content.nextStatus) return 'transition';
  if (content.nextStatus !== 'exact') return 'status';
  if (content.changedFromInstalled && (!replacement || replacement.change === 'preserved')) return 'restore';
  return null;
}

/** Filter the whole list without formatting facts for entries outside the visible page. */
export function entryAdjusted(entry: LocalPreviewInteractionEntryV1): boolean {
  return entry.enabled.installed !== entry.enabled.next || differsFromDefault(entry.enabled)
    || entry.notRunning || contentChange(entry) !== null;
}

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
  if (differsFromDefault(entry.enabled)) {
    facts.push({
      label: t("toggle"),
      value: t(originalDefault ? "default_on" : "default_off"),
    });
  }
  const change = contentChange(entry);
  if (change === 'replace') {
    facts.push({
      label: t("content"),
      value: t("local_changes_are_replaced_by_the_selected_version"),
    });
  } else if (change === 'transition') {
    const { installedStatus, nextStatus } = entry.content;
    facts.push({
      label: t("content"),
      value: installedStatus === 'missing' && nextStatus === 'exact'
        ? t("local_entry_missing_save_to_restore")
        : `${contentStatusLabel(installedStatus, t)} → ${contentStatusLabel(nextStatus, t)}`,
    });
  } else if (change === 'restore') {
    facts.push({ label: t("content"), value: t("content_restored") });
  } else if (change === 'status') {
    facts.push({
      label: t("content"),
      value: contentStatusLabel(entry.content.nextStatus, t),
      localEdit: entry.content.nextStatus === 'modified',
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
