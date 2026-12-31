/** @vitest-environment jsdom */

import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import type { OpeningPresetContent } from '@daoyuan/domain/opening/contracts';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { modalMessages } from '@daoyuan/modal/messages';
import { entryFieldLabel, switchLabel } from '@daoyuan/release-presentation/domain/entry-fields';
import { formatDepthRange } from '@daoyuan/release-presentation/domain/format-depth-range';
import { openingModeLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';
import { regexEffectLabel, regexPlacementLabel } from '@daoyuan/release-presentation/domain/regex-facts';
import { worldbookPositionLabels } from '@daoyuan/release-presentation/domain/worldbook-positions';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { uiMessages } from '@daoyuan/ui/messages';
import { fireEvent, render, screen, within } from '@testing-library/react';
import * as Effect from 'effect/Effect';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { EntityEntryModal } from './EntityEntry';
import { EntryChangeModal } from './EntryChanges';
import { OpeningPresetModal } from './OpeningPresetModal';
import { RegexEntryModal } from './RegexEntry';
import { ScriptEntryModal } from './ScriptEntry';

// Shiki colours the code some time after it shows, which plain code does not wait for.
vi.mock('@daoyuan/ui/code-block-highlighter', () => ({ highlightCodeTokens: () => Effect.never }));

const t = (key: keyof typeof releasePresentationMessages.en, parameters?: MessageParameters) => (
  translate(releasePresentationMessages, 'en', key, parameters)
);
const modalT = (key: keyof typeof modalMessages.en) => translate(modalMessages, 'en', key);
const uiT = (key: keyof typeof uiMessages.en) => translate(uiMessages, 'en', key);
const field = (pointer: string) => entryFieldLabel(pointer, 'en');

const frame = { resetKey: 'entry', onClose: () => undefined };

/** The value listed under a fact's term. */
function fact(term: string): HTMLElement | undefined {
  const index = screen.getAllByRole('term').findIndex((element) => element.textContent === term);
  return index === -1 ? undefined : screen.getAllByRole('definition')[index];
}

const viewer = (name: string) => screen.getByRole('group', { name });
/** The code a viewer shows, whole: its colours split it into runs. */
const codeOf = (name: string) => within(viewer(name)).getByRole('code').textContent;
const foldOf = (name: string) => screen.getByText(name).closest('summary')!;

type Worldbook = ComponentProps<typeof EntityEntryModal>['worldbook'];

describe('an entity preview', () => {
  const imageUrl = 'https://workshop-content.example/body.webp';

  function renderEntity({ extensions, ...fields }: Partial<Omit<Worldbook, 'extensions'>> & { extensions?: Partial<Worldbook['extensions']> } = {}) {
    const base = createDymodTestWorldbook();
    render(
      <EntityEntryModal
        {...frame}
        kind="worldbook"
        name="Snow field"
        worldbook={{ ...base, comment: '', ...fields, extensions: { ...base.extensions, ...extensions } }}
        images={[]}
        textImages={[imageUrl]}
        fragmentIdPrefix="entry-"
      />,
    );
  }

  it('shows its switch, flags and every keyword', () => {
    renderEntity({ enabled: false, constant: true, selective: true, keys: ['snow', 'field', 'snow'] });

    for (const badge of [t('deactivate'), field('/worldbook/constant'), field('/worldbook/selective')]) {
      expect(screen.getByText(badge)).toBeVisible();
    }
    const keywords = screen.getByRole('list', { name: t('entry_keyword_count', { value1: '3' }) });
    expect(within(keywords).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['snow', 'field', 'snow']);
  });

  it('states the injection settings on their closed fold and lists them once it opens', () => {
    renderEntity({
      secondary_keys: ['quiet'], comment: 'Only in winter', insertion_order: 120,
      extensions: { position: 0, useProbability: true, probability: 60 },
    });
    const fold = foldOf(t('injection_settings'));
    const position = worldbookPositionLabels('en')[0]!;

    expect(fold).toHaveTextContent([
      position, t('injection_order', { value1: '120' }), t('injection_probability', { value1: '60' }), t('injection_recursive'),
    ].join(' · '));
    expect(screen.queryByText('Only in winter')).not.toBeInTheDocument();

    fireEvent.click(fold);
    expect(fact(field('/worldbook/extensions/position'))).toHaveTextContent(position);
    expect(fact(field('/worldbook/extensions/probability'))).toHaveTextContent('60%');
    expect(fact(field('/worldbook/secondary_keys'))).toHaveTextContent('quiet');
    expect(fact(field('/worldbook/comment'))).toHaveTextContent('Only in winter');

    fireEvent.click(fold);
    expect(fact(field('/worldbook/comment'))).toBeInTheDocument();
  });

  it.each([
    ['depth', 4, { depth: 7 }, '7'],
    ['outlet', 7, { outlet_name: 'north' }, 'north'],
  ])('names the %s its position needs', (_place, position, extensions, detail) => {
    renderEntity({ extensions: { position, ...extensions } });

    expect(foldOf(t('injection_settings'))).toHaveTextContent(`${worldbookPositionLabels('en')[position]} ${detail}`);
  });

  it.each([[false, false], [true, false], [false, true], [true, true]])(
    'is recursive until both protections are set (exclude %s, prevent %s)',
    (exclude, prevent) => {
      renderEntity({ extensions: { exclude_recursion: exclude, prevent_recursion: prevent } });
      const fold = foldOf(t('injection_settings'));

      expect(fold).toHaveTextContent(t(exclude && prevent ? 'injection_not_recursive' : 'injection_recursive'));
      fireEvent.click(fold);
      expect(fact(field('/worldbook/extensions/exclude_recursion'))).toHaveTextContent(switchLabel(exclude, 'en'));
      expect(fact(field('/worldbook/extensions/prevent_recursion'))).toHaveTextContent(switchLabel(prevent, 'en'));
    },
  );

  it('leaves out a comment that repeats the title', () => {
    renderEntity({ comment: 'Snow field' });
    fireEvent.click(foldOf(t('injection_settings')));

    expect(fact(field('/worldbook/comment'))).toBeUndefined();
  });

  it('reads its text as Markdown with allowed images only and no live markup', async () => {
    renderEntity({ content: `## Setting\n\n![shown](${imageUrl})\n\n![hidden](https://example.com/x.webp)\n\n<script>alert(1)</script>` });

    expect(await screen.findByRole('heading', { name: 'Setting' })).toBeVisible();
    expect(screen.getAllByRole('img').map((image) => image.getAttribute('src'))).toEqual([imageUrl]);
    expect(document.querySelector('script')).toBeNull();
  });

  it('keeps a text too dense to draw as Markdown in good time as source', () => {
    renderEntity({ content: '- a\n'.repeat(8 * 1024 + 1) });

    expect(viewer(field('/worldbook/content'))).toBeInTheDocument();
  });

  it('names an entry its template loads without offering to open it', async () => {
    renderEntity({ content: "<%- await getwi(null, '宗门') %>" });

    expect(await screen.findByText('宗门')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /宗门/u })).not.toBeInTheDocument();
  });

  it('shows every line of a long template', async () => {
    renderEntity({ content: `<%= a %>\n${Array.from({ length: 1_200 }, (_, index) => `line ${index + 1}`).join('\n')}` });

    expect(await screen.findByText(/line 1200$/u)).toBeInTheDocument();
  });
});

describe('a Regex preview', () => {
  const regex: ComponentProps<typeof RegexEntryModal>['regex'] = {
    id: '00000000-0000-4000-8000-000000000001',
    scriptName: 'Names',
    disabled: true,
    runOnEdit: true,
    findRegex: '/【(.+?)】(\\d+)/g',
    trimStrings: [],
    replaceString: '<b class="name">$1</b> <span>$2 $3</span>',
    placement: [1, 2],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: 9,
    markdownOnly: true,
    promptOnly: false,
  };
  const renderRegex = (fields: Partial<typeof regex> = {}) => render(<RegexEntryModal {...frame} regex={{ ...regex, ...fields }} />);

  it('states its switch, what it applies to and changes, its depths and when it runs', () => {
    renderRegex();

    expect(screen.getByText(t('disabled_by_default'))).toBeVisible();
    expect(fact(field('/placement'))).toHaveTextContent(([1, 2] as const).map((placement) => regexPlacementLabel(placement, 'en')).join(', '));
    expect(fact(t('regex_affects'))).toHaveTextContent(regexEffectLabel(regex, 'en'));
    expect(fact(t('depth_range'))).toHaveTextContent(formatDepthRange(regex, 'en'));
    expect(fact(field('/runOnEdit'))).toHaveTextContent(t('runs_again'));
  });

  it('shows its whole pattern and replacement and counts the capture groups', () => {
    renderRegex();

    expect(codeOf(field('/findRegex'))).toBe(regex.findRegex);
    expect(viewer(field('/findRegex'))).toHaveTextContent(t('capture_groups', { value1: '2' }));
    expect(codeOf(field('/replaceString'))).toBe(regex.replaceString);
  });

  it('shows a pattern too long to tell its parts apart as plain code', () => {
    renderRegex({ findRegex: '(a)'.repeat(3_000) });

    expect(within(viewer(field('/findRegex'))).getByRole('button', { name: uiT('wrapLines') })).toBeInTheDocument();
    expect(codeOf(field('/findRegex'))).toHaveLength(9_000);
  });

  it('marks the places in the replacement that take a captured group', () => {
    renderRegex();

    // The pattern captures two groups, so `$3` stays text.
    expect(within(viewer(field('/replaceString'))).getAllByRole('mark').map((mark) => mark.textContent)).toEqual(['$1', '$2']);
  });

  it('says that an empty replacement removes the match', () => {
    renderRegex({ replaceString: '' });

    expect(viewer(field('/replaceString'))).toHaveTextContent(t('removes_match'));
  });

  it('opens a minified replacement tidied and gives the author’s text back', async () => {
    const replaceString = `<div class="card">${'<p class="line"><b>$1</b></p>'.repeat(12)}</div>`;
    renderRegex({ replaceString });

    const tidy = await screen.findByRole('button', { name: t('tidy_markup') });
    expect(tidy).toHaveAttribute('aria-pressed', 'true');
    expect(codeOf(field('/replaceString'))).not.toBe(replaceString);

    fireEvent.click(tidy);
    expect(codeOf(field('/replaceString'))).toBe(replaceString);
  });
});

describe('a script preview', () => {
  const code = 'globalThis.__scriptRan = true;\nconsole.log("</script><img src=x onerror=alert(1)>");';
  const script: ComponentProps<typeof ScriptEntryModal>['script'] = {
    name: 'Round counter',
    enabled: false,
    content: code,
    info: '## Usage\n\nPress **Reset**.\n\n![tracker](https://example.com/t.webp)\n\n<b>raw</b>',
    button: { enabled: true, buttons: [{ name: 'Reset', visible: true }, { name: 'Debug', visible: false }] },
    data: { rounds: 3 },
    export_with: { data: true, button: true },
  };
  const renderScript = (fields: Partial<typeof script> = {}) => (
    render(<ScriptEntryModal {...frame} fragmentIdPrefix="script-" script={{ ...script, ...fields }} />)
  );

  it('states its switch and lists its buttons, marking hidden ones', () => {
    renderScript();

    expect(screen.getByText(t('disabled_by_default'))).toBeVisible();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Reset', `Debug · ${t('script_button_hidden')}`]);
  });

  it('reads the author’s notes as Markdown without images or raw HTML', async () => {
    renderScript();

    expect(await screen.findByRole('heading', { name: 'Usage' })).toBeVisible();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByText('raw')?.tagName).not.toBe('B');
  });

  it('shows its code as text without running it', () => {
    renderScript();

    expect(codeOf(field('/content'))).toBe(code.replace('\n', ''));
    // An injected script or frame has no accessible role to query.
    expect(document.querySelector('script, iframe')).toBeNull();
    expect((globalThis as { __scriptRan?: boolean }).__scriptRan).toBeUndefined();
  });

  it('draws its data only once their fold opens', () => {
    renderScript();
    expect(screen.queryByRole('group', { name: 'JSON' })).not.toBeInTheDocument();

    fireEvent.click(foldOf(field('/data')));
    expect(codeOf('JSON')).toContain('"rounds": 3');
  });

  it('leaves out data and settings that say nothing', () => {
    renderScript({ data: {} });

    expect(screen.queryByText(field('/data'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('script_settings'))).not.toBeInTheDocument();
  });

  it('states a setting its author turned off', () => {
    renderScript({ export_with: { data: true, button: false } });

    expect(foldOf(t('script_settings'))).toHaveTextContent(`${t('script_export_buttons')} ${switchLabel(false, 'en')}`);
  });
});

describe('a preview of a change', () => {
  function renderChange(fields: Partial<ComponentProps<typeof EntryChangeModal>>) {
    render(
      <EntryChangeModal
        {...frame}
        kind="worldbook"
        targetName={null}
        targetWork={{ name: 'DaoYuan Core', packageId: 'daoyuan.core' }}
        edits={{}}
        {...fields}
      />,
    );
  }

  it('names the target work and each changed field, without counting a precondition', () => {
    renderChange({ edits: { patch: [
      { op: 'test', path: '/worldbook/enabled', value: true },
      { op: 'add', path: '/worldbook/keys/-', value: '洛璃' },
      { op: 'replace', path: '/worldbook/insertion_order', value: 120 },
    ] } });

    expect(screen.getByRole('dialog', { name: t('changes_an_existing_entry') })).toBeInTheDocument();
    expect(fact(t('target_package'))).toHaveTextContent('DaoYuan Core daoyuan.core');
    expect(fact(t('entry_changes'))).toHaveTextContent(t('entry_change_count', { value1: '2' }));
    const [, added, replaced] = screen.getAllByRole('listitem');
    expect(within(added!).getByRole('heading')).toHaveTextContent(field('/worldbook/keys'));
    expect(added).toHaveTextContent(`${t('change_add')} 洛璃`);
    expect(replaced).toHaveTextContent(`${t('change_replace')} 120`);
  });

  it('says which list item each copy and move takes', () => {
    renderChange({ edits: { patch: [
      { op: 'copy', from: '/worldbook/keys/0', path: '/worldbook/keys/-' },
      { op: 'copy', from: '/worldbook/keys/1', path: '/worldbook/keys/-' },
      { op: 'move', from: '/worldbook/keys/2', path: '/worldbook/keys/0' },
    ] } });

    for (const from of ['/worldbook/keys/0', '/worldbook/keys/1', '/worldbook/keys/2']) {
      expect(screen.getAllByRole('listitem').filter((row) => row.textContent!.endsWith(from))).toHaveLength(1);
    }
  });

  it('has the name of its target when the page knows it', () => {
    renderChange({ targetName: 'Snow field' });

    expect(within(screen.getByRole('dialog', { name: 'Snow field' })).getByText(t('changes_an_existing_entry'))).toBeVisible();
  });

  it('draws a text edit as lines with its version and counts', () => {
    renderChange({ edits: { textPatch: {
      baseVersion: '5.5.0',
      baseHash: `sha256:${'a'.repeat(64)}`,
      diff: '@@ -12,2 +12,3 @@\n 宗主\n-旧阵\n+新阵\n+执事\n',
    } } });

    expect(fact(t('base_version'))).toHaveTextContent('5.5.0');
    expect(screen.getByText('+2')).toBeVisible();
    expect(screen.getByText('−1')).toBeVisible();
    expect(within(viewer(uiT('lineChanges'))).getByText('执事')).toBeVisible();
  });

  it('shows a new value that is code as a source of its own', () => {
    renderChange({ kind: 'script', edits: { patch: [{ op: 'replace', path: '/content', value: 'const rounds = 1;' }] } });

    expect(codeOf(t('changed_value'))).toBe('const rounds = 1;');
  });
});

describe('an opening preset preview', () => {
  const preset: OpeningPresetContent = {
    displayName: 'Moonlit start',
    scope: 'complete',
    values: {
      mode: 'normal',
      protagonist: {
        name: 'Traveler', identity: 'A wandering cultivator',
        techniques: [{ name: 'Frost Sword', type: 'Sword', proficiency: 35, description: 'Slow and cold.' }],
        fortunes: [],
      },
      companions: [],
      opening: { kind: 'generated', scene: 'A moonlit mountain path.' },
    },
  };

  it('states its mode and the facts of each technique', () => {
    render(<OpeningPresetModal {...frame} preset={preset} />);

    expect(screen.getByText(t('full_opening_value_mode', { value1: openingModeLabel('normal', 'en') }))).toBeVisible();
    expect(within(screen.getByRole('article')).getByText(`Sword · ${t('proficiency_value', { value1: '35' })}`)).toBeVisible();
  });

  it('shows its text as written, tags and line ends included', () => {
    const scene = '<details>\nhidden **clue**\n</details>\nlast line';
    render(<OpeningPresetModal {...frame} preset={{ ...preset, scope: 'partial', values: { opening: { kind: 'generated', scene } } }} />);

    expect(screen.getByText(/hidden/u).textContent).toBe(scene);
  });
});

it('names the work, its release and the entries in the details card of a preview', async () => {
  const [entryId, targetEntryId] = ['entry_own', 'entry_target'];
  render(
    <EntryChangeModal
      {...frame}
      kind="regex"
      targetName="Names"
      targetWork={{ name: null, packageId: 'dlc:daoyuan.other' }}
      edits={{}}
      source={{ work: { packageId: 'dlc:daoyuan.snow', name: 'Snow', version: '1.2.0', cover: null }, entryId, targetEntryId }}
    />,
  );
  expect(screen.queryByText(entryId)).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: modalT('entryInfo') }));

  const card = await screen.findByRole('dialog', { name: modalT('entryInfo') });
  for (const text of ['Snow', '1.2.0', entryId, targetEntryId]) expect(within(card).getByText(text)).toBeInTheDocument();
  expect(within(card).getByRole('button', { name: t('copy_value', { value1: t('entry_id') }) })).toBeInTheDocument();
});
