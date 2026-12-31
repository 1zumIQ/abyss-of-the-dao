import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { reportDefect } from '@daoyuan/effect-kit/defect';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { ModalFrame } from '@daoyuan/modal/frame';
import { MarkdownBody } from '@daoyuan/term-popover/body';
import { MarkdownSection } from '@daoyuan/term-popover/markdown';
import { ToastProvider, useToast } from '@daoyuan/ui/toast';
// Real Share surface; share creation is local and makes no network request.
import { SharingClientProvider } from '@daoyuan/sharing/client';
import { ShareButton } from '@daoyuan/sharing/ui';
// Real popularity Popover and store; the spec answers its ranking reads.
import { ApplauseCoreBoundary } from '@daoyuan/applause/client/core-boundary';
import { ApplauseProvider, useApplauseCharacterConsumer } from '@daoyuan/applause/client/provider';
import { ApplauseStatsPopover } from '@daoyuan/applause/ui';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import { isAliasCategory, sharedAliasEntries, sharedLoreAlias } from './wiki-modal-overlays-terms';

// Current v54 ambiguity: Lore 175 mentions 东极青木域, which is both Lore 89 and a 苏琉璃 term.
const characterLink = {
  terms: ['苏琉璃', '东极青木域'],
  href: '/v54/characters/%E8%8B%8F%E7%90%89%E7%92%83',
  target: { kind: 'character' as const, version: 'v54' as const, name: '苏琉璃' },
};
const loreLink = {
  terms: ['东极青木域'],
  href: '/v54/lore/%E7%A7%98%E5%A2%83/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
  target: {
    kind: 'lore' as const,
    version: 'v54' as const,
    entry: { id: 89, category: '秘境' as const, title: '东极青木域' },
  },
};
const shareCharacterName = new URLSearchParams(location.search).get('characterName') ?? '苏琉璃';
const aliasCategory = new URLSearchParams(location.search).get('aliasCategory');
// A Workshop body whose alias two Lore entries share, or the v54 body above.
const body = isAliasCategory(aliasCategory)
  ? {
      sourceKind: 'workshop' as const,
      value: `蓬莱仙岛远在${sharedLoreAlias}之外。`,
      characterLinks: [],
      loreLinks: sharedAliasEntries(aliasCategory).map(({ link }) => link),
    }
  : { sourceKind: 'builtin' as const, value: '蓬莱仙岛远在东极青木域之外。', characterLinks: [characterLink], loreLinks: [loreLink] };
const renderedBody = { content: <MarkdownBody source={body} /> };

function Fixture() {
  const [open, setOpen] = useState(true);
  const [status, setStatus] = useState('');
  const { showToast } = useToast();
  return <main>
    <button type="button">Page behind modal</button>
    <p role="status">{status}</p>
    {open ? <ModalFrame
      ariaLabel="蓬莱仙岛"
      onRequestClose={() => { setOpen(false); setStatus('Detail closed'); }}
      controls={<>
        <ShareButton
          target={{ kind: 'character', name: shareCharacterName, version: 'v54', portrait: 'female' }}
          title={shareCharacterName}
          path={`/v54/characters/${encodeURIComponent(shareCharacterName)}`}
        />
        <button type="button">Favorite</button>
      </>}
    >
      <MarkdownSection
        source={body}
        body={renderedBody}
        onNavigateCharacterLink={(link) => setStatus(`Opened ${link.href}`)}
        onNavigateLoreLink={(link) => setStatus(`Opened ${link.href}`)}
      />
      <button type="button" onClick={() => showToast({
        message: 'Notification dismissed.',
        persistent: true,
        action: { label: 'Undo', onClick: () => setStatus('Undo restored') },
      })}>Dismiss notice</button>
    </ModalFrame> : null}
  </main>;
}

const popularityCharacter = ACTIVE_APPLAUSE_CHARACTERS[0]!;

function PopularityFixture() {
  useApplauseCharacterConsumer(popularityCharacter.characterId);
  return <main style={{ padding: '1rem' }}>
    <ApplauseStatsPopover character={{ id: popularityCharacter.characterId, name: popularityCharacter.name }} />
  </main>;
}

function SharingFixture() {
  const { showToast } = useToast();
  return <SharingClientProvider dependencies={{
    createShare: async () => ({ url: 'https://wiki.example/share/fixture' }),
    formatLinkTitle: (title) => `${title} - Daoyuan WIKI`,
    reportFailure: reportDefect,
    showToast,
    workshopShareEligible: true,
  }}>
    <Fixture />
  </SharingClientProvider>;
}

createRoot(document.getElementById('root')!).render(
  <LocaleProvider initialLocale="en">
    {new URLSearchParams(location.search).has('popularity') ? (
      <ApplauseProvider enableLifecycle={false}>
        <ApplauseCoreBoundary>
          <PopularityFixture />
        </ApplauseCoreBoundary>
      </ApplauseProvider>
    ) : (
      <ToastProvider>
        <SharingFixture />
      </ToastProvider>
    )}
  </LocaleProvider>,
);
