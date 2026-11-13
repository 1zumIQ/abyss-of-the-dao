import type { CardFileInspection, VersionCheck } from '@daoyuan/app-manifest/provisions';

/** The envelope view of a card inspection; chunks and full digests stay in the artifact. */
export function compactInspection(inspection: CardFileInspection) {
  const report = inspection.report as Readonly<{
    file?: unknown;
    payloads?: unknown;
    payloadsAgree?: unknown;
    source?: unknown;
    card?: unknown;
    png?: Readonly<{ allCrcValid: boolean; chunks: readonly unknown[]; textKeywords: readonly string[]; cover: unknown }> | null;
  }>;
  return {
    format: inspection.format,
    formalName: inspection.formalName,
    detectedCoreVersion: inspection.detectedCoreVersion,
    file: report.file,
    png: report.png
      ? { chunks: report.png.chunks.length, allCrcValid: report.png.allCrcValid, textKeywords: report.png.textKeywords, cover: report.png.cover }
      : null,
    payloads: report.payloads,
    payloadsAgree: report.payloadsAgree,
    source: report.source,
    card: report.card,
    problems: inspection.problems,
  };
}

/** Checks grouped for an envelope: what failed and what still needs review. */
export function summarizeChecks(checks: readonly VersionCheck[]) {
  return {
    passed: checks.filter(({ status }) => status === 'passed').map(({ name }) => name),
    failed: checks.filter(({ status }) => status === 'failed').map(({ name, detail, items }) => ({ name, detail, items: items?.slice(0, 20) ?? [] })),
    review: checks.filter(({ status }) => status === 'review').map(({ name, detail, items }) => ({ name, detail, items: items?.slice(0, 20) ?? [] })),
  };
}
