'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';
import { SettingsToggleRow } from '@daoyuan/ui/account-settings-dialog';

const IMAGE_SETTINGS = [
  {
    key: 'nai',
    label: 'naiImages',
    description: 'naiImagesDescription',
  },
  {
    key: 'real',
    label: 'photographicImages',
    description: 'photographicImagesDescription',
  },
] as const;

export function useImageSettingsSectionMetadata() {
  const t = useTranslations(messages);
  return {
    eyebrow: t('displayPreferences'),
    title: t('imageSettings'),
  } as const;
}

export function ImageSettingsSection() {
  const t = useTranslations(messages);
  const { imagePreferences, setImagePreference } = useUserPreferences();

  return (
    <div className="c-settings-rows">
      {IMAGE_SETTINGS.map((setting) => (
        <SettingsToggleRow
          key={setting.key}
          label={t(setting.label)}
          description={t(setting.description)}
          checked={imagePreferences[setting.key]}
          onCheckedChange={(enabled) => setImagePreference(setting.key, enabled)}
        />
      ))}
    </div>
  );
}
