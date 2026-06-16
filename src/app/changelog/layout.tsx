import { ModalInteractionProvider } from '../../components/ModalInteractionProvider';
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
      {children}
      {modal}
    </ModalInteractionProvider>
  );
}
