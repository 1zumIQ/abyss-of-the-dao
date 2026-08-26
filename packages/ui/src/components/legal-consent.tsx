'use client';

import type { ChangeEvent } from 'react';
import { useId } from 'react';

export type LegalDocumentLink = Readonly<{
  kind: string;
  title: string;
  href: string;
}>;

export type LegalDocumentLinksProps = Readonly<{
  documents: readonly LegalDocumentLink[];
  version: string;
}>;

function DocumentLinks({ documents }: Pick<LegalDocumentLinksProps, 'documents'>) {
  return documents.map((document, index) => (
    <span key={document.kind}>
      {index > 0 ? '、' : null}
      <a href={document.href} target="_blank" rel="noopener noreferrer">
        《{document.title}》
      </a>
    </span>
  ));
}

export function LegalDocumentLinks({
  documents,
  version,
}: LegalDocumentLinksProps) {
  return (
    <div className="c-legal-links">
      <span>适用规则（{version} 版）：</span>
      <span><DocumentLinks documents={documents} /></span>
    </div>
  );
}

export type LegalConsentProps = LegalDocumentLinksProps & Readonly<{
  checked: boolean;
  disabled?: boolean;
  onCheckedChange(checked: boolean): void;
}>;

export function LegalConsent({
  checked,
  disabled = false,
  documents,
  version,
  onCheckedChange,
}: LegalConsentProps) {
  const checkboxId = useId();
  const descriptionId = useId();

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onCheckedChange(event.currentTarget.checked);
  };

  return (
    <div className="c-legal-consent">
      <input
        id={checkboxId}
        aria-describedby={descriptionId}
        checked={checked}
        disabled={disabled}
        type="checkbox"
        onChange={handleChange}
      />
      <div id={descriptionId} className="c-legal-consent__copy">
        <label htmlFor={checkboxId}>我已阅读并同意</label>
        <span><DocumentLinks documents={documents} /></span>
        <span>，并知悉该确认同时适用于道渊 WIKI 与 Workshop。</span>
        <small>当前版本：{version}</small>
      </div>
    </div>
  );
}
