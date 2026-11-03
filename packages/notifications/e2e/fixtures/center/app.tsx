import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LocaleProvider } from '@daoyuan/i18n/react';

import type { NotificationDetails, NotificationSummary } from '../../../src/contracts';
import { NotificationListView } from '../../../src/ui/notification-views';
import NotificationSurface from '../../../src/ui/notification-surface';
import type { NotificationsClient } from '../../../src/ui/use-notifications';
import { NotificationPreview } from '../../../src/administration/ui/notification-preview';

const query = new URLSearchParams(window.location.search);
const mode = query.get('mode') ?? 'list';
const longList = query.has('long');
const imageWidth = Number(query.get('imageWidth') ?? 400);
const imageHeight = Number(query.get('imageHeight') ?? 300);

function schematic(theme: number, image: number) {
  const hue = (theme * 70 + image * 24) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${imageWidth}" height="${imageHeight}"><rect width="100%" height="100%" fill="hsl(${hue} 40% 30%)"/><text x="40" y="${imageHeight / 2}" font-size="64" fill="white">T${theme}-${image}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const summary = (title: string, index: number, activePoll = false): NotificationSummary => ({
  id: `notice-${index}`, title, audience: 'global', pollCount: activePoll ? 1 : 0,
  currentStage: 1, unread: true, participatedPolls: 0, publishedAt: Date.now(), closesAt: activePoll ? Date.now() + 86_400_000 : null,
});
const items = [
  summary('Service update', 0),
  summary('Workshop maintenance: save your work before the scheduled service interruption tonight', 1),
  summary('Choose the next illustration', 2, true),
  ...(longList ? Array.from({ length: 16 }, (_, index) => summary(`Older notice ${index + 1}`, index + 3)) : []),
];
const detail: NotificationDetails = {
  id: 'illustration-poll', title: 'Next illustration theme', audience: 'global', contentRevision: 1,
  currentStage: 1, unread: false, participatedPolls: 0, closesAt: Date.now() + 86_400_000,
  body: 'Review each theme’s example images and schematic, then vote for the next illustration theme.',
  polls: [{
    id: 'theme-poll', question: 'Choose the next illustration theme', type: 'single',
    selectedOptionIds: [], voterCount: 0,
    options: [3, 2, 4, 5].map((count, index) => ({
      id: `theme-${index + 1}`, label: `Theme ${index + 1}`, votes: 0, rank: index + 1,
      images: Array.from({ length: count }, (_, image) => ({
        src: schematic(index + 1, image + 1), alt: `Theme ${index + 1}, image ${image + 1}`,
      })),
    })),
  }],
};

// Only the data transport is replaced. The list, poll, drawer and image dialog
// below are the production components, so their markup cannot drift from tests.
const client: NotificationsClient = {
  items, detail, unreadCount: items.length, countLoaded: true,
  hasMore: false, loading: false, loadingMore: false, error: undefined,
  detailLoading: false, detailError: undefined, authRejected: false,
  loadMore: async () => undefined, refresh: async () => undefined,
  subscribeArrivals: () => () => undefined, canDismiss: () => true, vote: async () => undefined,
  rereadDetail: async () => true, acknowledge: async () => undefined,
  dismiss: async () => undefined, restore: async () => undefined,
};

function Fixture() {
  const itemButtons = useRef(new Map<string, HTMLButtonElement>());
  const [detailId, setDetailId] = useState<string | null>(detail.id);
  const [open, setOpen] = useState(true);
  if (mode === 'authoring-preview') {
    const images = ['portrait', 'landscape'].map((shape) => ({
      src: `https://images.example/${shape}.svg`, alt: `${shape} example`,
    }));
    return <main style={{ width: 'min(42rem,calc(100vw - 2rem))', margin: '2rem auto' }}>
      <NotificationPreview title="Illustration examples" body="" polls={[{
        id: 'examples', question: 'Choose an illustration', type: 'single',
        options: [{ id: 'shapes', label: 'Examples', images }],
      }]} imageText={{ shapes: images.map((image) => image.src).join('\n') }} />
    </main>;
  }
  if (mode !== 'list') {
    return <NotificationSurface client={client} open={open} surface={mode === 'drawer' ? 'mobile' : 'desktop'}
      anchor={null} detailId={detailId} onDetailChange={setDetailId} onOpenChange={setOpen}
      onCloseAutoFocus={(event) => event.preventDefault()} />;
  }
  // The shell isolates list layout from popover anchoring and session ownership.
  return <main style={{ width: 'min(24rem,calc(100vw - 2rem))', margin: '4rem auto' }}>
    <section className={`c-notification-popover${longList ? ' c-notifications c-notifications--drawer' : ''}`} aria-label="Notifications">
      <div className="c-notifications__header"><h1 className="c-notifications__title">Notifications</h1></div>
      <div className="c-notifications__scroll"><NotificationListView client={client} itemButtons={itemButtons} onOpenDetail={() => undefined} /></div>
    </section>
    <button type="button" style={{ marginTop: '1rem' }}>After notifications</button>
  </main>;
}

createRoot(document.getElementById('root')!).render(<LocaleProvider initialLocale="en"><Fixture /></LocaleProvider>);
