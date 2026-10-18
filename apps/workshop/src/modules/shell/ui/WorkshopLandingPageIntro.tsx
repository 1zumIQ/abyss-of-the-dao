'use client';

import { MobileShellChrome } from '@daoyuan/ui/mobile-shell';

import {
  PageIntro,
  type PageIntroProps,
} from '@/modules/shell/static-ui';

export function WorkshopLandingPageIntro(props: Omit<PageIntroProps, 'landing'>) {
  return (
    <>
      <MobileShellChrome title={props.title} />
      <PageIntro {...props} landing />
    </>
  );
}
