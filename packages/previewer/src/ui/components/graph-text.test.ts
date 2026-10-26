import { translate } from '@daoyuan/i18n/core';
import { describe, expect, it } from 'vitest';

import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import {
  localPreviewGraphComponentChoiceAccessibleText,
  localPreviewGraphEdgeAccessibleText,
  localPreviewGraphNodeAccessibleText,
  localPreviewGraphSummaryText,
  localPreviewGraphUnresolvedAccessibleText,
  type LocalPreviewGraphTranslator,
} from './graph-text';

describe.each(['en', 'zh'] as const)('graph accessibility text in %s', (locale) => {
  const t: LocalPreviewGraphTranslator = (key, parameters) => (
    translate(localPreviewGraphMessages, locale, key, parameters)
  );

  it('announces the display name, required action, and available update version', () => {
    const node = {
      nodeId: 'package:dlc:daoyuan.private',
      ownerId: 'dlc:daoyuan.private',
      label: { kind: 'named' as const, name: 'Extension display name' },
      statusLabels: ['action-required', 'update-available'] as const,
      availableUpdateVersion: '2.0.0',
    };
    const text = localPreviewGraphNodeAccessibleText(node, t);

    expect(text).toContain(node.label.name);
    expect(text).toMatch(locale === 'en' ? /action required/i : /需要处理/u);
    expect(text).toMatch(locale === 'en' ? /update available.*v2\.0\.0/i : /更新.*v2\.0\.0/u);
    expect(text).not.toContain(node.ownerId);
    expect(text).not.toContain('package:');
  });

  it('uses endpoint titles and safe fallbacks instead of raw relation identifiers', () => {
    const edge = {
      edgeId: 'dependency:package:dlc:daoyuan.source->component:daoyuan.target',
      sourceNodeId: 'package:dlc:daoyuan.source',
      targetNodeId: 'component:daoyuan.target',
      kind: 'dependency' as const,
      statusLabels: ['dependency-cycle', 'action-required'] as const,
    };
    const named = localPreviewGraphEdgeAccessibleText(
      edge,
      { kind: 'named', name: 'Source display name' },
      { kind: 'named', name: 'Target display name' },
      t,
    );
    const fallback = localPreviewGraphEdgeAccessibleText(edge, undefined, undefined, t);

    expect(named).toContain('Source display name');
    expect(named).toContain('Target display name');
    expect(named).toMatch(locale === 'en' ? /dependency cycle/i : /依赖形成循环/u);
    expect(named).toMatch(locale === 'en' ? /action required/i : /需要处理/u);
    expect(fallback).toMatch(locale === 'en' ? /unrecognized.*source/i : /未识别的关系来源/u);
    expect(fallback).toMatch(locale === 'en' ? /unrecognized.*target/i : /未识别的关系目标/u);
    for (const text of [named, fallback]) {
      expect(text).not.toMatch(/(?:package|component):|daoyuan\./u);
    }
  });

  it.each(['warning', 'blocked'] as const)('announces an unresolved dependency with %s attention', (attention) => {
    const relation = {
      relationId: 'dependency:package:dlc:daoyuan.source->dlc:daoyuan.missing',
      targetOwnerId: 'dlc:daoyuan.missing',
      kind: 'dependency' as const,
      attention,
    };
    const text = localPreviewGraphUnresolvedAccessibleText(
      relation,
      { kind: 'named', name: 'Source display name' },
      t,
    );

    expect(text).toContain('Source display name');
    expect(text).toMatch(locale === 'en' ? /unrecognized dependency target/i : /未识别的依赖目标/u);
    expect(text).toMatch(attention === 'blocked'
      ? locale === 'en' ? /action required/i : /需要处理/u
      : locale === 'en' ? /relation unconfirmed/i : /关系待确认/u);
    expect(text).not.toMatch(/(?:package|component):|daoyuan\./u);
  });

  it.each([
    ['activate', true, /can activate/i, /可以激活/u],
    ['switch-role-pool', false, /cannot switch/i, /当前无法切换/u],
  ] as const)('announces the %s choice and its capability', (action, actionable, english, chinese) => {
    const choice = {
      nodeId: 'component:daoyuan.private',
      ownerId: 'daoyuan.private',
      label: { kind: 'named' as const, name: 'Component display name' },
      version: '5.2.0',
      action,
      actionable,
    };
    const text = localPreviewGraphComponentChoiceAccessibleText(choice, t);

    expect(text).toContain(choice.label.name);
    expect(text).toContain(choice.version);
    expect(text).toMatch(locale === 'en' ? english : chinese);
    expect(text).not.toContain(choice.ownerId);
    expect(text).not.toContain('component:');
  });

  it('distinguishes activation, character pool switches, deactivation, and uninstall counts', () => {
    const text = localPreviewGraphSummaryText({
      nodeCount: 12,
      edgeCount: 13,
      addedNodes: 5,
      removedNodes: 9,
      changedNodes: 7,
      conflictNodes: 0,
      blockedNodes: 8,
      unresolvedRelations: 0,
      componentsToActivate: 2,
      rolePoolSwitches: 3,
      packagesToInstall: 4,
      componentsToDeactivate: 5,
      packagesToUninstall: 6,
    }, t);

    expect(text).toMatch(locale === 'en' ? /2 components to activate/i : /激活组件 2 项/u);
    expect(text).toMatch(locale === 'en' ? /3 character pool options to switch/i : /切换角色池方案 3 项/u);
    expect(text).toMatch(locale === 'en' ? /4 extensions to install/i : /安装扩展 4 项/u);
    expect(text).toMatch(locale === 'en' ? /5 components to deactivate/i : /停用组件 5 项/u);
    expect(text).toMatch(locale === 'en' ? /6 extensions to uninstall/i : /卸载扩展 6 项/u);
    expect(text).toMatch(locale === 'en' ? /7 adjustments/i : /已调整 7 项/u);
    expect(text).toMatch(locale === 'en' ? /8 items requiring action/i : /需要处理 8 项/u);
  });
});
