import type {
  LocalPreviewNoVerdictReason,
} from '@/modules/local-preview/domain';

export type LocalPreviewNoVerdictPresentationV1 = Readonly<{
  title: string;
  description: string;
}>;

export function presentation(
  title: string,
  description: string,
): LocalPreviewNoVerdictPresentationV1 {
  return Object.freeze({ title, description });
}

export const localPreviewNoVerdictPresentationV1 = Object.freeze({
  checking: presentation("Checking", "Please wait; results update automatically."),
  'pending-card-context': presentation(
    "Select a character card",
    "Select one to check installed extensions and active components.",
  ),
  'unsupported-card': presentation(
    "Compatibility cannot be checked yet",
    "Recognized content can still be viewed.",
  ),
  'package-release-not-in-snapshot': presentation(
    "Installed version not found",
    "Refresh the page and select the character card again.",
  ),
  'snapshot-expired': presentation(
    "Current preview expired",
    "Refresh the page and select the character card again.",
  ),
  cancelled: presentation("Checks cancelled", "The previous result is retained."),
  'network-incomplete': presentation(
    "Checks incomplete",
    "Some content failed to load. Retry.",
  ),
  'client-profile-limit-exceeded': presentation(
    "Too much content",
    "The current browser cannot complete all checks at once.",
  ),
  'resolution-incomplete': presentation(
    "This adjustment was not applied",
    "Plan checks did not finish. Check again and report persistent failures.",
  ),
  'closure-incomplete': presentation(
    "Some content remains unconfirmed",
    "Retry later.",
  ),
}) satisfies Readonly<Record<
  LocalPreviewNoVerdictReason,
  LocalPreviewNoVerdictPresentationV1
>>;
