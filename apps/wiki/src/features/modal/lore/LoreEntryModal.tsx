import type { WikiShare } from '@daoyuan/sharing/domain';
import { isLoreEntryShare, loreEntryBodySource, type LoreEntrySource } from '@/features/lore/lore-entry';
import type { BodyLinkSources } from '@/shared/catalog/body-link-sources';
import { renderMarkdownBody } from '@/shared/terms/render-markdown-body';
import type { ModalSurfaceName } from '../modal-surface';
import { ModalSearchHighlightProvider } from '../ModalSearchHighlightProvider';
import { LoreModalShell } from './LoreModalShell';

/** The Modal of a Lore entry of either source, complete in its route's response: intercepted, transported, embedded or shared. */
export function LoreEntryModal({ source, bodyLinks, surface, share }: Readonly<{
  source: LoreEntrySource;
  bodyLinks?: BodyLinkSources;
  surface: ModalSurfaceName;
  /** The share the Modal lands, whose passage the stored body already marks. */
  share?: WikiShare;
}>) {
  return (
    <ModalSearchHighlightProvider>
      <LoreModalShell
        source={source}
        bodyLinks={bodyLinks}
        body={renderMarkdownBody(
          loreEntryBodySource(source, bodyLinks),
          share && isLoreEntryShare(share, source) ? share.fragment : undefined,
        )}
        surface={surface}
      />
    </ModalSearchHighlightProvider>
  );
}
