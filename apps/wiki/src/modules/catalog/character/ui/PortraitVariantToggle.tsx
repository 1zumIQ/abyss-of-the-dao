import type { PortraitVariant } from '@daoyuan/catalog/character/domain';

type PortraitVariantToggleProps = {
  activeVariant: PortraitVariant;
  onChange?: (variant: PortraitVariant) => void;
  className?: string;
};

const PORTRAIT_OPTIONS: Array<{ variant: PortraitVariant; symbol: string }> = [
  { variant: 'male', symbol: '♂' },
  { variant: 'female', symbol: '♀' },
];

export function PortraitVariantToggle({
  activeVariant,
  onChange,
  className,
}: PortraitVariantToggleProps) {
  const isFemaleActive = activeVariant === 'female';
  const nextVariant: PortraitVariant = isFemaleActive ? 'male' : 'female';
  const title = isFemaleActive ? '切换到男版立绘' : '切换到女版立绘';

  return (
    <button
      type="button"
      className={['c-portrait-switch', className].filter(Boolean).join(' ')}
      role="switch"
      aria-label="使用女版立绘"
      aria-checked={isFemaleActive}
      title={title}
      onMouseDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onChange?.(nextVariant);
      }}
    >
      {PORTRAIT_OPTIONS.map((option) => (
        <span
          key={option.variant}
          className="c-portrait-switch__button"
          data-active={(isFemaleActive ? 'female' : 'male') === option.variant ? 'true' : undefined}
          aria-hidden="true"
        >
          {option.symbol}
        </span>
      ))}
    </button>
  );
}
