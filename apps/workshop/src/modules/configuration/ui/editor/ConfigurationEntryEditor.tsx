'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Checkbox } from '@daoyuan/ui/checkbox';
import {
  NativeSelect,
  NativeSelectOption,
} from '@daoyuan/ui/native-select';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';

import {
  applyConfigurationEntryAction,
  type WorkshopConfigurationReadModelV1,
} from '@/modules/configuration/domain';
import type { SelectedNodeRefV1 } from '@/modules/resolution/domain';

import {
  patchWorkshopConfiguration,
  shouldRefreshAfterConfigurationMutation,
  WorkshopConfigurationApiError,
  WorkshopConfigurationRequestError,
} from '../api';

export interface ConfigurationEntryEditorProps {
  readModel: WorkshopConfigurationReadModelV1;
}

const entryKindLabel = {
  worldbook: '世界书',
  character: '角色',
  regex: '正则',
} as const;

function nodeKey(node: WorkshopConfigurationReadModelV1['presentation']['nodes'][number]) {
  return `${node.kind}:${node.id}`;
}

function selectedNodeRef(
  node: WorkshopConfigurationReadModelV1['presentation']['nodes'][number],
): SelectedNodeRefV1 {
  return node.kind === 'component'
    ? { kind: 'component', id: node.id }
    : { kind: 'package', id: node.id };
}

function errorMessage(error: unknown): string {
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
  return '暂时无法保存条目开关。';
}

export function ConfigurationEntryEditor({
  readModel,
}: ConfigurationEntryEditorProps) {
  const router = useRouter();
  const selectId = useId();
  const activeNodes = readModel.presentation.nodes.filter((node) => (
    node.enabled && node.entries.length > 0
  ));
  const [selectedKey, setSelectedKey] = useState(() => (
    activeNodes[0] ? nodeKey(activeNodes[0]) : ''
  ));
  const [pendingEntryId, setPendingEntryId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const selectedNode = activeNodes.find((node) => nodeKey(node) === selectedKey)
    ?? activeNodes[0];
  const configuration = readModel.configuration;
  const closure = configuration.lastValidClosure.data;

  async function toggleEntry(entryId: string, enabled: boolean) {
    if (!selectedNode) return;
    setPendingEntryId(entryId);
    setMessage(null);
    try {
      const nextIntent = applyConfigurationEntryAction(
        configuration.rootIntent.data,
        closure,
        {
          owner: selectedNodeRef(selectedNode),
          entryId,
          enabled,
        },
      );
      await patchWorkshopConfiguration({
        configurationId: configuration.configurationId,
        expectedRevision: configuration.revision,
        rootIntent: nextIntent,
      });
      setMessage('条目开关已保存。');
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
      if (shouldRefreshAfterConfigurationMutation(error)) router.refresh();
    } finally {
      setPendingEntryId(null);
    }
  }

  if (!selectedNode) {
    return (
      <div className="c-empty">
        <p className="c-empty__description">依赖图中暂时没有可配置的条目。</p>
      </div>
    );
  }

  return (
    <section className="l-stack" aria-labelledby="entry-stage-title">
      <div className="c-config-stage-head">
        <div className="c-config-stage-head__copy">
          <h2 className="c-config-stage-head__title" id="entry-stage-title">条目配置</h2>
          <p className="c-config-stage-head__description">
            条目开关只改变这份配置内的启用状态，不会增删依赖图中的节点。
          </p>
        </div>
        <div className="c-config-owner-select">
          <label htmlFor={selectId}>当前节点</label>
          <NativeSelect
            id={selectId}
            value={nodeKey(selectedNode)}
            onChange={(event) => setSelectedKey(event.currentTarget.value)}
          >
            {activeNodes.map((node) => (
              <NativeSelectOption key={nodeKey(node)} value={nodeKey(node)}>
                {node.displayName}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>

      <article className="c-config-owner-summary">
        <div className="c-config-owner-summary__head">
          <Badge variant={selectedNode.kind === 'component' ? 'secondary' : 'outline'}>
            {selectedNode.kind === 'component' ? '组件' : selectedNode.packageType.toUpperCase()}
          </Badge>
          <span className="c-config-owner-summary__name">{selectedNode.displayName}</span>
        </div>
        <p className="c-config-owner-summary__description">
          {selectedNode.description || selectedNode.id}
        </p>
        <code className="c-config-owner-summary__id c-mono">{selectedNode.id}</code>
      </article>

      <div className="c-config-entries">
        {selectedNode.entries.map((entry) => {
          const checkboxId = `${selectId}-${entry.entryId}`;
          const pending = pendingEntryId === entry.entryId;
          return (
            <article className="c-config-entry" key={entry.entryId}>
              <div className="c-config-entry__head">
                <div className="c-config-entry__title">
                  <Badge variant="outline">{entryKindLabel[entry.kind]}</Badge>
                  <h3 className="c-config-entry__name">{entry.sourceName}</h3>
                </div>
                <label className="c-config-entry__toggle" htmlFor={checkboxId}>
                  <span>{entry.currentEnabled ? '已启用' : '已关闭'}</span>
                  <Checkbox
                    id={checkboxId}
                    checked={entry.currentEnabled}
                    disabled={pendingEntryId !== null}
                    onCheckedChange={(checked) => {
                      if (typeof checked === 'boolean') {
                        void toggleEntry(entry.entryId, checked);
                      }
                    }}
                    aria-label={`${entry.sourceName}：${entry.currentEnabled ? '关闭' : '启用'}`}
                  />
                </label>
              </div>

              <dl className="c-facts">
                <div className="c-facts__row">
                  <dt>规范管理路径</dt>
                  <dd>{entry.managementPath ?? '当前来源未提供管理路径'}</dd>
                </div>
                <div className="c-facts__row">
                  <dt>源默认</dt>
                  <dd>{entry.defaultEnabled ? '启用' : '关闭'}</dd>
                </div>
                <div className="c-facts__row">
                  <dt>稳定 entryId</dt>
                  <dd><code className="c-mono">{entry.entryId}</code></dd>
                </div>
              </dl>

              <div className="c-config-entry__preview">
                <strong>安全内容预览</strong>
                {entry.safePreview ? (
                  <p>{entry.safePreview}</p>
                ) : (
                  <p className="c-config-entry__preview-empty">
                    {entry.kind === 'regex'
                      ? '正则内容不会在此预览。'
                      : '当前来源没有提供安全的文字预览。'}
                  </p>
                )}
              </div>
              {pending ? <span className="c-config-entry__pending">正在保存…</span> : null}
            </article>
          );
        })}
      </div>

      <p className="c-config-message" aria-live="polite">
        {message ?? '保存失败时，已生效的配置不会被覆盖。'}
      </p>
    </section>
  );
}
