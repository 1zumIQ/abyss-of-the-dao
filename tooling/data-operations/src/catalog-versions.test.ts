import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { ProvisionContext } from '@daoyuan/app-manifest/provisions';
import { catalogDataCardSourcePath, catalogDataPath, monorepoRoot } from '@daoyuan/data/paths';

import { catalogVersions } from './catalog-versions';

const context: ProvisionContext = {
  workspaceRoot: path.join(monorepoRoot, 'tooling/data-operations'),
  repositoryRoot: monorepoRoot,
  environment: {},
  log: () => undefined,
  signal: new AbortController().signal,
};

/** Compared as digests: Vitest's deep equality walks a multi-megabyte Buffer element by element. */
function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function temporaryCard(bytes: Uint8Array): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-card-'));
  const target = path.join(directory, 'card.json');
  fs.writeFileSync(target, bytes);
  return target;
}

describe('catalogVersions provision', () => {
  const sourcePath = catalogDataCardSourcePath('5.5.0');
  const coverPath = catalogDataPath('data/catalog/versions/v55/cover.png');

  it('reuses an identical exact source and inspects and diffs it as data', async () => {
    const card = temporaryCard(new Uint8Array(fs.readFileSync(sourcePath)));
    const inspection = await catalogVersions.inspectCard(card, context);
    expect(inspection).toMatchObject({ format: 'json', formalName: '《道渊》v5.5', detectedCoreVersion: '5.5.0', problems: [] });
    const extraction = await catalogVersions.extract({ cardPath: card, coreVersion: '5.5.0', apply: true }, context);
    expect(extraction.source).toEqual({ path: 'packages/data/data/cards/5.5.0/source.json', state: 'reused' });
    const { summary } = await catalogVersions.diff({ from: '5.5.0', to: { cardPath: card } }, context);
    expect(summary).toMatchObject({ worldbook: { added: 0, removed: 0, contentChanged: 0 }, fields: [] });
  });

  it('never overwrites a historical exact source or its series cover with different bytes', async () => {
    const before = { source: fs.readFileSync(sourcePath), cover: fs.readFileSync(coverPath) };
    const value = JSON.parse(before.source.toString('utf8')) as { data: { name: string } };
    value.data.name = '《道渊》v5.5 edited';
    const card = temporaryCard(new Uint8Array(Buffer.from(JSON.stringify(value))));
    const extraction = await catalogVersions.extract({ cardPath: card, coreVersion: '5.5.0', apply: true }, context);
    expect(extraction.source.state).toBe('conflict');
    expect(sha256(fs.readFileSync(sourcePath))).toBe(sha256(before.source));
    expect(sha256(fs.readFileSync(coverPath))).toBe(sha256(before.cover));
  });

  it('plans an already applied registration as a no-op', async () => {
    const result = await catalogVersions.register({
      coreVersion: '5.5.0', from: '5.4.2', keepSelection: false, publish: false, makeDefault: false, termIndexLatest: false, apply: false,
    }, context);
    expect(result).toMatchObject({ series: 'v55', changes: [], written: false });
  });

  it('refuses reviewed summaries that are no JSON or map something else, keeping which', async () => {
    const summaries = (text: string) => catalogVersions.summaries({
      series: 'v55', recordIds: [], reviewedPath: temporaryCard(Buffer.from(text)), llm: false, apply: false, stagingRoot: os.tmpdir(),
    }, context);
    await expect(summaries('{')).rejects.toMatchObject({ status: 'failed', cause: { name: 'SyntaxError' } });
    await expect(summaries('{"record":1}')).rejects.toMatchObject({ status: 'failed', cause: { issues: [{ path: ['record'] }] } });
  });
});
