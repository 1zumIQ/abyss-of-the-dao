'use client';

import { defineMessages } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { Check, ChevronDown, CircleAlert, Copy } from 'lucide-react';
import * as Effect from 'effect/Effect';
import { useState, type ReactNode } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';

import { Button, buttonVariants } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { IconSwap } from '@daoyuan/ui/icon-swap';

const diagnosticsMessages = defineMessages({
  en: {
    diagnostics: 'Diagnostics',
    copyDiagnostics: 'Copy diagnostics',
    copyError: 'Copy diagnostics',
    copied: 'Copied',
    copiedCopyAgain: 'Copied. {action} again.',
    copyFailedTryAgain: 'Copy failed. Retry',
    copiedIncludeWhenReporting: 'Copied. Include it when reporting.',
    copyManually: 'Couldn’t copy. Select the text above to copy it.',
    copyManuallyBelow: 'Couldn’t copy. Select the text below to copy it.',
    diagnosticReport: 'Diagnostic report',
  },
  zh: {
    diagnostics: '诊断信息',
    copyDiagnostics: '复制诊断信息',
    copyError: '复制诊断信息',
    copied: '已复制',
    copiedCopyAgain: '已复制，再次{action}',
    copyFailedTryAgain: '复制失败，重试',
    copiedIncludeWhenReporting: '已复制，反馈时一并提供。',
    copyManually: '复制失败，请手动选择上方信息复制。',
    copyManuallyBelow: '复制失败，请手动选择下方信息复制。',
    diagnosticReport: '诊断报告',
  },
});

/**
 * Copies an app-formatted diagnostic report; renders nothing when the report is empty.
 * Without `failureHint`, which promises the report is already on screen, a failed copy reveals it.
 */
export function CopyDiagnosticsButton({ report, label: idleLabel, failureHint, idleIcon = true }: Readonly<{
  report: string;
  label?: string;
  failureHint?: string;
  /** Draw the copy icon before the label; Copied and the failure keep their icons either way. */
  idleIcon?: boolean;
}>) {
  const t = useTranslations(diagnosticsMessages);
  const [copyResult, setCopyResult] = useState<Readonly<{
    report: string;
    status: 'copied' | 'failed';
  }> | null>(null);
  if (!report) return null;

  const status = copyResult?.report === report ? copyResult.status : null;
  const actionLabel = idleLabel ?? t('copyError');
  const label = status === 'copied'
    ? t('copied')
    : status === 'failed'
      ? t('copyFailedTryAgain')
      : actionLabel;
  const hint = status === 'copied'
    ? t('copiedIncludeWhenReporting')
    : status === 'failed'
      ? failureHint ?? t('copyManuallyBelow')
      : label;

  function copy() {
    fork(Effect.gen(function* () {
      const result = yield* portStep(() => writeClipboardText(report, { operation: 'copy-diagnostics' }));
      setCopyResult({ report, status: result.ok ? 'copied' : 'failed' });
    }));
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="c-diagnostics-copy"
        data-state={status ?? 'idle'}
        aria-label={status === 'copied' ? t('copiedCopyAgain', { action: actionLabel }) : undefined}
        title={hint}
        onClick={copy}
      >
        {status || idleIcon ? (
          <IconSwap current={status ?? 'idle'} icons={{ idle: <Copy />, copied: <Check />, failed: <CircleAlert /> }} />
        ) : null}
        {label}
      </Button>
      <span className={status === 'failed' ? 'c-diagnostics-copy__failure' : 'sr-only'} role="status">
        {status ? hint : null}
      </span>
      {status === 'failed' && !failureHint ? (
        <textarea
          className="c-diagnostics-copy__manual"
          aria-label={t('diagnosticReport')}
          readOnly
          rows={4}
          value={report}
          onFocus={(event) => { event.currentTarget.select(); }}
        />
      ) : null}
    </>
  );
}

/**
 * Collapsed diagnostic report with a copy action; renders nothing when the report is empty.
 * `children` adds report controls, such as an error screen's upload switch, above the copy action.
 */
export function DiagnosticsDisclosure({
  report,
  children,
  appearance = 'button',
  summary,
}: Readonly<{
  report: string;
  children?: ReactNode;
  /** `line`: one quiet line of small text with a trailing ▸, for a state drawn inside a page's own panel. */
  appearance?: 'button' | 'line';
  /** The summary's words; "Diagnostics" by default. */
  summary?: ReactNode;
}>) {
  const t = useTranslations(diagnosticsMessages);
  if (!report) return null;

  return (
    <details className="c-diagnostics" data-appearance={appearance}>
      {/* Keep a drawer's swipe gesture from capturing this native disclosure. */}
      <summary
        // A native summary cannot be a Button, so it takes the ghost Button's styles.
        className={appearance === 'line'
          ? 'c-diagnostics__summary c-diagnostics__summary--line'
          : cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'c-diagnostics__summary')}
        onPointerDown={(event) => { event.stopPropagation(); }}
        onTouchStart={(event) => { event.stopPropagation(); }}
      >
        {appearance === 'line' ? <>
          {summary ?? t('diagnostics')}
          <span aria-hidden="true" className="c-diagnostics__marker">▸</span>
        </> : <>
          <ChevronDown className="c-diagnostics__chevron" aria-hidden="true" />
          {summary ?? t('diagnostics')}
        </>}
      </summary>
      {/* Disclosure content is not a grid item of <details>, so the body lays it out. */}
      <div className="c-diagnostics__body">
        <pre className="c-diagnostics__report">{report}</pre>
        {children}
        <CopyDiagnosticsButton
          report={report}
          label={t('copyDiagnostics')}
          failureHint={t('copyManually')}
        />
      </div>
    </details>
  );
}
