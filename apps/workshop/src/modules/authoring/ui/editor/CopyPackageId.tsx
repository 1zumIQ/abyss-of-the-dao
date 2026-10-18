import { CopyTextButton } from '@/modules/authoring/ui/components/CopyTextButton';

export interface CopyPackageIdProps {
  packageId: string;
}

/** Monospace package id with a copy-to-clipboard button. */
export function CopyPackageId({ packageId }: CopyPackageIdProps) {
  return (
    <p className="c-ed-heading__id">
      <code className="c-mono c-truncate" title={packageId}>{packageId}</code>
      <CopyTextButton
        className="c-ed-copy"
        label="复制技术名称"
        value={packageId}
      />
    </p>
  );
}
