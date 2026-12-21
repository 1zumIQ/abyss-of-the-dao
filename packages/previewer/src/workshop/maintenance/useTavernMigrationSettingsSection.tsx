'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { ArrowRightLeft } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useMemo } from 'react';

import type { AccountSettingsSection } from '@daoyuan/ui/account-settings-dialog';
import { useEmbedMode } from '@daoyuan/workshop-client/shell/use-embed-mode';

import type { WorkshopCardManifestLoader } from './maintenance-store';
import { tavernMigrationMessages } from './messages';

function TavernMigrationLoading() {
  const t = useTranslations(tavernMigrationMessages);
  return <p className="c-empty-note" role="status">{t('loading')}</p>;
}

// The bridge client and the Tavern codecs load only when the section opens.
const LazyTavernMigrationSettingsContent = dynamic(
  () => import('./TavernMigrationSection').then(
    (module) => module.TavernMigrationSettingsContent,
  ),
  { ssr: false, loading: TavernMigrationLoading },
);

/**
 * Settings section for inspecting, repairing and migrating Workshop
 * installations. Only a Tavern embed has a bridge, so independent pages get
 * no section and never load its content.
 */
export function useTavernMigrationSettingsSection(
  reportingAvailable: boolean,
  loadCardManifest?: WorkshopCardManifestLoader,
): AccountSettingsSection | null {
  const t = useTranslations(tavernMigrationMessages);
  const embedMode = useEmbedMode();
  return useMemo(() => (embedMode !== 'embed' ? null : {
    id: 'tavern-migration',
    label: t('label'),
    icon: <ArrowRightLeft aria-hidden="true" />,
    eyebrow: t('eyebrow'),
    title: t('title'),
    content: <LazyTavernMigrationSettingsContent loadCardManifest={loadCardManifest} reportingAvailable={reportingAvailable} />,
  }), [embedMode, loadCardManifest, reportingAvailable, t]);
}
