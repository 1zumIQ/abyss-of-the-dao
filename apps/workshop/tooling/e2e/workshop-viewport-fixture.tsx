import { useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, Home } from 'lucide-react';
import {
  MobileShell,
  MobileShellTopBarActions,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';
import { createWorkshopTavernBridgeClient } from '@/modules/local-preview/client/tavern-bridge';
import { useWorkshopSafeAreaOwner } from '@/modules/shell/ui/useWorkshopEmbedMode';
import {
  WorkshopDrawer, WorkshopDrawerTrigger, WorkshopDrawerContent,
  WorkshopDrawerTitle, WorkshopDrawerDescription,
  WorkshopOverlayHeader, WorkshopOverlayBody,
} from '@/modules/shell/ui/WorkshopOverlay';

// Only the remote application boundary is replaced. Connection, dismissal,
// mobile chrome and its geometry use the same implementations as Workshop.
const bridge = createWorkshopTavernBridgeClient({ targetWindow: window });
bridge.connect();

function Link(props: MobileShellLinkComponentProps) {
  return <a {...props} />;
}

function ContentRows() {
  return Array.from({ length: 24 }, (_, index) => (
    <p key={index} style={{ minBlockSize: '4rem' }}>配置内容 {index + 1}</p>
  ));
}

function ViewportClient() {
  const state = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot);
  const safeAreaOwner = useWorkshopSafeAreaOwner();
  const [section, setSection] = useState('配置');
  const [action, setAction] = useState('');
  const tabs = [
    { key: 'home', label: '配置', href: '#configurations', icon: Home },
    { key: 'library', label: '资料', href: '#library', icon: BookOpen },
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
        setSection(library ? '资料' : '配置');
      }
    }}>
      <MobileShell title={section} tabs={tabs} linkComponent={Link}>
        <MobileShellTopBarActions>
          <button type="button" aria-label="关闭工坊" onClick={() => bridge.dismissModal()}>关闭</button>
        </MobileShellTopBarActions>
        <header className="c-workshop-header">
          <nav aria-label="桌面导航">
            {tabs.map((tab) => <a key={tab.key} href={tab.href}>{tab.label}</a>)}
          </nav>
        </header>
        <main className="c-workshop-main">
          <p role="status" aria-label="连接状态">{state.status === 'ready' ? '已连接酒馆' : '正在连接酒馆'}</p>
          <p>当前栏目：{section}</p>
          <label>配置名称<input aria-label="配置名称" /></label>
          <ContentRows />
          <button type="button" onClick={() => bridge.dismissModal()}>返回酒馆</button>
          <p aria-live="polite">{action}</p>
          <button type="button" onClick={() => setAction('末项操作完成')}>末项操作</button>
          <WorkshopDrawer>
            <WorkshopDrawerTrigger asChild>
              <button type="button" className="drawerHandle" aria-label="打开检查与调整">检查与调整</button>
            </WorkshopDrawerTrigger>
            <WorkshopDrawerContent side="bottom" aria-label="检查与调整" closeLabel="关闭检查与调整">
              <WorkshopOverlayHeader>
                <WorkshopDrawerTitle>检查与调整</WorkshopDrawerTitle>
                <WorkshopDrawerDescription>查看配置检查结果。</WorkshopDrawerDescription>
              </WorkshopOverlayHeader>
              <WorkshopOverlayBody>
                <label>检查备注<input aria-label="检查备注" /></label>
                <ContentRows />
                <button type="button" onClick={() => setAction('抽屉末项操作完成')}>抽屉末项操作</button>
                <p aria-live="polite">{action}</p>
              </WorkshopOverlayBody>
            </WorkshopDrawerContent>
          </WorkshopDrawer>
        </main>
      </MobileShell>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<ViewportClient />);
