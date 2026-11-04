import pc from 'picocolors';
import type { ScriptChannel } from '../build/build-script-assets';

type ScriptReleaseUiArgs = {
  channel: ScriptChannel;
  releaseId: string;
  appOrigin: string;
  assetOrigin: string;
};

type SummaryRow = readonly [label: string, value: string];

const RELEASE_STEPS = [
  'Catalog data generated',
  'Script assets bundled',
  'Release published',
] as const;

export function formatReleaseIntro({
  channel,
  releaseId,
}: Pick<ScriptReleaseUiArgs, 'channel' | 'releaseId'>): string {
  return [
    pc.bold(pc.cyan('Script asset release')),
    pc.dim(`${channelLabel(channel)} · ${releaseId}`),
  ].join('\n');
}

export function formatReleaseStep(stepIndex: number): string {
  const label = RELEASE_STEPS[stepIndex];
  if (!label) {
    throw new Error(`Unknown release step: ${stepIndex}`);
  }
  return `  ${pc.green('✓')} ${pc.dim(`${stepIndex + 1}/${RELEASE_STEPS.length}`)}  ${label}`;
}

export function formatReleaseTrustRoot(source: string): string {
  return pc.dim(`  trust root: ${source}`);
}

export function formatReleaseSummary({
  channel,
  releaseId,
  appOrigin,
  assetOrigin,
}: ScriptReleaseUiArgs): string {
  const normalizedAssetOrigin = normalizeOrigin(assetOrigin);
  const releasePrefix = `${normalizedAssetOrigin}/scripts/${channel}/releases/${releaseId}`;
  const latestPrefix = `${normalizedAssetOrigin}/scripts/${channel}/latest`;

  return [
    pc.bold(pc.green('Release complete')),
    '',
    formatSection('Release', [
      ['Channel', channelLabel(channel)],
      ['Version', releaseId],
      ['App origin', normalizeOrigin(appOrigin)],
      ['Asset origin', normalizedAssetOrigin],
    ]),
    '',
    formatAssetSection('Entrypoints', [
      {
        label: 'Term widget',
        releaseUrl: `${releasePrefix}/daoyuan-term-widget.min.js`,
        latestUrl: `${latestPrefix}/daoyuan-term-widget.min.js`,
      },
      {
        label: 'Applause',
        releaseUrl: `${releasePrefix}/daoyuan-applause.min.js`,
        latestUrl: `${latestPrefix}/daoyuan-applause.min.js`,
      },
    ]),
    '',
    formatAssetSection('Data', [
      {
        label: 'Term index',
        releaseUrl: `${releasePrefix}/term-index/latest.json`,
        latestUrl: `${latestPrefix}/term-index/latest.json`,
      },
    ]),
    '',
    formatSection('CDN', [
      ['Latest purge', 'completed and verified'],
    ]),
  ].join('\n');
}

function formatSection(title: string, rows: SummaryRow[]): string {
  return [
    pc.bold(title),
    ...formatRows(rows, 2),
  ].join('\n');
}

function formatAssetSection(
  title: string,
  assets: Array<{ label: string; releaseUrl: string; latestUrl: string }>,
): string {
  return [
    pc.bold(title),
    ...assets.flatMap((asset) => [
      `  ${pc.bold(asset.label)}`,
      ...formatRows([
        ['Release', asset.releaseUrl],
        ['Latest', asset.latestUrl],
      ], 4),
    ]),
  ].join('\n');
}

function formatRows(rows: SummaryRow[], indentation: number): string[] {
  const labelWidth = Math.max(...rows.map(([label]) => label.length));
  const indent = ' '.repeat(indentation);
  return rows.map(([label, value]) => (
    `${indent}${pc.dim(label.padEnd(labelWidth))}  ${value}`
  ));
}

function channelLabel(channel: ScriptChannel): string {
  return channel === 'prod' ? 'production' : 'preview';
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, '');
}
