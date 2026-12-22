import type { LocalPreviewDiagnosticEvidence, LocalPreviewDiagnosticText } from '../src/ui/components/diagnostic-text';

/** A check's sentence as it reads on the page, without what it marks. */
export function plainDiagnosticText(text: LocalPreviewDiagnosticText): string {
  return text.map((part) => (typeof part === 'string' ? part : part.text)).join('');
}

/** Evidence as it reads on the page: its sentences, then each fact after its label. */
export function plainDiagnosticEvidence({ text, reason, facts }: LocalPreviewDiagnosticEvidence): string {
  return [
    plainDiagnosticText(text),
    ...(reason ? [plainDiagnosticText(reason)] : []),
    ...facts.map(({ label, value }) => `${label}: ${plainDiagnosticText(value)}`),
  ].join('\n');
}
