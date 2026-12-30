import type { VersionKey } from '@daoyuan/content/versioning';
import type { WikiShare } from '@daoyuan/sharing/domain';
import type { ModalCharacterRouteData } from '@/features/modal/queries/character-projection';
import type { BodyLinkSources } from '@/shared/catalog/body-link-sources';
import { renderMarkdownBody } from '@/shared/terms/render-markdown-body';
import type { ModalSurfaceName } from '../modal-surface';
import { ModalSearchHighlightProvider } from '../ModalSearchHighlightProvider';
import { characterEntryBodySource, isCharacterEntryShare, type CharacterEntry } from './character-entry';
import { CharacterModalShell, MissingCharacterModalShell } from './CharacterModalShell';

type ModalDelivery = Readonly<{
  surface: ModalSurfaceName;
  /** The share the Modal lands, whose passage the stored body already marks. */
  share?: WikiShare;
}>;

/** The Modal of a character of either source, complete in its route's response: intercepted, transported, embedded or shared. */
export function CharacterEntryModal({ entry, bodyLinks, availableVersions, surface, share }: ModalDelivery & Readonly<{
  entry: CharacterEntry;
  bodyLinks?: BodyLinkSources;
  availableVersions?: readonly VersionKey[];
}>) {
  return (
    <ModalSearchHighlightProvider>
      <CharacterModalShell
        entry={entry}
        bodyLinks={bodyLinks}
        body={renderMarkdownBody(
          characterEntryBodySource(entry, bodyLinks),
          share && isCharacterEntryShare(share, entry) ? share.fragment : undefined,
        )}
        availableVersions={availableVersions}
        surface={surface}
      />
    </ModalSearchHighlightProvider>
  );
}

/** A game version's character, or the versions that have it when this one does not. */
export function BuiltinCharacterModal({ data, ...delivery }: ModalDelivery & Readonly<{ data: ModalCharacterRouteData }>) {
  return data.kind === 'missing-in-version' ? (
    <MissingCharacterModalShell
      name={data.canonicalName}
      version={data.version}
      availableVersions={data.versionsWithCharacter}
      aliases={data.aliases}
      surface={delivery.surface}
    />
  ) : (
    <CharacterEntryModal
      {...delivery}
      entry={{ kind: 'builtin', version: data.version, character: data.character }}
      bodyLinks={data.bodyLinks}
      availableVersions={data.versionsWithCharacter}
    />
  );
}
