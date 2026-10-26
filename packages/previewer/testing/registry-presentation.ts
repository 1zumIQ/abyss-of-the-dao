import type { Locale } from '@daoyuan/i18n/core';
import {
  presentWorkshopPreviewUiMessage,
  type WorkshopPreviewRegistryFailurePresenter,
  type WorkshopPreviewUiMessage,
} from '@daoyuan/previewer/workshop/session/failure-messages';

/** Tests supply a presenter with visible reason/locale identity, not another copy of Registry's messages. */
export const testRegistryFailurePresenter: WorkshopPreviewRegistryFailurePresenter = (reason, locale) => ({
  title: `Registry failure (${locale})`,
  description: reason ?? 'UNKNOWN',
});

export function presentTestPreviewMessage(message: WorkshopPreviewUiMessage, locale: Locale): string {
  return presentWorkshopPreviewUiMessage(message, locale, testRegistryFailurePresenter);
}
