import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CharacterRecord } from '../domain/character';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '../domain/preferences';
import { CharacterModalShell } from './CharacterModalShell';
import { UserPreferencesProvider } from './UserPreferencesProvider';

const backMock = jest.fn();
const replaceMock = jest.fn();
const pushMock = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ back: backMock, replace: replaceMock, push: pushMock }),
}));

const lin = {
  id: 1,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: '详细人物:林若悠',
  affiliation: '玉灵宫',
  identity: '玉灵宫圣女',
  position: '',
  gender: '女',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  appearance: '',
  personality: '',
  ability: '空明幻体',
  deeds: '',
  rawText: '相关人物：乔梦玉\n- 功法/能力：空明幻体',
  image: 'fresh-lin.png',
} satisfies CharacterRecord;

const qiao = {
  ...lin,
  id: 2,
  name: '乔梦玉',
  aliases: ['阵天宗宗主'],
  rawText: '乔梦玉',
  image: '',
} satisfies CharacterRecord;

function renderShell() {
  return render(
    <UserPreferencesProvider initialVersion="v51">
      <CharacterModalShell
        character={lin}
        version="v51"
        navigationCharacters={[lin, qiao]}
        shareLanding={undefined}
      />
    </UserPreferencesProvider>,
  );
}

async function waitForPreferenceHydration() {
  await waitFor(() => {
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(JSON.stringify([]));
    expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(JSON.stringify('v51'));
  });
}

describe('CharacterModalShell', () => {
  beforeEach(() => {
    backMock.mockClear();
    replaceMock.mockClear();
    pushMock.mockClear();
    document.body.style.pointerEvents = '';
    window.history.replaceState({}, '', '/v51');
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('renders a dialog and closes the first modal layer with router.back', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderShell();

    expect(screen.getByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(backMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('routes version changes without preserving share query', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      {},
      '',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=frag123xyz&fragment=old',
    );
    renderShell();
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('combobox', { name: '详情版本' }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));

    expect(pushMock).toHaveBeenCalledWith('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    const pushedPath = pushMock.mock.calls.at(-1)?.[0];
    expect(pushedPath).not.toContain('share');
    expect(pushedPath).not.toContain('fragment');
    await waitFor(() => {
      expect(screen.queryByRole('option', { name: '4.9' })).not.toBeInTheDocument();
    });
  });

  it('routes character links to canonical modal paths', async () => {
    const user = userEvent.setup();
    renderShell();
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('button', { name: '乔梦玉' }));

    expect(pushMock).toHaveBeenCalledWith('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');
  });
});
