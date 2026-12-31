'use client';

import type { RefObject } from 'react';
import { Check, ChevronDown, CircleAlert, Cpu, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';
import { diagnosticsMessages } from '@daoyuan/ui/messages';
import type { Scene } from '../stage/scene';
import { stages, type Result } from './contract';
import { tiles } from './inputs';
import { messages } from './messages';
import { reportFor, verdict } from './report';
import { useDetails } from './use-details';
import './panel.css';

const formatOf = (name: string) => name.replace('-unorm', '').replace('-rgba', '').replace('-', ' ').replace('x', '×').toUpperCase();

function Results({ results }: Readonly<{ results: readonly Result[] }>) {
  const t = useTranslations(messages);
  const device = results.find((result) => result.kind === 'device');
  const samples = results.filter((item) => item.kind === 'sample');
  const blocks = results.filter((item) => item.kind === 'blocks');
  return (
    <details>
      <summary>{t('steps')}<ChevronDown aria-hidden="true" /></summary>
      {device && <p>{t('measured')} · {device.api} · {formatOf(device.format)}</p>}
      {results.filter((item) => item.kind === 'failure').map(({ tile, stage }, index) => (
        <p role="alert" key={index}>{tile} {t('failure')} · {t(stage)}</p>
      ))}
      {samples.length > 0 && (
        <table>
          <thead><tr><th>{t('hint')}</th>{tiles.map((tile) => <th key={tile}>{tile}</th>)}</tr></thead>
          <tbody>
            {stages.filter((stage) => samples.some((item) => item.stage === stage)).map((stage) => (
              <tr key={stage}>
                <th>{t(stage)}</th>
                {tiles.map((tile) => {
                  const sample = samples.find((item) => item.stage === stage && item.tile === tile);
                  return <td key={tile} data-blank={sample?.levels.some((level) => level.colors <= 1)}>{sample?.levels[0].colors ?? '—'}</td>;
                })}
              </tr>
            ))}
            {blocks.length > 0 && (device?.format.startsWith('astc') ? ['empty', 'different'] as const : ['different'] as const).map((key) => (
              <tr key={key}><th>{t(key === 'empty' ? 'empty' : 'blocks')}</th>{tiles.map((tile) => <td key={tile}>{blocks.find((row) => row.tile === tile)?.[key] ?? '—'}</td>)}</tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}

export function Panel({ scene }: Readonly<{ scene: RefObject<Scene | null> }>) {
  const t = useTranslations(messages);
  const diagnostics = useTranslations(diagnosticsMessages);
  const { page, runtime, state, results, refresh, run, stop } = useDetails(scene);
  const active = typeof runtime === 'string' ? null : runtime;
  const graphics = active?.graphics;
  const renderer = typeof runtime === 'string' ? t(runtime) : graphics?.api ?? t(runtime.ready ? 'none' : 'starting');
  const pictures = active?.pictures;
  const running = state === 'working';
  const status = state === 'done' ? verdict(results) : state;
  const report = reportFor(page, runtime, status, results);
  return (
    <>
      <div className="c-map-details__body">
        <section className="c-map-details__overview">
          <div className="c-map-details__row">
            <strong>{renderer}</strong>
            {active && <span data-live={active.ready && !!graphics && !active.lost}>{t(active.thread)}</span>}
          </div>
          {graphics?.renderer && <p>{graphics.renderer}</p>}
          {active && (
            <dl className="c-map-details__figures">
              <div><dt>{t('screen')}</dt><dd>{active.width} × {active.height}</dd></div>
              <div><dt>{t('format')}</dt><dd>{graphics ? formatOf(graphics.format) : '—'}</dd></div>
              <div><dt>{t('cache')}</dt><dd>{pictures ? `${(pictures.bytes / 1048576).toFixed(1)} MiB` : '—'}</dd></div>
            </dl>
          )}
        </section>
        <details>
          <summary><SlidersHorizontal aria-hidden="true" />{t('runtime')}<ChevronDown aria-hidden="true" /></summary>
          {active && <dl>
            <dt>{t('mode')}</dt><dd>{t(active.lost ? 'lost' : active.still ? 'still' : 'animated')}</dd>
            <dt>{t('ratio')}</dt><dd>{active.ratio}×</dd>
            <dt>{t('resolution')}</dt><dd>{Math.round(active.resting * 100)}% / {Math.round(active.moving * 100)}%</dd>
            {graphics && <><dt>{t('limit')}</dt><dd>{graphics.maxTexture}</dd></>}
            {pictures && <>
              <dt>{t('loaded')}</dt><dd>{pictures.loaded}</dd>
              <dt>{t('loading')} / {t('failed')}</dt><dd>{pictures.loading + pictures.uploading} / {pictures.failed}</dd>
            </>}
          </dl>}
          <button type="button" className="c-map-details__refresh" onClick={refresh} disabled={running}><RefreshCw aria-hidden="true" />{t('refresh')}</button>
        </details>
        <details>
          <summary><Cpu aria-hidden="true" />{t('capabilities')}<ChevronDown aria-hidden="true" /></summary>
          <dl>{Object.entries(page.capabilities).map(([name, ok]) => <div key={name}><dt>{name}</dt><dd>{t(ok ? 'yes' : 'no')}</dd></div>)}</dl>
          <p>{page.browser}</p>
          <p>{graphics?.features.join(' · ')}</p>
        </details>
        <section className="c-map-details__check">
          <div className="c-map-details__row">
            <h3>{t('checks')}</h3>
            <button type="button" className="c-map-details__run" disabled={runtime === 'pending'} onClick={running ? stop : run}>
              {t(running ? 'cancel' : state === 'idle' ? 'run' : 'rerun')}
            </button>
          </div>
          {status !== 'idle' && <p role="status" data-status={status}>
            {state === 'done' && (status === 'passed' ? <Check aria-hidden="true" /> : <CircleAlert aria-hidden="true" />)}
            {t(status)}
          </p>}
          {results.length > 0 && <Results results={results} />}
        </section>
        <details className="c-map-details__report">
          <summary>{t('report')}<ChevronDown aria-hidden="true" /></summary>
          <pre>{report}</pre>
        </details>
      </div>
      <footer><CopyDiagnosticsButton report={report} label={diagnostics('copyDiagnostics')} /></footer>
    </>
  );
}
