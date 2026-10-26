import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

import {
  ChangelogTimeline,
  type ChangelogItem,
} from '@/app/[locale]/(route-modal)/changelog/_components/ChangelogTimeline';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorStateProvider } from '@/features/modal/navigation/RouteModalCoordinator';
import { createFixtureAppRouter } from '../../../../workshop/tooling/browser-fixtures/fixture-app-router';

import '@daoyuan/ui/tokens.css';
import '@/app/[locale]/(route-modal)/changelog/_components/changelog.css';

const kind = new URLSearchParams(window.location.search).get('kind');
const portrait = {
  url: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="240" height="360"%3E%3Crect width="240" height="360" fill="slateblue"/%3E%3C/svg%3E',
  width: 240,
  height: 360,
};
const characters = Array.from({ length: 140 }, (_, index) => ({
  name: `Character ${index + 1}`,
  gender: 'Female',
  realm: 'Foundation',
  realmTier: '1',
  affiliation: 'Mountain archive',
  portrait,
  settings: [],
  textUpdatedFields: ['description'],
}));
const items: ChangelogItem[] = [{
  version: 'v53',
  label: '5.3',
  added: kind === 'added' ? characters : [],
  updated: kind === 'updated' ? characters : [],
  removed: [],
}];

createRoot(document.getElementById('root')!).render(
  <AppRouterContext.Provider value={createFixtureAppRouter('changelog-virtualization')}>
    <ModalInteractionProvider>
      <RouteModalCoordinatorStateProvider>
        <ChangelogTimeline items={items} />
      </RouteModalCoordinatorStateProvider>
    </ModalInteractionProvider>
  </AppRouterContext.Provider>,
);
