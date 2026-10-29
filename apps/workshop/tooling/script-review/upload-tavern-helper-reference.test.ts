import { describe, expect, it, vi } from 'vitest';

import { SCRIPT_REVIEW_TAVERN_HELPER } from '@daoyuan/script-review/domain/references';

import { uploadTavernHelperReference, type ReferenceUploadDependencies } from './upload-tavern-helper-reference';

const prefix = `script-review/references/${SCRIPT_REVIEW_TAVERN_HELPER.revision}/tavern-helper/`;

function dependencies(checkout: Readonly<{ revision: string; clean: boolean }> = {
  revision: SCRIPT_REVIEW_TAVERN_HELPER.revision,
  clean: true,
}) {
  const written = new Map<string, string>();
  const deps = {
    readCheckout: vi.fn(async () => checkout),
    listResources: vi.fn(async () => ['src/index.ts', '@types/function/variables.d.ts']),
    upload: vi.fn<ReferenceUploadDependencies['upload']>(async () => undefined),
    writeTemporary: vi.fn(async (name: string, content: string) => {
      written.set(name, content);
      return `/tmp/${name}`;
    }),
    log: vi.fn(),
  } satisfies ReferenceUploadDependencies;
  return { deps, written };
}

describe('Tavern Helper reference upload', () => {
  it('only reports the plan without --apply', async () => {
    const { deps } = dependencies();
    await uploadTavernHelperReference('preview', false, deps);
    expect(deps.upload).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(`PLAN preview: 2 files to daoyuan-workshop-preview-private/${prefix}`);
  });

  it('uploads the resources and skill, then the manifest that marks the snapshot complete', async () => {
    const { deps, written } = dependencies();
    await uploadTavernHelperReference('production', true, deps);

    const [resources, manifest] = deps.upload.mock.calls[0]!;
    expect(resources.map(({ key }) => key)).toEqual([
      `${prefix}@types/function/variables.d.ts`,
      `${prefix}src/index.ts`,
      `${prefix}SKILL.md`,
    ]);
    expect(manifest).toEqual({ key: `${prefix}MANIFEST.json`, file: '/tmp/MANIFEST.json' });
    expect(JSON.parse(written.get('MANIFEST.json')!)).toEqual({
      schemaVersion: 1,
      data: {
        skill: 'tavern-helper',
        revision: SCRIPT_REVIEW_TAVERN_HELPER.revision,
        packageVersion: SCRIPT_REVIEW_TAVERN_HELPER.packageVersion,
        resources: ['@types/function/variables.d.ts', 'src/index.ts'],
      },
    });
    expect(written.get('SKILL.md')).toMatch(/^---\nname: tavern-helper\ndescription: /u);
  });

  it.each([
    ['another commit', { revision: 'f'.repeat(40), clean: true }],
    ['local changes', { revision: SCRIPT_REVIEW_TAVERN_HELPER.revision, clean: false }],
  ])('refuses a checkout with %s', async (_case, checkout) => {
    const { deps } = dependencies(checkout);
    await expect(uploadTavernHelperReference('preview', true, deps)).rejects.toThrow('clean checkout');
    expect(deps.upload).not.toHaveBeenCalled();
  });
});
