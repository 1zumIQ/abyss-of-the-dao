'use client';

import {
  MobileShellChrome,
  type MobileShellMenuRegistration,
} from '@daoyuan/ui/mobile-shell';

import {
  PageIntro,
  type PageIntroProps,
} from '@/modules/shell/static-ui';

export function WorkshopLandingPageIntro({
  mobileMenu,
  ...props
}: Omit<PageIntroProps, 'landing'> & { mobileMenu?: MobileShellMenuRegistration }) {
  return (
    <>
      <MobileShellChrome title={props.title} menu={mobileMenu} />
      <PageIntro {...props} landing />
    </>
  );
}
