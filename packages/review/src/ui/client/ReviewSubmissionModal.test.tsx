/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type {
  ReviewSubmissionEntryRawTransport,
} from '@daoyuan/review/domain';

import {
  ReviewSubmissionModal,
  type ReviewSubmissionModalDetail,
} from './ReviewSubmissionModal';

// Complete Worldbook entity with required fields, matching the entries.test.ts fixture shape.
const worldbookRaw: ReviewSubmissionEntryRawTransport = {
  contentVersion: 2,
  entryId: 'entry_worldbook_1',
  type: 'worldbook',
  content: {
    displayName: '雪原世界书',
    worldbook: {
      id: 12,
      keys: ['雪原'],
      secondary_keys: [],
      comment: '',
      content: '正文内容',
      constant: false,
      selective: false,
      insertion_order: 10,
      enabled: true,
      position: 'before_char',
      use_regex: true,
      extensions: {
        position: 0,
        exclude_recursion: true,
        display_index: 0,
        probability: 100,
        useProbability: false,
        depth: 4,
        selectiveLogic: 0,
        outlet_name: '',
        group: '',
        group_override: false,
        group_weight: 100,
        prevent_recursion: true,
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

const regexRaw: ReviewSubmissionEntryRawTransport = {
  contentVersion: 2,
  entryId: 'entry_regex_1',
  type: 'regex',
  content: {
    id: '01890d57-0000-4000-8000-000000000001',
    scriptName: '修饰脚本',
    disabled: false,
    runOnEdit: false,
    findRegex: '/a/g',
    trimStrings: [],
    replaceString: 'b',
    placement: [1],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    markdownOnly: true,
    promptOnly: false,
  },
};

const scriptRaw: ReviewSubmissionEntryRawTransport = {
  contentVersion: 2,
  entryId: 'entry_script_1',
  type: 'script',
  content: {
    name: '回合计数',
    enabled: false,
    content: 'export const rounds = 0;',
    info: '',
    button: { enabled: true, buttons: [{ name: '重置', visible: true }] },
    data: {},
    export_with: { data: true, button: true },
  },
};

const invalidRaw: ReviewSubmissionEntryRawTransport = {
  contentVersion: 2,
  entryId: 'entry_invalid_1',
  type: 'worldbook',
  content: { unexpected: 'shape' },
};

describe('ReviewSubmissionModal', () => {
  it('renders a worldbook entry as the shared media modal with recursion badges', () => {
    render(
      <ReviewSubmissionModal
        assetPreviewById={new Map()}
        detail={{
          kind: 'entry',
          entryId: worldbookRaw.entryId,
          raw: worldbookRaw,
        } satisfies ReviewSubmissionModalDetail}
        failed={false}
        onClose={() => {}}
        onRetry={() => {}}
        submissionId="01890d57-02d8-7cc1-98a1-123456789a01"
        title="雪原世界书"
      />,
    );

    expect(screen.getByRole('dialog', { name: '雪原世界书' })).toBeInTheDocument();
    expect(screen.getByText("Recursion disabled")).toBeInTheDocument();
    expect(screen.getByText('正文内容')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Open complete entry JSON" })).toHaveAttribute(
      'href',
      expect.stringContaining('/entries/entry_worldbook_1'),
    );
  });

  it('renders a regex entry as a structured source modal', () => {
    render(
      <ReviewSubmissionModal
        assetPreviewById={new Map()}
        detail={{
          kind: 'entry',
          entryId: regexRaw.entryId,
          raw: regexRaw,
        } satisfies ReviewSubmissionModalDetail}
        failed={false}
        onClose={() => {}}
        onRetry={() => {}}
        submissionId="01890d57-02d8-7cc1-98a1-123456789a01"
        title="修饰脚本"
      />,
    );

    expect(screen.getByRole('dialog', { name: '修饰脚本' })).toBeInTheDocument();
    expect(screen.getByText("Find Regex")).toBeInTheDocument();
    expect(screen.getByText('/a/g')).toBeInTheDocument();
  });

  it('renders a script entry as an inert structured modal', () => {
    const view = render(
      <ReviewSubmissionModal
        assetPreviewById={new Map()}
        detail={{
          kind: 'entry',
          entryId: scriptRaw.entryId,
          raw: scriptRaw,
        } satisfies ReviewSubmissionModalDetail}
        failed={false}
        onClose={() => {}}
        onRetry={() => {}}
        submissionId="01890d57-02d8-7cc1-98a1-123456789a01"
        title="entry_script_1"
      />,
    );

    expect(screen.getByRole('dialog', { name: '回合计数' })).toBeInTheDocument();
    expect(screen.getByText('Tavern Helper script')).toBeInTheDocument();
    expect(screen.getByText('Disable')).toBeInTheDocument();
    expect(screen.getByText('export const rounds = 0;').tagName).toBe('CODE');
    expect(screen.getByText('重置')).toBeInTheDocument();
    expect(view.container.ownerDocument.querySelector('iframe, script')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open complete entry JSON' }))
      .toHaveAttribute('href', expect.stringContaining('/entries/entry_script_1'));
  });

  it('falls back to the read-only entry view when the content does not match the schema', () => {
    render(
      <ReviewSubmissionModal
        assetPreviewById={new Map()}
        detail={{
          kind: 'entry',
          entryId: invalidRaw.entryId,
          raw: invalidRaw,
        } satisfies ReviewSubmissionModalDetail}
        failed={false}
        onClose={() => {}}
        onRetry={() => {}}
        submissionId="01890d57-02d8-7cc1-98a1-123456789a01"
        title="entry_invalid_1"
      />,
    );

    expect(screen.getByText(/"unexpected": "shape"/u)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open complete entry JSON' }))
      .toHaveAttribute('href', expect.stringContaining('/entries/entry_invalid_1'));
  });

  it('keeps the loading dialog usable and lets a failed read be retried', () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <ReviewSubmissionModal
        assetPreviewById={new Map()}
        detail={null}
        failed={false}
        onClose={() => {}}
        onRetry={onRetry}
        submissionId="01890d57-02d8-7cc1-98a1-123456789a01"
        title="entry_worldbook_1"
      />,
    );

    expect(screen.getByRole('dialog')).toContainElement(screen.getByRole('status'));
    expect(screen.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
    expect(onRetry).not.toHaveBeenCalled();

    rerender(
      <ReviewSubmissionModal
        assetPreviewById={new Map()}
        detail={null}
        failed
        onClose={() => {}}
        onRetry={onRetry}
        submissionId="01890d57-02d8-7cc1-98a1-123456789a01"
        title="entry_worldbook_1"
      />,
    );

    expect(screen.getByRole('dialog')).toContainElement(screen.getByRole('alert'));
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
