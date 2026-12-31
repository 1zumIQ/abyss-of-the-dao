import type { Metadata } from 'next';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import { ConsumerExactReleasePage } from '@daoyuan/registry/ui/client/ConsumerExactReleasePage';
import { ConsumerPackagePage } from '@daoyuan/registry/ui/client/ConsumerPackagePage';
import { storedShareOgImagePath } from '@daoyuan/sharing/domain';
import { SharedMessage } from '@daoyuan/sharing/ui';

import { messages } from '@/app/workshop/_lib/application-messages';
import { loadWorkshopShareLanding } from '@/app/workshop/_lib/share-landing';
import {
  createWorkshopPageMetadata,
  WORKSHOP_UNLISTED_METADATA,
  workshopPackagePageText,
  workshopReleasePageText,
} from '@/app/workshop/_lib/workshop-metadata';

import { ExpiredShare } from './ExpiredShare';

interface SharePageProps {
  params: Promise<{ locale: string; id: string }>;
}

// A share holds one person's words until it expires, so no cache keeps its page.
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export function generateMetadata({ params }: SharePageProps): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const { id, locale: routeLocale } = yield* portStep(() => params);
    const locale = parseLocale(routeLocale) ?? DEFAULT_LOCALE;
    const landing = yield* portStep(() => loadWorkshopShareLanding(id));
    const text = landing === null
      ? {
          title: translate(messages, locale, 'sharelanding.expiredTitle'),
          description: translate(messages, locale, 'sharelanding.expiredDescription'),
        }
      : landing.kind === 'package'
        ? workshopPackagePageText(landing.page.data.detail, locale)
        : workshopReleasePageText(landing.page.data.release);
    return {
      ...createWorkshopPageMetadata(
        process.env.PUBLIC_SITE_ORIGIN,
        `/workshop/share/${id}`,
        locale,
        text,
        storedShareOgImagePath(landing?.shareId ?? null),
      ),
      ...WORKSHOP_UNLISTED_METADATA,
    };
  }));
}

export default function WorkshopSharePage({ params }: SharePageProps) {
  return runPromise(Effect.gen(function* () {
    const { id } = yield* portStep(() => params);
    const landing = yield* portStep(() => loadWorkshopShareLanding(id));
    if (landing === null) return <ExpiredShare />;
    return (
      <>
        <div className="l-container">
          <SharedMessage share={{ message: landing.share.message }} />
        </div>
        {landing.kind === 'package' ? (
          <ConsumerPackagePage initialProjection={landing.page} initialCover={landing.cover} packageId={landing.share.packageId} />
        ) : (
          <ConsumerExactReleasePage
            initialProjection={landing.page}
            initialCover={landing.cover}
            packageId={landing.share.packageId}
            version={landing.share.version}
          />
        )}
      </>
    );
  }));
}
