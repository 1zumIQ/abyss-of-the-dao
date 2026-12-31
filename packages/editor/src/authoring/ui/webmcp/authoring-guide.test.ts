import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { DraftMutationCoordinator } from '../state/draft-mutation-coordinator';
import { draftEditor } from './__fixtures__/draft-editor';
import { workshopDraftWebMcpValueSchemas } from './draft-tool-contracts';
import { createWorkshopDraftTools } from './workshop-draft-tools';

// The document that read_authoring_guide returns.
const guide = readFileSync(
  new URL('../../../../../../apps/workshop/public/workshop/authoring-guide.md', import.meta.url),
  'utf8',
);
const toolNames = (text: string) => new Set(text.match(/daoyuan\.(?:workshop|wiki)\.[a-z_]+/gu));

function draftTools({ permissions = {}, section }: Readonly<{
  permissions?: Partial<ReturnType<typeof draftEditor>['permissions']>;
  section?: Readonly<{ editable: boolean }>;
}>) {
  const editor = draftEditor({ permissions: { ...draftEditor().permissions, ...permissions } });
  const currentBinding = section ? {
    token: 'binding',
    sectionId: 'readme',
    target: { kind: 'readme', label: 'Description' } as const,
    valueSchema: workshopDraftWebMcpValueSchemas.readme,
    editable: section.editable,
    isCurrent: () => true,
  } : null;
  return createWorkshopDraftTools({
    coordinator: new DraftMutationCoordinator(editor.draft),
    editor,
    currentBinding,
    getCurrentBinding: () => currentBinding,
    invalidateCurrentBinding: () => undefined,
    mutationToolsEnabled: true,
    applyReleaseCommand: () => undefined,
  });
}

const readOnly = { canEdit: false, canValidate: false, canSubmit: false };
const names = (options: Parameters<typeof draftTools>[0]) => new Set(draftTools(options).map(({ name }) => name));

describe('MOD authoring guide', () => {
  it('names only tools that a draft page registers', () => {
    const registered = names({ section: { editable: true } });

    expect([...toolNames(guide)].filter((name) => !registered.has(name))).toEqual([]);
  });

  it('lists every tool under the draft state that offers it', () => {
    const always = names({ permissions: readOnly });
    const added = (options: Parameters<typeof draftTools>[0], base = always) => [...names(options).difference(base)].sort();
    const rows = [...guide.matchAll(/^\| (?<state>[^|]+) \| (?<tools>`daoyuan\.[^|]+) \|$/gmu)]
      .map(({ groups }) => [groups!.state, [...toolNames(groups!.tools!)].sort()]);

    expect(Object.fromEntries(rows)).toEqual({
      'Always, on a draft page': [...always].sort(),
      'A section or entry is open': added({ permissions: readOnly, section: { editable: false } }),
      'That section or entry can be edited': added(
        { permissions: readOnly, section: { editable: true } },
        names({ permissions: readOnly, section: { editable: false } }),
      ),
      'The draft can be edited': added({ permissions: { ...readOnly, canEdit: true } }),
      'The draft can be validated': added({ permissions: { ...readOnly, canValidate: true } }),
      'The draft can be submitted': added({ permissions: { ...readOnly, canSubmit: true } }),
    });
  });

  it('names only inspection views that inspect_draft accepts', () => {
    const inspect = draftTools({}).find(({ name }) => name === 'daoyuan.workshop.inspect_draft')!;
    const accepted = new Set(z.object({
      oneOf: z.array(z.object({ properties: z.object({ view: z.object({ const: z.string() }) }) })),
    }).parse(inspect.inputSchema).oneOf.map(({ properties }) => properties.view.const));

    expect([...guide.matchAll(/view=([a-z_]+)/gu)].map(([, view]) => view!).filter((view) => !accepted.has(view))).toEqual([]);
  });
});
