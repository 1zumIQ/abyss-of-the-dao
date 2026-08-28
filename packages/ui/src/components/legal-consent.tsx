'use client';

import type { ChangeEvent } from 'react';
import { useId } from 'react';

export type LegalDocumentLink = Readonly<{
  title: string;
  href: string;
}>;

export type LegalDocumentLinkProps = Readonly<{
  document: LegalDocumentLink;
  version: string;
}>;

function DocumentAnchor({ document }: Pick<LegalDocumentLinkProps, 'document'>) {
  return (
    <a href={document.href} target="_blank" rel="noopener noreferrer">
      《{document.title}》
    </a>
  );
}

export function LegalDocumentLink({
  document,
  version,
}: LegalDocumentLinkProps) {
  return (
    <div className="c-legal-links">
      <span>当前免责声明（{version} 版）：</span>
      <span><DocumentAnchor document={document} /></span>
    </div>
  );
}

export type LegalConsentProps = LegalDocumentLinkProps & Readonly<{
  checked: boolean;
  disabled?: boolean;
  onCheckedChange(checked: boolean): void;
}>;

export function LegalConsent({
  checked,
  disabled = false,
  document,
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
        <span><DocumentAnchor document={document} /></span>
        <span>
          中的服务使用与内容许可条款，并已知悉个人信息处理说明、风险提示和责任边界。依法需要单独同意的处理会另行征求。
        </span>
        <small>本次确认同时适用于道渊 WIKI 与 Workshop。当前版本：{version}</small>
      </div>
    </div>
  );
}
