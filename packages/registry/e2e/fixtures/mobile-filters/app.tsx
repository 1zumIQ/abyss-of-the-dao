import { createRoot } from 'react-dom/client';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { NuqsAdapter } from 'nuqs/adapters/react';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { DirectoryMobileChrome } from '../../../src/ui/client/directory/DirectoryMobileChrome';

function Link({ href, ...props }: MobileShellLinkComponentProps) { return <a href={href} {...props} />; }
createRoot(document.getElementById('root')!).render(
  <LocaleProvider initialLocale={new URLSearchParams(window.location.search).get('locale') === 'zh' ? 'zh' : 'en'}>
  <NuqsAdapter>
    <MobileShell title="Workshop" brand="DaoYuan" tabs={[]} linkComponent={Link}>
      <DirectoryMobileChrome />
    </MobileShell>
  </NuqsAdapter>
  </LocaleProvider>,
);
