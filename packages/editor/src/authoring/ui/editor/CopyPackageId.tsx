'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { CopyTextButton } from '../components/CopyTextButton';

export interface CopyPackageIdProps {
  packageId: string;
}

/** Monospace package id with a copy-to-clipboard button. */
export function CopyPackageId({ packageId }: CopyPackageIdProps) {
  const translateCopy = useTranslations(messages);
  return (
    <p className="c-ed-heading__id">
      <code className="c-mono c-truncate" title={packageId}>{packageId}</code>
      <CopyTextButton
        className="c-ed-copy"
        label={translateCopy("copypackageid.copyPackageIdentifier")}
        value={packageId}
      />
    </p>
  );
}
