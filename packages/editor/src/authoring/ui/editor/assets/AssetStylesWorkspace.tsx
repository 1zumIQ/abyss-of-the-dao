'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { FeedbackHint } from '@daoyuan/ui/feedback';

import { Button } from '@daoyuan/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { FileIcon, ImagePlus, Plus, Trash } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEventHandler,
} from 'react';
import * as Effect from 'effect/Effect';

import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';

import {
  WORKSHOP_EDITOR_STYLE_MAX_BYTES,
  type EditorTextPosition,
  type WorkshopAuthoringAssetDescriptorV1,
  type WorkshopAuthoringAssetsReadModelV1,
  type WorkshopAuthoringStyleListV1,
  type WorkshopAuthoringStyleReadModelV1,
} from '@daoyuan/editor/authoring/domain';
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
import { FieldIssueList } from '../FieldIssueList';
import { assetRegionIdForPointer, focusEditorElement } from '../navigation';
import { useDraftAssets } from '../use-draft-assets';
import {
  assetPathError,
  formatBytes,
  pickImageFile,
  styleNameError,
} from './asset-files';
import { uploadTarget } from './image-library';
import { ImageLibrary } from './ImageLibrary';
import { presentAuthoringFailureNotice, workshopAuthoringFailureDetails, type AuthoringFailureNotice } from '../../failures';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;

type StyleListItem = WorkshopAuthoringStyleListV1['styles'][number];

type Asset = WorkshopAuthoringAssetDescriptorV1;

type AssetTab = 'images' | 'css';

interface UploadProgress {
  index: number;
  total: number;
  percent: number | null;
}

interface StyleEditorProps {
  assets: readonly Asset[];
  draftId: string;
  editable: boolean;
  initial: WorkshopAuthoringStyleReadModelV1;
  onDeleted: () => void;
  textPosition: EditorTextPosition | null;
}

function StyleEditor({ assets, draftId, editable, initial, onDeleted, textPosition }: StyleEditorProps) {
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
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const styleContent = controller.snapshot.value;
  const bytes = useMemo(() => new TextEncoder().encode(styleContent).byteLength, [styleContent]);
  const styleIssues = useAuthoringFieldIssues({
    area: 'styles',
    stylePath: initial.path,
  });
  const domId = initial.path.replaceAll('/', '-');

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (textPosition) editorRef.current?.focusAt(textPosition);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [textPosition]);

  function insertAssetUrl(asset: Asset) {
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
    <div className="v2-css__main">
      <div className="v2-lib__crumb">
        <FileIcon aria-hidden="true" />
        <span id="style-editor-title" className="c-assets-crumb__name">{initial.path}</span>
        <HelpHint label={translateCopy("styleeditor.cssReferenceRules")} size="compact">
          {translateCopy("styleeditor.cssCanOnlyReferenceImagesInThisDraftImport")}</HelpHint>
        <span className="v2-lib__count" data-over={bytes > WORKSHOP_EDITOR_STYLE_MAX_BYTES || undefined}>
          {formatBytes(bytes)} / {formatBytes(WORKSHOP_EDITOR_STYLE_MAX_BYTES)}
        </span>
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="c-assets-crumb__action"
                  aria-label={translateCopy("styleeditor.insertUrl")}
                  disabled={!editable || assets.length === 0}
                >
                  <ImagePlus />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="top">{translateCopy("styleeditor.insertUrl")}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="c-assets-insert-menu">
            {assets.map((asset) => (
              <DropdownMenuItem key={asset.assetId} onSelect={() => insertAssetUrl(asset)}>
                <span className="c-assets-insert-menu__item">
                  <b>{asset.label}</b>
                  <code>{asset.path}</code>
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="v2-lib__fold v2-danger"
              aria-label={deleting ? translateCopy("styleeditor.deleting") : translateCopy("styleeditor.deleteStyle")}
              disabled={!editable || deleting}
              onClick={() => setDeleteConfirmOpen(true)}
            >
              <Trash />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">{translateCopy("styleeditor.delete", { value1: String(initial.path) })}</TooltipContent>
        </Tooltip>
      </div>
      <div className="c-assets-css-source">
        <CssCodeEditor
          ref={editorRef}
          id={`style-source-${domId}`}
          className="v2-css__editor"
          value={controller.snapshot.value}
          disabled={!editable}
          lineWrapping
          aria-label={translateCopy("styleeditor.cssSource", { value1: String(initial.path) })}
          aria-describedby={styleIssues.length > 0 ? `style-issues-${domId}` : undefined}
          aria-invalid={styleIssues.some((issue) => issue.severity === 'error')}
          onChange={controller.update}
        />
        {styleIssues.length > 0 ? (
          <FieldIssueList id={`style-issues-${domId}`} issues={styleIssues} />
        ) : null}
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
    </div>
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

/** The first free `assets/<name>.css` style name, for the New CSS file dialog. */
function suggestedStyleName(paths: readonly string[]): string {
  const taken = new Set(paths);
  if (!taken.has('assets/theme.css')) return 'theme';
  for (let index = 2; ; index += 1) {
    if (!taken.has(`assets/theme-${index}.css`)) return `theme-${index}`;
  }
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
  const [tab, setTab] = useState<AssetTab>(() => (
    selectedStyle || assetRegionIdForPointer(assetFocusPointer) === 'style-order-list' ? 'css' : 'images'
  ));
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null);
  const [uploadOutcome, setUploadOutcome] = useState<Readonly<{ kind: 'ok' | 'error'; text: FailureMessage }> | null>(null);
  const uploadMessage = presentAuthoringFailureNotice(uploadOutcome?.text ?? null, messages, locale);
  const uploadFailureDetails = uploadOutcome?.kind === 'error' && 'error' in uploadOutcome.text
    ? workshopAuthoringFailureDetails(
      uploadOutcome.text.error,
      imageUploadFailureStep(uploadOutcome.text.error) ?? 'attach_image',
    )
    : null;
  const [createStyleOpen, setCreateStyleOpen] = useState(false);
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
  const [renameTarget, setRenameTarget] = useState<Asset | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<readonly Asset[]>([]);
  const styleRequestSequence = useRef(0);
  const savedStyleOrderRef = useRef<readonly string[]>(styles.styles.map((style) => style.path));
  const assetItems = assetController.snapshot.value;
  const styleItems = styleListController.snapshot.value;
  const getStyleSortLabel = useCallback((stylePath: string) => `CSS ${stylePath}`, []);
  const assetIssues = useAuthoringFieldIssues({ area: 'assets' });
  const assetIssuesById = useMemo(() => {
    const grouped = new Map<string, AuthoringIssue[]>();
    for (const issue of assetIssues) {
      if (issue.locator.target.kind !== 'asset') continue;
      const current = grouped.get(issue.locator.target.assetId) ?? [];
      grouped.set(issue.locator.target.assetId, [...current, issue]);
    }
    return grouped;
  }, [assetIssues]);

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

  /** Upload images one at a time; each new one gets a free path in the chosen folder. A failure stops the rest. */
  function uploadImages(files: readonly File[], folder: string) {
    return runPromise(Effect.gen(function* () {
      const images = files.filter((file) => pickImageFile([file]) !== null);
      if (images.length === 0 || pendingAction) return;
      setPendingAction('upload');
      setUploadOutcome(null);
      yield* Effect.gen(function* () {
        for (const [index, file] of images.entries()) {
          setUploadProgress({ index, total: images.length, percent: 0 });
          const target = uploadTarget(
            file.name,
            folder,
            assetController.readSnapshot().value.map((asset) => asset.path),
          );
          yield* awaitPort(assetController.structural('attach_image', (expectedRevision) => runPromise(Effect.gen(function* () {
            const outcome = yield* awaitPort(uploadAndAttachImage({
              file,
              draftId: assets.draftId,
              expectedRevision,
              operation: { kind: 'create', label: target.label, path: target.path },
              onProgress: (percent) => setUploadProgress({ index, total: images.length, percent }),
            }));
            return { revision: outcome.attached.revision };
          }))));
        }
        setUploadOutcome({
          kind: 'ok',
          text: { messageKey: images.length === 1 ? "assetstylesworkspace.imageUploaded" : "assetstylesworkspace.imagesUploaded" },
        });
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setUploadOutcome({
            kind: 'error',
            text: { error, fallbackKey: "assetstylesworkspace.imageProcessingFailed" },
          });
        })),
        Effect.ensuring(Effect.sync(() => {
          setUploadProgress(null);
          setPendingAction(null);
        })),
      );
    }));
  }

  function replaceImage(asset: Asset, file: File) {
    return runPromise(Effect.gen(function* () {
      if (pendingAction || pickImageFile([file]) === null) return;
      setPendingAction('upload');
      setUploadOutcome(null);
      setUploadProgress({ index: 0, total: 1, percent: 0 });
      yield* Effect.gen(function* () {
        yield* awaitPort(assetController.structural('attach_image', (expectedRevision) => runPromise(Effect.gen(function* () {
          const outcome = yield* awaitPort(uploadAndAttachImage({
            file,
            draftId: assets.draftId,
            expectedRevision,
            operation: { kind: 'replace', assetId: asset.assetId },
            onProgress: (percent) => setUploadProgress({ index: 0, total: 1, percent }),
          }));
          return { revision: outcome.attached.revision };
        }))));
        setUploadOutcome({ kind: 'ok', text: { messageKey: "assetstylesworkspace.imageReplaced" } });
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setUploadOutcome({
            kind: 'error',
            text: { error, fallbackKey: "assetstylesworkspace.imageProcessingFailed" },
          });
        })),
        Effect.ensuring(Effect.sync(() => {
          setUploadProgress(null);
          setPendingAction(null);
        })),
      );
    }));
  }

  function closeAssetDialog() {
    if (assetDialogError) setWorkspaceMessage(assetDialogError);
    setAssetDialogError(null);
    setRenameTarget(null);
    setDeleteTargets([]);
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

  /** Delete the confirmed images one at a time; a failure keeps the rest in the open dialog. */
  function confirmDelete() {
    return runPromise(Effect.gen(function* () {
      const targets = deleteTargets;
      if (targets.length === 0 || pendingAction) return;
      setPendingAction('asset');
      setWorkspaceMessage(null);
      setAssetDialogError(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(flushLoadedStyle());
        for (const [index, target] of targets.entries()) {
          yield* awaitPort(assetController.structural(
            'delete_draft_asset',
            (expectedRevision) => deleteAsset({
              draftId: assets.draftId,
              assetId: target.assetId,
              expectedRevision,
            }),
            ['assets', ...(loadedStyle ? [`style:${loadedStyle.path}`] : [])],
          ));
          setDeleteTargets(targets.slice(index + 1));
        }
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

  function createNewStyle(name: string) {
    return runPromise(Effect.gen(function* () {
      if (pendingAction || styleNameError(name, locale)) return;
      setPendingAction('style');
      setWorkspaceMessage(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(flushLoadedStyle());
        const canonicalPath = `assets/${name}.css`;
        yield* awaitPort(styleListController.structural(
          'create_draft_style',
          (expectedRevision) => createStyle({ draftId: styles.draftId, expectedRevision, path: canonicalPath, content: '' }),
        ));
        setCreateStyleOpen(false);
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

  function showTab(next: AssetTab) {
    setTab(next);
    // The CSS tab opens on the first file, so it never shows an empty editor next to a list.
    const first = styleItems[0];
    if (next === 'css' && !loadedStyle && !loadingStyle && first) void selectStyle(first.path);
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

  // Alt+ArrowUp / Alt+ArrowDown move a CSS file in the load order, keeping focus on it.
  function handleStyleKeyDown(event: KeyboardEvent<HTMLButtonElement>, stylePath: string) {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    if (!editable || pendingAction !== null) return;
    moveStyle(stylePath, event.key === 'ArrowUp' ? -1 : 1);
  }

  const uploadStatus = uploadProgress
    ? uploadProgress.percent !== null && uploadProgress.percent < 100
      ? uploadProgress.total > 1
        ? translateCopy("assetstylesworkspace.uploadingOf", {
          index: uploadProgress.index + 1,
          total: uploadProgress.total,
          percent: Math.round(uploadProgress.percent),
        })
        : translateCopy("assetstylesworkspace.uploadProgress", { value1: String(Math.round(uploadProgress.percent)) })
      : translateCopy("assetstylesworkspace.processingImage")
    : null;
  const deleteCount = deleteTargets.length;

  return (
    <TooltipProvider delayDuration={400}>
      <section className="c-ed-section c-assets" aria-labelledby="assets-title">
        <SectionHead
          headingId="assets-title"
          title={translateCopy("assetstylesworkspace.imagesAndStyles")}
          titleExtras={(
            <HelpHint label={translateCopy("assetstylesworkspace.imagesAndStyles")}>
              {translateCopy("assetstylesworkspace.uploadImagesOrEditCssStylesImagesCanBe")}</HelpHint>
          )}
          actions={(
            <>
              {uploadStatus ? (
                <span className="v2-feedback c-assets-upload-status" role="status" aria-busy="true">
                  <LoadingIcon />
                  {uploadStatus}
                </span>
              ) : uploadOutcome ? (
                // A failure is announced by its feedback button below; this line only shows it.
                <span className="v2-feedback" role="status" title={uploadMessage ?? undefined}>
                  {uploadMessage}
                </span>
              ) : null}
              {uploadOutcome?.kind === 'error' ? (
                <FeedbackHint label={translateCopy("assetstylesworkspace.uploadImage")} message={uploadMessage}>
                  {uploadFailureDetails ? <FailureDetails {...uploadFailureDetails} /> : null}
                </FeedbackHint>
              ) : null}
              {renderedWorkspaceMessage ? (
                <FeedbackHint label={translateCopy("assetstylesworkspace.imagesAndStyles")} message={renderedWorkspaceMessage} />
              ) : null}
              <div className="c-segmented" role="group" aria-label={translateCopy("assetstylesworkspace.show")}>
                <button type="button" className="c-segmented__item" aria-pressed={tab === 'images'} onClick={() => showTab('images')}>
                  {translateCopy("assetstylesworkspace.imagesTab")}
                  <small className="v2-seg-count">{assetItems.length}</small>
                </button>
                <button type="button" className="c-segmented__item" aria-pressed={tab === 'css'} onClick={() => showTab('css')}>
                  {translateCopy("assetstylesworkspace.cssStyles")}
                  <small className="v2-seg-count">{styleItems.length}</small>
                </button>
              </div>
            </>
          )}
        />

        {tab === 'images' ? (
          <ImageLibrary
            assets={assetItems}
            busy={pendingAction !== null}
            editable={editable}
            focusAssetId={selectedAssetId}
            issuesById={assetIssuesById}
            onDelete={(targets) => setDeleteTargets(targets)}
            onRename={setRenameTarget}
            onReplace={(asset, file) => void replaceImage(asset, file)}
            onUpload={(files, folder) => void uploadImages(files, folder)}
          />
        ) : (
          <div className="v2-css c-panel">
            <nav id="style-order-list" className="v2-lib__rail" tabIndex={-1} aria-label={translateCopy("assetstylesworkspace.cssFiles")}>
              <p className="c-assets-rail-head">
                {translateCopy("assetstylesworkspace.filesHeading")}
                <HelpHint label={translateCopy("assetstylesworkspace.cssStyles")} size="compact">
                  {translateCopy("assetstylesworkspace.stylesLoadInListOrderDragThemOrUse")}</HelpHint>
              </p>
              <AccessibleSortableList
                contextId="style-order-sortable"
                getItemLabel={getStyleSortLabel}
                items={styleItems.map((style) => style.path)}
                onReorder={moveStyleTo}
              >
                <ol className="c-assets-style-list">
                  {styleItems.map((style) => (
                    <AccessibleSortableItem
                      key={style.path}
                      id={style.path}
                      disabled={!editable || pendingAction !== null}
                    >
                      {({ listeners, setActivatorNodeRef }) => (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              ref={setActivatorNodeRef}
                              type="button"
                              className="v2-node"
                              aria-current={selectedStylePath === style.path ? 'true' : undefined}
                              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                              // Pointer drags only: the keyboard moves files with Alt+Arrow, and Enter selects.
                              onPointerDown={listeners?.onPointerDown as PointerEventHandler<HTMLButtonElement> | undefined}
                              onClick={() => void selectStyle(style.path)}
                              onKeyDown={(event) => handleStyleKeyDown(event, style.path)}
                            >
                              <span />
                              <span className="v2-node__label">{style.path}</span>
                              <small>{formatBytes(style.byteLength)}</small>
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="right">
                            {`${style.path} · ${formatBytes(style.byteLength)}`}
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </AccessibleSortableItem>
                  ))}
                </ol>
              </AccessibleSortableList>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="v2-css__new"
                disabled={!editable || pendingAction !== null}
                onClick={() => setCreateStyleOpen(true)}
              >
                <Plus />
                {translateCopy("assetstylesworkspace.newCssFile")}
              </Button>
            </nav>
            {loadingStyle ? (
              <div className="v2-css__main"><p className="v2-list-empty">{translateCopy("assetstylesworkspace.loadingStyle")}</p></div>
            ) : loadedStyle ? (
              <StyleEditor
                key={loadedStyle.path}
                assets={assetItems}
                draftId={styles.draftId}
                editable={editable}
                initial={loadedStyle}
                textPosition={styleTextPosition}
                onDeleted={() => {
                  setLoadedStyle(null);
                  setSelectedStylePath('');
                }}
              />
            ) : (
              <div className="v2-css__main"><p className="v2-list-empty">{translateCopy("assetstylesworkspace.selectCssOrCreateANewStyle")}</p></div>
            )}
          </div>
        )}

        <PromptDialog
          open={createStyleOpen}
          onOpenChange={(open) => {
            if (pendingAction !== 'style') setCreateStyleOpen(open);
          }}
          title={translateCopy("assetstylesworkspace.newCssFile")}
          description={translateCopy("assetstylesworkspace.newCssFileDescription")}
          label={translateCopy("assetstylesworkspace.newStyleName")}
          placeholder="theme"
          initialValue={suggestedStyleName(styleItems.map((style) => style.path))}
          confirmLabel={translateCopy("assetstylesworkspace.createCss")}
          busy={pendingAction === 'style'}
          validate={(value) => {
            const name = value.trim().toLowerCase();
            return styleNameError(name, locale)
              ?? (styleItems.some((style) => style.path === `assets/${name}.css`)
                ? translateCopy("assetstylesworkspace.cssFileExists")
                : null);
          }}
          onConfirm={(value) => void createNewStyle(value.trim().toLowerCase())}
        />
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
          open={deleteCount > 0}
          onOpenChange={(open) => {
            if (!open && pendingAction !== 'asset') closeAssetDialog();
          }}
          title={deleteCount === 1
            ? translateCopy("assetstylesworkspace.deleteImage", { value1: String(deleteTargets[0]?.label) })
            : translateCopy("assetstylesworkspace.deleteImages", { count: deleteCount })}
          description={translateCopy("assetstylesworkspace.referencesToThisImageInReadmeAndCssWill")}
          confirmLabel={translateCopy("assetcardcontent.delete")}
          destructive
          busy={pendingAction === 'asset'}
          error={renderedAssetDialogError}
          onConfirm={() => void confirmDelete()}
        />
      </section>
    </TooltipProvider>
  );
}
