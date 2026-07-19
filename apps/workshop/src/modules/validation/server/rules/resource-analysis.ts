import 'server-only';

import {
  ResourcePathError,
  resolvePackageResourceReference,
  type ValidationLocatorV1,
} from '@/modules/content/domain';
import { compareBinaryText } from '@/modules/resolution/domain';
import {
  inspectCssResourceReferences,
  inspectMarkdownResourceReferences,
  ResourceReferenceRewriteError,
  type ResourceReferenceTextRange,
} from '@/modules/content/server';
import {
  type ValidationRuleFindingV1,
  type ValidationSnapshotDataV1,
} from '@/modules/validation/domain';

import {
  entryLocator,
  readmeLocator,
  ruleFinding,
  styleLocator,
} from './helpers';

const URL_SCHEME_PATTERN = /^[A-Za-z][A-Za-z\d+.-]*:/u;
const MAX_RESOURCE_ANALYSIS_FINDINGS = 2_048;

export type SnapshotResourceAnalysis = Readonly<{
  findings: readonly ValidationRuleFindingV1[];
  referencedAssetIds: ReadonlySet<string>;
  complete: boolean;
}>;

function isSafeExternalMarkdownLink(destination: string): boolean {
  if (!URL_SCHEME_PATTERN.test(destination)) return false;
  try {
    const url = new URL(destination);
    return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function analyzeSnapshotResourceReferences(
  snapshot: ValidationSnapshotDataV1,
): SnapshotResourceAnalysis {
  const findings: ValidationRuleFindingV1[] = [];
  const referencedAssetIds = new Set<string>();
  const assetsByPath = new Map(Object.entries(snapshot.draft.data.assets).map(
    ([assetId, asset]) => [asset.path, assetId],
  ));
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
    textRange?: ResourceReferenceTextRange,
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
    if (kind === 'link' && isSafeExternalMarkdownLink(destination)) return;
    if (
      URL_SCHEME_PATTERN.test(destination)
      || destination.startsWith('//')
    ) {
      complete = false;
      add(ruleFinding(
        kind === 'link' ? 'unsafe_external_link' : 'external_image_not_allowed',
        kind === 'link'
          ? 'README links may use only safe HTTP(S) or mailto destinations'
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

  for (const [entryId, entry] of Object.entries(snapshot.draft.data.entries)) {
    if (entry.type !== 'character') continue;
    if (entry.content.portrait !== null) {
      referencedAssetIds.add(entry.content.portrait);
      if (!(entry.content.portrait in snapshot.draft.data.assets)) {
        complete = false;
        add(ruleFinding(
          'character_asset_missing',
          'Character portrait references a missing managed image',
          entryLocator(entryId, '/content/portrait'),
        ));
      }
    }
    entry.content.portraitVariants.forEach(({ image }, index) => {
      if (image === null) return;
      referencedAssetIds.add(image);
      if (!(image in snapshot.draft.data.assets)) {
        complete = false;
        add(ruleFinding(
          'character_asset_missing',
          'Character portrait variant references a missing managed image',
          entryLocator(entryId, `/content/portraitVariants/${index}/image`),
        ));
      }
    });
  }

  if (snapshot.draft.data.readme !== null) {
    try {
      const inspection = inspectMarkdownResourceReferences(snapshot.draft.data.readme);
      inspection.rawHtmlRanges.forEach((textRange) => {
        complete = false;
        add(ruleFinding(
          'readme_raw_html_forbidden',
          'README raw HTML is not allowed in a submission',
          readmeLocator(),
          { textRange },
        ));
      });
      inspection.references.forEach(({ kind, destination, textRange }) => {
        resolveReference('README.md', destination, kind, readmeLocator(), textRange);
      });
    } catch (error) {
      if (!(error instanceof ResourceReferenceRewriteError)) throw error;
      complete = false;
      add(ruleFinding(
        'readme_parse_failed',
        'README Markdown could not be parsed safely',
        readmeLocator(),
      ));
    }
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

  return Object.freeze({
    findings: Object.freeze(findings),
    referencedAssetIds: new Set(referencedAssetIds),
    complete,
  });
}
