'use client';

import { DocumentLink } from '@daoyuan/ui/document-link';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { defineMessages } from '@daoyuan/i18n/core';
import type { ChangeEvent } from 'react';
import { useId } from 'react';

const legalConsentMessages = defineMessages({
  en: {
    accept: 'I have read and agree to ',
    disclosure: '.',
    version: 'Version {version}',
  },
  zh: {
    accept: '我已阅读并同意',
    disclosure: '。',
    version: '版本：{version}',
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
    <DocumentLink href={document.href} target="_blank" rel="noopener noreferrer">
      {locale === 'zh' ? `《${document.title}》` : document.title}
    </DocumentLink>
  );
}

export function LegalDocumentLink({
  document,
  version,
}: LegalDocumentLinkProps) {
  const t = useTranslations(legalConsentMessages);
  return (
    <div className="c-legal-links">
      <span><DocumentAnchor document={document} /></span>
      <span>{t('version', { version })}</span>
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
  const labelId = `${checkboxId}-label`;
  const documentId = `${checkboxId}-document`;
  const suffixId = `${checkboxId}-suffix`;
  const descriptionId = `${checkboxId}-version`;

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onCheckedChange(event.currentTarget.checked);
  };

  return (
    <div className="c-legal-consent">
      <input
        id={checkboxId}
        aria-labelledby={`${labelId} ${documentId} ${suffixId}`}
        aria-describedby={descriptionId}
        checked={checked}
        disabled={disabled}
        type="checkbox"
        onChange={handleChange}
      />
      <div className="c-legal-consent__copy">
        <label id={labelId} htmlFor={checkboxId}>{t('accept')}</label>
        <span id={documentId}><DocumentAnchor document={document} /></span>
        <span id={suffixId}>{t('disclosure')}</span>
        <small id={descriptionId}>{t('version', { version })}</small>
      </div>
    </div>
  );
}
