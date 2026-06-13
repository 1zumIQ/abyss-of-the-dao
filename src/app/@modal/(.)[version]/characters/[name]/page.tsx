import { notFound, redirect } from 'next/navigation';
import { normalizeVersionKey } from '../../../../../config/versions';
import { characterPath, isCanonicalRouteName } from '../../../../../domain/characterRoute';
import { getCharacterDetailRouteData } from '../../../../../server/character-data';

type ModalCharacterPageParams = {
  version: string;
  name: string;
};

type ModalCharacterPageProps = {
  params: Promise<ModalCharacterPageParams>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ModalCharacterPage({ params }: ModalCharacterPageProps) {
  const { version: rawVersion, name: rawName } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  const routeData = await getCharacterDetailRouteData(version, rawName);
  if (!routeData) notFound();

  if (routeData.matchedBy === 'alias' || !isCanonicalRouteName(rawName, routeData.canonicalName)) {
    redirect(characterPath(version, routeData.canonicalName));
  }

  return (
    <div className="l-modal-backdrop" role="presentation">
      <div className="l-modal-wrapper">
        <section
          className="c-character-modal c-character-modal--state c-character-modal--fg"
          role="dialog"
          aria-modal="true"
          aria-label={routeData.character.name}
        >
          <div className="c-character-modal__content c-character-modal__content--state">
            <section className="c-character-modal__state" role="status" data-tone="muted">
              <p>{routeData.character.name}</p>
            </section>
          </div>
        </section>
      </div>
    </div>
  );
}
