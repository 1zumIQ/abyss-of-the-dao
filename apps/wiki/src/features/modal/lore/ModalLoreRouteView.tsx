'use client';

import type { VersionKey } from '@daoyuan/content/versioning';
import { LoreModalShell } from "./LoreModalShell";
import type { ModalLoreRouteData } from '../queries/lore-projection';
import { ModalSearchHighlightProvider } from '../ModalSearchHighlightProvider';

export function ModalLoreRouteView({
  version,
  data,
}: {
  version: VersionKey;
  data: Omit<ModalLoreRouteData, 'version'>;
}) {
  return (
    <ModalSearchHighlightProvider>
      <LoreModalShell
        source={{ kind: 'builtin', version, entry: data.entry }}
        loreEntries={data.loreEntriesForLinks}
        characterLinks={data.characterLinks}
        surface="default"
      />
    </ModalSearchHighlightProvider>
  );
}
