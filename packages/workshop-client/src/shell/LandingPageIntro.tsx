'use client';
import {
  MobileShellChrome,
  type MobileShellMenuRegistration,
  type MobileShellSearchRegistration,
} from '@daoyuan/ui/mobile-shell';

import {
  PageIntro,
  type PageIntroProps,
} from '@daoyuan/workshop-client/static-ui';

export function LandingPageIntro({
  mobileMenu,
  mobileSearch,
  ...props
}: Omit<PageIntroProps, 'landing' | 'title'> & {
  title: string;
  mobileMenu?: MobileShellMenuRegistration;
  /** The page's search, which the mobile top bar carries in place of the page's own field. */
  mobileSearch?: MobileShellSearchRegistration;
}) {
  return (
    <>
      <MobileShellChrome title={props.title} search={mobileSearch} menu={mobileMenu} />
      <PageIntro {...props} landing />
    </>
  );
}
