import 'server-only';

import { isSafeWorkshopMarkdownExternalLink } from '@daoyuan/domain/dymod/markdown-link-policy';
import type { WorkshopResourceReferenceTextRange } from '@daoyuan/domain/dymod/resource-inspector';
import { workshopDymodPackageReleaseRootAssetIds } from '@daoyuan/domain/dymod/release-root-policy';
import { replacementImagePatch, workshopEntryPatchAssetIds, type WorkshopEntryAddition } from '@daoyuan/domain/entry-content';
import { isWorkshopEntityEntry, isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';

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

/** The parts of a Draft that hold images and refer to them, with its uploaded resources materialized or not. */
type ResourceReferenceContent = Readonly<{
  assets: Readonly<Record<string, Readonly<{ path: string }>>>;
  entries: Readonly<Record<string, ValidationSnapshotDataV3['draft']['data']['entries'][string]
    | StoredValidationSnapshotData['draft']['data']['entries'][string]
    | WorkshopEntryAddition<WorkshopEntryResourceKind, 'draft'>>>;
  readme: string | null;
  styles: Readonly<Record<string, string>>;
}>;

type ResourceAnalysis = Readonly<{
  findings: readonly ValidationRuleFindingV1[];
  /**
   * Every asset a release keeps, with the places that refer to it, each once.
   * The cover is kept without any.
   */
  references: ReadonlyMap<string, readonly ValidationLocatorV1[]>;
  complete: boolean;
}>;

/**
 * The content a release keeps: its referenced assets only. Publication
 * compiles exactly this, so the size rule and the frozen candidate share it.
 */
export function withReferencedAssets<Content extends Pick<StoredSubmissionContentData, 'assets'>>(
  content: Content,
  { references }: Pick<ResourceAnalysis, 'references'>,
) {
  const assets: StoredSubmissionContentData['assets'] = Object.fromEntries(
    Object.entries(content.assets).filter(([assetId]) => references.has(assetId)),
  );
  return { ...content, assets };
}

// Separately decoded or mutable snapshots get their own analysis.
const frozenSnapshotAnalyses = new WeakMap<object, ResourceAnalysis>();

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
): ResourceAnalysis {
  if (!Object.isFrozen(snapshot)) return analyzeResourceReferences(snapshot.draft.data);
  const cached = frozenSnapshotAnalyses.get(snapshot);
  if (cached) return cached;
  const analysis = analyzeResourceReferences(snapshot.draft.data);
  frozenSnapshotAnalyses.set(snapshot, analysis);
  return analysis;
}

/**
 * Finds every reference to a managed image. A replacement whose edits are
 * still an uploaded resource contributes none until they are materialized.
 */
export function analyzeResourceReferences(content: ResourceReferenceContent): ResourceAnalysis {
  const findings: ValidationRuleFindingV1[] = [];
  const references = new Map<string, ValidationLocatorV1[]>();
  const assetsByPath = new Map(Object.entries(content.assets).map(
    ([assetId, asset]) => [asset.path, assetId],
  ));
  for (const assetId of workshopDymodPackageReleaseRootAssetIds(content.assets)) {
    references.set(assetId, []);
  }
  const addReference = (assetId: string, locator: ValidationLocatorV1) => {
    const locators = references.get(assetId);
    // One text shares its locator across the references in it.
    if (locators === undefined) references.set(assetId, [locator]);
    else if (locators.at(-1) !== locator) locators.push(locator);
  };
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
    addReference(assetId, locator);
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

  for (const [entryId, entry] of Object.entries(content.entries)) {
    if (isWorkshopReplacementEntry(entry)) {
      // A patch names the declaring package's new images by asset; images it
      // keeps from its target retain their owner's published URLs.
      if ('source' in entry) continue;
      replacementImagePatch(entry.type, entry)?.forEach((operation, index) => {
        const locator = entryLocator(entryId, `/patch/${index}/value`);
        for (const assetId of workshopEntryPatchAssetIds([operation])) {
          addReference(assetId, locator);
          if (assetId in content.assets) continue;
          complete = false;
          add(ruleFinding(
            'entry_image_asset_missing',
            'Replacement patch image references a missing managed image',
            locator,
          ));
        }
      });
      continue;
    }
    // Regex and script bodies reference no package images or Markdown resources.
    if (!isWorkshopEntityEntry(entry)) continue;
    entry.content.images.forEach(({ assetId }, index) => {
      if (assetId === null) return;
      const locator = entryLocator(entryId, `/content/images/${index}/assetId`);
      addReference(assetId, locator);
      if (!(assetId in content.assets)) {
        complete = false;
        add(ruleFinding(
          'entry_image_asset_missing',
          'Entry image references a missing managed image',
          locator,
        ));
      }
    });
    inspectMarkdown(
      entry.content.worldbook.content,
      entryLocator(entryId, '/content/worldbook/content'),
      'entry_markdown_parse_failed',
    );
  }

  if (content.readme !== null) {
    inspectMarkdown(
      content.readme,
      readmeLocator(),
      'readme_parse_failed',
      'readme_raw_html_forbidden',
    );
  }

  for (const path of Object.keys(content.styles).sort(compareBinaryText)) {
    const source = content.styles[path];
    if (source === undefined) continue;
    const locator = styleLocator(path);
    try {
      const inspection = inspectCssResourceReferences(source);
      inspection.importRanges.forEach((textRange) => {
        complete = false;
        add(ruleFinding(
          'css_import_forbidden',
          'CSS @import is not allowed in a submission',
          locator,
          { textRange },
        ));
      });
      inspection.references.forEach(({ destination, textRange }) => {
        resolveReference(path, destination, 'css', locator, textRange);
      });
    } catch (error) {
      if (!(error instanceof ResourceReferenceRewriteError)) throw error;
      complete = false;
      add(ruleFinding(
        'css_parse_failed',
        'CSS could not be parsed safely',
        locator,
      ));
    }
  }

  return Object.freeze({ findings: Object.freeze(findings), references, complete });
}
