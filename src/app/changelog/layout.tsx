import { ModalInteractionProvider } from '../../components/ModalInteractionProvider';
import { RouteModalCoordinatorProvider } from '../../components/RouteModalCoordinator';
import { getChangelogCharacterNavigationEntries } from '../../server/changelog-navigation';

export default async function ChangelogLayout({
  children,
  modal,
}: {
  children: React.ReactNode;
  modal?: React.ReactNode;
}) {
  const navigationEntries = await getChangelogCharacterNavigationEntries();

  return (
    <ModalInteractionProvider
      initialState={{
        variant: 'changelog',
        closeToPath: '/changelog',
        navigationEntries,
      }}
    >
      <RouteModalCoordinatorProvider>
        {children}
        {modal}
      </RouteModalCoordinatorProvider>
    </ModalInteractionProvider>
  );
}
