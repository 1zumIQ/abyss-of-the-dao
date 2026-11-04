import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { VERSION_DEFINITIONS } from '@daoyuan/content/versioning/cards';

import {
  VERSION_DEFINITIONS_PATH,
  planCardRegistration,
  renderVersionDefinitionsSource,
} from './register-version';

const source = fs.readFileSync(VERSION_DEFINITIONS_PATH, 'utf8');

describe('version registration', () => {
  it('renders the current definitions back to the identical file', () => {
    expect(renderVersionDefinitionsSource(source, VERSION_DEFINITIONS)).toBe(source);
  });

  it('adds a same-series patch with inherited capabilities and advances only its series', () => {
    const plan = planCardRegistration(VERSION_DEFINITIONS, { coreVersion: '5.5.1', formalName: '《道渊》v5.5.1', from: '5.5.0' });
    expect(plan.changes).toEqual(['register card 5.5.1 in v55', 'advance v55 from 5.5.0 to 5.5.1']);
    expect(plan.card).toEqual({
      coreVersion: '5.5.1',
      catalogVersion: 'v55',
      formalName: '《道渊》v5.5.1',
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: '5.5.0' },
      characterPools: true,
      opening: true,
    });
    // Historical exact identities and the independent publication policy are untouched.
    expect(plan.definitions.cards.slice(0, -1)).toEqual(VERSION_DEFINITIONS.cards);
    expect(plan.definitions.catalogPolicy).toEqual(VERSION_DEFINITIONS.catalogPolicy);
    expect(plan.definitions.catalog.filter(({ key }) => key !== 'v55')).toEqual(VERSION_DEFINITIONS.catalog.filter(({ key }) => key !== 'v55'));
  });

  it('is idempotent: rendering and replanning a registration changes nothing', () => {
    const request = { coreVersion: '5.5.1', formalName: '《道渊》v5.5.1', from: '5.5.0' } as const;
    const first = planCardRegistration(VERSION_DEFINITIONS, request);
    const rendered = renderVersionDefinitionsSource(source, first.definitions);
    const second = planCardRegistration(first.definitions, request);
    expect(second.changes).toEqual([]);
    expect(second.reused).toEqual(['card 5.5.1 is already registered', 'v55 already selects 5.5.1']);
    expect(renderVersionDefinitionsSource(rendered, second.definitions)).toBe(rendered);
    expect(rendered.match(/coreVersion: '5\.5\.1'/gu)).toHaveLength(2);
  });

  it('never rewrites an existing exact identity', () => {
    expect(() => planCardRegistration(VERSION_DEFINITIONS, { coreVersion: '5.5.0', formalName: '《道渊》v5.5.0 renamed', from: '5.4.2' }))
      .toThrow(/already registered differently/u);
  });

  it('registers a new series with explicit publication policy only when requested', () => {
    const staged = planCardRegistration(VERSION_DEFINITIONS, {
      coreVersion: '5.6.0', formalName: '《道渊》v5.6', from: '5.5.0',
    });
    expect(staged.changes).toEqual(['register series v56 selecting 5.6.0', 'register card 5.6.0 in v56']);
    expect(staged.definitions.catalogPolicy).toEqual(VERSION_DEFINITIONS.catalogPolicy);

    const published = planCardRegistration(VERSION_DEFINITIONS, {
      coreVersion: '5.6.0', formalName: '《道渊》v5.6', from: '5.5.0', publish: true, makeDefault: true,
    });
    expect(published.definitions.catalogPolicy).toMatchObject({ default: 'v56', termIndexLatest: 'v55' });
    expect(published.definitions.catalogPolicy.published.at(-1)).toBe('v56');
  });
});
