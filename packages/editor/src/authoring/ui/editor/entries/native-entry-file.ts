'use client';
import { WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS } from '@daoyuan/domain/mod-content';
import type { WorkshopEntryContentResourceKind } from '@daoyuan/domain/assets/entry-content';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import type { Locale } from '@daoyuan/i18n/core';
import { presentFindingCode, type FindingPresentation } from '@daoyuan/rules/findings/presentation';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { portStep } from '@daoyuan/effect-kit/ports';

import type { EntryContentImportCandidate } from '../../api/entry-content-upload';
import { loadPagePart } from '../../page-part';
import { presentAuthoringFailureNotice, type AuthoringFailureNotice } from '../../failures';
import { isResourceCandidate } from './entry-import';
import { messages } from './messages';

/** What to tell the author about a file that cannot become an entry's content. */
export type EntryFileMessage = AuthoringFailureNotice<keyof typeof messages.en> | Readonly<{ finding: FindingPresentation }>;

export function presentEntryFileMessage(message: EntryFileMessage | null, locale: Locale): string | null {
  return message && 'finding' in message
    ? presentFindingCode(message.finding, locale)
    : presentAuthoringFailureNotice(message, messages, locale);
}

/** A local Tavern JSON file as text, or why it cannot be read. */
export const readTavernJsonFile = Effect.fn('editor.read-tavern-json-file')(function* (file: File) {
  if (file.size > WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS.utf8Bytes) {
    return { ok: false, reason: 'too-large' } as const;
  }
  return yield* portStep(() => file.arrayBuffer()).pipe(
    Effect.andThen((buffer) => Effect.try(() => new TextDecoder('utf-8', { fatal: true }).decode(buffer))),
    Effect.map((text) => ({ ok: true, text }) as const),
    // The author chose this file: one the browser cannot read, or that is not UTF-8, is named to them and is no bug.
    Effect.orElseSucceed(() => ({ ok: false, reason: 'unreadable' }) as const),
  );
});

const refused = (message: EntryFileMessage) => ({ ok: false, message }) as const;

/** The one exported entry of `kind` in a file an author chose as an existing entry's new content. */
export const readNativeEntryFile = Effect.fn('editor.read-native-entry-file')(function* (
  file: File,
  kind: WorkshopEntryContentResourceKind,
): Effect.fn.Return<
  Readonly<{ ok: true; candidate: EntryContentImportCandidate }> | Readonly<{ ok: false; message: EntryFileMessage }>
> {
  const source = yield* readTavernJsonFile(file);
  if (!source.ok) {
    return refused({ messageKey: source.reason === 'too-large'
      ? 'tavernjsonimportsession.theSelectedTavernJsonExceedsThe16MibImport'
      : 'resourceentry.replaceFileUnreadable' });
  }
  const importer = yield* Effect.result(loadPagePart(
    'tavern_json_import',
    () => import('@daoyuan/editor/domain/tavern-json-import'),
  ));
  if (Result.isFailure(importer)) return refused({ error: importer.failure, fallbackKey: 'pagepart.couldNotLoad' });
  const preview = importer.success.parseTavernJsonImport(source.text, {
    mode: 'append',
    existingEntries: [],
    // Only an editor that may change scripts offers a script entry's file control.
    scriptEditingEnabled: editorEntryKind(kind).requiresScriptEditing,
  });
  const [candidate] = preview.entries;
  if (preview.canImport && preview.entries.length === 1 && candidate && isResourceCandidate(candidate) && candidate.type === kind) {
    return { ok: true, candidate };
  }
  const limit = preview.issues.find(({ code, diagnosticCode }) => (
    code === 'entry-too-large' || diagnosticCode === 'string-too-large'
  ));
  return refused(limit
    ? { finding: { code: limit.diagnosticCode ?? limit.code, parameters: limit.presentationParameters } }
    : { messageKey: 'resourceentry.replaceNeedsOneEntry' });
});
