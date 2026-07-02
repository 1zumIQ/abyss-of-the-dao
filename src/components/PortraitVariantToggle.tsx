import type { PortraitVariant } from '../domain/character';

type PortraitVariantToggleProps = {
  activeVariant: PortraitVariant;
  onChange?: (variant: PortraitVariant) => void;
  className?: string;
};

const PORTRAIT_OPTIONS: Array<{ variant: PortraitVariant; symbol: string; label: string }> = [
  { variant: 'male', symbol: '♂', label: '显示男版立绘' },
  { variant: 'female', symbol: '♀', label: '显示女版立绘' },
];

export function PortraitVariantToggle({
  activeVariant,
  onChange,
  className,
}: PortraitVariantToggleProps) {
  return (
    <div className={['c-portrait-switch', className].filter(Boolean).join(' ')} role="group" aria-label="立绘版本">
      {PORTRAIT_OPTIONS.map((option) => (
        <button
          key={option.variant}
          type="button"
          className="c-portrait-switch__button"
          aria-label={option.label}
          aria-pressed={activeVariant === option.variant}
          title={option.label}
          onMouseDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.stopPropagation();
            onChange?.(option.variant);
          }}
        >
          {option.symbol}
        </button>
      ))}
    </div>
  );
}
