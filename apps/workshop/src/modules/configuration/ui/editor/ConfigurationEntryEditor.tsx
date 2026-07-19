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
  worldbook: 'Worldbook',
  character: 'Character',
  regex: 'Regex',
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
      return '配置已在其它页面改变，正在读取最新版本。';
    }
    if (error.code === 'CONFIGURATION_QUOTA_EXCEEDED') {
      return '该修改会超过配置持久化配额，请先删除不再需要的配置。';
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
      setMessage('条目开关已原子保存。');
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
      <section className="c-configuration-empty-stage">
        <p>依赖图中暂时没有可配置的 ManagedEntry。</p>
      </section>
    );
  }

  return (
    <section className="c-configuration-entry-editor" aria-labelledby="entry-stage-title">
      <div className="c-configuration-stage-heading">
        <div>
          <p>Stage 2</p>
          <h2 id="entry-stage-title">条目配置</h2>
          <span>
            条目开关只改变受控配置，不会增删依赖图节点。
          </span>
        </div>
        <div className="c-configuration-owner-select">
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

      <article className="c-configuration-owner-summary">
        <div>
          <Badge variant={selectedNode.kind === 'component' ? 'secondary' : 'outline'}>
            {selectedNode.kind === 'component' ? 'CardComponent' : selectedNode.packageType.toUpperCase()}
          </Badge>
          <strong>{selectedNode.displayName}</strong>
        </div>
        <p>{selectedNode.description || selectedNode.id}</p>
        <code>{selectedNode.id}</code>
      </article>

      <div className="c-configuration-entry-list">
        {selectedNode.entries.map((entry) => {
          const checkboxId = `${selectId}-${entry.entryId}`;
          const pending = pendingEntryId === entry.entryId;
          return (
            <article className="c-configuration-entry" key={entry.entryId}>
              <div className="c-configuration-entry__heading">
                <div>
                  <Badge variant="outline">{entryKindLabel[entry.kind]}</Badge>
                  <h3>{entry.sourceName}</h3>
                </div>
                <label className="c-configuration-entry__toggle" htmlFor={checkboxId}>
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

              <dl className="c-configuration-entry__facts">
                <div>
                  <dt>规范管理路径</dt>
                  <dd>{entry.managementPath ?? '当前 CardManifest 未发布管理路径'}</dd>
                </div>
                <div>
                  <dt>源默认</dt>
                  <dd>{entry.defaultEnabled ? '启用' : '关闭'}</dd>
                </div>
                <div>
                  <dt>稳定 entryId</dt>
                  <dd><code>{entry.entryId}</code></dd>
                </div>
              </dl>

              <div className="c-configuration-entry__preview">
                <strong>安全内容预览</strong>
                {entry.safePreview ? (
                  <p>{entry.safePreview}</p>
                ) : (
                  <p className="c-configuration-entry__preview-empty">
                    {entry.kind === 'regex'
                      ? 'Regex 内容不会在 Workshop 中执行或预览。'
                      : '当前不可变来源没有发布安全文字预览。'}
                  </p>
                )}
              </div>
              {pending ? <span className="c-configuration-entry__pending">正在保存…</span> : null}
            </article>
          );
        })}
      </div>

      <p className="c-configuration-message" aria-live="polite">
        {message ?? '每次修改都携带当前 revision；失败时旧有效配置保持不变。'}
      </p>
    </section>
  );
}
