'use client';

type TextAvatarProps = Readonly<{
  alt: string;
  text?: string;
  className?: string;
}>;

export function TextAvatar({ alt, text, className }: TextAvatarProps) {
  return (
    <div
      className={['c-text-avatar', className].filter(Boolean).join(' ')}
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : 'true'}
    >
      {text ?? alt.trim().slice(0, 2)}
    </div>
  );
}
