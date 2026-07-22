import { cn } from '@daoyuan/ui/cn';

export type LocalPreviewStatusPointTone = 'positive' | 'negative' | 'neutral';

export interface LocalPreviewStatusPointProps {
  label: string;
  tone: LocalPreviewStatusPointTone;
  className?: string;
  decorative?: boolean;
}

export function LocalPreviewStatusPoint({
  label,
  tone,
  className,
  decorative = false,
}: LocalPreviewStatusPointProps) {
  return (
    <span
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : label}
      className={cn(className)}
      data-tone={tone}
      role={decorative ? undefined : 'img'}
      title={decorative ? undefined : label}
    />
  );
}
