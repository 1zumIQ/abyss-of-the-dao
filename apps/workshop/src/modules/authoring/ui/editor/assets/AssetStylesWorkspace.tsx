'use client';

import { FeedbackHint } from '@daoyuan/ui/feedback';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';

import {
  WORKSHOP_COVER_ASSET_PATH,
} from '@/modules/assets/domain';
import {
  WORKSHOP_EDITOR_STYLE_MAX_BYTES,
  type EditorTextPosition,
  type WorkshopAuthoringAssetDescriptorV1,
  type WorkshopAuthoringAssetsReadModelV1,
  type WorkshopAuthoringStyleListV1,
  type WorkshopAuthoringStyleReadModelV1,
} from '@/modules/authoring/domain';
import { WORKSHOP_DISPLAY_LABEL_MAX_LENGTH } from '@/modules/content/domain';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import {
  createStyle,
  deleteAsset,
  deleteStyle,
  getStyle,
  getStyleList,
  renameAsset,
  reorderStyles,
  updateStyle,
} from '../../api/assets';
import { draftAssetPreviewPath } from '../../api/asset-preview';
import { uploadAndAttachImage } from '../../api/image-upload';
import { presentWorkshopAuthoringFailure } from '../../api/request';
import { ConfirmDialog, PromptDialog } from '../../components/confirm-dialog';
import {
  CssCodeEditor,
} from '../../components/text-code-editor/CssCodeEditor';
import type {
  TextCodeEditorHandle,
} from '../../components/text-code-editor/TextCodeEditor';
import {
  AccessibleSortableItem,
  AccessibleSortableList,
  moveByOffset,
  reorderByIdentity,
} from '../../components/sortable-list';
import {
  useAutosave,
  useDraftCoordinator,
  useDraftSection,
  WORKSHOP_AUTOSAVE_DEBOUNCE_MS,
} from '../../state';
import {
  useDraftWebMcpSectionPort,
  useDraftWebMcpStructuralAnchor,
} from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { EditorBackButton } from '../EditorBackButton';
import { assetRegionIdForPointer, focusEditorElement } from '../navigation';
import { useDraftAssets } from '../use-draft-assets';
import {
  WORKSHOP_IMAGE_ACCEPT,
  assetPathError,
  formatBytes,
  pickImageFile,
  styleNameError,
  uniqueAssetPath,
} from './asset-files';
import { ASSET_PATH_CONFLICT_MESSAGE } from '../../failures';

type StyleListItem = WorkshopAuthoringStyleListV1['styles'][number];

function assetPreviewPath(asset: WorkshopAuthoringAssetDescriptorV1): string {
  return draftAssetPreviewPath(asset.previewTarget);
}

function assetSourceBadge(source: WorkshopAuthoringAssetDescriptorV1['source']): string {
  return source === 'draft_private' ? '草稿新增' : '继承正式版';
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
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId: `style:${initial.path}`,
    target: { kind: 'style', identity: initial.path, label: initial.path },
    valueSchema: workshopDraftWebMcpValueSchemas.style,
    editable,
    onTargetRemoved: onDeleted,
  });
  const editorRef = useRef<TextCodeEditorHandle>(null);
  const [selectedAsset, setSelectedAsset] = useState('');
  const [lineWrapping, setLineWrapping] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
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
    setDeleting(true);
    try {
      await controller.structural(
        (expectedRevision) => deleteStyle({ draftId, expectedRevision, path: initial.path }),
        ['style-list'],
      );
      setDeleteConfirmOpen(false);
      onDeleted();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="c-assets-style-editor" aria-labelledby="style-editor-title">
      <EditorBackButton
        className="c-assets-style-back"
        onClick={onClose}
      />
      <div className="c-assets-style-editor__head">
        <div className="c-assets-style-editor__heading">
          <h3 className="c-assets-style-editor__path" id="style-editor-title">{initial.path}</h3>
          <WorkshopHelpHint label="CSS 引用规则" size="compact">
            CSS 只能引用本草稿内的图片；不能使用 @import、外部链接和 data: 地址。
          </WorkshopHelpHint>
        </div>
        <span className="c-assets-bytes" data-over={bytes > WORKSHOP_EDITOR_STYLE_MAX_BYTES || undefined}>
          {formatBytes(bytes)} / {formatBytes(WORKSHOP_EDITOR_STYLE_MAX_BYTES)}
        </span>
      </div>
      <div className="c-assets-style-editor__tools">
        <Button
          type="button"
          size="sm"
          variant={lineWrapping ? 'secondary' : 'ghost'}
          aria-pressed={lineWrapping}
          onClick={() => setLineWrapping((current) => !current)}
        >
          自动换行
        </Button>
        <div className="c-assets-style-editor__inserter">
          <NativeSelect aria-label="插入 CSS 的图片资源" value={selectedAsset} disabled={!editable || assets.length === 0} onChange={(event) => setSelectedAsset(event.currentTarget.value)}>
            <NativeSelectOption value="">选择图片资源…</NativeSelectOption>
            {assets.map((asset) => <NativeSelectOption key={asset.assetId} value={asset.assetId}>{asset.label} · {asset.path}</NativeSelectOption>)}
          </NativeSelect>
          <Button type="button" size="sm" variant="outline" disabled={!editable || !selectedAsset} onClick={insertAssetUrl}>插入 url()</Button>
        </div>
      </div>
      <CssCodeEditor
        ref={editorRef}
        id={`style-source-${initial.path.replaceAll('/', '-')}`}
        className="c-assets-style-editor__source"
        value={controller.snapshot.value}
        disabled={!editable}
        lineWrapping={lineWrapping}
        aria-label={`${initial.path} CSS 源文`}
        aria-describedby={styleIssues.length > 0 ? `style-issues-${initial.path.replaceAll('/', '-')}` : undefined}
        aria-invalid={styleIssues.some((issue) => issue.severity === 'error')}
        onChange={controller.update}
      />
      {styleIssues.length > 0 ? (
        <ul id={`style-issues-${initial.path.replaceAll('/', '-')}`} className="c-assets-issues">
          {styleIssues.map((issue) => <li key={issue.id}>{issue.message}</li>)}
        </ul>
      ) : null}
      <div className="c-assets-style-editor__footer">
        <Button type="button" size="sm" variant="destructive" disabled={!editable || deleting} onClick={() => setDeleteConfirmOpen(true)}>{deleting ? '正在删除…' : '删除样式'}</Button>
      </div>
      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteConfirmOpen(open);
        }}
        title={`删除 ${initial.path}?`}
        description="删除后发布包不再包含这个 CSS 文件；已经发布的历史版本不受影响。"
        confirmLabel="删除"
        destructive
        busy={deleting}
        onConfirm={() => void removeStyle().catch(() => undefined)}
      />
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
  const assetController = useDraftAssets(assets);
  const styleListAdapter = useMemo(() => ({
    load: async () => {
      const loaded = await getStyleList(styles.draftId);
      return { revision: loaded.revision, value: loaded.styles };
    },
    // 排序通过常规 save 通道持久化：本地即时更新，防抖后合并为一次 PUT。
    save: (value: WorkshopAuthoringStyleListV1['styles'], expectedRevision: number) => (
      reorderStyles({
        draftId: styles.draftId,
        expectedRevision,
        styleOrder: value.map((style) => style.path),
      })
    ),
  }), [styles.draftId]);
  const styleListController = useDraftSection<WorkshopAuthoringStyleListV1['styles']>('style-list', {
    revision: styles.revision,
    value: styles.styles,
  }, styleListAdapter);
  useDraftWebMcpStructuralAnchor('style-list');
  const [uploadMode, setUploadMode] = useState<'create' | 'replace'>('create');
  const [replacementAssetId, setReplacementAssetId] = useState('');
  const [label, setLabel] = useState('');
  const [path, setPath] = useState(() => uniqueAssetPath(
    assets.assets.map((asset) => asset.path),
  ));
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadOutcome, setUploadOutcome] = useState<Readonly<{ kind: 'ok' | 'error'; text: string }> | null>(null);
  const [newStyleName, setNewStyleName] = useState('theme');
  const [selectedStylePath, setSelectedStylePath] = useState(selectedStyle?.path ?? '');
  const [loadedStyle, setLoadedStyle] = useState(selectedStyle);
  const [loadingStyle, setLoadingStyle] = useState(false);
  const [workspaceMessage, setWorkspaceMessage] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<'upload' | 'asset' | 'style' | null>(null);
  const [renameTarget, setRenameTarget] = useState<WorkshopAuthoringAssetDescriptorV1 | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WorkshopAuthoringAssetDescriptorV1 | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const styleRequestSequence = useRef(0);
  const savedStyleOrderRef = useRef<readonly string[]>(styles.styles.map((style) => style.path));
  const assetItems = assetController.snapshot.value;
  const styleItems = styleListController.snapshot.value;
  const getStyleSortLabel = useCallback((stylePath: string) => `CSS ${stylePath}`, []);
  const assetIssues = useAuthoringFieldIssues({ area: 'assets' });
  const assetIssuesById = useMemo(() => {
    const grouped = new Map<string, typeof assetIssues>();
    for (const issue of assetIssues) {
      if (issue.locator.target.kind !== 'asset') continue;
      const current = grouped.get(issue.locator.target.assetId) ?? [];
      grouped.set(issue.locator.target.assetId, [...current, issue]);
    }
    return grouped;
  }, [assetIssues]);
  const pathError = useMemo(() => {
    if (uploadMode !== 'create') return null;
    return assetPathError(path) ?? (
      assetItems.some((asset) => asset.path === path) ? ASSET_PATH_CONFLICT_MESSAGE : null
    );
  }, [uploadMode, path, assetItems]);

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

  // 干净的快照即服务端已持久化的顺序，作为排序失败时的回滚基线。
  useEffect(() => {
    if (styleListController.snapshot.state === 'clean') {
      savedStyleOrderRef.current = styleItems.map((style) => style.path);
    }
  }, [styleListController.snapshot.state, styleItems]);

  // 排序本地即时生效，统一自动保存防抖后合并为一次 PUT；失败回滚到上次保存的顺序。
  useEffect(() => {
    if (styleListController.snapshot.state !== 'dirty') return undefined;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          await styleListController.flush();
        } catch {
          const byPath = new Map(styleItems.map((style) => [style.path, style]));
          const savedOrder = savedStyleOrderRef.current;
          const currentPaths = styleItems.map((style) => style.path);
          const differs = currentPaths.length !== savedOrder.length
            || currentPaths.some((stylePath, index) => stylePath !== savedOrder[index]);
          const restored = savedOrder
            .map((stylePath) => byPath.get(stylePath))
            .filter((style): style is StyleListItem => Boolean(style));
          if (differs && restored.length === byPath.size) {
            styleListController.update(restored);
          }
          setWorkspaceMessage('无法保存 CSS 顺序，已还原为上次保存的顺序。');
        }
      })();
    }, WORKSHOP_AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [styleListController, styleListController.snapshot.state, styleListController.snapshot.generation, styleItems]);

  async function flushLoadedStyle() {
    if (!loadedStyle) return;
    const sectionId = `style:${loadedStyle.path}`;
    const snapshot = coordinator.getSnapshot().sections[sectionId];
    if (snapshot && snapshot.generation !== snapshot.savedGeneration) {
      await coordinator.flush(sectionId);
    }
  }

  async function attachImage() {
    if (!file || pendingAction || pathError) return;
    setPendingAction('upload');
    setUploadOutcome(null);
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
      }, undefined, 'attach_image');
      setUploadOutcome({ kind: 'ok', text: '图片已上传。' });
      setFile(null);
      // 重置 DOM 中的 file input，否则再次选择同一文件不会触发 change。
      if (fileInputRef.current) fileInputRef.current.value = '';
      setProgress(null);
      if (uploadMode === 'create') {
        // 连续添加图片时给出下一个空闲路径，避免沿用刚被占用的路径。
        setPath(uniqueAssetPath(
          assetController.snapshot.value.map((asset) => asset.path),
        ));
      }
    } catch (error) {
      setUploadOutcome({
        kind: 'error',
        text: presentWorkshopAuthoringFailure(error, '图片处理失败'),
      });
      setProgress(null);
    } finally {
      setPendingAction(null);
    }
  }

  async function confirmRename(nextPath: string) {
    const target = renameTarget;
    if (!target || pendingAction) return;
    setPendingAction('asset');
    setWorkspaceMessage(null);
    try {
      await flushLoadedStyle();
      await assetController.structural(
        (expectedRevision) => renameAsset({
          draftId: assets.draftId,
          assetId: target.assetId,
          expectedRevision,
          path: nextPath,
        }),
        ['assets', ...(loadedStyle ? [`style:${loadedStyle.path}`] : [])],
        'rename_draft_asset',
      );
      setRenameTarget(null);
    } catch (error) {
      setWorkspaceMessage(presentWorkshopAuthoringFailure(error, '无法重命名图片'));
    } finally {
      setPendingAction(null);
    }
  }

  async function confirmDelete() {
    const target = deleteTarget;
    if (!target || pendingAction) return;
    setPendingAction('asset');
    setWorkspaceMessage(null);
    try {
      await flushLoadedStyle();
      await assetController.structural(
        (expectedRevision) => deleteAsset({
          draftId: assets.draftId,
          assetId: target.assetId,
          expectedRevision,
        }),
        ['assets', ...(loadedStyle ? [`style:${loadedStyle.path}`] : [])],
        'delete_draft_asset',
      );
      setDeleteTarget(null);
    } catch (error) {
      setWorkspaceMessage(presentWorkshopAuthoringFailure(error, '无法删除图片'));
    } finally {
      setPendingAction(null);
    }
  }

  async function createNewStyle() {
    if (pendingAction || styleNameError(newStyleName)) return;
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
      setWorkspaceMessage(presentWorkshopAuthoringFailure(error, '无法创建 CSS'));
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
      setWorkspaceMessage(presentWorkshopAuthoringFailure(error, '无法载入 CSS'));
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
      setWorkspaceMessage(presentWorkshopAuthoringFailure(
        error,
        '保存完成前无法返回列表',
      ));
    }
  }

  function applyStyleOrder(nextPaths: readonly string[]) {
    const byPath = new Map(styleItems.map((style) => [style.path, style]));
    const next = nextPaths
      .map((stylePath) => byPath.get(stylePath))
      .filter((style): style is StyleListItem => Boolean(style));
    if (next.length !== styleItems.length) return;
    styleListController.update(next);
  }

  function moveStyle(stylePath: string, direction: -1 | 1) {
    const next = moveByOffset(styleItems.map((style) => style.path), stylePath, direction);
    if (next) applyStyleOrder(next);
  }

  function moveStyleTo(activePath: string, overPath: string) {
    const next = reorderByIdentity(styleItems.map((style) => style.path), activePath, overPath);
    if (next) applyStyleOrder(next);
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const picked = pickImageFile(event.currentTarget.files);
    if (picked) {
      setFile(picked);
      setUploadOutcome(null);
    }
  }

  function openFilePicker() {
    if (!editable || pendingAction !== null) return;
    fileInputRef.current?.click();
  }

  function handleDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openFilePicker();
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current += 1;
    if (editable && pendingAction === null) setDragActive(true);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
  }

  function handleDragLeave() {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    if (!editable || pendingAction !== null) return;
    const picked = pickImageFile(event.dataTransfer.files);
    if (picked) {
      setFile(picked);
      setUploadOutcome(null);
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLDivElement>) {
    if (!editable || pendingAction !== null) return;
    const picked = pickImageFile(event.clipboardData.files);
    if (!picked) return;
    event.preventDefault();
    setFile(picked);
    setUploadOutcome(null);
  }

  const uploadReady = Boolean(
    file && (uploadMode === 'create' ? label && path && !pathError : replacementAssetId),
  );

  return (
    <section className="c-assets" aria-labelledby="assets-title">
      <header className="c-assets__head">
        <div className="c-assets__title-row">
          <h2 className="c-assets__title" id="assets-title">图片与样式</h2>
          <WorkshopHelpHint label="图片与样式">
            上传图片供条目与 README 引用；CSS 控制最终展示样式。
          </WorkshopHelpHint>
        </div>
        <FeedbackHint label="图片与样式" message={workspaceMessage} />
      </header>

      <section className="c-panel" aria-labelledby="asset-upload-title">
        <div className="c-panel__head">
          <div className="c-assets__title-row">
            <h3 className="c-panel__title" id="asset-upload-title">上传图片</h3>
            <WorkshopHelpHint label="上传图片" size="compact">
              支持 JPEG、PNG 和静态 WebP，一次上传一张。上传后会自动调整尺寸并移除图片中的隐私信息。
            </WorkshopHelpHint>
          </div>
        </div>
        <div className="c-panel__body c-assets-upload" onPaste={handlePaste}>
          <div className="c-assets-upload__row">
            <div className="c-assets-upload__field c-assets-upload__field--narrow">
              <span className="c-assets-upload__label" id="asset-upload-mode-label">上传方式</span>
              <NativeSelect aria-labelledby="asset-upload-mode-label" value={uploadMode} disabled={!editable || pendingAction !== null} onChange={(event) => setUploadMode(event.currentTarget.value as 'create' | 'replace')}>
                <NativeSelectOption value="create">添加新图片</NativeSelectOption>
                <NativeSelectOption value="replace">替换已有图片</NativeSelectOption>
              </NativeSelect>
            </div>
            {uploadMode === 'create' ? (
              <>
                <div className="c-assets-upload__field">
                  <span className="c-assets-upload__label" id="asset-upload-label-label">图片名称</span>
                  <Input aria-labelledby="asset-upload-label-label" value={label} maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH} disabled={!editable} placeholder="例如：角色主肖像" onChange={(event) => setLabel(event.currentTarget.value)} />
                </div>
                <div className="c-assets-upload__field">
                  <span className="c-assets-upload__label" id="asset-upload-path-label">文件路径</span>
                  <Input
                    aria-labelledby="asset-upload-path-label"
                    value={path}
                    disabled={!editable}
                    placeholder="assets/image.webp"
                    aria-invalid={pathError ? true : undefined}
                    aria-describedby={pathError ? 'asset-upload-path-error' : undefined}
                    onChange={(event) => setPath(event.currentTarget.value)}
                  />
                  {pathError ? (
                    <p className="c-assets-upload__field-error" id="asset-upload-path-error" role="alert">
                      {pathError}
                    </p>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="c-assets-upload__field">
                <span className="c-assets-upload__label" id="asset-upload-replace-label">要替换的图片</span>
                <NativeSelect aria-labelledby="asset-upload-replace-label" value={replacementAssetId} disabled={!editable || pendingAction !== null} onChange={(event) => setReplacementAssetId(event.currentTarget.value)}>
                  <NativeSelectOption value="">选择要替换的图片…</NativeSelectOption>
                  {assetItems
                    .filter((asset) => asset.path !== WORKSHOP_COVER_ASSET_PATH)
                    .map((asset) => (
                      <NativeSelectOption key={asset.assetId} value={asset.assetId}>
                        {asset.label} · {asset.path}
                      </NativeSelectOption>
                    ))}
                </NativeSelect>
              </div>
            )}
          </div>
          <div
            className={`c-assets-drop${dragActive ? ' is-active' : ''}`}
            role="button"
            tabIndex={editable ? 0 : -1}
            aria-disabled={!editable}
            aria-label="选择、拖拽或粘贴图片"
            onClick={openFilePicker}
            onKeyDown={handleDropzoneKeyDown}
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <input
              ref={fileInputRef}
              className="c-assets-drop__input"
              type="file"
              accept={WORKSHOP_IMAGE_ACCEPT}
              disabled={!editable || pendingAction !== null}
              tabIndex={-1}
              aria-hidden="true"
              onChange={chooseFile}
            />
            {file ? (
              <p className="c-assets-drop__file">{file.name} · {formatBytes(file.size)}</p>
            ) : (
              <p className="c-assets-drop__hint">拖拽图片到这里，点击选择，或直接粘贴。</p>
            )}
          </div>
          <Button
            type="button"
            className="c-assets-upload__submit c-action-button"
            aria-busy={pendingAction === 'upload'}
            aria-label="上传图片"
            title={pendingAction === 'upload'
              ? progress !== null && progress < 100
                ? `正在上传 ${Math.round(progress)}%`
                : '正在处理图片…'
              : undefined}
            disabled={!editable || pendingAction !== null || !uploadReady}
            onClick={() => void attachImage()}
          >
            <span>上传图片</span>
            {pendingAction === 'upload' ? (
              <span className="c-action-button__pending" role="status">
                <LoadingIcon />
                {progress !== null && progress < 100 ? (
                  <span aria-label={`上传进度 ${Math.round(progress)}%`}>
                    {Math.round(progress)}%
                  </span>
                ) : <span className="sr-only">正在处理图片…</span>}
              </span>
            ) : null}
          </Button>
          {uploadOutcome ? (
            <p
              className={`c-assets-message${uploadOutcome.kind === 'error' ? ' c-assets-message--error' : ' c-assets-message--ok'}`}
              role={uploadOutcome.kind === 'error' ? 'alert' : 'status'}
            >
              {uploadOutcome.text}
            </p>
          ) : null}
        </div>
      </section>

      <section className="c-panel" aria-labelledby="asset-library-title">
        <div className="c-panel__head">
          <h3 className="c-panel__title" id="asset-library-title" tabIndex={-1}>图片库</h3>
          <span className="c-panel__meta">{assetItems.length} 张图片</span>
        </div>
        <div className="c-panel__body">
          {assetItems.length === 0 ? (
            <div className="c-empty">
              <p className="c-empty__description">尚未上传图片。</p>
            </div>
          ) : (
            <div className="c-assets-grid">
              {assetItems.map((asset) => (
                <article
                  key={asset.assetId}
                  id={`authoring-asset-${asset.assetId}`}
                  className={`c-assets-card${selectedAssetId === asset.assetId ? ' is-selected' : ''}`}
                  tabIndex={-1}
                  aria-describedby={assetIssuesById.has(asset.assetId) ? `asset-issues-${asset.assetId}` : undefined}
                >
                  <div className="c-assets-card__preview">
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
                  <div className="c-assets-card__body">
                    <div className="c-assets-card__label-row">
                      <strong className="c-assets-card__label" id={`authoring-asset-${asset.assetId}-label`} tabIndex={-1}>{asset.label}</strong>
                      <Badge variant="outline">{assetSourceBadge(asset.source)}</Badge>
                    </div>
                    <code className="c-assets-card__path">{asset.path}</code>
                    <p className="c-assets-card__meta">{asset.width} × {asset.height} · {formatBytes(asset.byteLength)} · WebP</p>
                  </div>
                  <div className="c-assets-card__actions">
                    {asset.path === WORKSHOP_COVER_ASSET_PATH ? (
                      <span className="c-assets-hint c-assets-card__hint">在“基本信息”中管理封面</span>
                    ) : (
                      <>
                        <Button id={`authoring-asset-${asset.assetId}-rename`} type="button" size="xs" variant="ghost" disabled={!editable || pendingAction !== null} onClick={() => setRenameTarget(asset)}>更改路径</Button>
                        <Button type="button" size="xs" variant="ghost" className="c-assets-card__action--destructive" disabled={!editable || pendingAction !== null} onClick={() => setDeleteTarget(asset)}>删除</Button>
                      </>
                    )}
                  </div>
                  {assetIssuesById.has(asset.assetId) ? (
                    <ul id={`asset-issues-${asset.assetId}`} className="c-assets-issues">
                      {(assetIssuesById.get(asset.assetId) ?? []).map((issue) => <li key={issue.id}>{issue.message}</li>)}
                    </ul>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="c-panel" aria-labelledby="styles-title">
        <div className="c-panel__head">
          <h3 className="c-panel__title" id="styles-title">CSS 样式</h3>
          <span className="c-panel__meta">{styleItems.length} 个文件 · 按顺序发布</span>
        </div>
        <div className="c-panel__body">
          <div className="c-assets-styles" data-mobile-view={loadedStyle ? 'editor' : 'list'}>
            <aside id="style-order-list" className="c-assets-style-list" tabIndex={-1}>
              <div className="c-assets-style-create">
                <div className="c-assets-style-create__field">
                  <label className="c-assets-style-create__label" htmlFor="new-style-name">新样式名称</label>
                  <Input id="new-style-name" value={newStyleName} disabled={!editable || pendingAction !== null} onChange={(event) => setNewStyleName(event.currentTarget.value.toLowerCase())} />
                  <p className="c-assets-style-create__preview">保存为 assets/{newStyleName || 'theme'}.css</p>
                </div>
                <Button type="button" size="sm" disabled={!editable || pendingAction !== null || styleNameError(newStyleName) !== null} onClick={() => void createNewStyle()}>{pendingAction === 'style' ? '正在处理…' : '新建 CSS'}</Button>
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
                          <button type="button" className="c-assets-style-item" onClick={() => void selectStyle(style.path)}>
                            <span className="c-assets-style-item__name">{style.path}</span>
                            <span className="c-assets-style-item__size">{formatBytes(style.byteLength)}</span>
                          </button>
                          <div className="c-assets-style-item__controls">
                            <Button
                              ref={setActivatorNodeRef}
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              className="c-assets-drag"
                              {...attributes}
                              {...listeners}
                              aria-label={`拖动排序 ${style.path}`}
                              disabled={!editable || pendingAction !== null}
                            >↕</Button>
                            <Button type="button" size="icon-xs" variant="ghost" aria-label={`上移 ${style.path}`} disabled={!editable || pendingAction !== null || index === 0} onClick={() => moveStyle(style.path, -1)}>↑</Button>
                            <Button type="button" size="icon-xs" variant="ghost" aria-label={`下移 ${style.path}`} disabled={!editable || pendingAction !== null || index === styleItems.length - 1} onClick={() => moveStyle(style.path, 1)}>↓</Button>
                          </div>
                        </>
                      )}
                    </AccessibleSortableItem>
                  ))}
                </ol>
              </AccessibleSortableList>
            </aside>
            <div className="c-assets-style-frame">
              {loadingStyle ? <p className="c-assets-hint">正在载入样式…</p> : loadedStyle ? (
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
              ) : (
                <div className="c-empty">
                  <p className="c-empty__description">选择一个 CSS，或创建新样式。</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <PromptDialog
        open={renameTarget !== null}
        onOpenChange={(open) => {
          if (!open && pendingAction !== 'asset') setRenameTarget(null);
        }}
        title={renameTarget ? `更改“${renameTarget.label}”的文件路径` : '更改图片文件路径'}
        description="输入新的文件路径：以 assets/ 开头、以 .webp 结尾。README 与 CSS 中的引用会同步更新。"
        label="新文件路径"
        placeholder="assets/image.webp"
        initialValue={renameTarget?.path ?? ''}
        confirmLabel="更改路径"
        busy={pendingAction === 'asset'}
        validate={(value) => {
          const trimmed = value.trim();
          if (trimmed === renameTarget?.path) return '路径没有变化。';
          return assetPathError(trimmed);
        }}
        onConfirm={(value) => void confirmRename(value.trim())}
      />
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && pendingAction !== 'asset') setDeleteTarget(null);
        }}
        title={deleteTarget ? `删除资源“${deleteTarget.label}”?` : '删除资源?'}
        description="README 与 CSS 中引用这张图片的位置会由服务端安全清理；已经发布的历史版本不受影响。"
        confirmLabel="删除"
        destructive
        busy={pendingAction === 'asset'}
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
}
