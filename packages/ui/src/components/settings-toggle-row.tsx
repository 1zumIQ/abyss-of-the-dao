'use client';

import { useId } from 'react';

export function SettingsToggleRow({
  label,
  id,
  description,
  checked,
  onCheckedChange,
  disabled = false,
  'aria-describedby': describedBy,
}: Readonly<{
  label: string;
  id?: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  'aria-describedby'?: string;
  onCheckedChange: (checked: boolean) => void;
}>) {
  const labelId = useId();
  const descriptionId = useId();

  return (
    <div className="c-settings-toggle">
      <div className="c-settings-toggle__text">
        <span className="c-settings-toggle__label" id={labelId}>{label}</span>
        {description ? <p id={descriptionId} className="c-settings-toggle__description">{description}</p> : null}
      </div>
      <button
        type="button"
        id={id}
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={[description ? descriptionId : undefined, describedBy].filter(Boolean).join(' ') || undefined}
        disabled={disabled}
        className="c-settings-toggle__switch"
        onClick={() => onCheckedChange(!checked)}
      >
        <span className="c-settings-toggle__switch-thumb" aria-hidden="true" />
      </button>
    </div>
  );
}
