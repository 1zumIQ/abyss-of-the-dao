'use client';

import { useId } from 'react';

export function SettingsToggleRow({
  label,
  description,
  checked,
  onCheckedChange,
}: Readonly<{
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}>) {
  const labelId = useId();

  return (
    <div className="c-settings-toggle">
      <div className="c-settings-toggle__text">
        <span className="c-settings-toggle__label" id={labelId}>{label}</span>
        {description ? <p className="c-settings-toggle__description">{description}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        className="c-settings-toggle__switch"
        onClick={() => onCheckedChange(!checked)}
      >
        <span className="c-settings-toggle__switch-thumb" aria-hidden="true" />
      </button>
    </div>
  );
}
