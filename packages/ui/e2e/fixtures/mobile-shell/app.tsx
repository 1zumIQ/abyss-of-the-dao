import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowDownAZ,
  ArrowLeft,
  Bell,
  Check,
  BookOpen,
  ClipboardCheck,
  FileWarning,
  House,
  Inbox,
  Settings,
  ShieldCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';

import {
  MobileShell,
  MobileShellChrome,
  MobileShellDock,
  MobileShellDockAction,
  MobileShellFilterMenuActions,
  MobileShellSession,
  MobileShellStatus,
  MobileShellTopBarBack,
  type MobileShellLinkComponentProps,
  type MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';

import './fixture.css';

const parameters = new URLSearchParams(window.location.search);
const scenario = parameters.get('scenario');
const resetDisabled = parameters.has('reset-disabled');
const rootFontSize = parameters.get('root');
// Every slot at once: a host session, a status line, a task in the dock and, after scrolling, Back to top.
const slots = scenario === 'slots' || scenario === 'slots-back';
const withBack = scenario === 'slots-back';
if (rootFontSize) document.documentElement.style.fontSize = `${rootFontSize}px`;

function Link({ href, ...props }: MobileShellLinkComponentProps) {
  return <a {...props} href={href} />;
}

/** Mirrors the Workshop administration menu: six destinations plus the shell footer. */
const administrationItems: readonly MobileShellMenuItem[] = [
  { kind: 'action', key: 'queue', label: 'Review queue', icon: Inbox },
  { kind: 'action', key: 'reports', label: 'Reports', icon: FileWarning },
  { kind: 'action', key: 'audits', label: 'Audits', icon: ClipboardCheck },
  { kind: 'action', key: 'members', label: 'Members', icon: Users },
  { kind: 'action', key: 'policies', label: 'Policies', icon: ShieldCheck },
  { kind: 'action', key: 'catalog', label: 'Catalog', icon: BookOpen },
];

const closeItem: MobileShellMenuItem = { kind: 'action', key: 'close', label: 'Close Workshop', icon: X };

/** Mirrors a Workshop page inside Tavern with a save waiting for confirmation. */
function SlotOccupants() {
  const closeControl = useMemo(() => (
    <button type="button" className="c-mobile-topbar__action" aria-label="Close Workshop"><X aria-hidden="true" /></button>
  ), []);
  return (
    <>
      {withBack ? (
        <MobileShellTopBarBack>
          <a className="c-back-button" href="#directory" aria-label="Back to directory"><ArrowLeft aria-hidden="true" /></a>
        </MobileShellTopBarBack>
      ) : null}
      <MobileShellSession
        control={closeControl}
        menuItem={closeItem}
        status={{ label: 'Tavern connected', tone: 'accent', indicator: true }}
      />
      <MobileShellStatus label="Not saved" tone="warning" indicator />
      <MobileShellDock>
        <MobileShellDockAction icon={<X aria-hidden="true" />}>Cancel</MobileShellDockAction>
        <MobileShellDockAction icon={<Check aria-hidden="true" />} variant="primary">Confirm save</MobileShellDockAction>
      </MobileShellDock>
    </>
  );
}

function App() {
  const [lightMode, setLightMode] = useState(false);
  const [events, setEvents] = useState<readonly string[]>([]);
  const record = (event: string) => setEvents((current) => [...current, event]);

  const footerItems = useMemo<readonly MobileShellMenuItem[]>(() => [
    { kind: 'action', key: 'notifications', label: 'Notifications', icon: Bell, onSelect: () => record('notifications') },
    { kind: 'toggle', key: 'theme', label: 'Light mode', icon: Sun, checked: lightMode, onCheckedChange: setLightMode },
    { kind: 'action', key: 'settings', label: 'Settings', icon: Settings, onSelect: () => record('settings') },
  ], [lightMode]);
  const [query, setQuery] = useState('');
  const search = useMemo(() => ({
    label: 'Search packages',
    value: query,
    onValueChange: (value: string) => {
      setQuery(value);
      record(`query ${value}`);
    },
  }), [query]);
  const menu = useMemo(() => scenario === 'filters'
    ? {
        label: 'Directory filters',
        items: [
          {
            kind: 'custom' as const,
            key: 'filter-actions',
            content: (
              <MobileShellFilterMenuActions
                activeFilterCount={2}
                resetDisabled={resetDisabled}
                onOpenFilters={() => record('open filters')}
                onResetFilters={() => record('reset filters')}
              />
            ),
          },
          {
            kind: 'submenu' as const,
            key: 'sort',
            label: 'Sort',
            icon: ArrowDownAZ,
            items: [
              { key: 'newest', label: 'Newest', checked: true, onSelect: () => record('sort newest') },
              { key: 'name', label: 'Name', onSelect: () => record('sort name') },
            ],
          },
        ],
      }
    : { label: 'Administration', items: administrationItems }, []);

  return (
    <MobileShell
      title="Workshop"
      tabs={[
        { key: 'directory', label: 'Directory', href: '#directory', icon: House },
        { key: 'review', label: 'Review', href: '#review', icon: ClipboardCheck, active: true },
        { key: 'configurations', label: 'Configurations', href: '#configurations', icon: BookOpen },
        { key: 'settings', label: 'Settings', href: '#settings', icon: Settings },
      ]}
      menuFooterItems={footerItems}
      linkComponent={Link}
      navigationLabel="Workshop tabs"
      scrollToTop={slots}
    >
      <MobileShellChrome
        menu={menu}
        search={search}
        title={slots ? 'A package title long enough to need an ellipsis' : undefined}
      />
      {slots ? <SlotOccupants /> : null}
      <main className="c-workshop-main" style={slots ? { minBlockSize: '300vh' } : undefined}>
        <h2>Shared mobile shell preview</h2>
        <ul aria-label="Events">
          {events.map((event, index) => <li key={index}>{event}</li>)}
        </ul>
      </main>
    </MobileShell>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
