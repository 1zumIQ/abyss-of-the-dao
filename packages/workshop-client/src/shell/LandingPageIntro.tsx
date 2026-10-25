'use client';
import {
  MobileShellChrome,
  type MobileShellMenuRegistration,
} from '@daoyuan/ui/mobile-shell';

import {
  PageIntro,
  type PageIntroProps,
} from '@daoyuan/workshop-client/static-ui';

export function LandingPageIntro({
  mobileMenu,
  ...props
}: Omit<PageIntroProps, 'landing' | 'title'> & {
  title: string;
  mobileMenu?: MobileShellMenuRegistration;
}) {
  return (
    <>
      <MobileShellChrome title={props.title} menu={mobileMenu} />
      <PageIntro {...props} landing />
    </>
  );
}
