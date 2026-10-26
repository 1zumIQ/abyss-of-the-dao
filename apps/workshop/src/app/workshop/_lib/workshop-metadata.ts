import type { Metadata } from 'next';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';

import { messages } from '@/app/workshop/_lib/application-messages';

export interface WorkshopMetadataEnvironment {
  publicSiteOrigin?: string;
  runtimeEnvironment?: string;
}

export function resolveWorkshopPublicOrigin(
  value: string | undefined,
): URL | undefined {
  if (!value || value !== value.trim()) return undefined;

  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:'
      || url.origin !== value
      || url.username.length > 0
      || url.password.length > 0
    ) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

export function isWorkshopIndexable(
  environment: WorkshopMetadataEnvironment,
): boolean {
  return environment.runtimeEnvironment === 'production'
    && resolveWorkshopPublicOrigin(environment.publicSiteOrigin) !== undefined;
}

export function createWorkshopRootMetadata(
  environment: WorkshopMetadataEnvironment,
  locale: Locale = DEFAULT_LOCALE,
): Metadata {
  const metadataBase = resolveWorkshopPublicOrigin(environment.publicSiteOrigin);
  const indexable = isWorkshopIndexable(environment);

  return {
    ...(metadataBase ? { metadataBase } : {}),
    // Override inherited iframe policy for native login without cross-site referrers.
    referrer: 'same-origin',
    title: {
      default: translate(messages, locale, 'metadata.workshopName'),
      template: translate(messages, locale, 'metadata.titleTemplate'),
    },
    description: translate(messages, locale, 'metadata.workshopDescription'),
    applicationName: translate(messages, locale, 'metadata.workshopName'),
    robots: indexable
      ? { index: true, follow: true }
      : { index: false, follow: false, noarchive: true },
  };
}

export function createWorkshopPageMetadata(
  environment: WorkshopMetadataEnvironment,
  pathname: string,
  metadata: Pick<Metadata, 'title' | 'description'>,
): Metadata {
  const origin = resolveWorkshopPublicOrigin(environment.publicSiteOrigin);
  return {
    ...metadata,
    ...(origin ? { alternates: { canonical: new URL(pathname, origin) } } : {}),
  };
}
