import { workshopWorldbookTitle } from '@daoyuan/domain/tavern';
import { workshopScriptContent } from '@daoyuan/domain/tavern/helper-script';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import type { CoreReplacementRecord } from './core';
import { controlledEntityEntry, writtenCoreEntity } from './entity';
import type { TavernRuntimeEntryKind, TavernRuntimeKind } from './behavior';
import { characterTavernRuntimeKind } from './character';
import { controlledRegex, regexTavernRuntimeKind, writtenCoreRegex } from './regex';
import { scriptTavernRuntimeKind, writtenCoreScript } from './script';
import { worldbookTavernRuntimeKind } from './worldbook';

export { ledgerWorldbookEntry } from './entity';
export { ledgerRegexEntry } from './regex';
export { deriveScriptId, ledgerScriptEntry } from './script';
export type {
  CreateScriptId,
  TavernRuntimeKind,
  SourceMaterialization,
  TargetMaterialization,
} from './behavior';

type TavernRuntimeEntryKinds = { readonly [Kind in TavernRuntimeKind]: TavernRuntimeEntryKind<Kind> };

/** Per-kind plan source and target materialization. */
const TAVERN_RUNTIME_ENTRY_KINDS = {
  worldbook: worldbookTavernRuntimeKind,
  character: characterTavernRuntimeKind,
  regex: regexTavernRuntimeKind,
  script: scriptTavernRuntimeKind,
} satisfies TavernRuntimeEntryKinds;

export function tavernRuntimeEntryKind<Kind extends TavernRuntimeKind>(
  kind: Kind,
): TavernRuntimeEntryKind<Kind> {
  const kinds: TavernRuntimeEntryKinds = TAVERN_RUNTIME_ENTRY_KINDS;
  return kinds[kind];
}

export { originalUnreachable, publishedOriginal, replacementFailure, type CoreCapture, type CoreReplacementRecord } from './core';

/** Content controlled by a replacement, independent of switch changes. */
export function controlledCoreRecord(record: CoreReplacementRecord): unknown {
  switch (record.kind) {
    case 'script': return workshopScriptContent(record.script);
    case 'regex': return controlledRegex(record.regex);
    case 'worldbook': return { title: workshopWorldbookTitle(record.entry.name), content: controlledEntityEntry(record.entry) };
  }
}

export function writtenCoreRecord(record: CoreReplacementRecord, content: WorkshopEntryPatchJson): CoreReplacementRecord {
  switch (record.kind) {
    case 'script': return { kind: 'script', script: writtenCoreScript(record.script, content) };
    case 'regex': return { kind: 'regex', regex: writtenCoreRegex(record.regex, content) };
    case 'worldbook': return writtenCoreEntity(record, content);
  }
}
