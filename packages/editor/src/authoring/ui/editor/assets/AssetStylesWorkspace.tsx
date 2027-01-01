'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { FeedbackHint } from '@daoyuan/ui/feedback';

import { Button } from '@daoyuan/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { Plus } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEventHandler,
} from 'react';
import * as Effect from 'effect/Effect';

import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';

import {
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
  getStyle,
  getStyleList,
  renameAsset,
  reorderStyles,
} from '../../api/assets';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import { PromptDialog } from '../../components/PromptDialog';
import {
  AccessibleSortableItem,
  AccessibleSortableList,
} from '@daoyuan/editor/ui/components/sortable-list';
import { moveByOffset, reorderByIdentity } from '@daoyuan/editor/ui/components/sortable-list/order';
import {
  useDraftCoordinator,
  useDraftSection,
  WORKSHOP_AUTOSAVE_DEBOUNCE_MS,
} from '../../state';
import { useDraftWebMcpStructuralAnchor } from '../../webmcp/DraftWebMcpProvider';
import { useAuthoringFieldIssues, type AuthoringIssue } from '../AuthoringIssues';
import { assetRegionIdForPointer, focusEditorElement } from '../navigation';
import { useDraftAssets } from '../use-draft-assets';
import {
  assetPathError,
  formatBytes,
  selectedImageFiles,
  styleNameError,
  stylePathForName,
} from './asset-files';
import { pathsWithSameFile, uploadTarget } from './image-library';
import { ImageLibrary } from './ImageLibrary';
import type { StyleEditor as StyleEditorView } from './StyleEditor';
import {
  authoringNoticeDetails,
  presentAuthoringFailureNotice,
  settleAuthoringFailures,
  workshopAuthoringFailureDetails,
  type AuthoringFailureNotice,
} from '../../failures';
import { loadPagePart } from '../../page-part';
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

function StyleLoading() {
  const translateCopy = useTranslations(messages);
  return <div className="c-css__main"><p className="c-list-empty">{translateCopy("assetstylesworkspace.loadingStyle")}</p></div>;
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
  const [uploadOutcome, setUploadOutcome] = useState<
    | Readonly<{ kind: 'ok'; text: FailureMessage; identicalPaths: readonly string[] }>
    | Readonly<{ kind: 'error'; text: FailureMessage }>
    | null
  >(null);
  const uploadMessage = [
    presentAuthoringFailureNotice(uploadOutcome?.text ?? null, messages, locale),
    uploadOutcome?.kind === 'ok' && uploadOutcome.identicalPaths.length > 0
      ? translateCopy("assetstylesworkspace.sameFileInDraft", { paths: uploadOutcome.identicalPaths.join(', ') })
      : null,
  ].filter((part) => part !== null).join(' ') || null;
  const uploadFailureDetails = authoringNoticeDetails(uploadOutcome?.text ?? null, 'attach_image');
  const [createStyleOpen, setCreateStyleOpen] = useState(false);
  // The page opens on its images, so the CSS editor loads when a file is first
  // opened. A linked file opens the same way, once the page has mounted.
  const [StyleEditor, setStyleEditor] = useState<typeof StyleEditorView | null>(null);
  const [loadedStyle, setLoadedStyle] = useState<WorkshopAuthoringStyleReadModelV1 | null>(null);
  const [loadingStyle, setLoadingStyle] = useState(selectedStyle !== null);
  const [workspaceMessage, setWorkspaceMessage] = useState<FailureMessage | null>(null);
  // Rename/delete failures stay inside the still-open dialog; they move to the workspace status once it closes.
  const [assetDialogError, setAssetDialogError] = useState<FailureMessage | null>(null);
  const presentMessage = (failure: FailureMessage | null) => presentAuthoringFailureNotice(failure, messages, locale);
  const renderedWorkspaceMessage = presentMessage(workspaceMessage);
  const renderedAssetDialogError = presentMessage(assetDialogError);
  const workspaceDetails = authoringNoticeDetails(workspaceMessage, 'get_style');
  const assetDialogDetails = authoringNoticeDetails(assetDialogError, 'rename_draft_asset');
  const assetDialogReport = assetDialogDetails ? <FailureDetails {...assetDialogDetails} /> : null;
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
      fork(portStep(() => styleListController.flush()).pipe(Effect.catch((error) => Effect.sync(() => {
        // The failure is handled here: the list returns to the order the server
        // keeps, which clears the failed save from the save status, so the
        // workspace's message carries its report.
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
        setWorkspaceMessage({
          messageKey: "assetstylesworkspace.cssOrderCouldNotBeSavedTheLastSaved",
          details: workshopAuthoringFailureDetails(error, 'reorderStyles'),
        });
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

  /** Runs one upload action with its pending, progress and outcome state. */
  function runUpload(upload: Effect.Effect<readonly string[], unknown>, uploaded: keyof typeof messages.en) {
    return runPromise(Effect.gen(function* () {
      setPendingAction('upload');
      setUploadOutcome(null);
      yield* upload.pipe(
        Effect.map((assetIds) => setUploadOutcome({
          kind: 'ok',
          text: { messageKey: uploaded },
          identicalPaths: pathsWithSameFile(assetController.readSnapshot().value, assetIds),
        })),
        settleAuthoringFailures,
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

  /** Upload images one at a time; each new one gets a free path in the chosen folder. A failure stops the rest. */
  function uploadImages(files: readonly File[], folder: string) {
    const images = selectedImageFiles(files);
    if (images.length === 0 || pendingAction) return;
    const total = images.length;
    return runUpload(Effect.gen(function* () {
      let paths: string[] | undefined;
      return yield* awaitPort(assetController.attachImages(images, (file, index) => {
        setUploadProgress({ index, total, percent: 0 });
        paths ??= assetController.readSnapshot().value.map((asset) => asset.path);
        const target = uploadTarget(file.name, folder, paths);
        paths.push(target.path);
        return {
          operation: { kind: 'create', ...target },
          onProgress: (percent) => setUploadProgress({ index, total, percent }),
        };
      }));
    }), total === 1 ? "assetstylesworkspace.imageUploaded" : "assetstylesworkspace.imagesUploaded");
  }

  function replaceImage(asset: Asset, file: File) {
    if (pendingAction) return;
    return runUpload(Effect.gen(function* () {
      setUploadProgress({ index: 0, total: 1, percent: 0 });
      return [yield* awaitPort(assetController.attachImage({
        file,
        operation: { kind: 'replace', assetId: asset.assetId },
        onProgress: (percent) => setUploadProgress({ index: 0, total: 1, percent }),
      }))];
    }), "assetstylesworkspace.imageReplaced");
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
        yield* awaitPort(assetController.changeImage(
          'rename_draft_asset',
          (expectedRevision) => renameAsset({
            draftId: assets.draftId,
            assetId: target.assetId,
            expectedRevision,
            path: nextPath,
          }),
        ));
        setRenameTarget(null);
      }).pipe(
        settleAuthoringFailures,
        Effect.catch((error) => Effect.sync(() => {
          setAssetDialogError({ error, fallbackKey: "assetstylesworkspace.theImageCouldNotBeRenamed", operation: 'rename_draft_asset' });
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
        yield* awaitPort(assetController.changeImage(
          'delete_draft_asset',
          targets.map((target, index) => (expectedRevision: number) => runPromise(Effect.gen(function* () {
            const deleted = yield* awaitPort(deleteAsset({
              draftId: assets.draftId,
              assetId: target.assetId,
              expectedRevision,
            }));
            setDeleteTargets(targets.slice(index + 1));
            return deleted;
          }))),
        ));
      }).pipe(
        settleAuthoringFailures,
        Effect.catch((error) => Effect.sync(() => {
          setAssetDialogError({ error, fallbackKey: "assetstylesworkspace.theImageCouldNotBeDeleted", operation: 'delete_draft_asset' });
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
        const canonicalPath = stylePathForName(name);
        yield* awaitPort(styleListController.structural(
          'create_draft_style',
          (expectedRevision) => createStyle({ draftId: styles.draftId, expectedRevision, path: canonicalPath, content: '' }),
        ));
        setCreateStyleOpen(false);
        yield* awaitPort(selectStyle(canonicalPath, false));
      }).pipe(
        settleAuthoringFailures,
        Effect.catch((error) => Effect.sync(() => {
          setWorkspaceMessage({ error, fallbackKey: "assetstylesworkspace.cssCouldNotBeCreated", operation: 'createStyle' });
        })),
        Effect.ensuring(Effect.sync(() => {
          setPendingAction(null);
        })),
      );
    }));
  }

  /** Opens a CSS file, reading it unless the page was sent it. */
  function selectStyle(stylePath: string, flushCurrent = true, sent: WorkshopAuthoringStyleReadModelV1 | null = null) {
    return runPromise(Effect.gen(function* () {
      if (stylePath === loadedStyle?.path) return;
      const requestSequence = ++styleRequestSequence.current;
      setWorkspaceMessage(null);
      return yield* Effect.gen(function* () {
        if (flushCurrent) yield* awaitPort(flushLoadedStyle());
        setLoadingStyle(true);
        const [nextStyle, part] = yield* Effect.all([
          sent ? Effect.succeed(sent) : awaitPort(getStyle(styles.draftId, stylePath)),
          loadPagePart('style_editor', () => import('./StyleEditor')),
        ], { concurrency: 'unbounded' });
        if (requestSequence === styleRequestSequence.current) {
          setStyleEditor(() => part.StyleEditor);
          setLoadedStyle(nextStyle);
        }
      }).pipe(
        settleAuthoringFailures,
        Effect.catch((error) => Effect.sync(() => {
          // A later choice owns the message.
          if (requestSequence !== styleRequestSequence.current) return;
          setWorkspaceMessage({ error, fallbackKey: "assetstylesworkspace.cssCouldNotBeLoaded" });
        })),
        Effect.ensuring(Effect.sync(() => {
          if (requestSequence === styleRequestSequence.current) setLoadingStyle(false);
        })),
      );
    }));
  }

  const openLinkedStyle = useEffectEvent(() => {
    if (selectedStyle) void selectStyle(selectedStyle.path, false, selectedStyle);
  });
  useEffect(() => { openLinkedStyle(); }, []);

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
                <span className="c-feedback c-assets-upload-status" role="status" aria-busy="true">
                  <LoadingIcon />
                  {uploadStatus}
                </span>
              ) : uploadOutcome ? (
                // A failure is announced by its feedback button below; this line only shows it.
                <span className="c-feedback" role="status" title={uploadMessage ?? undefined}>
                  {uploadMessage}
                </span>
              ) : null}
              {uploadOutcome?.kind === 'error' ? (
                <FeedbackHint label={translateCopy("assetstylesworkspace.uploadImage")} message={uploadMessage}>
                  {uploadFailureDetails ? <FailureDetails {...uploadFailureDetails} /> : null}
                </FeedbackHint>
              ) : null}
              {renderedWorkspaceMessage ? (
                <FeedbackHint label={translateCopy("assetstylesworkspace.imagesAndStyles")} message={renderedWorkspaceMessage}>
                  {workspaceDetails ? <FailureDetails {...workspaceDetails} /> : null}
                </FeedbackHint>
              ) : null}
              <div className="c-segmented" role="group" aria-label={translateCopy("assetstylesworkspace.show")}>
                <button type="button" className="c-segmented__item" aria-pressed={tab === 'images'} onClick={() => showTab('images')}>
                  {translateCopy("assetstylesworkspace.imagesTab")}
                  <small className="c-seg-count">{assetItems.length}</small>
                </button>
                <button type="button" className="c-segmented__item" aria-pressed={tab === 'css'} onClick={() => showTab('css')}>
                  {translateCopy("assetstylesworkspace.cssStyles")}
                  <small className="c-seg-count">{styleItems.length}</small>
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
          <div className="c-css c-panel">
            <nav id="style-order-list" className="c-lib__rail" tabIndex={-1} aria-label={translateCopy("assetstylesworkspace.cssFiles")}>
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
                              className="c-node"
                              aria-current={loadedStyle?.path === style.path ? 'true' : undefined}
                              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                              // Pointer drags only: the keyboard moves files with Alt+Arrow, and Enter selects.
                              onPointerDown={listeners?.onPointerDown as PointerEventHandler<HTMLButtonElement> | undefined}
                              onClick={() => void selectStyle(style.path)}
                              onKeyDown={(event) => handleStyleKeyDown(event, style.path)}
                            >
                              <span />
                              <span className="c-node__label">{style.path}</span>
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
                className="c-css__new"
                disabled={!editable || pendingAction !== null}
                onClick={() => setCreateStyleOpen(true)}
              >
                <Plus />
                {translateCopy("assetstylesworkspace.newCssFile")}
              </Button>
            </nav>
            {loadingStyle ? (
              <StyleLoading />
            ) : loadedStyle && StyleEditor ? (
              <StyleEditor
                key={loadedStyle.path}
                assets={assetItems}
                draftId={styles.draftId}
                editable={editable}
                initial={loadedStyle}
                textPosition={styleTextPosition}
                onDeleted={() => setLoadedStyle(null)}
              />
            ) : (
              <div className="c-css__main"><p className="c-list-empty">{translateCopy("assetstylesworkspace.selectCssOrCreateANewStyle")}</p></div>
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
              ?? (styleItems.some((style) => style.path === stylePathForName(name))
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
          errorDetails={assetDialogReport}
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
          errorDetails={assetDialogReport}
          onConfirm={() => void confirmDelete()}
        />
      </section>
    </TooltipProvider>
  );
}
