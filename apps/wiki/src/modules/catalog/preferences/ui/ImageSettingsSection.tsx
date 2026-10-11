'use client';

import { useId } from 'react';

import { useUserPreferences } from '@/modules/catalog/preferences/client';
import { SettingsToggleRow } from '@daoyuan/ui/account-settings-dialog';

const IMAGE_SETTINGS = [
  {
    key: 'nai',
    label: 'NAI 图片',
    description: '开启后，角色详情中会显示并加载 NAI 标签的图片。',
  },
  {
    key: 'real',
    label: '真人图片',
    description: '开启后，角色详情中会显示并加载真人标签的图片。',
  },
] as const;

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
      {IMAGE_SETTINGS.map((setting) => (
        <SettingsToggleRow
          key={setting.key}
          label={setting.label}
          description={setting.description}
          checked={imagePreferences[setting.key]}
          onCheckedChange={(enabled) => setImagePreference(setting.key, enabled)}
        />
      ))}
    </div>
  );
}
