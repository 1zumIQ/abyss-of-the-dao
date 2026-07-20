'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import {
  NativeSelect,
  NativeSelectOption,
} from '@daoyuan/ui/native-select';
import { Input } from '@daoyuan/ui/input';
import { useRouter } from 'next/navigation';
import { useId, useMemo, useRef, useState } from 'react';

import {
  applyConfigurationNodeAction,
  type ConfigurationRootIntentDataV1,
  type WorkshopConfigurationReadModelV1,
} from '@/modules/configuration/domain';
import type { RegistryTargetV1 } from '@/modules/registry/domain';
import {
  cardComponentIdSchemaV1,
  packageIdSchemaV1,
  type SelectedNodeRefV1,
} from '@/modules/resolution/domain';

import {
  patchWorkshopConfiguration,
  searchConfigurationTargets,
  shouldRefreshAfterConfigurationMutation,
  WorkshopConfigurationApiError,
  WorkshopConfigurationRequestError,
} from '../api';
import { ConfigurationIssuePanel } from './ConfigurationIssuePanel';

export interface ConfigurationGraphEditorProps {
  readModel: WorkshopConfigurationReadModelV1;
}

type PackageTarget = Extract<RegistryTargetV1, { kind: 'package' }>;

function isPackageTarget(target: RegistryTargetV1): target is PackageTarget {
  return target.kind === 'package';
}

function targetDisplayName(target: RegistryTargetV1): string {
  return target.kind === 'component'
    ? target.displayName
    : target.latestRelease.displayName;
}

function presentationNodeRef(
  node: WorkshopConfigurationReadModelV1['presentation']['nodes'][number],
): SelectedNodeRefV1 {
  return node.kind === 'component'
    ? { kind: 'component', id: node.id }
    : { kind: 'package', id: node.id };
}

type ResolutionFailure = Readonly<{
  issues: WorkshopConfigurationApiError['issues'];
  attemptedIntent: ConfigurationRootIntentDataV1;
}>;

function nodeKey(node: Readonly<{ kind: string; id: string }>) {
  return `${node.kind}:${node.id}`;
}

function nodeRef(nodeId: string): SelectedNodeRefV1 | null {
  const component = cardComponentIdSchemaV1.safeParse(nodeId);
  if (component.success) return { kind: 'component', id: component.data };
  const workshopPackage = packageIdSchemaV1.safeParse(nodeId);
  return workshopPackage.success
    ? { kind: 'package', id: workshopPackage.data }
    : null;
}

function messageFor(error: unknown): string {
  if (error instanceof WorkshopConfigurationApiError) {
    if (error.code === 'CONFIGURATION_REVISION_CONFLICT') {
      return '配置已被其他修改更新，正在读取最新状态。';
    }
    if (error.code === 'CONFIGURATION_QUOTA_EXCEEDED') {
      return '该修改会超出配置数据空间上限，请先删除不再需要的配置。';
    }
    return error.issues[0]?.message ?? error.message;
  }
  if (error instanceof WorkshopConfigurationRequestError) return error.message;
  return '暂时无法保存依赖图。';
}

export function ConfigurationGraphEditor({
  readModel,
}: ConfigurationGraphEditorProps) {
  const router = useRouter();
  const packageSelectId = useId();
  const packageSearchId = useId();
  const configuration = readModel.configuration;
  const closure = configuration.lastValidClosure.data;
  const [packageQuery, setPackageQuery] = useState('');
  const [targets, setTargets] = useState<readonly RegistryTargetV1[]>([]);
  const [searching, setSearching] = useState(false);
  const searchGeneration = useRef(0);
  const [selectedPackageId, setSelectedPackageId] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<ResolutionFailure | null>(null);
  const knownIds = useMemo(
    () => new Set(readModel.presentation.nodes.map(({ id }) => id)),
    [readModel.presentation.nodes],
  );
  const availablePackages = targets
    .filter(isPackageTarget)
    .filter((target) => !knownIds.has(target.targetId));
  const selectedTarget = availablePackages.find(({ targetId }) => (
    targetId === selectedPackageId
  ));
  const loadOrder = new Map(closure.loadOrder.map((node, index) => (
    [nodeKey(node), index] as const
  )));
  const nodes = [...readModel.presentation.nodes].sort((left, right) => {
    const leftOrder = loadOrder.get(nodeKey(left));
    const rightOrder = loadOrder.get(nodeKey(right));
    if (leftOrder !== undefined && rightOrder !== undefined) return leftOrder - rightOrder;
    if (leftOrder !== undefined) return -1;
    if (rightOrder !== undefined) return 1;
    return left.id.localeCompare(right.id, 'zh-CN');
  });

  function labelFor(nodeId: string): string {
    return readModel.presentation.nodes.find(({ id }) => id === nodeId)?.displayName
      ?? (() => {
        const target = targets.find(({ targetId }) => targetId === nodeId);
        return target ? targetDisplayName(target) : undefined;
      })()
      ?? nodeId;
  }

  async function saveIntent(nextIntent: ConfigurationRootIntentDataV1) {
    setPending(true);
    setMessage(null);
    setFailure(null);
    try {
      await patchWorkshopConfiguration({
        configurationId: configuration.configurationId,
        expectedRevision: configuration.revision,
        rootIntent: nextIntent,
      });
      setMessage('依赖图修改已保存，成员开关已一并重置。');
      router.refresh();
    } catch (error) {
      if (
        error instanceof WorkshopConfigurationApiError
        && error.code === 'CONFIGURATION_RESOLUTION_FAILED'
      ) {
        setFailure({ issues: error.issues, attemptedIntent: nextIntent });
      }
      setMessage(messageFor(error));
      if (shouldRefreshAfterConfigurationMutation(error)) router.refresh();
    } finally {
      setPending(false);
    }
  }

  function toggleNode(node: SelectedNodeRefV1, enabled: boolean) {
    const nextIntent = applyConfigurationNodeAction(
      configuration.rootIntent.data,
      closure,
      { ...node, enabled },
    );
    void saveIntent(nextIntent);
  }

  function addPackage() {
    if (!selectedTarget || selectedTarget.kind !== 'package') return;
    const nextIntent = applyConfigurationNodeAction(
      configuration.rootIntent.data,
      closure,
      { kind: 'package', id: selectedTarget.targetId, enabled: true },
    );
    void saveIntent(nextIntent);
  }

  async function searchPackages() {
    const query = packageQuery.normalize('NFC').trim();
    if (!query) {
      setTargets([]);
      setSelectedPackageId('');
      setMessage('请输入 package 名称或公开 ID 后搜索。');
      return;
    }
    const generation = searchGeneration.current + 1;
    searchGeneration.current = generation;
    setSearching(true);
    setMessage(null);
    try {
      const result = await searchConfigurationTargets(query);
      if (searchGeneration.current !== generation) return;
      setTargets(result);
      setSelectedPackageId('');
      setMessage(result.some(isPackageTarget)
        ? '已从公开目录找到匹配项。'
        : '公开目录中没有找到可加入的已发布 package。');
    } catch (error) {
      if (searchGeneration.current !== generation) return;
      setTargets([]);
      setSelectedPackageId('');
      setMessage(messageFor(error));
    } finally {
      if (searchGeneration.current === generation) setSearching(false);
    }
  }

  function resolveConflict(nodeId: string) {
    if (!failure) return;
    const node = nodeRef(nodeId);
    if (!node) return;
    const currentlyEnabled = node.kind === 'component'
      ? closure.components.some(({ id, enabled }) => id === node.id && enabled)
      : closure.packages.some(({ id }) => id === node.id);
    if (!currentlyEnabled) {
      setFailure(null);
      setMessage(`已保留当前配置，不启用“${labelFor(nodeId)}”。`);
      return;
    }
    const resolvedIntent = applyConfigurationNodeAction(
      failure.attemptedIntent,
      closure,
      { ...node, enabled: false },
    );
    void saveIntent(resolvedIntent);
  }

  return (
    <section className="l-stack" aria-labelledby="graph-stage-title">
      <div className="c-config-stage-head">
        <div className="c-config-stage-head__copy">
          <h2 className="c-config-stage-head__title" id="graph-stage-title">依赖图</h2>
          <p className="c-config-stage-head__description">
            关闭节点会同时关闭它的全部成员；重新启用会按来源默认值重置成员开关。
          </p>
        </div>
      </div>

      <ol className="c-config-order" aria-label="当前加载顺序">
        {closure.loadOrder.map((node, index) => (
          <li key={nodeKey(node)}>
            <span className="c-config-order__index" aria-hidden="true">{index + 1}</span>
            {labelFor(node.id)}
          </li>
        ))}
      </ol>

      <div className="c-config-nodes">
        {nodes.map((node) => {
          const required = node.kind === 'component'
            && closure.components.some(({ id, required: value }) => (
              id === node.id && value
            ));
          const version = node.kind === 'component'
            ? node.effectiveVersion
            : node.version;
          return (
            <article
              className={`c-config-node${node.enabled ? '' : ' c-config-node--disabled'}`}
              key={nodeKey(node)}
            >
              <div className="c-config-node__head">
                <div className="c-config-node__badges">
                  <Badge variant={node.kind === 'component' ? 'secondary' : 'outline'}>
                    {node.kind === 'component' ? '组件' : node.packageType.toUpperCase()}
                  </Badge>
                  {required ? <Badge variant="outline">必选根节点</Badge> : null}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={node.enabled ? 'destructive' : 'outline'}
                  disabled={pending || required}
                  onClick={() => toggleNode(
                    presentationNodeRef(node),
                    !node.enabled,
                  )}
                >
                  {required ? '始终启用' : node.enabled ? '关闭节点' : '重新启用'}
                </Button>
              </div>
              <h3 className="c-config-node__title">{node.displayName}</h3>
              <p className="c-config-node__description">{node.description || node.id}</p>
              <dl className="c-facts">
                <div className="c-facts__row">
                  <dt>精确版本</dt>
                  <dd>v{version}</dd>
                </div>
                <div className="c-facts__row">
                  <dt>成员数</dt>
                  <dd>{node.entries.length} 个</dd>
                </div>
                <div className="c-facts__row">
                  <dt>当前状态</dt>
                  <dd>{node.enabled ? '已启用' : '已关闭'}</dd>
                </div>
              </dl>
              <div className="c-config-node__relations">
                {node.dependencies.map((relation) => (
                  <p className="c-config-node__relation" key={`dependency:${relation.targetId}`}>
                    <Badge variant="secondary">依赖</Badge>
                    <span aria-hidden="true">→</span>
                    <strong>{labelFor(relation.targetId)}</strong>
                    <code className="c-mono">{relation.range}</code>
                  </p>
                ))}
                {node.conflicts.map((relation) => (
                  <p className="c-config-node__relation" key={`conflict:${relation.targetId}`}>
                    <Badge variant="destructive">冲突</Badge>
                    <span aria-hidden="true">×</span>
                    <strong>{labelFor(relation.targetId)}</strong>
                    <code className="c-mono">{relation.range}</code>
                  </p>
                ))}
                {node.dependencies.length === 0 && node.conflicts.length === 0 ? (
                  <p className="c-config-node__relations-empty">没有依赖或冲突关系。</p>
                ) : null}
              </div>
              <code
                className="c-config-node__hash c-mono"
                title={node.kind === 'package' ? node.artifactSha256 : node.id}
              >
                {node.kind === 'package'
                  ? `校验值 ${node.artifactSha256.slice(0, 15)}…`
                  : node.id}
              </code>
            </article>
          );
        })}
      </div>

      <div className="c-config-picker">
        <div className="c-config-picker__copy">
          <h3>加入新的 package</h3>
          <p>
            首次启用时，服务端会在满足全部依赖约束的版本中选择最高的兼容版本；
            保存后即固定为该版本。
          </p>
        </div>
        <div className="c-config-picker__controls">
          <div className="c-config-picker__field">
            <label htmlFor={packageSearchId}>搜索公开目录</label>
            <Input
              id={packageSearchId}
              value={packageQuery}
              onChange={(event) => {
                searchGeneration.current += 1;
                setSearching(false);
                setTargets([]);
                setSelectedPackageId('');
                setPackageQuery(event.currentTarget.value);
              }}
              placeholder="package 名称或公开 ID"
              maxLength={256}
              autoComplete="off"
              disabled={pending || searching}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void searchPackages();
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              disabled={pending || searching || packageQuery.trim().length === 0}
              onClick={() => void searchPackages()}
            >
              {searching ? '正在搜索…' : '搜索'}
            </Button>
          </div>
          <div className="c-config-picker__field">
            <label htmlFor={packageSelectId}>匹配的 package</label>
            <NativeSelect
              id={packageSelectId}
              value={selectedPackageId}
              onChange={(event) => setSelectedPackageId(event.currentTarget.value)}
              disabled={availablePackages.length === 0 || pending || searching}
            >
              <NativeSelectOption value="">选择一个 package</NativeSelectOption>
              {availablePackages.map((target) => (
                <NativeSelectOption key={target.targetId} value={target.targetId}>
                  {target.latestRelease.displayName} · v{target.latestRelease.version}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <Button
              type="button"
              disabled={!selectedTarget || pending}
              onClick={addPackage}
            >
              加入依赖图
            </Button>
          </div>
        </div>
      </div>

      {failure ? (
        <ConfigurationIssuePanel
          issues={failure.issues}
          labelFor={labelFor}
          onDisableNode={resolveConflict}
          onKeepCurrent={() => {
            setFailure(null);
            setMessage('已保留当前配置，未做任何修改。');
          }}
          pending={pending}
        />
      ) : null}

      <p className="c-config-message" aria-live="polite">
        {message ?? '保存失败时，已生效的配置不会被覆盖。'}
      </p>
    </section>
  );
}
