import type { ComponentPropsWithoutRef } from 'react';

import { ReviewNavigationLink } from './review-navigation-link';

/**
 * Same-page section navigation on the submission detail page. These links only
 * change the section query, so the scroll position must stay where the
 * reviewer left it instead of jumping to the top.
 */
export function ReviewSectionLink(
  props: ComponentPropsWithoutRef<typeof ReviewNavigationLink>,
) {
  return <ReviewNavigationLink {...props} scroll={false} />;
}
