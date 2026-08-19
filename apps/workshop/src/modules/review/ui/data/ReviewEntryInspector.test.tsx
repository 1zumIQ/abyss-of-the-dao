/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ReviewEntryInspector } from './ReviewEntryInspector';

const mocks = vi.hoisted(() => ({
  entryState: {
    data: undefined as unknown,
    error: undefined as unknown,
    mutate: vi.fn(),
  },
}));

vi.mock('./hooks', () => ({
  useReviewSubmissionEntry: () => mocks.entryState,
}));

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';

const section = {
  kind: 'entry' as const,
  entryId,
  type: 'worldbook' as const,
  preview: '',
  sourceByteLength: 2,
  truncated: false,
};

beforeEach(() => {
  mocks.entryState.mutate.mockReset();
  mocks.entryState.data = undefined;
  mocks.entryState.error = undefined;
});

describe('ReviewEntryInspector fetch states', () => {
  it('shows a loading status while the entry content is read', () => {
    const view = render(
      <ReviewEntryInspector section={section} submissionId={submissionId} />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(/正在读取条目内容/u);
    expect(view.container.querySelector(`#review-entry-${entryId}`))
      .not.toBeNull();
  });

  it('offers a retry when the entry read fails', () => {
    mocks.entryState.error = new Error('entry unavailable');
    render(
      <ReviewEntryInspector section={section} submissionId={submissionId} />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/暂时不可用/u);
    fireEvent.click(screen.getByRole('button', { name: '重新读取条目' }));
    expect(mocks.entryState.mutate).toHaveBeenCalledTimes(1);
  });

  it('renders the structured entry view once the raw entry loads', () => {
    mocks.entryState.data = {
      entryId,
      type: 'worldbook',
      content: {
        displayName: '雪原',
        worldbook: {
          id: 0,
          keys: ['snow'],
          secondary_keys: [],
          comment: '',
          content: 'A quiet field of snow.',
          constant: false,
          selective: false,
          insertion_order: 100,
          enabled: true,
          position: 'before_char',
          use_regex: true,
          extensions: {
            position: 0,
            exclude_recursion: false,
            display_index: 0,
            probability: 100,
            useProbability: true,
            depth: 4,
            selectiveLogic: 0,
            outlet_name: '',
            group: '',
            group_override: false,
            group_weight: 100,
            prevent_recursion: false,
            delay_until_recursion: false,
            scan_depth: null,
            match_whole_words: null,
            use_group_scoring: false,
            case_sensitive: null,
            automation_id: '',
            role: 0,
            vectorized: false,
            sticky: null,
            cooldown: null,
            delay: null,
            match_persona_description: false,
            match_character_description: false,
            match_character_personality: false,
            match_character_depth_prompt: false,
            match_scenario: false,
            match_creator_notes: false,
            triggers: [],
            ignore_budget: false,
          },
        },
        images: [],
      },
    };
    render(
      <ReviewEntryInspector section={section} submissionId={submissionId} />,
    );

    expect(screen.getByRole('heading', { name: '雪原' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
