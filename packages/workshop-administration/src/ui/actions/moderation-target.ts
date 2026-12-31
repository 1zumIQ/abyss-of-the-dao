import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { translate, type Locale } from '@daoyuan/i18n/core';

import { messages } from '../work-messages';
import { messages as sharedMessages } from '../shared-messages';

/** A work as a moderation dialog names it: the facts a Works row already shows. */
export type ModerationWork = Readonly<{
  title: string;
  /** Null for official DLC, which has no publisher. */
  publisherName: string | null;
  packageType: WorkshopPackageType;
  latestVersion: string;
  releaseCount: number;
}>;

/** Who a work belongs to: "by 清风", or "Official" for DLC. */
export function moderationWorkOwner(
  work: Pick<ModerationWork, 'publisherName'>,
  locale: Locale,
): string {
  return work.publisherName === null
    ? translate(messages, locale, 'moderationtarget.official')
    : translate(messages, locale, 'moderationtarget.byPublisher', { name: work.publisherName });
}

/** The work's line on a target card: "by 清风 · Mod · v0.9.4 · 12 versions". */
export function moderationWorkContext(work: ModerationWork, locale: Locale): string {
  return translate(messages, locale, 'moderationtarget.workContext', {
    owner: moderationWorkOwner(work, locale),
    type: translate(sharedMessages, locale, work.packageType === 'dlc' ? 'packagegovernance.dlc' : 'packagegovernance.mod'),
    version: work.latestVersion,
    versions: work.releaseCount === 1
      ? translate(messages, locale, 'moderationtarget.versionCountOne')
      : translate(messages, locale, 'moderationtarget.versionCount', { count: work.releaseCount }),
  });
}
