import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import {
  createBlankAuthoringDraft,
} from '@daoyuan/editor/domain/blank-draft';
import {
  createDraftEntry,
} from '@daoyuan/editor/domain/entry-mutations';
import {
  type WorkshopAuthoringEditorReadModelV1,
  type WorkshopAuthoringEntryList,
  type WorkshopAuthoringEntryReadModel,
} from '@daoyuan/editor/authoring/domain';
import type { WorkshopAuthoringEntrySource } from '@daoyuan/editor/authoring/domain';

export type EntryLayoutFixtureMode = 'worldbook' | 'long-regex' | 'script';

/**
 * One unwrapped regex line long enough to exceed the desktop entry editor.
 * The expression mirrors the
 * reported LingPlace pattern and relies on Annex B syntax, so it uses `g`
 * rather than `gu` flags.
 */
export const LONG_REGEX_SCRIPT_NAME = '玲月灵 · 地点';
export const LONG_REGEX_EXPRESSION = String.raw`/\[LingPlace\](?:(?=(?:(?!\[/?Ling[A-Za-z]+\])[\s\S])*?(?:^|\n)Name::[ \t]*([\s\S]*?)(?=[ \t]*)(?=:\r?\n[A-Za-z]+:)|(?=(?:(?!\[/?Ling[A-Za-z]+\])[\s\S])*?(?:^|\n)Name::))*).*$/g`;
const LONG_REGEX_REPLACEMENT = String.raw`$1\n地点：玲月灵`;

function createEditorReadModel(
  draftId: string,
  entryCount: number,
): WorkshopAuthoringEditorReadModelV1 {
  return {
    package: {
      packageRecordId: '019f7920-0000-7000-8000-000000000100',
      packageId: 'mod:entry-layout',
      packageType: 'mod',
      slug: 'entry-layout',
      removedAt: null,
    },
    stage: 'draft',
    draft: { draftId, revision: 1, displayName: '条目布局检查', frozen: false, updatedAt: '2026-10-13T00:00:00Z' },
    contentSummary: { dependencyCount: 0, conflictCount: 0, entryCount, assetCount: 0, styleCount: 0, hasReadme: false },
    baseRelease: null,
    latestRelease: null,
    validation: null,
    validationUnavailable: false,
    submission: null,
    rejection: null,
    publication: null,
    permissions: {
      canEdit: true,
      canValidate: true,
      canSubmit: false,
      canDeletePackage: true,
      canCreateRejectedRevision: false,
      canCreateNextVersion: false,
      canViewPrivateAssets: true,
    },
  };
}

/** A Regex/script entry's read model and the readonly source its resource materializes to. */
type ResourceFixture = Readonly<{
  model: WorkshopAuthoringEntryReadModel;
  source: WorkshopAuthoringEntrySource;
}>;

function resourceSource(privateObjectId: string, byteLength: number) {
  return {
    kind: 'draft_private' as const,
    privateObjectId,
    blobId: `sha256:${'a1'.repeat(32)}`,
    byteLength,
  };
}

function createRegexResourceFixture(draftId: string, entryId: string): ResourceFixture {
  const localId = '550e8400-e29b-41d4-a716-446655440000';
  return {
    model: {
      draftId,
      revision: 1,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entryId,
      entry: {
        type: 'regex',
        operation: 'add',
        name: LONG_REGEX_SCRIPT_NAME,
        enabled: true,
        localId,
        source: resourceSource('019f7920-0000-7000-8000-000000000200', 640),
      },
    },
    source: {
      draftId,
      revision: 1,
      entryId,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entry: {
        type: 'regex',
        operation: 'add',
        content: {
          id: localId, scriptName: LONG_REGEX_SCRIPT_NAME, disabled: false, runOnEdit: false,
          findRegex: LONG_REGEX_EXPRESSION, trimStrings: [], replaceString: LONG_REGEX_REPLACEMENT, placement: [2],
          substituteRegex: 0, minDepth: null, maxDepth: null, markdownOnly: false, promptOnly: false,
        },
      },
    },
  };
}

function createScriptResourceFixture(draftId: string, entryId: string): ResourceFixture {
  return {
    model: {
      draftId,
      revision: 1,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entryId,
      entry: {
        type: 'script',
        operation: 'add',
        name: '互动面板',
        enabled: false,
        source: resourceSource('019f7920-0000-7000-8000-000000000201', 1_280),
      },
    },
    source: {
      draftId,
      revision: 1,
      entryId,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entry: {
        type: 'script',
        operation: 'add',
        content: {
          name: '互动面板', enabled: false, info: '',
          content: 'eventOn(tavern_events.MESSAGE_SENT, (message) => console.log(message));',
          button: { enabled: true, buttons: [{ name: 'Roll initiative', visible: true }, { name: 'Open character sheet', visible: true }] },
          data: { count: 1, theme: 'night' },
          export_with: { data: true, button: true },
        },
      },
    },
  };
}

export function createEntryLayoutReadModels(mode: EntryLayoutFixtureMode = 'worldbook') {
  const draftId = '019f7920-0000-7000-8000-000000000001';
  if (mode === 'script') {
    const entryId = 'entry_019f7920-0000-7000-8000-000000000003';
    const { model, source } = createScriptResourceFixture(draftId, entryId);
    const initialList: WorkshopAuthoringEntryList = {
      draftId,
      revision: 1,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entries: [{ entryId, type: 'script', operation: 'add', localId: null, label: '互动面板', order: 0 }],
    };
    return { draftId, models: [model], sources: [source], initialList, editor: createEditorReadModel(draftId, 1) };
  }
  if (mode === 'long-regex') {
    const entryId = 'entry_019f7920-0000-7000-8000-000000000002';
    const { model, source } = createRegexResourceFixture(draftId, entryId);
    const initialList: WorkshopAuthoringEntryList = {
      draftId,
      revision: 1,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entries: [{
        entryId,
        type: 'regex',
        operation: 'add',
        localId: '550e8400-e29b-41d4-a716-446655440000',
        label: LONG_REGEX_SCRIPT_NAME,
        order: 0,
      }],
    };
    return { draftId, models: [model], sources: [source], initialList, editor: createEditorReadModel(draftId, 1) };
  }
  const models = Array.from({ length: 36 }, (_, index): WorkshopAuthoringEntryReadModel => {
    const entryId = `entry_019f7920-0000-7000-8000-${String(index + 2).padStart(12, '0')}`;
    const label = `条目 ${index + 1}`;
    const created = createDraftEntry(
      createBlankAuthoringDraft('条目布局检查'),
      { type: 'worldbook', label },
      { entryId: () => entryId, regexId: () => '550e8400-e29b-41d4-a716-446655440000' },
    );
    const entry = created.draft.entries[entryId];
    if (!entry || entry.type !== 'worldbook' || entry.operation !== 'add') throw new Error('Expected a worldbook addition');
    return {
      draftId,
      revision: 1,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entryId,
      entry: {
        ...entry,
        content: {
          ...entry.content,
          worldbook: {
            ...entry.content.worldbook,
            content: Array.from({ length: 40 }, (_, line) => `第 ${line + 1} 行：这是用于检查长条目编辑页面的世界书内容。`).join('\n'),
          },
        },
      },
    };
  });
  const initialList: WorkshopAuthoringEntryList = {
    draftId,
    revision: 1,
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
    entries: models.map((model, index) => ({
      entryId: model.entryId,
      type: 'worldbook',
      operation: 'add',
      localId: index,
      label: `条目 ${index + 1}`,
      order: index,
    })),
  };
  return { draftId, models, sources: [], initialList, editor: createEditorReadModel(draftId, models.length) };
}
