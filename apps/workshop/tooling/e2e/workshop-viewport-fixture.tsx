import { useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, Home } from 'lucide-react';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';
import { createWorkshopTavernBridgeClient } from '@/modules/local-preview/client/tavern-bridge';
import '@daoyuan/ui/mobile-shell.css';

// Only the remote application boundary is replaced. Connection, dismissal,
// mobile chrome and its geometry use the same implementations as Workshop.
const bridge = createWorkshopTavernBridgeClient({ targetWindow: window });
bridge.connect();

function Link(props: MobileShellLinkComponentProps) {
  return <a {...props} />;
}

function ViewportClient() {
  const state = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot);
  const [section, setSection] = useState('配置');
  const tabs = [
    { key: 'home', label: '配置', href: '#configurations', icon: Home },
    { key: 'library', label: '资料', href: '#library', icon: BookOpen },
  ];
  return (
    <div onClick={(event) => {
      const anchor = (event.target as Element).closest('a');
      if (anchor) setSection(anchor.hash === '#library' ? '资料' : '配置');
    }}>
      <MobileShell title={section} tabs={tabs} linkComponent={Link}>
        <header className="c-workshop-header">
          <nav aria-label="桌面导航">
            {tabs.map((tab) => <a key={tab.key} href={tab.href}>{tab.label}</a>)}
          </nav>
        </header>
        <main className="c-workshop-main">
          <p role="status">{state.status === 'ready' ? '已连接酒馆' : '正在连接酒馆'}</p>
          <p>当前栏目：{section}</p>
          <button type="button" onClick={() => bridge.dismissModal()}>返回酒馆</button>
        </main>
      </MobileShell>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<ViewportClient />);
