import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { VERSION_DEFINITIONS } from '@daoyuan/content/versioning/cards';

import {
  VERSION_DEFINITIONS_PATH,
  planCardRegistration,
  renderVersionDefinitionsSource,
} from './register-version';
import { unregisteredVersions } from '@daoyuan/data/testing/staged-definitions';

const source = fs.readFileSync(VERSION_DEFINITIONS_PATH, 'utf8');

// Versions past the newest registered card, so the tests survive real registrations.
const { newest, patch, series } = unregisteredVersions();
const current = newest.coreVersion;
const next = patch.coreVersion;
const nextPattern = new RegExp(`coreVersion: '${next.replaceAll('.', '\\.')}'`, 'gu');

describe('version registration', () => {
  it('renders the current definitions back to the identical file', () => {
    expect(renderVersionDefinitionsSource(source, VERSION_DEFINITIONS)).toBe(source);
  });

  it('adds a same-series patch with inherited capabilities and advances only its series', () => {
    const plan = planCardRegistration(VERSION_DEFINITIONS, { coreVersion: next, formalName: `《道渊》v${next}`, from: current });
    const selected = VERSION_DEFINITIONS.catalog.find(({ key }) => key === patch.series)!.coreVersion;
    expect(plan.changes).toEqual([`register card ${next} in ${patch.series}`, `advance ${patch.series} from ${selected} to ${next}`]);
    expect(plan.card).toEqual({
      coreVersion: next,
      catalogVersion: patch.series,
      formalName: `《道渊》v${next}`,
      aliases: [],
      manifest: { componentProfile: 'expanded', inheritsFrom: current },
      characterPools: true,
      opening: true,
    });
    // Historical exact identities and the independent publication policy are untouched.
    expect(plan.definitions.cards.slice(0, -1)).toEqual(VERSION_DEFINITIONS.cards);
    expect(plan.definitions.catalogPolicy).toEqual(VERSION_DEFINITIONS.catalogPolicy);
    expect(plan.definitions.catalog.filter(({ key }) => key !== patch.series)).toEqual(VERSION_DEFINITIONS.catalog.filter(({ key }) => key !== patch.series));
  });

  it('is idempotent: rendering and replanning a registration changes nothing', () => {
    const request = { coreVersion: next, formalName: `《道渊》v${next}`, from: current };
    const first = planCardRegistration(VERSION_DEFINITIONS, request);
    const rendered = renderVersionDefinitionsSource(source, first.definitions);
    const second = planCardRegistration(first.definitions, request);
    expect(second.changes).toEqual([]);
    expect(second.reused).toEqual([`card ${next} is already registered`, `${patch.series} already selects ${next}`]);
    expect(renderVersionDefinitionsSource(rendered, second.definitions)).toBe(rendered);
    expect(rendered.match(nextPattern)).toHaveLength(2);
  });

  it('never rewrites an existing exact identity', () => {
    expect(() => planCardRegistration(VERSION_DEFINITIONS, { coreVersion: '5.5.0', formalName: '《道渊》v5.5.0 renamed', from: '5.4.2' }))
      .toThrow(/already registered differently/u);
  });

  it('registers a new series with explicit publication policy only when requested', () => {
    const staged = planCardRegistration(VERSION_DEFINITIONS, {
      coreVersion: series.coreVersion, formalName: `《道渊》v${series.label}`, from: current,
    });
    expect(staged.changes).toEqual([
      `register series ${series.key} selecting ${series.coreVersion}`, `register card ${series.coreVersion} in ${series.key}`,
    ]);
    expect(staged.definitions.catalogPolicy).toEqual(VERSION_DEFINITIONS.catalogPolicy);

    const published = planCardRegistration(VERSION_DEFINITIONS, {
      coreVersion: series.coreVersion, formalName: `《道渊》v${series.label}`, from: current, publish: true, makeDefault: true,
    });
    expect(published.definitions.catalogPolicy).toMatchObject({
      default: series.key, termIndexLatest: VERSION_DEFINITIONS.catalogPolicy.termIndexLatest,
    });
    expect(published.definitions.catalogPolicy.published.at(-1)).toBe(series.key);
  });
});
