import { useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, Home, X } from 'lucide-react';
import {
  MobileShell,
  MobileShellSession,
  type MobileShellLinkComponentProps,
  type MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';
import { createWorkshopTavernBridgeClient } from '@daoyuan/previewer/workshop/client/tavern-bridge';
import { useSafeAreaOwner } from '@daoyuan/workshop-client/shell/use-embed-mode';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@daoyuan/ui/drawer';

// Only the remote application boundary is replaced. Connection, dismissal,
// mobile chrome and its geometry use the same implementations as Workshop.
const bridge = createWorkshopTavernBridgeClient({ reportingAvailable: false, targetWindow: window });
bridge.connect();

function Link(props: MobileShellLinkComponentProps) {
  return <a {...props} />;
}

const closeMenuItem: MobileShellMenuItem = {
  kind: 'action',
  key: 'close-workshop',
  label: 'Close Workshop',
  icon: X,
  onSelect: () => bridge.dismissModal(),
};
const closeControl = (
  <button type="button" className="c-mobile-topbar__action" aria-label="Close Workshop" onClick={() => bridge.dismissModal()}>
    <X aria-hidden="true" />
  </button>
);

function ContentRows() {
  return Array.from({ length: 24 }, (_, index) => (
    <p key={index} style={{ minBlockSize: '4rem' }}>Configuration content {index + 1}</p>
  ));
}

function ViewportClient() {
  const state = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot);
  const safeAreaOwner = useSafeAreaOwner();
  const [section, setSection] = useState('Configuration');
  const [action, setAction] = useState('');
  const tabs = [
    { key: 'home', label: 'Configuration', href: '#configurations', icon: Home },
    { key: 'library', label: 'Library', href: '#library', icon: BookOpen },
  ];
  return (
    <div className={safeAreaOwner === 'host'
      ? 'c-workshop-shell c-workshop-shell--host-safe-area'
      : 'c-workshop-shell'} onClick={(event) => {
      const anchor = (event.target as Element).closest('a');
      if (anchor) {
        event.preventDefault();
        const library = anchor.hash === '#library';
        window.history.pushState(null, '', library ? '/workshop/library' : '/workshop/configurations');
        setSection(library ? 'Library' : 'Configuration');
      }
    }}>
      <MobileShell title={section} tabs={tabs} linkComponent={Link}>
        <MobileShellSession control={closeControl} menuItem={closeMenuItem} />
        <header className="c-workshop-header">
          <nav aria-label="Desktop navigation">
            {tabs.map((tab) => <a key={tab.key} href={tab.href}>{tab.label}</a>)}
          </nav>
        </header>
        <main className="c-workshop-main">
          <p role="status" aria-label="Connection status">{state.status === 'ready' ? 'Connected to Tavern' : 'Connecting to Tavern'}</p>
          <p>Current section: {section}</p>
          <label>Configuration name<input aria-label="Configuration name" /></label>
          <ContentRows />
          <button type="button" onClick={() => bridge.dismissModal()}>Return to Tavern</button>
          <p aria-live="polite">{action}</p>
          <button type="button" onClick={() => setAction('Final action completed')}>Final action</button>
          <Drawer>
            <DrawerTrigger asChild>
              <button type="button" className="verdictBar" aria-label="Open checks and adjustments">Checks and adjustments</button>
            </DrawerTrigger>
            {/* The geometry of the shared FilterSheet, whose close button takes no name of its own. */}
            <DrawerContent className="c-filter-sheet" overlayClassName="c-filter-sheet__overlay"
              aria-label="Checks and adjustments" closeLabel="Close checks and adjustments">
              <DrawerHeader className="c-filter-sheet__header">
                <DrawerTitle>Checks and adjustments</DrawerTitle>
                <DrawerDescription>View configuration check results.</DrawerDescription>
              </DrawerHeader>
              <div className="c-filter-sheet__body c-scroll-region" data-vaul-no-drag>
                <label>Check notes<input aria-label="Check notes" /></label>
                <ContentRows />
                <button type="button" onClick={() => setAction('Final drawer action completed')}>Final drawer action</button>
                <p aria-live="polite">{action}</p>
              </div>
            </DrawerContent>
          </Drawer>
        </main>
      </MobileShell>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<ViewportClient />);
