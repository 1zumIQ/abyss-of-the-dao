// @vitest-environment jsdom

import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type {
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringValidationFindingsPageV1,
} from '@/modules/authoring/domain';
import type { ValidationFindingV1 } from '@/modules/content/domain';
import { WorkshopDataProvider } from '@/modules/client-data';
import type {
  WorkshopAuthorValidationRunTransportV1,
} from '@/modules/validation/domain';

import {
  AuthoringIssuesProvider,
  useAuthoringValidation,
} from './AuthoringIssues';
import { DraftEditorProvider } from '../state';

const api = vi.hoisted(() => ({
  getValidationFindings: vi.fn(),
}));

vi.mock('../api/validation-findings', () => api);

const draftId = '01890d57-02d8-7cc1-98a1-123456789a00';
const firstRunId = '01890d57-02d8-7cc1-98a1-123456789a01';
const secondRunId = '01890d57-02d8-7cc1-98a1-123456789a02';

function validation(
  validationRunId: string,
): WorkshopAuthorValidationRunTransportV1 {
  return {
    purpose: 'draft_gate',
    validationRunId,
    revision: 7,
    rulesetVersion: 'workshop-v1',
    matchesDraftRevision: true,
    staleReasons: [],
    isStale: false,
    status: 'completed',
    summary: {
      errorCount: 0,
      warningCount: 0,
      infoCount: 0,
      gate: 'passed',
    },
    canSubmit: true,
  };
}

function finding(message: string): ValidationFindingV1 {
  return {
    source: 'validation',
    ruleId: 'test-rule',
    ruleVersion: '1',
    code: 'test_finding',
    severity: 'warning',
    message,
    locator: {
      area: 'package',
      target: { kind: 'package' },
      pointer: '/summary',
    },
    relatedLocators: [],
  };
}

function editor(): WorkshopAuthoringEditorReadModelV1 {
  return {
    draft: { draftId },
    validation: validation(firstRunId),
    rejection: null,
  } as WorkshopAuthoringEditorReadModelV1;
}

function FindingsProbe() {
  const state = useAuthoringValidation();
  return (
    <>
      <ul>
        {state.findings.map((item) => (
          <li key={item.message}>{item.message}</li>
        ))}
      </ul>
      <button
        onClick={() => { void state.loadMoreFindings(); }}
        type="button"
      >
        more
      </button>
      <button
        onClick={() => state.replaceValidationRun(validation(secondRunId))}
        type="button"
      >
        next run
      </button>
    </>
  );
}

describe('Authoring validation findings', () => {
  it('keeps pages within one run and drops them when the run identity changes', async () => {
    let currentRunId = firstRunId;
    api.getValidationFindings.mockImplementation(
      async (_draftId: string, offset: number) => {
        const page: WorkshopAuthoringValidationFindingsPageV1 =
          currentRunId === firstRunId
            ? {
                validationRunId: firstRunId,
                findings: [finding(offset === 0 ? 'first page' : 'second page')],
                total: 2,
                nextOffset: offset === 0 ? 1 : null,
              }
            : {
                validationRunId: secondRunId,
                findings: [finding('new run')],
                total: 1,
                nextOffset: null,
              };
        return page;
      },
    );

    render(
      <WorkshopDataProvider>
        <DraftEditorProvider draftId={draftId} revision={7}>
          <AuthoringIssuesProvider editor={editor()}>
            <FindingsProbe />
          </AuthoringIssuesProvider>
        </DraftEditorProvider>
      </WorkshopDataProvider>,
    );

    expect(await screen.findByText('first page')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'more' }));
    expect(await screen.findByText('second page')).toBeInTheDocument();

    currentRunId = secondRunId;
    fireEvent.click(screen.getByRole('button', { name: 'next run' }));
    expect(await screen.findByText('new run')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('first page')).not.toBeInTheDocument();
      expect(screen.queryByText('second page')).not.toBeInTheDocument();
    });
    expect(api.getValidationFindings).toHaveBeenLastCalledWith(draftId, 0);
  });
});
