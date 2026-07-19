'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';

import {
  WORKSHOP_EDITOR_STYLE_MAX_BYTES,
  type EditorTextPosition,
  type WorkshopAuthoringAssetDescriptorV1,
  type WorkshopAuthoringAssetsReadModelV1,
  type WorkshopAuthoringStyleListV1,
  type WorkshopAuthoringStyleReadModelV1,
} from '@/modules/authoring/domain';
import { WORKSHOP_DISPLAY_LABEL_MAX_LENGTH } from '@/modules/content/domain';

import {
  createStyle,
  deleteAsset,
  deleteStyle,
  getAssets,
  getStyle,
  getStyleList,
  draftAssetPreviewPath,
  renameAsset,
  reorderStyles,
  updateStyle,
  uploadAndAttachImage,
} from '../../api';
import {
  TextCodeEditor,
  type TextCodeEditorHandle,
} from '../../components/text-code-editor';
import {
  AccessibleSortableItem,
  AccessibleSortableList,
  moveByOffset,
  reorderByIdentity,
} from '../../components/sortable-list';
import { useAutosave, useDraftCoordinator, useDraftSection } from '../../state';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { assetRegionIdForPointer, focusEditorElement } from '../navigation';

function assetPreviewPath(asset: WorkshopAuthoringAssetDescriptorV1): string {
  return draftAssetPreviewPath(asset.previewTarget.draftId, asset.previewTarget.assetId);
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KiB`;
  return `${(value / (1024 ** 2)).toFixed(1)} MiB`;
}

interface StyleEditorProps {
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  draftId: string;
  editable: boolean;
  initial: WorkshopAuthoringStyleReadModelV1;
  onClose: () => void;
  onDeleted: () => void;
  textPosition: EditorTextPosition | null;
}

function StyleEditor({ assets, draftId, editable, initial, onClose, onDeleted, textPosition }: StyleEditorProps) {
  const adapter = useMemo(() => ({
    load: async () => {
      const loaded = await getStyle(draftId, initial.path);
      return { revision: loaded.revision, value: loaded.content };
    },
    save: (content: string, expectedRevision: number) => (
      updateStyle({ draftId, expectedRevision, path: initial.path, content })
    ),
  }), [draftId, initial.path]);
  const controller = useDraftSection<string>(`style:${initial.path}`, {
    revision: initial.revision,
    value: initial.content,
  }, adapter);
  useAutosave(controller, 1_100);
  const editorRef = useRef<TextCodeEditorHandle>(null);
  const [selectedAsset, setSelectedAsset] = useState('');
  const [deleting, setDeleting] = useState(false);
  const bytes = new TextEncoder().encode(controller.snapshot.value).byteLength;
  const styleIssues = useAuthoringFieldIssues({
    area: 'styles',
    stylePath: initial.path,
  });

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (textPosition) editorRef.current?.focusAt(textPosition);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [textPosition]);

  function insertAssetUrl() {
    const asset = assets.find(({ assetId }) => assetId === selectedAsset);
    if (!asset) return;
    const relativePath = `./${asset.path.slice('assets/'.length)}`;
    editorRef.current?.replaceSelection(`url("${relativePath}")`);
  }

  async function removeStyle() {
    if (deleting) return;
    if (!window.confirm(`删除 ${initial.path}？`)) return;
    setDeleting(true);
    try {
      await controller.structural(
        (expectedRevision) => deleteStyle({ draftId, expectedRevision, path: initial.path }),
        ['style-list'],
      );
      onDeleted();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="c-style-editor" aria-labelledby="style-editor-title">
      <Button type="button" size="sm" variant="ghost" className="c-style-editor__back" onClick={onClose}>← 返回样式列表</Button>
      <div className="c-style-editor__heading">
        <div>
          <p>纯文本 CSS · 不在编辑器中执行</p>
          <h3 id="style-editor-title">{initial.path}</h3>
        </div>
        <span className={bytes > WORKSHOP_EDITOR_STYLE_MAX_BYTES ? 'is-error' : undefined}>
          {formatBytes(bytes)} / {formatBytes(WORKSHOP_EDITOR_STYLE_MAX_BYTES)}
        </span>
      </div>
      <div className="c-asset-inserter">
        <NativeSelect aria-label="插入 CSS 的图片资源" value={selectedAsset} disabled={!editable || assets.length === 0} onChange={(event) => setSelectedAsset(event.currentTarget.value)}>
          <NativeSelectOption value="">选择资源路径…</NativeSelectOption>
          {assets.map((asset) => <NativeSelectOption key={asset.assetId} value={asset.assetId}>{asset.label} · {asset.path}</NativeSelectOption>)}
        </NativeSelect>
        <Button type="button" size="sm" variant="outline" disabled={!editable || !selectedAsset} onClick={insertAssetUrl}>插入 url()</Button>
      </div>
      <TextCodeEditor
        ref={editorRef}
        id={`style-source-${initial.path.replaceAll('/', '-')}`}
        className="c-long-text-editor__source"
        value={controller.snapshot.value}
        disabled={!editable}
        language="css"
        aria-label={`${initial.path} CSS 源文`}
        aria-describedby={styleIssues.length > 0 ? `style-issues-${initial.path.replaceAll('/', '-')}` : undefined}
        aria-invalid={styleIssues.some((issue) => issue.severity === 'error')}
        onChange={controller.update}
      />
      {styleIssues.length > 0 ? (
        <ul id={`style-issues-${initial.path.replaceAll('/', '-')}`} className="c-editor-field-issues">
          {styleIssues.map((issue) => <li key={issue.id}>{issue.message}</li>)}
        </ul>
      ) : null}
      <div className="c-style-editor__footer">
        <p>发布校验会拒绝 @import、外部 URL、data: 与 javascript:。</p>
        <Button type="button" size="sm" variant="destructive" disabled={!editable || deleting} onClick={() => void removeStyle().catch(() => undefined)}>{deleting ? '正在删除…' : '删除样式'}</Button>
      </div>
    </section>
  );
}

export interface AssetStylesWorkspaceProps {
  assetFocusPointer?: string | null;
  assets: WorkshopAuthoringAssetsReadModelV1;
  editable: boolean;
  selectedAssetId?: string | null;
  selectedStyle: WorkshopAuthoringStyleReadModelV1 | null;
  styleTextPosition?: EditorTextPosition | null;
  styles: WorkshopAuthoringStyleListV1;
}

export function AssetStylesWorkspace({
  assetFocusPointer = null,
  assets,
  editable,
  selectedAssetId = null,
  selectedStyle,
  styleTextPosition = null,
  styles,
}: AssetStylesWorkspaceProps) {
  const coordinator = useDraftCoordinator();
  const assetAdapter = useMemo(() => ({
    load: async () => {
      const loaded = await getAssets(assets.draftId);
      return { revision: loaded.revision, value: loaded.assets };
    },
    save: async (_value: readonly WorkshopAuthoringAssetDescriptorV1[], expectedRevision: number) => ({ revision: expectedRevision, changed: false }),
  }), [assets.draftId]);
  const assetController = useDraftSection<readonly WorkshopAuthoringAssetDescriptorV1[]>('assets', {
    revision: assets.revision,
    value: assets.assets,
  }, assetAdapter);
  const styleListAdapter = useMemo(() => ({
    load: async () => {
      const loaded = await getStyleList(styles.draftId);
      return { revision: loaded.revision, value: loaded.styles };
    },
    save: async (_value: WorkshopAuthoringStyleListV1['styles'], expectedRevision: number) => ({ revision: expectedRevision, changed: false }),
  }), [styles.draftId]);
  const styleListController = useDraftSection<WorkshopAuthoringStyleListV1['styles']>('style-list', {
    revision: styles.revision,
    value: styles.styles,
  }, styleListAdapter);
  const [uploadMode, setUploadMode] = useState<'create' | 'replace'>('create');
  const [replacementAssetId, setReplacementAssetId] = useState('');
  const [label, setLabel] = useState('');
  const [path, setPath] = useState('assets/image.webp');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [newStyleName, setNewStyleName] = useState('theme');
  const [selectedStylePath, setSelectedStylePath] = useState(selectedStyle?.path ?? '');
  const [loadedStyle, setLoadedStyle] = useState(selectedStyle);
  const [loadingStyle, setLoadingStyle] = useState(false);
  const [workspaceMessage, setWorkspaceMessage] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<'upload' | 'asset' | 'style' | null>(null);
  const styleRequestSequence = useRef(0);
  const assetItems = assetController.snapshot.value;
  const styleItems = styleListController.snapshot.value;
  const getStyleSortLabel = useCallback((stylePath: string) => `CSS ${stylePath}`, []);
  const assetIssues = useAuthoringFieldIssues({ area: 'assets' });
  const assetIssuesById = new Map<string, typeof assetIssues>();
  for (const issue of assetIssues) {
    if (issue.locator.target.kind !== 'asset') continue;
    const current = assetIssuesById.get(issue.locator.target.assetId) ?? [];
    assetIssuesById.set(issue.locator.target.assetId, [...current, issue]);
  }

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const targetId = selectedAssetId
        ? assetFocusPointer === '/path'
          ? `authoring-asset-${selectedAssetId}-rename`
          : assetFocusPointer === '/label'
            ? `authoring-asset-${selectedAssetId}-label`
            : `authoring-asset-${selectedAssetId}`
        : assetRegionIdForPointer(assetFocusPointer);
      focusEditorElement(targetId);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [assetFocusPointer, selectedAssetId]);

  async function flushLoadedStyle() {
    if (!loadedStyle) return;
    const sectionId = `style:${loadedStyle.path}`;
    const snapshot = coordinator.getSnapshot().sections[sectionId];
    if (snapshot && snapshot.generation !== snapshot.savedGeneration) {
      await coordinator.flush(sectionId);
    }
  }

  async function attachImage() {
    if (!file || pendingAction) return;
    setPendingAction('upload');
    setUploadMessage(null);
    setProgress(0);
    try {
      await assetController.structural(async (expectedRevision) => {
        const outcome = await uploadAndAttachImage({
          file,
          draftId: assets.draftId,
          expectedRevision,
          operation: uploadMode === 'replace'
            ? { kind: 'replace', assetId: replacementAssetId }
            : { kind: 'create', label, path },
          onProgress: setProgress,
        });
        return { revision: outcome.attached.revision };
      });
      setUploadMessage('图片已规范化为 WebP 并附加到草稿。');
      setFile(null);
      setProgress(null);
    } catch (error) {
      setUploadMessage(error instanceof Error ? error.message : '图片处理失败');
      setProgress(null);
    } finally {
      setPendingAction(null);
    }
  }

  async function rename(asset: WorkshopAuthoringAssetDescriptorV1) {
    if (pendingAction) return;
    const nextPath = window.prompt('新的规范路径', asset.path);
    if (!nextPath || nextPath === asset.path) return;
    setPendingAction('asset');
    setWorkspaceMessage(null);
    try {
      await flushLoadedStyle();
      await assetController.structural(
        (expectedRevision) => renameAsset({
          draftId: assets.draftId,
          assetId: asset.assetId,
          expectedRevision,
          path: nextPath,
        }),
        ['assets', ...(loadedStyle ? [`style:${loadedStyle.path}`] : [])],
      );
    } catch (error) {
      setWorkspaceMessage(error instanceof Error ? error.message : '无法重命名资源');
    } finally {
      setPendingAction(null);
    }
  }

  async function remove(asset: WorkshopAuthoringAssetDescriptorV1) {
    if (pendingAction) return;
    if (!window.confirm(`删除资源“${asset.label}”？现有引用会由服务端 AST 安全清空。`)) return;
    setPendingAction('asset');
    setWorkspaceMessage(null);
    try {
      await flushLoadedStyle();
      await assetController.structural(
        (expectedRevision) => deleteAsset({
          draftId: assets.draftId,
          assetId: asset.assetId,
          expectedRevision,
        }),
        ['assets', ...(loadedStyle ? [`style:${loadedStyle.path}`] : [])],
      );
    } catch (error) {
      setWorkspaceMessage(error instanceof Error ? error.message : '无法删除资源');
    } finally {
      setPendingAction(null);
    }
  }

  async function createNewStyle() {
    if (pendingAction) return;
    setPendingAction('style');
    setWorkspaceMessage(null);
    try {
      await flushLoadedStyle();
      const canonicalPath = `assets/${newStyleName}.css`;
      await styleListController.structural(
        (expectedRevision) => createStyle({ draftId: styles.draftId, expectedRevision, path: canonicalPath, content: '' }),
      );
      await selectStyle(canonicalPath, false);
    } catch (error) {
      setWorkspaceMessage(error instanceof Error ? error.message : '无法创建 CSS');
    } finally {
      setPendingAction(null);
    }
  }

  async function selectStyle(stylePath: string, flushCurrent = true) {
    if (stylePath === selectedStylePath && loadedStyle) return;
    const requestSequence = ++styleRequestSequence.current;
    setWorkspaceMessage(null);
    try {
      if (flushCurrent) await flushLoadedStyle();
      if (!stylePath) {
        setLoadedStyle(null);
        setSelectedStylePath('');
        return;
      }
      setLoadingStyle(true);
      const nextStyle = await getStyle(styles.draftId, stylePath);
      if (requestSequence === styleRequestSequence.current) {
        setLoadedStyle(nextStyle);
        setSelectedStylePath(stylePath);
      }
    } catch (error) {
      setWorkspaceMessage(error instanceof Error ? error.message : '无法载入 CSS');
    } finally {
      if (requestSequence === styleRequestSequence.current) setLoadingStyle(false);
    }
  }

  async function closeStyle() {
    setWorkspaceMessage(null);
    try {
      await flushLoadedStyle();
      styleRequestSequence.current += 1;
      setLoadedStyle(null);
      setSelectedStylePath('');
    } catch (error) {
      setWorkspaceMessage(error instanceof Error ? error.message : '保存完成前无法返回列表');
    }
  }

  async function persistStyleOrder(next: readonly string[]) {
    if (pendingAction) return;
    setWorkspaceMessage(null);
    setPendingAction('style');
    try {
      await styleListController.structural((expectedRevision) => (
        reorderStyles({ draftId: styles.draftId, expectedRevision, styleOrder: next })
      ));
    } catch (error) {
      setWorkspaceMessage(error instanceof Error ? error.message : '无法调整 CSS 顺序');
    } finally {
      setPendingAction(null);
    }
  }

  async function moveStyle(stylePath: string, direction: -1 | 1) {
    const next = moveByOffset(styleItems.map((style) => style.path), stylePath, direction);
    if (!next) return;
    await persistStyleOrder(next);
  }

  async function moveStyleTo(activePath: string, overPath: string) {
    const next = reorderByIdentity(styleItems.map((style) => style.path), activePath, overPath);
    if (!next) return;
    await persistStyleOrder(next);
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    setFile(event.currentTarget.files?.[0] ?? null);
  }

  return (
    <section className="c-editor-panel" aria-labelledby="assets-title">
      <div className="c-editor-panel__heading">
        <div>
          <p>区域 3 / 6</p>
          <h2 id="assets-title">图片与样式</h2>
          <span>图片只显示服务端规范化结果；CSS 只作为源文编辑，不在作者页面执行。</span>
        </div>
      </div>
      {workspaceMessage ? <p className="c-inline-message c-inline-message--error" role="alert">{workspaceMessage}</p> : null}

      <section className="c-asset-upload" aria-labelledby="asset-upload-title">
        <div>
          <h3 id="asset-upload-title">上传图片</h3>
          <p>支持 JPEG、PNG 与静态 WebP；服务端会旋转、缩放、去元数据并输出最终 WebP。</p>
        </div>
        <div className="c-asset-upload__form">
          <NativeSelect aria-label="图片上传方式" value={uploadMode} disabled={!editable || pendingAction !== null} onChange={(event) => setUploadMode(event.currentTarget.value as 'create' | 'replace')}>
            <NativeSelectOption value="create">新建逻辑资源</NativeSelectOption>
            <NativeSelectOption value="replace">替换已有内容</NativeSelectOption>
          </NativeSelect>
          {uploadMode === 'create' ? (
            <>
              <Input aria-label="资源显示名称" value={label} maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH} disabled={!editable} placeholder="资源显示名称" onChange={(event) => setLabel(event.currentTarget.value)} />
              <Input aria-label="资源虚拟路径" value={path} disabled={!editable} placeholder="assets/image.webp" onChange={(event) => setPath(event.currentTarget.value)} />
            </>
          ) : (
            <NativeSelect aria-label="要替换的图片资源" value={replacementAssetId} disabled={!editable || pendingAction !== null} onChange={(event) => setReplacementAssetId(event.currentTarget.value)}>
              <NativeSelectOption value="">选择要替换的资源…</NativeSelectOption>
              {assetItems.map((asset) => <NativeSelectOption key={asset.assetId} value={asset.assetId}>{asset.label} · {asset.path}</NativeSelectOption>)}
            </NativeSelect>
          )}
          <Input aria-label="选择图片文件" type="file" accept="image/jpeg,image/png,image/webp" disabled={!editable || pendingAction !== null} onChange={chooseFile} />
          <Button
            type="button"
            disabled={!editable || pendingAction !== null || !file || (uploadMode === 'create' ? !label || !path : !replacementAssetId)}
            onClick={() => void attachImage()}
          >
            {progress === null ? '上传并规范化' : `上传 ${Math.round(progress)}%`}
          </Button>
        </div>
        {uploadMessage ? <p className="c-inline-message" role="status">{uploadMessage}</p> : null}
      </section>

      <section className="c-asset-library" aria-labelledby="asset-library-title">
        <div className="c-authoring-section-heading">
          <div><h3 id="asset-library-title" tabIndex={-1}>资源库</h3><p>路径可改名，逻辑身份跨版本保持稳定。</p></div>
          <Badge variant="outline">{assetItems.length}</Badge>
        </div>
        {assetItems.length === 0 ? <p className="c-authoring-empty-state">尚未上传图片。</p> : (
          <div className="l-asset-grid">
            {assetItems.map((asset) => (
              <article
                key={asset.assetId}
                id={`authoring-asset-${asset.assetId}`}
                className={`c-asset-card${selectedAssetId === asset.assetId ? ' is-selected' : ''}`}
                tabIndex={-1}
                aria-describedby={assetIssuesById.has(asset.assetId) ? `asset-issues-${asset.assetId}` : undefined}
              >
                <div className="c-asset-card__preview">
                  {/* Authenticated media should bypass Next's server-side image optimizer. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={assetPreviewPath(asset)}
                    alt={asset.label}
                    width={asset.width}
                    height={asset.height}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="c-asset-card__body">
                  <div><strong id={`authoring-asset-${asset.assetId}-label`} tabIndex={-1}>{asset.label}</strong><Badge variant="outline">{asset.source === 'draft_private' ? '私有草稿' : '继承正式版'}</Badge></div>
                  <code>{asset.path}</code>
                  <p>{asset.width} × {asset.height} · {formatBytes(asset.byteLength)} · WebP</p>
                </div>
                <div className="c-asset-card__actions">
                  <Button id={`authoring-asset-${asset.assetId}-rename`} type="button" size="sm" variant="outline" disabled={!editable || pendingAction !== null} onClick={() => void rename(asset)}>改名</Button>
                  <Button type="button" size="sm" variant="destructive" disabled={!editable || pendingAction !== null} onClick={() => void remove(asset)}>删除</Button>
                </div>
                {assetIssuesById.has(asset.assetId) ? (
                  <ul id={`asset-issues-${asset.assetId}`} className="c-editor-field-issues">
                    {(assetIssuesById.get(asset.assetId) ?? []).map((issue) => <li key={issue.id}>{issue.message}</li>)}
                  </ul>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="c-styles-workspace" aria-labelledby="styles-title">
        <div className="c-authoring-section-heading">
          <div><h3 id="styles-title">CSS 样式</h3><p>多个文件按显式顺序发布。</p></div>
          <Badge variant="outline">{styleItems.length}</Badge>
        </div>
        <div className="l-styles-workspace">
          <aside id="style-order-list" className="c-style-list" tabIndex={-1}>
            <div className="c-style-list__create">
              <Field>
                <FieldLabel htmlFor="new-style-name">新样式名称</FieldLabel>
                <Input id="new-style-name" value={newStyleName} disabled={!editable || pendingAction !== null} onChange={(event) => setNewStyleName(event.currentTarget.value.toLowerCase())} />
                <FieldDescription>保存为 assets/{newStyleName || 'theme'}.css</FieldDescription>
              </Field>
              <Button type="button" size="sm" disabled={!editable || pendingAction !== null || !/^[a-z][a-z0-9_-]*$/.test(newStyleName)} onClick={() => void createNewStyle()}>{pendingAction === 'style' ? '正在处理…' : '新建 CSS'}</Button>
            </div>
            <AccessibleSortableList
              contextId="style-order-sortable"
              getItemLabel={getStyleSortLabel}
              items={styleItems.map((style) => style.path)}
              onReorder={moveStyleTo}
            >
              <ol>
                {styleItems.map((style, index) => (
                  <AccessibleSortableItem
                    key={style.path}
                    id={style.path}
                    className={selectedStylePath === style.path ? 'is-selected' : undefined}
                    disabled={!editable || pendingAction !== null}
                  >
                    {({ attributes, listeners, setActivatorNodeRef }) => (
                      <>
                        <button type="button" onClick={() => void selectStyle(style.path)}>
                          <strong>{style.path}</strong><span>{formatBytes(style.byteLength)}</span>
                        </button>
                        <div>
                          <Button
                            ref={setActivatorNodeRef}
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            className="c-sortable-handle"
                            {...attributes}
                            {...listeners}
                            aria-label={`拖动排序 ${style.path}`}
                            disabled={!editable || pendingAction !== null}
                          >↕</Button>
                          <Button type="button" size="icon-xs" variant="ghost" aria-label={`上移 ${style.path}`} disabled={!editable || pendingAction !== null || index === 0} onClick={() => void moveStyle(style.path, -1)}>↑</Button>
                          <Button type="button" size="icon-xs" variant="ghost" aria-label={`下移 ${style.path}`} disabled={!editable || pendingAction !== null || index === styleItems.length - 1} onClick={() => void moveStyle(style.path, 1)}>↓</Button>
                        </div>
                      </>
                    )}
                  </AccessibleSortableItem>
                ))}
              </ol>
            </AccessibleSortableList>
          </aside>
          <div className="c-style-editor-frame">
            {loadingStyle ? <p>正在载入样式…</p> : loadedStyle ? (
              <StyleEditor
                key={loadedStyle.path}
                assets={assetItems}
                draftId={styles.draftId}
                editable={editable}
                initial={loadedStyle}
                textPosition={styleTextPosition}
                onClose={() => {
                  void closeStyle();
                }}
                onDeleted={() => {
                  setLoadedStyle(null);
                  setSelectedStylePath('');
                }}
              />
            ) : <p className="c-authoring-empty-state">选择一个 CSS，或创建新样式。</p>}
          </div>
        </div>
      </section>
    </section>
  );
}
