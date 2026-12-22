import { translate, type Locale } from '@daoyuan/i18n/core';
import { isWellFormedUnicode } from '@daoyuan/schema/text';
import { describe, expect, it } from 'vitest';

import type { LocalPreviewResolutionExplanationV1 } from '@daoyuan/previewer/view-model';

import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { plainDiagnosticText } from '../../../testing/diagnostic-text';
import { localPreviewResolutionExplanationText } from './resolution-explanation-text';

function explanationText(
  explanation: LocalPreviewResolutionExplanationV1,
  locale: Locale,
): string {
  return plainDiagnosticText(localPreviewResolutionExplanationText(
    explanation,
    (key, params) => translate(localPreviewGraphMessages, locale, key, params),
  ));
}

const source = { nodeId: 'package:source', label: { kind: 'named' as const, name: `${'甲'.repeat(54)}…` } };
const target = { nodeId: 'package:target', label: { kind: 'named' as const, name: `${'乙'.repeat(54)}…` } };
const range = `${'>=1.0.0 || '.repeat(3)}>=1.0…`;
const versions = { items: ['2.0.0', '2.0.1', '2.0.2'], total: 3 };

describe('localPreviewResolutionExplanationText', () => {
  it.each([['en', 'Workshop Injection'], ['zh', '创意工坊注入']] as const)('names Workshop Injection in %s', (locale, name) => {
    expect(explanationText({
      kind: 'no-versions', node: { nodeId: 'package:node', label: { kind: 'injection' } }, lockedVersion: null, removed: false,
    }, locale)).toContain(name);
  });

  it.each([
    { locale: 'en' as const, removal: /scheduled for removal\.$/u, conflict: /cannot both be retained\.$/u },
    { locale: 'zh' as const, removal: /已准备移除。$/u, conflict: /不能同时保留。$/u },
  ])('preserves decisive conclusions with long facts in $locale', ({ locale, removal, conflict }) => {
    const dependencyText = explanationText({
      kind: 'dependency',
      source,
      sourceVersions: { items: ['1.0.0', '1.0.1', '1.0.2'], total: 3 },
      target,
      ranges: { items: [range], total: 1 },
      targetRemoved: true,
      matchingVersions: versions,
    }, locale);
    const conflictText = explanationText({
      kind: 'conflict',
      source,
      sourceVersion: '1.0.0',
      target,
      targetVersions: versions,
      range,
    }, locale);

    for (const text of [dependencyText, conflictText]) {
      expect(text).toContain(source.label.name);
      expect(text).toContain(target.label.name);
      expect(text).toContain(range);
      expect(text).toContain('v1.0.0');
      expect(isWellFormedUnicode(text)).toBe(true);
    }
    expect(dependencyText).toMatch(removal);
    expect(conflictText).toMatch(conflict);
  });

  it.each([
    { locale: 'en' as const, fallback: /Unrecognized extension/u, unavailable: /has no available version/u },
    { locale: 'zh' as const, fallback: /未识别的扩展/u, unavailable: /没有可选版本/u },
  ])('renders a readable unknown-package fallback in $locale', ({ locale, fallback, unavailable }) => {
    const text = explanationText({
      kind: 'no-versions',
      node: { nodeId: 'package:node', label: { kind: 'unrecognized', subject: 'package' } },
      lockedVersion: null,
      removed: false,
    }, locale);

    expect(text).toMatch(fallback);
    expect(text).toMatch(unavailable);
    expect(text).not.toContain('undefined');
  });

  it('switches the same explanation between English and Chinese while retaining authored names', () => {
    const explanation: LocalPreviewResolutionExplanationV1 = {
      kind: 'locked',
      node: { nodeId: 'package:node', label: { kind: 'named', name: '角色扩展' } },
      version: '1.0.0',
    };
    const english = explanationText(explanation, 'en');
    const chinese = explanationText(explanation, 'zh');

    expect(english).toContain('locked to v1.0.0');
    expect(chinese).toContain('已锁定');
    expect(chinese).toContain('v1.0.0');
    expect(english).toContain('角色扩展');
    expect(chinese).toContain('角色扩展');
    expect(chinese).not.toContain('locked to');
  });
});
