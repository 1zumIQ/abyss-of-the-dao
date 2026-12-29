import 'server-only';

import { isSafeWorkshopMarkdownExternalLink } from '@daoyuan/domain/dymod/markdown-link-policy';
import type { WorkshopResourceReferenceTextRange } from '@daoyuan/domain/dymod/resource-inspector';
import { workshopDymodPackageReleaseRootAssetIds } from '@daoyuan/domain/dymod/release-root-policy';
import { replacementImagePatch, workshopEntryPatchAssetIds } from '@daoyuan/domain/entry-content';
import { isWorkshopEntityEntry, isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';

import {
  ResourcePathError,
  resolvePackageResourceReference,
  WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH,
  isExternalResourceReference,
} from '@daoyuan/domain/mod-content';
import {
  type ValidationLocatorV1,
} from '@daoyuan/rules/findings';
import {
  inspectCssResourceReferences,
  inspectMarkdownResourceReferences,
} from '@daoyuan/domain/resource-references';
import { ResourceReferenceRewriteError } from '@daoyuan/domain/resource-references/contracts';
import {
  type ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import {
  type StoredValidationSnapshotData,
  type ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';
import { compareBinaryText } from '@daoyuan/schema/text';

import {
  entryLocator,
  readmeLocator,
  ruleFinding,
  styleLocator,
} from './findings';

const MAX_RESOURCE_ANALYSIS_FINDINGS = 2_048;

type SnapshotResourceAnalysis = Readonly<{
  findings: readonly ValidationRuleFindingV1[];
  referencedAssetIds: ReadonlySet<string>;
  complete: boolean;
}>;

/**
 * The content a release keeps: its referenced assets only. Publication
 * compiles exactly this, so the size rule and the frozen candidate share it.
 */
export function withReferencedAssets<Content extends Pick<StoredSubmissionContentData, 'assets'>>(
  content: Content,
  { referencedAssetIds }: Pick<SnapshotResourceAnalysis, 'referencedAssetIds'>,
) {
  const assets: StoredSubmissionContentData['assets'] = Object.fromEntries(
    Object.entries(content.assets).filter(([assetId]) => referencedAssetIds.has(assetId)),
  );
  return { ...content, assets };
}

// Separately decoded or mutable snapshots get their own analysis.
const frozenSnapshotAnalyses = new WeakMap<object, SnapshotResourceAnalysis>();

/**
 * The runner materializes only Regex and script resources, which cannot
 * reference images or Markdown. The frozen source of this rule input can
 * therefore reuse its analysis when projecting the submission candidate.
 */
export function retainSubmissionResourceAnalysis(
  stored: StoredValidationSnapshotData,
  ruleInput: ValidationSnapshotDataV3,
): void {
  const analysis = frozenSnapshotAnalyses.get(ruleInput);
  if (analysis && Object.isFrozen(stored)) frozenSnapshotAnalyses.set(stored, analysis);
}

export function analyzeSnapshotResourceReferences(
  snapshot: ValidationSnapshotDataV3 | StoredValidationSnapshotData,
): SnapshotResourceAnalysis {
  const reusable = Object.isFrozen(snapshot);
  const cached = reusable ? frozenSnapshotAnalyses.get(snapshot) : undefined;
  if (cached) return cached;

  const findings: ValidationRuleFindingV1[] = [];
  const referencedAssetIds = new Set<string>();
  const assetsByPath = new Map(Object.entries(snapshot.draft.data.assets).map(
    ([assetId, asset]) => [asset.path, assetId],
  ));
  for (const assetId of workshopDymodPackageReleaseRootAssetIds(
    snapshot.draft.data.assets,
  )) {
    referencedAssetIds.add(assetId);
  }
  let complete = true;
  let truncated = false;

  const add = (finding: ValidationRuleFindingV1) => {
    if (findings.length < MAX_RESOURCE_ANALYSIS_FINDINGS - 1) {
      findings.push(finding);
      return;
    }
    if (!truncated) {
      findings.push(ruleFinding(
        'resource_findings_truncated',
        'Resource validation exceeded the bounded finding limit',
        finding.locator,
      ));
      truncated = true;
      complete = false;
    }
  };

  const resolveReference = (
    sourcePath: string,
    destination: string | null,
    kind: 'link' | 'image' | 'css',
    locator: ValidationLocatorV1,
    textRange?: WorkshopResourceReferenceTextRange,
  ) => {
    if (destination === null) {
      complete = false;
      add(ruleFinding(
        'resource_destination_invalid',
        'Resource destination must contain one plain or quoted URL value',
        locator,
        { textRange },
      ));
      return;
    }
    if (kind === 'link' && isSafeWorkshopMarkdownExternalLink(destination)) return;
    if (isExternalResourceReference(destination)) {
      complete = false;
      add(ruleFinding(
        kind === 'link' ? 'unsafe_external_link' : 'external_image_not_allowed',
        kind === 'link'
          ? 'Markdown links may use only safe HTTP(S) or mailto destinations'
          : 'Images and CSS cannot load external, data, or script URLs',
        locator,
        { textRange },
      ));
      return;
    }

    let targetPath: string;
    try {
      targetPath = resolvePackageResourceReference(sourcePath, destination);
    } catch (error) {
      if (!(error instanceof ResourcePathError)) throw error;
      complete = false;
      add(ruleFinding(
        error.code === 'EMPTY_REFERENCE'
          ? 'resource_destination_empty'
          : 'resource_destination_unsafe',
        error.message,
        locator,
        { textRange },
      ));
      return;
    }

    const assetId = assetsByPath.get(targetPath);
    if (!assetId) {
      complete = false;
      add(ruleFinding(
        'resource_reference_dangling',
        `Resource destination does not resolve to a managed image: ${targetPath}`,
        locator,
        { textRange },
      ));
      return;
    }
    referencedAssetIds.add(assetId);
  };

  const inspectMarkdown = (
    source: string,
    locator: ValidationLocatorV1,
    parseCode: 'readme_parse_failed' | 'entry_markdown_parse_failed',
    rawHtmlCode?: 'readme_raw_html_forbidden',
  ) => {
    try {
      const inspection = inspectMarkdownResourceReferences(source);
      if (rawHtmlCode !== undefined) {
        inspection.rawHtmlRanges.forEach((textRange) => {
          complete = false;
          add(ruleFinding(
            rawHtmlCode,
            'Markdown raw HTML is not allowed in a submission',
            locator,
            { textRange },
          ));
        });
      }
      inspection.references.forEach(({ kind, destination, textRange }) => {
        resolveReference(
          WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH,
          destination,
          kind,
          locator,
          textRange,
        );
      });
    } catch (error) {
      if (!(error instanceof ResourceReferenceRewriteError)) throw error;
      complete = false;
      add(ruleFinding(
        parseCode,
        'Markdown could not be parsed safely',
        locator,
      ));
    }
  };

  const entries: Readonly<Record<string, ValidationSnapshotDataV3['draft']['data']['entries'][string]
    | StoredValidationSnapshotData['draft']['data']['entries'][string]>> = snapshot.draft.data.entries;
  for (const [entryId, entry] of Object.entries(entries)) {
    if (isWorkshopReplacementEntry(entry)) {
      // A patch names the declaring package's new images by asset; images it
      // keeps from its target retain their owner's published URLs.
      if ('source' in entry) continue;
      replacementImagePatch(entry.type, entry)?.forEach((operation, index) => {
        for (const assetId of workshopEntryPatchAssetIds([operation])) {
          referencedAssetIds.add(assetId);
          if (assetId in snapshot.draft.data.assets) continue;
          complete = false;
          add(ruleFinding(
            'entry_image_asset_missing',
            'Replacement patch image references a missing managed image',
            entryLocator(entryId, `/patch/${index}/value`),
          ));
        }
      });
      continue;
    }
    // Regex and script bodies reference no package images or Markdown resources.
    if (!isWorkshopEntityEntry(entry)) continue;
    entry.content.images.forEach(({ assetId }, index) => {
      if (assetId === null) return;
      referencedAssetIds.add(assetId);
      if (!(assetId in snapshot.draft.data.assets)) {
        complete = false;
        add(ruleFinding(
          'entry_image_asset_missing',
          'Entry image references a missing managed image',
          entryLocator(entryId, `/content/images/${index}/assetId`),
        ));
      }
    });
    inspectMarkdown(
      entry.content.worldbook.content,
      entryLocator(entryId, '/content/worldbook/content'),
      'entry_markdown_parse_failed',
    );
  }

  if (snapshot.draft.data.readme !== null) {
    inspectMarkdown(
      snapshot.draft.data.readme,
      readmeLocator(),
      'readme_parse_failed',
      'readme_raw_html_forbidden',
    );
  }

  for (const path of Object.keys(snapshot.draft.data.styles).sort(compareBinaryText)) {
    const source = snapshot.draft.data.styles[path];
    if (source === undefined) continue;
    try {
      const inspection = inspectCssResourceReferences(source);
      inspection.importRanges.forEach((textRange) => {
        complete = false;
        add(ruleFinding(
          'css_import_forbidden',
          'CSS @import is not allowed in a submission',
          styleLocator(path),
          { textRange },
        ));
      });
      inspection.references.forEach(({ destination, textRange }) => {
        resolveReference(path, destination, 'css', styleLocator(path), textRange);
      });
    } catch (error) {
      if (!(error instanceof ResourceReferenceRewriteError)) throw error;
      complete = false;
      add(ruleFinding(
        'css_parse_failed',
        'CSS could not be parsed safely',
        styleLocator(path),
      ));
    }
  }

  const analysis: SnapshotResourceAnalysis = Object.freeze({
    findings: Object.freeze(findings),
    referencedAssetIds,
    complete,
  });
  if (reusable) frozenSnapshotAnalyses.set(snapshot, analysis);
  return analysis;
}
