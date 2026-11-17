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
  Info,
  Library,
  PenSquare,
  RefreshCw,
  Save,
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
  MobileShellTopBarTool,
  useMobileShellThemeMenuItem,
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
        status={{ label: 'Connected', tone: 'accent', indicator: true }}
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

/*
 * The slot bar boards (MobileBar.dc.html): Configuration in Tavern with a save waiting (TopbarPhoneConfig), a draft
 * whose save failed (TopbarPhoneDraft) and a package page in Tavern with ⋯ open (TopbarPhoneMenu).
 */
const board = parameters.get('board');

function SessionClose({ label }: Readonly<{ label: string }>) {
  const control = useMemo(() => (
    <button type="button" className="c-mobile-topbar__action c-workshop-tavern-control" aria-label={label}>
      <span className="c-workshop-tavern-control__status c-workshop-tavern-control__status--ready" aria-hidden="true" />
      <X aria-hidden="true" />
    </button>
  ), [label]);
  const menuItem = useMemo<MobileShellMenuItem>(() => ({
    kind: 'action',
    key: 'close',
    label: 'Close Workshop',
    ariaLabel: 'Close Workshop',
    icon: X,
    tone: 'accent',
    trailing: <><span className="c-mobile-menu__trailing-dot" aria-hidden="true" />Connected</>,
  }), []);
  const status = useMemo(() => ({ label: 'Connected', shortLabel: 'Connected', tone: 'accent' as const, indicator: true }), []);
  return <MobileShellSession control={control} menuItem={menuItem} status={status} />;
}

function BoardApp() {
  const theme = useMobileShellThemeMenuItem();
  const footer = useMemo<readonly MobileShellMenuItem[]>(() => [
    { kind: 'action', key: 'notifications', label: 'Notifications', icon: Bell, trailing: '3 unread' },
    theme,
    { kind: 'action', key: 'settings', label: 'Settings', icon: Settings },
  ], [theme]);
  const active = board === 'draft' ? 'create' : board === 'config' ? 'configuration' : 'directory';
  const tabs = [
    { key: 'directory', label: 'Directory', href: '#directory', icon: Library },
    { key: 'configuration', label: 'Settings', ariaLabel: 'Local configuration', href: '#configuration', icon: Settings },
    { key: 'create', label: 'Create', href: '#create', icon: PenSquare },
    { key: 'admin', label: 'Admin', href: '#admin', icon: ShieldCheck },
    // The Workshop's separate WIKI destination outside Tavern (?wiki), which the directory boards draw.
    ...(parameters.has('wiki') ? [{ key: 'wiki', label: 'WIKI', href: '#wiki', icon: BookOpen, standalone: true }] : []),
  ].map((tab) => ({ ...tab, active: tab.key === active }));
  const title = board === 'draft' ? '[Draft name]' : board === 'config' ? 'Configuration' : '[Package name]';
  return (
    <MobileShell
      appearance="bar"
      title={title}
      tabs={tabs}
      brandMarkSrc="/daoyuan-logo.png"
      menuBadgeCount={3}
      menuFooterItems={footer}
      linkComponent={Link}
      navigationLabel="Workshop tabs"
      scrollToTop
    >
      {board === 'draft' ? (
        <>
          <MobileShellTopBarBack>
            <a className="c-back-button" href="#drafts" aria-label="Back to creation center"><ArrowLeft aria-hidden="true" /></a>
          </MobileShellTopBarBack>
          <MobileShellTopBarTool>
            <button type="button" className="c-mobile-topbar__action" aria-label="Issues">
              <Info aria-hidden="true" />
              <span className="c-mobile-topbar__action-badge" aria-hidden="true">3</span>
            </button>
          </MobileShellTopBarTool>
          <MobileShellStatus label="Save failed" tone="danger" indicator />
          <MobileShellDock>
            <MobileShellDockAction>Details</MobileShellDockAction>
            <MobileShellDockAction icon={<RefreshCw aria-hidden="true" />} variant="primary">Retry save</MobileShellDockAction>
          </MobileShellDock>
        </>
      ) : null}
      {board === 'config' ? (
        <>
          <SessionClose label="Connected, Close Workshop" />
          <MobileShellDock>
            <MobileShellDockAction icon={<X aria-hidden="true" />}>Cancel</MobileShellDockAction>
            <MobileShellDockAction icon={<Check aria-hidden="true" />} variant="primary">Confirm</MobileShellDockAction>
          </MobileShellDock>
        </>
      ) : null}
      {board === 'menu' ? (
        <>
          <MobileShellTopBarBack>
            <a className="c-back-button" href="#directory" aria-label="Back to directory"><ArrowLeft aria-hidden="true" /></a>
          </MobileShellTopBarBack>
          <SessionClose label="Connected, Close Workshop" />
          <MobileShellDock>
            <MobileShellDockAction icon={<Save aria-hidden="true" />} variant="primary">Save</MobileShellDockAction>
          </MobileShellDock>
        </>
      ) : null}
      <main className="c-workshop-main fixture-board">
        <h2 className="sr-only">Shared mobile shell preview</h2>
        <div className="fixture-board__blocks" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => <div key={index} />)}
        </div>
      </main>
    </MobileShell>
  );
}

createRoot(document.getElementById('root')!).render(board ? <BoardApp /> : <App />);
