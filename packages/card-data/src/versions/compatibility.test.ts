import fs from 'node:fs';

import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { catalogDataCardSourcePath } from '@daoyuan/data/paths';

import { checkCardCompatibility, reviewDigest } from './compatibility';

const sourceSchema = z.looseObject({
  data: z.looseObject({
    name: z.string(),
    character_book: z.looseObject({ entries: z.array(z.looseObject({ id: z.number(), comment: z.string() })) }),
    extensions: z.looseObject({
      regex_scripts: z.array(z.looseObject({ id: z.string(), scriptName: z.string(), replaceString: z.string() })),
      tavern_helper: z.looseObject({ scripts: z.array(z.unknown()) }),
    }),
  }),
});

function readSource(coreVersion = '5.5.0') {
  return sourceSchema.parse(JSON.parse(fs.readFileSync(catalogDataCardSourcePath(coreVersion), 'utf8')));
}

/** A synthetic 5.5.1 patch: the real 5.5.0 source with a new name and the given edits. */
function patch(edit: (source: ReturnType<typeof readSource>) => void = () => undefined) {
  const source = readSource();
  source.data.name = '《道渊》v5.5.1';
  edit(source);
  return source;
}

function statuses(checks: ReturnType<typeof checkCardCompatibility>) {
  return Object.fromEntries(checks.map(({ name, status }) => [name, status]));
}

describe('checkCardCompatibility', () => {
  it('uses reviewed target bindings for new entries and rotated identities', () => {
    const checks = checkCardCompatibility({
      from: '5.5.4',
      fromSource: readSource('5.5.4'),
      to: '5.5.5',
      toSource: readSource('5.5.5'),
    });
    expect(statuses(checks)).toMatchObject({
      'source-coverage': 'passed',
      'inherited-identities': 'passed',
      'runtime-protocol': 'review',
    });
  });

  it('passes a content-compatible patch mechanically with nothing to review', () => {
    const checks = checkCardCompatibility({ from: '5.5.0', fromSource: readSource(), to: '5.5.1', toSource: patch() });
    expect(checks.every(({ status }) => status === 'passed')).toBe(true);
    expect(reviewDigest(checks)).toBeNull();
  });

  it('rejects a name that already identifies another card', () => {
    const checks = checkCardCompatibility({ from: '5.5.0', fromSource: readSource(), to: '5.5.1', toSource: readSource() });
    expect(statuses(checks)['formal-name']).toBe('failed');
  });

  it('reports a renamed entry as an unbound source and a dropped identity', () => {
    const toSource = patch((source) => {
      source.data.character_book.entries[0]!.comment += '（修订）';
    });
    const checks = checkCardCompatibility({ from: '5.5.0', fromSource: readSource(), to: '5.5.1', toSource });
    const coverage = checks.find(({ name }) => name === 'source-coverage')!;
    const inherited = checks.find(({ name }) => name === 'inherited-identities')!;
    expect(coverage.status).toBe('failed');
    expect(coverage.items).toHaveLength(1);
    expect(inherited.status).toBe('review');
    expect(inherited.items?.[0]).toMatch(/renamed to .*（修订）$/u);
  });

  it('surfaces changed runtime scripts and character pools for review with a stable digest', () => {
    const toSource = patch((source) => {
      source.data.extensions.tavern_helper.scripts = [];
    });
    const first = checkCardCompatibility({ from: '5.5.0', fromSource: readSource(), to: '5.5.1', toSource });
    expect(statuses(first)).toMatchObject({ 'runtime-protocol': 'review', 'character-pools': 'passed', opening: 'passed' });
    const second = checkCardCompatibility({ from: '5.5.0', fromSource: readSource(), to: '5.5.1', toSource });
    expect(reviewDigest(second)).toBe(reviewDigest(first));
    expect(reviewDigest(first)).toMatch(/^sha256:[0-9a-f]{64}$/u);
  });

  it('fails when the opening creator Regex is gone', () => {
    const toSource = patch((source) => {
      for (const script of source.data.extensions.regex_scripts) {
        if (script.scriptName === '开局创造人物2') script.replaceString = '';
      }
    });
    const checks = checkCardCompatibility({ from: '5.5.0', fromSource: readSource(), to: '5.5.1', toSource });
    expect(statuses(checks).opening).toBe('failed');
  });

  it.each([[[]], [['前缀[重塑仙缘]']]])('fails when the Creator greeting is no longer an exact alternate greeting: %j', (greetings) => {
    const toSource = patch((source) => { Object.assign(source.data, { alternate_greetings: greetings }); });
    const checks = checkCardCompatibility({ from: '5.5.0', fromSource: readSource(), to: '5.5.1', toSource });
    expect(checks.find(({ name }) => name === 'opening')).toMatchObject({ status: 'failed', detail: expect.stringContaining('[重塑仙缘]') });
  });
});
