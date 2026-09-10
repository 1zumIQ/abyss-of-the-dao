'use client';

import { Button } from '@daoyuan/ui/button';
import { useState } from 'react';

import { formatWorkshopFailureDetails, type WorkshopFailureDetailsData } from '@/platform/observability/support';

export function WorkshopFailureDetails(props: WorkshopFailureDetailsData) {
  const details = formatWorkshopFailureDetails(props);
  const [copyResult, setCopyResult] = useState<Readonly<{ details: string; message: string }> | null>(null);
  if (!details) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(details);
      setCopyResult({ details, message: '已复制，可在反馈问题时一并提供。' });
    } catch {
      setCopyResult({ details, message: '未能自动复制，请选择上方信息手动复制。' });
    }
  }

  return (
    <details className="c-workshop-failure-details">
      <summary>诊断信息</summary>
      <pre className="c-workshop-failure-details__text">{details}</pre>
      <Button type="button" size="sm" variant="outline" onClick={() => { void copy(); }}>
        复制诊断信息
      </Button>
      <span className="c-workshop-failure-details__result" role="status">
        {copyResult?.details === details ? copyResult.message : null}
      </span>
    </details>
  );
}
