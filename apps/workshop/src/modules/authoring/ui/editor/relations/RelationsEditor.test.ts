import { describe, expect, it } from '@jest/globals';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  blurRelationRange,
  editRelationRange,
  RegistryTargetCoreDependencyPath,
  relationFieldId,
  relationsEqual,
} from './RelationsEditor';

describe('RelationsEditor navigation and reconciliation', () => {
  it('creates a deterministic form control id for an exact relation target', () => {
    expect(relationFieldId({
      kind: 'dependency',
      targetId: 'mod:example/tools',
    })).toBe('relation-dependency-mod%3Aexample%2Ftools');
  });

  it('compares relation records semantically instead of by insertion order', () => {
    expect(relationsEqual({
      dependencies: { 'mod:beta': '^2.0.0', 'mod:alpha': '^1.0.0' },
      conflicts: {},
    }, {
      dependencies: { 'mod:alpha': '^1.0.0', 'mod:beta': '^2.0.0' },
      conflicts: {},
    })).toBe(true);
  });

  it('renders the trusted Registry dependency path without deriving a replacement', () => {
    const markup = renderToStaticMarkup(
      createElement(RegistryTargetCoreDependencyPath, { target: {
        kind: 'component',
        targetId: 'daoyuan.lorebook',
        displayName: '世界书',
        availableVersions: ['5.2.0'],
        availableVersionsTruncated: false,
        knownCoreDependencyPath: [{
          declaredById: 'daoyuan.lorebook',
          targetId: 'daoyuan.core',
          range: '5.2.0',
        }],
      } }),
    );

    expect(markup).toContain('已知根依赖链路');
    expect(markup).toContain('daoyuan.lorebook');
    expect(markup).toContain('daoyuan.core');
    expect(markup).toContain('5.2.0');
  });
});

describe('relation range gate', () => {
  it('commits a valid range immediately so autosave can flush it', () => {
    expect(editRelationRange(undefined, '^1.2.0')).toEqual({
      kind: 'committed',
      range: '^1.2.0',
    });
    expect(editRelationRange({ text: '^', showError: true }, '^1.2.0')).toEqual({
      kind: 'committed',
      range: '^1.2.0',
    });
  });

  it('holds an invalid range locally instead of queueing it for the server', () => {
    expect(editRelationRange(undefined, '^')).toEqual({
      kind: 'held',
      draft: { text: '^', showError: false },
    });
    expect(editRelationRange(undefined, 'latest')).toEqual({
      kind: 'held',
      draft: { text: 'latest', showError: false },
    });
  });

  it('treats an empty range as any-version, matching the server parser', () => {
    expect(editRelationRange(undefined, '')).toEqual({ kind: 'committed', range: '' });
  });

  it('keeps the revealed error while the held text stays invalid', () => {
    expect(editRelationRange({ text: '>=', showError: true }, '>=')).toEqual({
      kind: 'held',
      draft: { text: '>=', showError: true },
    });
  });

  it('reveals the inline error on blur only while the held range is invalid', () => {
    expect(blurRelationRange({ text: '1.2.3.4', showError: false })).toEqual({
      text: '1.2.3.4',
      showError: true,
    });
    expect(blurRelationRange({ text: '^1.2.0', showError: false })).toBeUndefined();
    expect(blurRelationRange(undefined)).toBeUndefined();
  });
});
