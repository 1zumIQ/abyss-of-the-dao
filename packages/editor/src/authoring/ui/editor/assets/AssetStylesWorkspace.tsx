'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { FeedbackHint } from '@daoyuan/ui/feedback';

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
import * as Effect from 'effect/Effect';

import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import {
  WORKSHOP_EDITOR_STYLE_MAX_BYTES,
  type EditorTextPosition,
  type WorkshopAuthoringAssetDescriptorV1,
  type WorkshopAuthoringAssetsReadModelV1,
  type WorkshopAuthoringStyleListV1,
  type WorkshopAuthoringStyleReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import { WORKSHOP_ASSET_LABEL_MAX_LENGTH } from '@daoyuan/domain/mod-content/primitives';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { SectionHead } from '@daoyuan/ui/section-head';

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
import { uploadAndAttachImage } from '../../api/image-upload';
import { imageUploadFailureStep } from '../../api/image-upload-step';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import { PromptDialog } from '../../components/PromptDialog';
import {
  CssCodeEditor,
} from '@daoyuan/ui/text-code-editor/css';
import type {
  TextCodeEditorHandle,
} from '@daoyuan/ui/text-code-editor';
import {
  AccessibleSortableItem,
  AccessibleSortableList,
  moveByOffset,
  reorderByIdentity,
} from '@daoyuan/editor/ui/components/sortable-list';
import {
  settleBackgroundSave,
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
import { useAuthoringFieldIssues, type AuthoringIssue } from '../AuthoringIssues';
import { EditorBackButton } from '../EditorBackButton';
import { FieldIssueList } from '../FieldIssueList';
import { assetRegionIdForPointer, focusEditorElement } from '../navigation';
import { useDraftAssets } from '../use-draft-assets';
import { AssetCard } from './AssetCard';
import { AssetGallery } from './AssetGallery';
import {
  WORKSHOP_IMAGE_ACCEPT,
  assetPathError,
  formatBytes,
  pickImageFile,
  styleNameError,
  uniqueAssetPath,
} from './asset-files';
import { assetPathConflictMessage, presentAuthoringFailureNotice, workshopAuthoringFailureDetails, type AuthoringFailureNotice } from '../../failures';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;

type StyleListItem = WorkshopAuthoringStyleListV1['styles'][number];

const NO_ASSET_ISSUES: readonly AuthoringIssue[] = [];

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
  const translateCopy = useTranslations(messages);
  const coordinator = useDraftCoordinator();
  const runner = useEffectRunner();
  const adapter = useMemo(() => ({
    load: () => runPromise(Effect.gen(function* () {
      const loaded = yield* awaitPort(getStyle(draftId, initial.path));
      return { revision: loaded.revision, value: loaded.content };
    })),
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
  const styleContent = controller.snapshot.value;
  const bytes = useMemo(() => new TextEncoder().encode(styleContent).byteLength, [styleContent]);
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

  function removeStyle() {
    return runPromise(Effect.gen(function* () {
      if (deleting) return;
      setDeleting(true);
      yield* Effect.gen(function* () {
        yield* awaitPort(coordinator.flush('style-list'));
        yield* awaitPort(controller.structural(
          'delete_draft_style',
          (expectedRevision) => deleteStyle({ draftId, expectedRevision, path: initial.path }),
          ['style-list'],
        ));
        setDeleteConfirmOpen(false);
        onDeleted();
      }).pipe(
        Effect.ensuring(Effect.sync(() => {
          setDeleting(false);
        })),
      );
    }));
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
          <HelpHint label={translateCopy("styleeditor.cssReferenceRules")} size="compact">
            {translateCopy("styleeditor.cssCanOnlyReferenceImagesInThisDraftImport")}</HelpHint>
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
          {translateCopy("styleeditor.wordWrap")}</Button>
        <div className="c-assets-style-editor__inserter">
          <NativeSelect aria-label={translateCopy("styleeditor.imageAssetToInsertIntoCss")} value={selectedAsset} disabled={!editable || assets.length === 0} onChange={(event) => setSelectedAsset(event.currentTarget.value)}>
            <NativeSelectOption value="">{translateCopy("styleeditor.selectAnImageAsset")}</NativeSelectOption>
            {assets.map((asset) => <NativeSelectOption key={asset.assetId} value={asset.assetId}>{asset.label} · {asset.path}</NativeSelectOption>)}
          </NativeSelect>
          <Button type="button" size="sm" variant="outline" disabled={!editable || !selectedAsset} onClick={insertAssetUrl}>{translateCopy("styleeditor.insertUrl")}</Button>
        </div>
      </div>
      <CssCodeEditor
        ref={editorRef}
        id={`style-source-${initial.path.replaceAll('/', '-')}`}
        className="c-assets-style-editor__source"
        value={controller.snapshot.value}
        disabled={!editable}
        lineWrapping={lineWrapping}
        aria-label={translateCopy("styleeditor.cssSource", { value1: String(initial.path) })}
        aria-describedby={styleIssues.length > 0 ? `style-issues-${initial.path.replaceAll('/', '-')}` : undefined}
        aria-invalid={styleIssues.some((issue) => issue.severity === 'error')}
        onChange={controller.update}
      />
      {styleIssues.length > 0 ? (
        <FieldIssueList id={`style-issues-${initial.path.replaceAll('/', '-')}`} issues={styleIssues} />
      ) : null}
      <div className="c-assets-style-editor__footer">
        <Button type="button" size="sm" variant="destructive" disabled={!editable || deleting} onClick={() => setDeleteConfirmOpen(true)}>{deleting ? translateCopy("styleeditor.deleting") : translateCopy("styleeditor.deleteStyle")}</Button>
      </div>
      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteConfirmOpen(open);
        }}
        title={translateCopy("styleeditor.delete", { value1: String(initial.path) })}
        description={translateCopy("styleeditor.thisCssFileWillBeDeletedFromTheDraft")}
        confirmLabel={translateCopy("assetcardcontent.delete")}
        destructive
        busy={deleting}
        // A failed deletion stays in the open dialog and the save status shows it with its recovery.
        onConfirm={() => settleBackgroundSave(removeStyle(), runner)}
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
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const coordinator = useDraftCoordinator();
  const runner = useEffectRunner();
  const assetController = useDraftAssets(assets);
  const styleListAdapter = useMemo(() => ({
    load: () => runPromise(Effect.gen(function* () {
      const loaded = yield* awaitPort(getStyleList(styles.draftId));
      return { revision: loaded.revision, value: loaded.styles };
    })),
    // Persist order through ordinary saving: update locally, then debounce into one PUT.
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
  const [uploadOutcome, setUploadOutcome] = useState<Readonly<{ kind: 'ok' | 'error'; text: FailureMessage }> | null>(null);
  const uploadMessage = presentAuthoringFailureNotice(uploadOutcome?.text ?? null, messages, locale);
  const uploadFailureDetails = uploadOutcome?.kind === 'error' && 'error' in uploadOutcome.text
    ? workshopAuthoringFailureDetails(
      uploadOutcome.text.error,
      imageUploadFailureStep(uploadOutcome.text.error) ?? 'attach_image',
    )
    : null;
  const [newStyleName, setNewStyleName] = useState('theme');
  const [selectedStylePath, setSelectedStylePath] = useState(selectedStyle?.path ?? '');
  const [loadedStyle, setLoadedStyle] = useState(selectedStyle);
  const [loadingStyle, setLoadingStyle] = useState(false);
  const [workspaceMessage, setWorkspaceMessage] = useState<FailureMessage | null>(null);
  // Rename/delete failures stay inside the still-open dialog; they move to the workspace status once it closes.
  const [assetDialogError, setAssetDialogError] = useState<FailureMessage | null>(null);
  const presentMessage = (failure: FailureMessage | null) => presentAuthoringFailureNotice(failure, messages, locale);
  const renderedWorkspaceMessage = presentMessage(workspaceMessage);
  const renderedAssetDialogError = presentMessage(assetDialogError);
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
    return assetPathError(path, locale) ?? (
      assetItems.some((asset) => asset.path === path) ? assetPathConflictMessage(locale) : null
    );
  }, [uploadMode, path, assetItems, locale]);
  const requestAssetRename = useCallback(
    (asset: WorkshopAuthoringAssetDescriptorV1) => setRenameTarget(asset),
    [],
  );
  const requestAssetDelete = useCallback(
    (asset: WorkshopAuthoringAssetDescriptorV1) => setDeleteTarget(asset),
    [],
  );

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

  // A clean snapshot is the persisted server order and the rollback baseline for failed sorting.
  useEffect(() => {
    if (styleListController.snapshot.state === 'clean') {
      savedStyleOrderRef.current = styleItems.map((style) => style.path);
    }
  }, [styleListController.snapshot.state, styleItems]);

  // Apply order locally, debounce autosave into one PUT, and restore the last saved order on failure.
  // Each move restarts the wait.
  const styleOrderPending = styleListController.snapshot.state === 'dirty';
  useScopedEffect(() => {
    if (!styleOrderPending) return Effect.void;
    return Effect.sleep(WORKSHOP_AUTOSAVE_DEBOUNCE_MS).pipe(Effect.andThen(Effect.sync(() => {
      // The save outlives this wait: the saving state it publishes must not cancel it.
      fork(portStep(() => styleListController.flush()).pipe(Effect.catch(() => Effect.sync(() => {
        // The failure is handled here: the list returns to the order the server
        // keeps and the workspace says so. The coordinator has already shown the
        // failed save in the save status.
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
        setWorkspaceMessage({ messageKey: "assetstylesworkspace.cssOrderCouldNotBeSavedTheLastSaved" });
      }))), { runner });
    })));
  }, [runner, styleListController, styleListController.snapshot.generation, styleOrderPending, styleItems]);

  function flushLoadedStyle() {
    return runPromise(Effect.gen(function* () {
      if (!loadedStyle) return;
      const sectionId = `style:${loadedStyle.path}`;
      const snapshot = coordinator.getSnapshot().sections[sectionId];
      if (snapshot && snapshot.generation !== snapshot.savedGeneration) {
        yield* awaitPort(coordinator.flush(sectionId));
      }
    }));
  }

  function attachImage() {
    return runPromise(Effect.gen(function* () {
      if (!file || pendingAction || pathError) return;
      setPendingAction('upload');
      setUploadOutcome(null);
      setProgress(0);
      yield* Effect.gen(function* () {
        yield* awaitPort(assetController.structural('attach_image', (expectedRevision) => runPromise(Effect.gen(function* () {
          const outcome = yield* awaitPort(uploadAndAttachImage({
            file,
            draftId: assets.draftId,
            expectedRevision,
            operation: uploadMode === 'replace'
              ? { kind: 'replace', assetId: replacementAssetId }
              : { kind: 'create', label, path },
            onProgress: setProgress,
          }));
          return { revision: outcome.attached.revision };
        }))));
        setUploadOutcome({ kind: 'ok', text: { messageKey: "assetstylesworkspace.imageUploaded" } });
        setFile(null);
        // Reset the file input so selecting the same file again emits change.
        if (fileInputRef.current) fileInputRef.current.value = '';
        setProgress(null);
        if (uploadMode === 'create') {
          // Suggest the next available path when adding consecutive images.
          setPath(uniqueAssetPath(
            assetController.readSnapshot().value.map((asset) => asset.path),
          ));
        }
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setUploadOutcome({
            kind: 'error',
            text: { error, fallbackKey: "assetstylesworkspace.imageProcessingFailed" },
          });
          setProgress(null);
        })),
        Effect.ensuring(Effect.sync(() => {
          setPendingAction(null);
        })),
      );
    }));
  }

  function closeAssetDialog() {
    if (assetDialogError) setWorkspaceMessage(assetDialogError);
    setAssetDialogError(null);
    setRenameTarget(null);
    setDeleteTarget(null);
  }

  function confirmRename(nextPath: string) {
    return runPromise(Effect.gen(function* () {
      const target = renameTarget;
      if (!target || pendingAction) return;
      setPendingAction('asset');
      setWorkspaceMessage(null);
      setAssetDialogError(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(flushLoadedStyle());
        yield* awaitPort(assetController.structural(
          'rename_draft_asset',
          (expectedRevision) => renameAsset({
            draftId: assets.draftId,
            assetId: target.assetId,
            expectedRevision,
            path: nextPath,
          }),
          ['assets', ...(loadedStyle ? [`style:${loadedStyle.path}`] : [])],
        ));
        setRenameTarget(null);
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setAssetDialogError({ error, fallbackKey: "assetstylesworkspace.theImageCouldNotBeRenamed" });
        })),
        Effect.ensuring(Effect.sync(() => {
          setPendingAction(null);
        })),
      );
    }));
  }

  function confirmDelete() {
    return runPromise(Effect.gen(function* () {
      const target = deleteTarget;
      if (!target || pendingAction) return;
      setPendingAction('asset');
      setWorkspaceMessage(null);
      setAssetDialogError(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(flushLoadedStyle());
        yield* awaitPort(assetController.structural(
          'delete_draft_asset',
          (expectedRevision) => deleteAsset({
            draftId: assets.draftId,
            assetId: target.assetId,
            expectedRevision,
          }),
          ['assets', ...(loadedStyle ? [`style:${loadedStyle.path}`] : [])],
        ));
        setDeleteTarget(null);
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setAssetDialogError({ error, fallbackKey: "assetstylesworkspace.theImageCouldNotBeDeleted" });
        })),
        Effect.ensuring(Effect.sync(() => {
          setPendingAction(null);
        })),
      );
    }));
  }

  function createNewStyle() {
    return runPromise(Effect.gen(function* () {
      if (pendingAction || styleNameError(newStyleName, locale)) return;
      setPendingAction('style');
      setWorkspaceMessage(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(flushLoadedStyle());
        const canonicalPath = `assets/${newStyleName}.css`;
        yield* awaitPort(styleListController.structural(
          'create_draft_style',
          (expectedRevision) => createStyle({ draftId: styles.draftId, expectedRevision, path: canonicalPath, content: '' }),
        ));
        yield* awaitPort(selectStyle(canonicalPath, false));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setWorkspaceMessage({ error, fallbackKey: "assetstylesworkspace.cssCouldNotBeCreated" });
        })),
        Effect.ensuring(Effect.sync(() => {
          setPendingAction(null);
        })),
      );
    }));
  }

  function selectStyle(stylePath: string, flushCurrent = true) {
    return runPromise(Effect.gen(function* () {
      if (stylePath === selectedStylePath && loadedStyle) return;
      const requestSequence = ++styleRequestSequence.current;
      setWorkspaceMessage(null);
      return yield* Effect.gen(function* () {
        if (flushCurrent) yield* awaitPort(flushLoadedStyle());
        if (!stylePath) {
          setLoadedStyle(null);
          setSelectedStylePath('');
          return;
        }
        setLoadingStyle(true);
        const nextStyle = yield* awaitPort(getStyle(styles.draftId, stylePath));
        if (requestSequence === styleRequestSequence.current) {
          setLoadedStyle(nextStyle);
          setSelectedStylePath(stylePath);
        }
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setWorkspaceMessage({ error, fallbackKey: "assetstylesworkspace.cssCouldNotBeLoaded" });
        })),
        Effect.ensuring(Effect.sync(() => {
          if (requestSequence === styleRequestSequence.current) setLoadingStyle(false);
        })),
      );
    }));
  }

  function closeStyle() {
    return runPromise(Effect.gen(function* () {
      setWorkspaceMessage(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(flushLoadedStyle());
        styleRequestSequence.current += 1;
        setLoadedStyle(null);
        setSelectedStylePath('');
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setWorkspaceMessage({ error, fallbackKey: "assetstylesworkspace.returnToTheListAfterSavingCompletes" });
        })),
      );
    }));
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
    <section className="c-ed-section c-assets" aria-labelledby="assets-title">
      <SectionHead
        headingId="assets-title"
        title={translateCopy("assetstylesworkspace.imagesAndStyles")}
        titleExtras={(
          <HelpHint label={translateCopy("assetstylesworkspace.imagesAndStyles")}>
            {translateCopy("assetstylesworkspace.uploadImagesOrEditCssStylesImagesCanBe")}</HelpHint>
        )}
        actions={<FeedbackHint label={translateCopy("assetstylesworkspace.imagesAndStyles")} message={renderedWorkspaceMessage} />}
      />

      <section className="c-panel" aria-labelledby="asset-upload-title">
        <div className="c-panel__head">
          <div className="c-assets__title-row">
            <h3 className="c-panel__title" id="asset-upload-title">{translateCopy("assetstylesworkspace.uploadImage")}</h3>
            <HelpHint label={translateCopy("assetstylesworkspace.uploadImage")} size="compact">
              {translateCopy("assetstylesworkspace.supportsJpegPngAndStaticWebpOneImageAt")}</HelpHint>
          </div>
        </div>
        <div className="c-panel__body c-assets-upload" onPaste={handlePaste}>
          <div className="c-assets-upload__row">
            <div className="c-assets-upload__field c-assets-upload__field--narrow">
              <span className="c-assets-upload__label" id="asset-upload-mode-label">{translateCopy("assetstylesworkspace.uploadMode")}</span>
              <NativeSelect aria-labelledby="asset-upload-mode-label" value={uploadMode} disabled={!editable || pendingAction !== null} onChange={(event) => setUploadMode(event.currentTarget.value as 'create' | 'replace')}>
                <NativeSelectOption value="create">{translateCopy("assetstylesworkspace.addNewImage")}</NativeSelectOption>
                <NativeSelectOption value="replace">{translateCopy("assetstylesworkspace.replaceExistingImage")}</NativeSelectOption>
              </NativeSelect>
            </div>
            {uploadMode === 'create' ? (
              <>
                <div className="c-assets-upload__field">
                  <span className="c-assets-upload__label" id="asset-upload-label-label">{translateCopy("assetstylesworkspace.imageName")}</span>
                  <Input aria-labelledby="asset-upload-label-label" value={label} {...codePointLimit(WORKSHOP_ASSET_LABEL_MAX_LENGTH)} disabled={!editable} placeholder={translateCopy("assetstylesworkspace.forExampleMainCharacterPortrait")} onChange={(event) => setLabel(event.currentTarget.value)} />
                </div>
                <div className="c-assets-upload__field">
                  <span className="c-assets-upload__label" id="asset-upload-path-label">{translateCopy("assetstylesworkspace.filePath")}</span>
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
                <span className="c-assets-upload__label" id="asset-upload-replace-label">{translateCopy("assetstylesworkspace.imageToReplace")}</span>
                <NativeSelect aria-labelledby="asset-upload-replace-label" value={replacementAssetId} disabled={!editable || pendingAction !== null} onChange={(event) => setReplacementAssetId(event.currentTarget.value)}>
                  <NativeSelectOption value="">{translateCopy("assetstylesworkspace.selectAnImageToReplace")}</NativeSelectOption>
                  {assetItems
                    .filter((asset) => asset.path !== WORKSHOP_DYMOD_COVER_ASSET_PATH)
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
            className={`c-dropzone c-assets-drop${dragActive ? ' is-active' : ''}`}
            role="button"
            tabIndex={editable ? 0 : -1}
            aria-disabled={!editable}
            aria-label={translateCopy("assetstylesworkspace.selectDropOrPasteAnImage")}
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
              <p className="c-assets-drop__hint">{translateCopy("assetstylesworkspace.dropAnImageHereClickToSelectOneOr")}</p>
            )}
          </div>
          <Button
            type="button"
            className="c-assets-upload__submit c-action-button"
            aria-busy={pendingAction === 'upload'}
            aria-label={translateCopy("assetstylesworkspace.uploadImage")}
            title={pendingAction === 'upload'
              ? progress !== null && progress < 100
                ? translateCopy("assetstylesworkspace.uploading", { value1: String(Math.round(progress)) })
                : translateCopy("assetstylesworkspace.processingImage")
              : undefined}
            disabled={!editable || pendingAction !== null || !uploadReady}
            onClick={() => void attachImage()}
          >
            <span>{translateCopy("assetstylesworkspace.uploadImage")}</span>
            {pendingAction === 'upload' ? (
              <span className="c-action-button__pending" role="status">
                <LoadingIcon />
                {progress !== null && progress < 100 ? (
                  <span aria-label={translateCopy("assetstylesworkspace.uploadProgress", { value1: String(Math.round(progress)) })}>
                    {Math.round(progress)}%
                  </span>
                ) : <span className="sr-only">{translateCopy("assetstylesworkspace.processingImage")}</span>}
              </span>
            ) : null}
          </Button>
          {uploadOutcome ? (
            <p
              className="c-feedback-text"
              data-tone={uploadOutcome.kind === 'error' ? 'error' : 'success'}
              role={uploadOutcome.kind === 'error' ? 'alert' : 'status'}
            >
              {uploadMessage}
            </p>
          ) : null}
          {uploadFailureDetails ? <FailureDetails {...uploadFailureDetails} /> : null}
        </div>
      </section>

      <section className="c-panel" aria-labelledby="asset-library-title">
        <div className="c-panel__head">
          <h3 className="c-panel__title" id="asset-library-title" tabIndex={-1}>{translateCopy("assetstylesworkspace.imageLibrary")}</h3>
          <span className="c-panel__meta">{assetItems.length} {translateCopy("assetstylesworkspace.images")}</span>
        </div>
        <div className="c-panel__body">
          {assetItems.length === 0 ? (
            <div className="c-empty">
              <p className="c-empty__description">{translateCopy("assetstylesworkspace.noImagesUploadedYet")}</p>
            </div>
          ) : (
            <AssetGallery
              assets={assetItems}
              focusAssetId={selectedAssetId}
              renderCard={(asset) => (
                <AssetCard
                  asset={asset}
                  selected={selectedAssetId === asset.assetId}
                  editable={editable}
                  busy={pendingAction !== null}
                  issues={assetIssuesById.get(asset.assetId) ?? NO_ASSET_ISSUES}
                  onRename={requestAssetRename}
                  onDelete={requestAssetDelete}
                />
              )}
            />
          )}
        </div>
      </section>

      <section className="c-panel" aria-labelledby="styles-title">
        <div className="c-panel__head">
          <div className="c-assets__title-row">
            <h3 className="c-panel__title" id="styles-title">{translateCopy("assetstylesworkspace.cssStyles")}</h3>
            <HelpHint label={translateCopy("assetstylesworkspace.cssStyles")} size="compact">
              {translateCopy("assetstylesworkspace.stylesLoadInListOrderDragThemOrUse")}</HelpHint>
          </div>
          <span className="c-panel__meta">{styleItems.length} {translateCopy("assetstylesworkspace.files")}</span>
        </div>
        <div className="c-panel__body">
          <div className="c-assets-styles" data-mobile-view={loadedStyle ? 'editor' : 'list'}>
            <aside id="style-order-list" className="c-assets-style-list" tabIndex={-1}>
              <div className="c-assets-style-create">
                <div className="c-assets-style-create__field">
                  <label className="c-assets-style-create__label" htmlFor="new-style-name">{translateCopy("assetstylesworkspace.newStyleName")}</label>
                  <Input id="new-style-name" value={newStyleName} disabled={!editable || pendingAction !== null} onChange={(event) => setNewStyleName(event.currentTarget.value.toLowerCase())} />
                  <p className="c-assets-style-create__preview">{translateCopy("assetstylesworkspace.filePathAssets")}{newStyleName || 'theme'}.css</p>
                </div>
                <Button type="button" size="sm" disabled={!editable || pendingAction !== null || styleNameError(newStyleName, locale) !== null} onClick={() => void createNewStyle()}>{pendingAction === 'style' ? translateCopy("assetstylesworkspace.processing") : translateCopy("assetstylesworkspace.createCss")}</Button>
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
                              aria-label={translateCopy("assetstylesworkspace.dragToReorder", { value1: String(style.path) })}
                              disabled={!editable || pendingAction !== null}
                            >↕</Button>
                            <Button type="button" size="icon-xs" variant="ghost" aria-label={translateCopy("assetstylesworkspace.moveUp", { value1: String(style.path) })} disabled={!editable || pendingAction !== null || index === 0} onClick={() => moveStyle(style.path, -1)}>↑</Button>
                            <Button type="button" size="icon-xs" variant="ghost" aria-label={translateCopy("assetstylesworkspace.moveDown", { value1: String(style.path) })} disabled={!editable || pendingAction !== null || index === styleItems.length - 1} onClick={() => moveStyle(style.path, 1)}>↓</Button>
                          </div>
                        </>
                      )}
                    </AccessibleSortableItem>
                  ))}
                </ol>
              </AccessibleSortableList>
            </aside>
            <div className="c-assets-style-frame">
              {loadingStyle ? <p className="c-assets-hint">{translateCopy("assetstylesworkspace.loadingStyle")}</p> : loadedStyle ? (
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
                  <p className="c-empty__description">{translateCopy("assetstylesworkspace.selectCssOrCreateANewStyle")}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <PromptDialog
        open={renameTarget !== null}
        onOpenChange={(open) => {
          if (!open && pendingAction !== 'asset') closeAssetDialog();
        }}
        title={renameTarget ? translateCopy("assetstylesworkspace.changeTheFilePathFor", { value1: String(renameTarget.label) }) : translateCopy("assetstylesworkspace.changeImageFilePath")}
        description={translateCopy("assetstylesworkspace.enterANewPathStartingWithAssetsAndEnding")}
        label={translateCopy("assetstylesworkspace.newFilePath")}
        placeholder="assets/image.webp"
        initialValue={renameTarget?.path ?? ''}
        confirmLabel={translateCopy("assetcardcontent.changePath")}
        busy={pendingAction === 'asset'}
        error={renderedAssetDialogError}
        validate={(value) => {
          const trimmed = value.trim();
          if (trimmed === renameTarget?.path) return translateCopy("assetstylesworkspace.thePathHasNotChanged");
          return assetPathError(trimmed, locale);
        }}
        onConfirm={(value) => void confirmRename(value.trim())}
      />
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && pendingAction !== 'asset') closeAssetDialog();
        }}
        title={deleteTarget ? translateCopy("assetstylesworkspace.deleteImage", { value1: String(deleteTarget.label) }) : translateCopy("deleteImage2")}
        description={translateCopy("assetstylesworkspace.referencesToThisImageInReadmeAndCssWill")}
        confirmLabel={translateCopy("assetcardcontent.delete")}
        destructive
        busy={pendingAction === 'asset'}
        error={renderedAssetDialogError}
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
}
