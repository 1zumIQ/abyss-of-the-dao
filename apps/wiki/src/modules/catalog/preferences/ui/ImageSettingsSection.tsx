'use client';

import { useId } from 'react';

import { useUserPreferences } from '@/modules/catalog/preferences/client';
import { SettingsToggleRow } from './SettingsToggleRow';

export function ImageSettingsSection() {
  const titleId = useId();
  const { imagePreferences, setImagePreference } = useUserPreferences();

  return (
    <div aria-labelledby={titleId}>
      <div className="c-settings-dialog__section-heading">
        <div className="c-settings-dialog__section-title">
          <p className="c-settings-dialog__eyebrow">显示偏好</p>
          <div className="c-settings-dialog__section-title-row">
            <h2 id={titleId}>图片设置</h2>
          </div>
        </div>
      </div>
      <SettingsToggleRow
        label="NAI 图片"
        description="开启后，角色详情中会显示并加载 NAI 标签的图片。"
        checked={imagePreferences.nai}
        onCheckedChange={(enabled) => setImagePreference('nai', enabled)}
      />
    </div>
  );
}
