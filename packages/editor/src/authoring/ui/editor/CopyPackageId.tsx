'use client';
import { workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { CopyTextButton } from '../components/CopyTextButton';

export interface CopyPackageIdProps {
  packageId: string;
}

/** The package's own name, with a button that copies its whole ID. */
export function CopyPackageId({ packageId }: CopyPackageIdProps) {
  const translateCopy = useTranslations(messages);
  return (
    <p className="c-ed-heading__id">
      <code className="c-mono c-truncate" title={packageId}>{workshopPackageLocalNameOf(packageId)}</code>
      <CopyTextButton
        className="c-ed-copy"
        label={translateCopy("copypackageid.copyPackageIdentifier")}
        value={packageId}
      />
    </p>
  );
}
