'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { useId, useMemo, useState } from 'react';

import type {
  LocalPreviewInteractionEntryContentDetailV1,
  LocalPreviewInteractionEntryV1,
  LocalPreviewInteractionNodeV1,
  LocalPreviewInteractionPackageContentActionV1,
  LocalPreviewInteractionSwitchActionV1,
} from '@/modules/local-preview/ui/view-model';

import {
  LocalPreviewEntryContentDiff,
  type LocalPreviewEntryContentDetailRequestV1,
} from './LocalPreviewEntryContentDiff';
import styles from './local-preview-inspector.module.css';

export interface LocalPreviewNodeInspectorProps {
  node: LocalPreviewInteractionNodeV1 | null;
  checking?: boolean;
  applySwitchAction(
    action: LocalPreviewInteractionSwitchActionV1,
  ): Promise<boolean>;
  applyPackageContentAction(
    packageId: string,
    version: string,
    action: LocalPreviewInteractionPackageContentActionV1,
  ): Promise<boolean>;
  loadEntryContentDetail(
    request: LocalPreviewEntryContentDetailRequestV1,
    options: Readonly<{ signal: AbortSignal }>,
  ): Promise<LocalPreviewInteractionEntryContentDetailV1>;
  setPackageIntent(
    packageId: string,
    intent:
      | Readonly<{ operation: 'add-unlocked' }>
      | Readonly<{ operation: 'pin'; version: string }>
      | Readonly<{ operation: 'remove' | 'clear' }>,
  ): Promise<boolean>;
}

const entryKindLabels = Object.freeze({
  worldbook: '世界书',
  character: '角色',
  regex: 'Regex',
  unknown: '未知条目',
});

function enabledLabel(value: boolean | null): string {
  if (value === true) return '启用';
  if (value === false) return '停用';
  return '待确认';
}

function contentStatusLabel(
  status: LocalPreviewInteractionEntryV1['content']['nextStatus'],
): string {
  if (status === 'exact') return '与原版一致';
  if (status === 'modified') return '本地正文有修改';
  if (status === 'unverified-withdrawn') return '已撤下，无法核验正文';
  if (status === 'pending-verification') return '正文核验中';
  if (status === 'not-applicable') return '仅提供内容状态';
  return '正文无法核验';
}

function nodeKindLabel(node: LocalPreviewInteractionNodeV1): string {
  if (node.kind === 'component') return '组件';
  return node.packageType === 'dlc' ? 'DLC' : 'MOD';
}

export function LocalPreviewNodeInspector({
  node,
  checking = false,
  applySwitchAction,
  applyPackageContentAction,
  loadEntryContentDetail,
  setPackageIntent,
}: LocalPreviewNodeInspectorProps) {
  const headingId = useId();
  const [pendingOperation, setPendingOperation] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selectedDetailEntryId, setSelectedDetailEntryId] = useState<string | null>(null);
  const selectedDetailEntry = node?.entries.find(({ entryId }) => (
    entryId === selectedDetailEntryId
  )) ?? null;
  const detailRequest = useMemo<LocalPreviewEntryContentDetailRequestV1 | null>(() => {
    if (
      node?.kind !== 'package'
      || node.versions.installed === null
      || selectedDetailEntry === null
    ) {
      return null;
    }
    return {
      packageId: node.ownerId,
      version: node.versions.installed,
      entryId: selectedDetailEntry.entryId,
    };
  }, [node, selectedDetailEntry]);

  async function runMutation(
    operationId: string,
    operation: () => Promise<boolean>,
    successMessage: string,
  ): Promise<void> {
    if (pendingOperation !== null || checking) return;
    setPendingOperation(operationId);
    setMessage(null);
    try {
      const applied = await operation();
      setMessage(applied
        ? successMessage
        : '这项调整未能完成；已安装内容没有被改写。');
    } catch {
      setMessage('这项调整未能完成；已安装内容没有被改写。');
    } finally {
      setPendingOperation(null);
    }
  }

  if (node === null) {
    return (
      <section className={`${styles.nodeInspector} ${styles.nodeInspector__empty}`}>
        <h3>选择一个节点查看详情</h3>
        <p>依赖图与这里共享同一份临时状态，不会创建第二份配置。</p>
      </section>
    );
  }

  const mutationDisabled = checking || pendingOperation !== null;
  const installedPackageVersion = node.kind === 'package'
    ? node.versions.installed
    : null;
  const nextPackageVersion = node.kind === 'package'
    ? node.versions.next
    : null;
  const nodeSwitchDisabled = mutationDisabled
    || !node.editable
    || node.enabled.next === null
    || (node.required && node.enabled.next === true);

  return (
    <section aria-labelledby={headingId} className={styles.nodeInspector}>
      <div className={styles.nodeInspector__head}>
        <div className={styles.nodeInspector__identity}>
          <Badge variant={node.kind === 'component' ? 'secondary' : 'outline'}>
            {nodeKindLabel(node)}
          </Badge>
          <div>
            <h3 id={headingId}>{node.title}</h3>
            <p>
              {node.versions.installed === null
                ? '尚未安装'
                : `已安装 v${node.versions.installed}`}
              {node.versions.installed !== node.versions.next
                ? `；调整后${node.versions.next === null ? '移除' : `为 v${node.versions.next}`}`
                : ''}
            </p>
          </div>
        </div>
        <div className={styles.nodeInspector__nodeActions}>
          <div className={styles.nodeInspector__switch}>
            <span>{node.required ? '必需组件' : enabledLabel(node.enabled.next)}</span>
            <Button
              aria-checked={node.enabled.next === true}
              aria-label={`${node.title}：${node.enabled.next === true ? '停用' : '启用'}`}
              disabled={nodeSwitchDisabled}
              onClick={() => {
                const checked = node.enabled.next !== true;
                void runMutation(
                  `node-switch:${node.nodeId}`,
                  () => applySwitchAction({
                    kind: 'set-node-enabled',
                    target: { kind: node.kind, id: node.ownerId },
                    enabled: checked,
                  }),
                  checked ? '已准备启用该项。' : '已准备停用该项。',
                );
              }}
              role="switch"
              size="sm"
              type="button"
              variant="outline"
            >
              {node.enabled.next === true ? '开' : '关'}
            </Button>
          </div>
          <Button
            disabled={mutationDisabled || !node.canResetSwitchDefaults}
            onClick={() => {
              void runMutation(
                `reset-node:${node.nodeId}`,
                () => applySwitchAction({
                  kind: 'reset-node-switch-defaults',
                  target: { kind: node.kind, id: node.ownerId },
                }),
                '已把这一项的开关恢复为原版默认。',
              );
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            重置开关默认值
          </Button>
          {node.kind === 'package' ? (
            <>
              {node.membership.next && nextPackageVersion !== null ? (
                <Button
                  disabled={mutationDisabled || (
                    !node.hardPinned && !node.canPinVersion
                  )}
                  onClick={() => {
                    void runMutation(
                      `pin-node:${node.nodeId}`,
                      () => setPackageIntent(
                        node.ownerId,
                        node.hardPinned
                          ? { operation: 'add-unlocked' }
                          : { operation: 'pin', version: nextPackageVersion },
                      ),
                      node.hardPinned
                        ? '已取消版本锁定并重新检查。'
                        : `已锁定 v${nextPackageVersion} 并重新检查。`,
                    );
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {node.hardPinned
                    ? '取消版本锁定'
                    : `锁定 v${nextPackageVersion}`}
                </Button>
              ) : null}
              <Button
                disabled={mutationDisabled || !node.canChangeMembership}
                onClick={() => {
                  const restoring = node.hardExcluded;
                  const cancellingAddition = !node.membership.installed;
                  void runMutation(
                    `membership-node:${node.nodeId}`,
                    () => setPackageIntent(node.ownerId, {
                      operation: restoring || cancellingAddition
                        ? 'clear'
                        : 'remove',
                    }),
                    restoring
                      ? '已保留当前安装并重新检查。'
                      : cancellingAddition
                        ? '已取消这次准备安装。'
                        : '已准备移除该包并重新检查。',
                  );
                }}
                size="sm"
                type="button"
                variant="outline"
              >
                {node.hardExcluded
                  ? '保留已安装版本'
                  : node.membership.installed
                    ? '准备移除'
                    : '取消准备安装'}
              </Button>
              <Button
                disabled={mutationDisabled || !node.canRestoreAllOriginal}
                onClick={() => {
                  void runMutation(
                    `restore-node:${node.nodeId}`,
                    () => installedPackageVersion === null
                      ? Promise.resolve(false)
                      : applyPackageContentAction(
                          node.ownerId,
                          installedPackageVersion,
                          { kind: 'restore-package-original' },
                        ),
                    '已在本次预览中还原该包的受控正文。',
                  );
                }}
                size="sm"
                type="button"
                variant="outline"
              >
                全部还原原版
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <p className={styles.nodeInspector__message} role="status" aria-live="polite">
        {message ?? (
          checking
            ? '正在核验本地内容；当前不提供有效或无效结论。'
            : '这里只记录当前标签页内的明确调整；完整依赖结论尚未实现。'
        )}
      </p>

      <div className={styles.nodeInspector__entries}>
        {node.entries.map((entry) => {
          const entryMutationDisabled = mutationDisabled
            || !entry.editable
            || entry.enabled.next === null;
          return (
            <article className={styles.nodeInspectorEntry} key={entry.entryId}>
              <div className={styles.nodeInspectorEntry__head}>
                <div className={styles.nodeInspectorEntry__identity}>
                  <Badge variant="outline">{entryKindLabels[entry.kind]}</Badge>
                  <h4>{entry.entryId}</h4>
                </div>
                <div className={styles.nodeInspector__switch}>
                  <span>{enabledLabel(entry.enabled.next)}</span>
                  <Button
                    aria-checked={entry.enabled.next === true}
                    aria-label={`${entry.entryId}：${entry.enabled.next === true ? '停用' : '启用'}`}
                    disabled={entryMutationDisabled}
                    onClick={() => {
                      const checked = entry.enabled.next !== true;
                      void runMutation(
                        `entry-switch:${node.nodeId}:${entry.entryId}`,
                        () => applySwitchAction({
                          kind: 'set-entry-enabled',
                          owner: { kind: node.kind, id: node.ownerId },
                          entryId: entry.entryId,
                          enabled: checked,
                        }),
                        checked ? '已准备启用该条目。' : '已准备停用该条目。',
                      );
                    }}
                    role="switch"
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {entry.enabled.next === true ? '开' : '关'}
                  </Button>
                </div>
              </div>

              <dl className={styles.nodeInspectorEntry__facts}>
                <div>
                  <dt>已安装</dt>
                  <dd>{enabledLabel(entry.enabled.installed)}</dd>
                </div>
                <div>
                  <dt>原版默认</dt>
                  <dd>{enabledLabel(entry.enabled.default)}</dd>
                </div>
                <div>
                  <dt>内容</dt>
                  <dd>{contentStatusLabel(entry.content.nextStatus)}</dd>
                </div>
              </dl>

              <div className={styles.nodeInspectorEntry__actions}>
                <Button
                  disabled={mutationDisabled || !entry.canResetSwitchDefault}
                  onClick={() => {
                    void runMutation(
                      `reset-entry:${node.nodeId}:${entry.entryId}`,
                      () => applySwitchAction({
                        kind: 'reset-entry-switch-default',
                        owner: { kind: node.kind, id: node.ownerId },
                        entryId: entry.entryId,
                      }),
                      '已把该条目的开关恢复为原版默认。',
                    );
                  }}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  重置开关
                </Button>
                {node.kind === 'package' ? (
                  <Button
                    disabled={mutationDisabled || !entry.content.canRestoreOriginal}
                    onClick={() => {
                      void runMutation(
                        `restore-entry:${node.nodeId}:${entry.entryId}`,
                        () => installedPackageVersion === null
                          ? Promise.resolve(false)
                          : applyPackageContentAction(
                              node.ownerId,
                              installedPackageVersion,
                              {
                                kind: 'restore-entry-original',
                                entryId: entry.entryId,
                              },
                            ),
                        '已在本次预览中还原该条目的受控正文。',
                      );
                    }}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    还原原版
                  </Button>
                ) : null}
                <Button
                  aria-expanded={selectedDetailEntry?.entryId === entry.entryId}
                  disabled={!entry.content.detailAvailable}
                  onClick={() => setSelectedDetailEntryId((current) => (
                    current === entry.entryId ? null : entry.entryId
                  ))}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  查看正文差异
                </Button>
              </div>
            </article>
          );
        })}
      </div>

      {detailRequest ? (
        <LocalPreviewEntryContentDiff
          loadDetail={loadEntryContentDetail}
          onClose={() => setSelectedDetailEntryId(null)}
          request={detailRequest}
        />
      ) : null}
    </section>
  );
}
