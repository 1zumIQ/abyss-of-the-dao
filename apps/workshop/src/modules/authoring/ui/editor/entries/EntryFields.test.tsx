/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  createBlankAuthoringDraft,
  createDraftEntry,
} from '@/modules/authoring/domain';
import {
  draftWorldbookEntrySchemaV1,
  worldbookEntrySchemaV1,
  type DraftEntryV1,
} from '@/modules/content/domain';

import {
  DraftMutationCoordinator,
  DraftRevisionConflictError,
  type DraftSectionAdapter,
} from '../../state';

import {
  draftNumberInputError,
  WorldbookFields,
  type WorldbookFieldsHandle,
  type WorldbookFieldsProps,
} from './EntryFields';
import {
  WORLDBOOK_ADVANCED_FIELD_METADATA,
  worldbookAdvancedControlId,
} from './advanced-field-metadata';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab1';
const idPrefix = 'entry-fields-test';

function worldbookContent(): WorldbookFieldsProps['content'] {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Snow'),
    { type: 'worldbook', label: 'Snow lore' },
    {
      entryId: () => entryId,
      regexId: () => '550e8400-e29b-41d4-a716-446655440000',
    },
  );
  const entry = created.draft.entries[created.entryId];
  if (entry?.type !== 'worldbook') throw new TypeError('Expected a Worldbook fixture');

  return {
    ...entry.content.worldbook,
    content: 'Line one\nLine two',
    extensions: {
      ...entry.content.worldbook.extensions,
      delay_until_recursion: 3,
    },
  };
}

function WorldbookHarness({
  initial = worldbookContent(),
  onValue,
}: Readonly<{
  initial?: WorldbookFieldsProps['content'];
  onValue?: (content: WorldbookFieldsProps['content']) => void;
}>) {
  const [content, setContent] = useState(initial);
  return (
    <WorldbookFields
      content={content}
      disabled={false}
      idPrefix={idPrefix}
      onChange={(next) => {
        setContent(next);
        onValue?.(next);
      }}
    />
  );
}

type WorldbookEntryDraft = Extract<DraftEntryV1, { type: 'worldbook' }>;

function worldbookEntryDraft(): WorldbookEntryDraft {
  return {
    type: 'worldbook',
    content: {
      displayName: 'Snow lore',
      images: [],
      worldbook: worldbookContent(),
    },
  };
}

function entryCoordinator(adapter: DraftSectionAdapter<WorldbookEntryDraft>) {
  const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 3 });
  coordinator.register<WorldbookEntryDraft>(`entry:${entryId}`, {
    revision: 3,
    value: worldbookEntryDraft(),
  }, adapter);
  return coordinator;
}

describe('WorldbookFields advanced group summaries', () => {
  it('shows the modified count on groups whose fields differ from defaults', () => {
    const markup = renderToStaticMarkup(
      <WorldbookFields
        content={worldbookContent()}
        disabled={false}
        idPrefix={idPrefix}
        onChange={() => undefined}
      />,
    );

    // delay_until_recursion: 3 使「不延迟」与「递归次数 2」两项偏离默认。
    expect(markup).toContain('2 项已调整');
  });

  it('hides the modified count when every advanced field stays at its default', () => {
    const content = worldbookContent();
    const markup = renderToStaticMarkup(
      <WorldbookFields
        content={{ ...content, extensions: { ...content.extensions, delay_until_recursion: false } }}
        disabled={false}
        idPrefix={idPrefix}
        onChange={() => undefined}
      />,
    );

    expect(markup).not.toContain('项已调整');
  });

  it('keeps the advanced area and each settings group collapsed until requested', () => {
    render(<WorldbookHarness />);

    const advancedSummary = screen.getByText('高级设置').closest('summary');
    const activationSummary = screen.getByText('激活与递归').closest('summary');
    expect(advancedSummary?.parentElement).not.toHaveAttribute('open');
    expect(activationSummary?.parentElement).not.toHaveAttribute('open');

    if (!advancedSummary || !activationSummary) throw new TypeError('Expected settings summaries');
    fireEvent.click(advancedSummary);
    fireEvent.click(activationSummary);

    expect(advancedSummary.parentElement).toHaveAttribute('open');
    expect(activationSummary.parentElement).toHaveAttribute('open');
  });
});

describe('WorldbookFields advanced metadata', () => {
  it('keeps every advanced control linked to its default copy and tucks descriptions into help hints', () => {
    const markup = renderToStaticMarkup(
      <WorldbookFields
        content={worldbookContent()}
        disabled={false}
        idPrefix={idPrefix}
        onChange={() => undefined}
      />,
    );

    for (const [field, metadata] of Object.entries(WORLDBOOK_ADVANCED_FIELD_METADATA)) {
      const controlId = worldbookAdvancedControlId(
        idPrefix,
        field as keyof typeof WORLDBOOK_ADVANCED_FIELD_METADATA,
      );

      expect(controlId).toBe(`${idPrefix}-${metadata.controlSuffix}`);
      expect(markup).toContain(`id="${controlId}"`);
      expect(markup).toContain(`aria-describedby="${controlId}-default"`);
      expect(markup).toContain(`id="${controlId}-default"`);
      expect(markup).toContain(metadata.defaultValue);
      // 说明文案收进 ? popover,不再常驻静态标记。
      expect(markup).not.toContain(metadata.meaning);
      expect(markup).not.toContain(metadata.validRange);
    }

    expect(new Set(
      Object.values(WORLDBOOK_ADVANCED_FIELD_METADATA).map(({ controlSuffix }) => controlSuffix),
    ).size).toBe(Object.keys(WORLDBOOK_ADVANCED_FIELD_METADATA).length);
  });

  it('reveals the meaning and valid range copy inside the help hint popover', async () => {
    vi.stubGlobal('ResizeObserver', class {
      observe() { /* jsdom 无布局,空实现即可。 */ }
      unobserve() { /* jsdom 无布局,空实现即可。 */ }
      disconnect() { /* jsdom 无布局,空实现即可。 */ }
    });
    try {
      render(<WorldbookHarness />);

      fireEvent.click(screen.getByRole('button', { name: '查看随机激活说明' }));

      expect(await screen.findByText(WORLDBOOK_ADVANCED_FIELD_METADATA.useProbability.meaning)).toBeInTheDocument();
      expect(screen.getByText(WORLDBOOK_ADVANCED_FIELD_METADATA.useProbability.validRange)).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('uses the shared Markdown editor for reusable Worldbook content', () => {
    const markup = renderToStaticMarkup(
      <WorldbookFields
        content={worldbookContent()}
        disabled={false}
        idPrefix={idPrefix}
        onChange={() => undefined}
      />,
    );

    expect(markup).toContain('data-language="markdown"');
  });

  it('switches injection content between one source view and one preview view', async () => {
    render(<WorldbookHarness />);

    const viewSwitcher = screen.getByRole('group', { name: '注入内容视图' });
    expect(viewSwitcher).toHaveTextContent('原文');
    expect(viewSwitcher).toHaveTextContent('预览');
    expect(viewSwitcher).not.toHaveTextContent('并排');
    expect(screen.getByRole('button', { name: '原文' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('注入内容')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '预览' }));

    await screen.findByText(/Line one/u);
    expect(screen.getByLabelText('注入内容 Markdown 预览'))
      .toHaveTextContent(/Line one\s+Line two/u);
    expect(screen.queryByLabelText('注入内容')).not.toBeInTheDocument();
  });

  it('returns from preview and focuses source through the owning field handle', async () => {
    const ref = createRef<WorldbookFieldsHandle>();
    render(
      <WorldbookFields
        ref={ref}
        content={worldbookContent()}
        disabled={false}
        idPrefix={idPrefix}
        onChange={() => undefined}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '预览' }));
    await screen.findByLabelText('注入内容 Markdown 预览');

    act(() => ref.current?.focusContent({ line: 2, column: 3 }));

    const source = await screen.findByLabelText('注入内容');
    await waitFor(() => expect(source).toHaveFocus());
    expect(screen.getByRole('button', { name: '原文' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('WorldbookFields insertion position', () => {
  it('selects and retains a non-default insertion position', async () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);

    const position = screen.getByRole('combobox', { name: '插入位置' });
    expect(position).toHaveTextContent('角色定义之前');

    fireEvent.pointerDown(position, {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
    });
    fireEvent.click(await screen.findByRole('option', { name: '指定深度' }));

    expect(current.extensions.position).toBe(4);
    expect(current.position).toBe('after_char');
    expect(position).toHaveTextContent('指定深度');
  });
});

describe('WorldbookFields Tavern activation semantics', () => {
  it('uses the exact Tavern meanings for every secondary-key logic value', () => {
    const markup = renderToStaticMarkup(
      <WorldbookFields
        content={worldbookContent()}
        disabled={false}
        idPrefix={idPrefix}
        onChange={() => undefined}
      />,
    );

    expect(markup).toContain('任一主要 + 任一次要');
    expect(markup).toContain('任一主要，且不同时命中全部次要');
    expect(markup).toContain('任一主要，且不命中任一次要');
    expect(markup).toContain('任一主要 + 全部次要');
  });

  it('keeps constant and vector activation mutually exclusive', () => {
    const initial = worldbookContent();
    initial.extensions.vectorized = true;
    let current = initial;
    render(
      <WorldbookHarness
        initial={initial}
        onValue={(value) => { current = value; }}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: '始终激活' }));
    expect(current.constant).toBe(true);
    expect(current.extensions.vectorized).toBe(false);

    fireEvent.click(screen.getByRole('checkbox', { name: '启用语义匹配' }));
    expect(current.constant).toBe(false);
    expect(current.extensions.vectorized).toBe(true);
  });
});

describe('WorldbookFields Draft numeric input', () => {
  it('writes a non-nullable empty string directly into the Draft value', () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);

    const input = screen.getByRole('textbox', { name: '插入顺序' });
    fireEvent.change(input, { target: { value: '' } });

    expect(current.insertion_order).toBe('');
    expect(input).toHaveValue('');
  });

  it('keeps nullable partial text but restores null when the control is cleared', () => {
    let current = worldbookContent();
    const initial = worldbookContent();
    initial.extensions = { ...initial.extensions, scan_depth: 12 };
    render(<WorldbookHarness initial={initial} onValue={(value) => { current = value; }} />);

    const input = screen.getByRole('textbox', { name: '检查最近几条消息' });
    fireEvent.change(input, { target: { value: '1e' } });
    expect(current.extensions.scan_depth).toBe('1e');

    fireEvent.change(input, { target: { value: '' } });

    expect(current.extensions.scan_depth).toBeNull();
    expect(input).toHaveValue('');
  });

  it('preserves partial and invalid strings while deriving feedback after touch', () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);
    const input = screen.getByRole('textbox', { name: '插入顺序' });

    fireEvent.change(input, { target: { value: '1e' } });
    expect(current.insertion_order).toBe('1e');
    expect(screen.queryByText('请输入整数。')).not.toBeInTheDocument();

    fireEvent.blur(input);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('请输入整数。');
    fireEvent.click(screen.getByRole('button', { name: '查看插入顺序错误' }));
    expect(screen.getByRole('dialog', { name: '插入顺序错误' })).toHaveTextContent('请输入整数。');

    fireEvent.change(input, { target: { value: '12' } });
    expect(current.insertion_order).toBe('12');
    expect(screen.queryByText('请输入整数。')).not.toBeInTheDocument();
  });

  it('keeps Draft decoding permissive while the release gate remains strict', () => {
    const content = {
      ...worldbookContent(),
      insertion_order: '',
      extensions: {
        ...worldbookContent().extensions,
        probability: '1e',
        scan_depth: '',
      },
    };

    expect(draftWorldbookEntrySchemaV1.safeParse(content).success).toBe(true);
    expect(worldbookEntrySchemaV1.safeParse(content).success).toBe(false);
  });

  it('validates canonical integers and configured bounds without mutating their text', () => {
    expect(draftNumberInputError('', { min: 0 })).toBe('请输入整数。');
    expect(draftNumberInputError('-', { min: -1 })).toBe('请输入整数。');
    expect(draftNumberInputError('01', { min: 0 })).toBe('请输入整数。');
    expect(draftNumberInputError('-1', { min: -1, max: 9_999 })).toBeNull();
    expect(draftNumberInputError(10_000, { max: 9_999 }))
      .toBe('请输入不大于 9999 的整数。');
    expect(draftNumberInputError('10000', { max: 9_999 }))
      .toBe('请输入不大于 9999 的整数。');
  });

  it('autosaves and reloads an exact unfinished numeric string', async () => {
    let persisted = worldbookEntryDraft();
    let revision = 3;
    const adapter: DraftSectionAdapter<WorldbookEntryDraft> = {
      load: async () => ({ revision, value: persisted }),
      save: async (value, expectedRevision) => {
        expect(expectedRevision).toBe(revision);
        persisted = value;
        revision += 1;
        return { revision, changed: true };
      },
    };
    const coordinator = entryCoordinator(adapter);
    const sectionId = `entry:${entryId}`;
    const current = coordinator.read<WorldbookEntryDraft>(sectionId).value;
    coordinator.update<WorldbookEntryDraft>(sectionId, {
      ...current,
      content: {
        ...current.content,
        worldbook: { ...current.content.worldbook, insertion_order: '1e' },
      },
    });

    await coordinator.flush(sectionId);

    const reloaded = new DraftMutationCoordinator({ draftId: 'draft-1', revision });
    reloaded.register(sectionId, await adapter.load(), adapter);
    expect(reloaded.read<WorldbookEntryDraft>(sectionId).value.content.worldbook.insertion_order)
      .toBe('1e');
  });

  it('keeps a non-nullable empty numeric string through section navigation', () => {
    const adapter: DraftSectionAdapter<WorldbookEntryDraft> = {
      load: async () => ({ revision: 3, value: worldbookEntryDraft() }),
      save: async (_value, expectedRevision) => ({
        revision: expectedRevision + 1,
        changed: true,
      }),
    };
    const coordinator = entryCoordinator(adapter);
    const sectionId = `entry:${entryId}`;
    const current = coordinator.read<WorldbookEntryDraft>(sectionId).value;
    coordinator.update<WorldbookEntryDraft>(sectionId, {
      ...current,
      content: {
        ...current.content,
        worldbook: { ...current.content.worldbook, insertion_order: '' },
      },
    });
    coordinator.unregister(sectionId);
    coordinator.register(sectionId, { revision: 3, value: worldbookEntryDraft() }, adapter);

    expect(coordinator.read<WorldbookEntryDraft>(sectionId).value.content.worldbook.insertion_order)
      .toBe('');
  });

  it('retains an invalid numeric string when a 409 blocks autosave', async () => {
    const coordinator = entryCoordinator({
      load: async () => ({ revision: 4, value: worldbookEntryDraft() }),
      save: async () => {
        throw new DraftRevisionConflictError();
      },
    });
    const sectionId = `entry:${entryId}`;
    const current = coordinator.read<WorldbookEntryDraft>(sectionId).value;
    coordinator.update<WorldbookEntryDraft>(sectionId, {
      ...current,
      content: {
        ...current.content,
        worldbook: {
          ...current.content.worldbook,
          extensions: {
            ...current.content.worldbook.extensions,
            probability: 'latest',
          },
        },
      },
    });

    await expect(coordinator.flush(sectionId)).rejects.toThrow(DraftRevisionConflictError);
    expect(coordinator.read<WorldbookEntryDraft>(sectionId)).toMatchObject({
      state: 'conflict',
      value: { content: { worldbook: { extensions: { probability: 'latest' } } } },
    });
  });
});
