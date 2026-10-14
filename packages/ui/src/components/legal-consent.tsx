'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { defineMessages } from '@daoyuan/i18n/core';
import type { ChangeEvent } from 'react';
import { useId } from 'react';

const legalConsentMessages = defineMessages({
  en: {
    documents: 'Current terms and notices (version {version}):',
    accept: 'I have read and agree to ',
    disclosure: ', including its service use and content license terms, and acknowledge its personal information notice, risk disclosures and liability limits.',
    version: 'Current version: {version}',
  },
  zh: {
    documents: '当前协议与声明（{version} 版）：',
    accept: '我已阅读并同意',
    disclosure: '中的服务使用与内容许可条款，并已知悉个人信息处理说明、风险提示和责任边界。',
    version: '当前版本：{version}',
  },
});

export type LegalDocumentLink = Readonly<{
  title: string;
  href: string;
}>;

export type LegalDocumentLinkProps = Readonly<{
  document: LegalDocumentLink;
  version: string;
}>;

function DocumentAnchor({ document }: Pick<LegalDocumentLinkProps, 'document'>) {
  const { locale } = useLocale();
  return (
    <a href={document.href} target="_blank" rel="noopener noreferrer">
      {locale === 'zh' ? `《${document.title}》` : document.title}
    </a>
  );
}

export function LegalDocumentLink({
  document,
  version,
}: LegalDocumentLinkProps) {
  const t = useTranslations(legalConsentMessages);
  return (
    <div className="c-legal-links">
      <span>{t('documents', { version })}</span>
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
  const t = useTranslations(legalConsentMessages);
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
        <label htmlFor={checkboxId}>{t('accept')}</label>
        <span><DocumentAnchor document={document} /></span>
        <span>
          {t('disclosure')}
        </span>
        <small>{t('version', { version })}</small>
      </div>
    </div>
  );
}
