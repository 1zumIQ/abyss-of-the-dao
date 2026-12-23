/** @vitest-environment jsdom */

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { workshopDataMismatch } from '@daoyuan/workshop-client/data';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { reviewDataKeys } from '@daoyuan/review/ui/data/keys';
import { reviewSubmissionApiPath } from '@daoyuan/review/ui/routes';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import useSWR, { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ReviewFeedbackInputError } from './commands';
import { ReviewDecisionForm } from './decision-form';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const tIn = (locale: Locale, key: keyof typeof messages.en) => translate(messages, locale, key);
const shell = (key: keyof typeof workshopShellMessages.en, parameters?: MessageParameters) => (
  translate(workshopShellMessages, 'en', key, parameters)
);

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const decisionsPath = `/workshop/api/review/submissions/${submissionId}/decisions`;
const mutationToken = `review_cas_v1_${'a'.repeat(43)}`;
const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
const targetLabel = `Snow v1.2.3（mod:pub.snow；提交 ${submissionId}）`;
const locatorOptions = Object.freeze({
  entries: [],
  assets: [],
  styles: [],
  relations: { dependency: [], conflict: [] },
});

type DecisionPost = Readonly<{
  schemaVersion: number;
  data: Readonly<Record<string, unknown>> & Readonly<{ action: 'approve' | 'reject' }>;
}>;
type Reply = Readonly<{ status: number; code: string; message: string; failureId?: string }>;

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init.headers },
  });
}

/** The decision a server answers with: it echoes the posted command, as the endpoint does. */
function committed(post: DecisionPost): Response {
  const identity = { reviewer: { role: 'moderator' }, decidedAt: '2026-08-28T00:00:00.000Z' };
  return json({
    schemaVersion: 2,
    data: post.data.action === 'approve'
      ? {
        ...identity,
        outcome: 'approved',
        note: post.data.note ?? null,
        releasePublication: { releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a03', status: 'pending' },
      }
      : { ...identity, outcome: 'rejected', reason: post.data.reason, feedbackCount: 0 },
  });
}

/**
 * The decision endpoint and the submission read as the browser reaches them. Each POST takes the
 * next queued failure, or a held reply, and otherwise commits. While unavailable, the submission
 * read answers 503.
 */
function createReviewApi() {
  const replies: (Reply | Promise<void>)[] = [];
  const posts: DecisionPost[] = [];
  let submissionReads = 0;
  let submissionReadable = true;
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(href, window.location.origin).pathname;
    if (init?.method === 'POST' && path === decisionsPath) {
      const post = JSON.parse(String(init.body)) as DecisionPost;
      posts.push(post);
      const reply = replies.shift();
      if (reply instanceof Promise) await reply;
      else if (reply) {
        return json(
          { schemaVersion: 1, data: { code: reply.code, message: reply.message } },
          { status: reply.status, headers: reply.failureId ? { 'X-Workshop-Failure-Id': reply.failureId } : {} },
        );
      }
      return committed(post);
    }
    if (path === reviewSubmissionApiPath(submissionId)) {
      submissionReads += 1;
      if (!submissionReadable) {
        return json({ schemaVersion: 1, data: { code: 'REVIEW_INFRASTRUCTURE_FAILED', message: 'GET unavailable' } }, {
          status: 503,
        });
      }
    }
    return json({ schemaVersion: 1, data: {} });
  });
  return {
    fetch: fetchStub,
    posts,
    submissionReads: () => submissionReads,
    setSubmissionReadable: (readable: boolean) => { submissionReadable = readable; },
    fail: (reply: Reply) => replies.push(reply),
    /** Holds the next POST until the returned function commits it. */
    hold: () => {
      let release: () => void = () => undefined;
      replies.push(new Promise<void>((resolve) => { release = resolve; }));
      return () => release();
    },
  };
}

/** A mounted view of the submission, which reads it through the same cache key as the review page. */
function SubmissionView() {
  useSWR(reviewDataKeys.submission(submissionId), async () => {
    const response = await fetch(reviewSubmissionApiPath(submissionId));
    if (!response.ok) throw workshopDataMismatch('Submission unavailable', { subsystem: 'review', operation: 'get_submission' });
    return response.json();
  });
  return null;
}

let api: ReturnType<typeof createReviewApi>;

beforeEach(() => {
  api = createReviewApi();
  vi.stubGlobal('fetch', api.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

type FormProps = Partial<ComponentProps<typeof ReviewDecisionForm>>;

function renderForm(props: FormProps = {}, options: Readonly<{
  withSubmissionView?: boolean;
}> = {}) {
  const cache = new Map();
  const element = (next: FormProps) => (
    <SWRConfig value={{ provider: () => cache, dedupingInterval: 0, shouldRetryOnError: false }}>
      {options.withSubmissionView ? <SubmissionView /> : null}
      <ReviewDecisionForm locatorOptions={locatorOptions} mutationToken={mutationToken}
        submissionId={submissionId} targetLabel={targetLabel} {...next} />
    </SWRConfig>
  );
  const view = render(element(props));
  return { ...view, rerenderWith: (next: FormProps) => view.rerender(element(next)) };
}

const approveButton = () => screen.getByRole('button', { name: t('reviewdecisionform.approveAndPublish') });
const approvedButton = () => screen.getByRole('button', { name: t('reviewdecisionform.approvalDecisionSaved') });
const rejectButton = () => screen.getByRole('button', { name: t('reviewdecisionform.rejectAndRequestRevisions') });
const approvalDialogName = t('reviewdecisionconfirmationpolicy.approveAndStartPublication');
const textbox = (key: keyof typeof messages.en) => screen.getByRole('textbox', { name: t(key) });

/** Renders the form beside a mounted view of the submission, once that view has read it. */
async function renderWithShownSubmission() {
  renderForm({}, { withSubmissionView: true });
  await waitFor(() => expect(api.submissionReads()).toBe(1));
}

const decisionTabs = () => ({
  approveTab: screen.getByRole('tab', { name: t('reviewdecisionform.approveAndPublish') }),
  rejectTab: screen.getByRole('tab', { name: t('reviewdecisionform.rejectAndRequestRevisions') }),
});

function type(element: HTMLElement, value: string) {
  fireEvent.change(element, { target: { value } });
}

function selectRejection() {
  fireEvent.click(screen.getByRole('tab', { name: t('reviewdecisionform.rejectAndRequestRevisions') }));
}

function addIssue(message: string) {
  fireEvent.click(screen.getByRole('button', { name: t('reviewdecisionform.addLocationIssue') }));
  type(textbox('feedbacklocatoreditor.issueDescription'), message);
}

function confirmApproval() {
  fireEvent.click(approveButton());
  fireEvent.click(within(screen.getByRole('dialog', { name: approvalDialogName }))
    .getByRole('button', { name: t('reviewdecisionconfirmationpolicy.confirmApprovalAndPublication') }));
}

function confirmRejection() {
  fireEvent.click(rejectButton());
  fireEvent.click(within(screen.getByRole('dialog', { name: t('reviewdecisionconfirmationpolicy.rejectAndRequestRevisions') }))
    .getByRole('button', { name: t('reviewdecisionform.confirmRejection') }));
}

const committedApproval = t('reviewdecisionform.approvalSavedPublicationStartsAutomatically');

describe('ReviewDecisionForm preparation', () => {
  it('localizes an incomplete text position by its code and follows a locale change', () => {
    render(
      <LocaleProvider initialLocale="en">
        <ReviewDecisionForm locatorOptions={locatorOptions} mutationToken={mutationToken}
          submissionId={submissionId} targetLabel={targetLabel} />
      </LocaleProvider>,
    );
    try {
      selectRejection();
      type(textbox('reviewdecisionform.overallRejectionReason'), '请补充摘要');
      addIssue('请明确文本位置');
      fireEvent.change(screen.getByRole('combobox', { name: t('feedbacklocatoreditor.area') }), {
        target: { value: 'readme' },
      });
      fireEvent.click(screen.getByText(t('feedbacklocatoreditor.preciseLocationOptional')));
      type(screen.getByRole('spinbutton', { name: t('feedbacklocatoreditor.startLine') }), '3');
      fireEvent.click(rejectButton());

      expect(screen.getByText(tIn('en', 'review_feedback_text_range_invalid'))).toBeVisible();
      expect(screen.queryByText(new ReviewFeedbackInputError().message)).not.toBeInTheDocument();
      act(() => { setClientLocale('zh'); });
      expect(screen.getByText(tIn('zh', 'review_feedback_text_range_invalid'))).toBeVisible();
      expect(screen.queryByText(tIn('en', 'review_feedback_text_range_invalid'))).not.toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: tIn('zh', 'reviewdecisionform.overallRejectionReason') }))
        .toHaveValue('请补充摘要');
      expect(api.posts).toHaveLength(0);
    } finally {
      act(() => { setClientLocale('en'); });
    }
  });

  it('starts on the approval tab and shows only its panel', () => {
    renderForm();
    const { approveTab, rejectTab } = decisionTabs();

    expect(approveTab).toHaveAttribute('aria-selected', 'true');
    expect(rejectTab).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName(t('reviewdecisionform.approveAndPublish'));
  });

  it('moves selection and focus between the decision tabs with the arrow keys', () => {
    renderForm();
    const { approveTab, rejectTab } = decisionTabs();
    approveTab.focus();

    fireEvent.keyDown(approveTab, { key: 'ArrowRight' });

    expect(rejectTab).toHaveFocus();
    expect(rejectTab).toHaveAttribute('aria-selected', 'true');
    expect(approveTab).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName(t('reviewdecisionform.rejectAndRequestRevisions'));
    expect(screen.queryByRole('textbox', { name: t('reviewdecisionform.reviewNotesOptional') })).not.toBeInTheDocument();
  });

  it('keeps both decision drafts when the reviewer switches tabs', () => {
    renderForm();
    const { approveTab, rejectTab } = decisionTabs();
    type(textbox('reviewdecisionform.reviewNotesOptional'), '保留批准备注');
    fireEvent.keyDown(approveTab, { key: 'End' });
    type(textbox('reviewdecisionform.overallRejectionReason'), '保留驳回原因');
    addIssue('保留定位反馈');

    fireEvent.keyDown(rejectTab, { key: 'Home' });
    expect(approveTab).toHaveFocus();
    expect(textbox('reviewdecisionform.reviewNotesOptional')).toHaveValue('保留批准备注');
    fireEvent.keyDown(approveTab, { key: 'End' });
    expect(textbox('reviewdecisionform.overallRejectionReason')).toHaveValue('保留驳回原因');
    expect(textbox('feedbacklocatoreditor.issueDescription')).toHaveValue('保留定位反馈');
  });

  it('hands focus to adjacent feedback and then back to the add control', async () => {
    renderForm();
    selectRejection();
    const add = screen.getByRole('button', { name: t('reviewdecisionform.addLocationIssue') });
    fireEvent.click(add);
    fireEvent.click(add);
    const removeFirst = () => screen.getByRole('button', {
      name: t('reviewdecisionform.removeLocationIssue', { value1: '1' }),
    });

    removeFirst().focus();
    fireEvent.click(removeFirst());
    await waitFor(() => expect(removeFirst()).toHaveFocus());
    fireEvent.click(removeFirst());
    await waitFor(() => expect(add).toHaveFocus());
  });
});

describe('ReviewDecisionForm confirmation', () => {
  it('names the target, and cancelling an approval sends nothing and restores focus', async () => {
    renderForm();
    const trigger = approveButton();
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.getByRole('dialog', { name: approvalDialogName })).toHaveAccessibleDescription(
      expect.stringContaining(shell('highriskconfirmationdescription.target', { value1: targetLabel })),
    );
    fireEvent.click(screen.getByRole('button', { name: shell('confirmdialog.cancel') }));

    await waitFor(() => expect(trigger).toHaveFocus());
    expect(api.posts).toHaveLength(0);
  });

  it('closes a prepared decision when its projection becomes stale, and does not reopen it', async () => {
    const view = renderForm();
    fireEvent.click(approveButton());
    expect(screen.getByRole('dialog', { name: approvalDialogName })).toBeVisible();

    view.rerenderWith({ disabled: true });

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: approvalDialogName })).not.toBeInTheDocument();
    });
    expect(approveButton()).toBeDisabled();
    view.rerenderWith({});
    expect(screen.queryByRole('dialog', { name: approvalDialogName })).not.toBeInTheDocument();
    expect(api.posts).toHaveLength(0);
  });

  it('rejects only after a second confirmation that names the target', async () => {
    renderForm();
    selectRejection();
    type(textbox('reviewdecisionform.overallRejectionReason'), 'The dependency evidence must be corrected.');
    fireEvent.click(rejectButton());

    const dialog = screen.getByRole('dialog', { name: t('reviewdecisionconfirmationpolicy.rejectAndRequestRevisions') });
    expect(dialog).toHaveAccessibleDescription(expect.stringContaining(targetLabel));
    expect(api.posts).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: t('reviewdecisionform.confirmRejection') }));

    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(api.posts[0]).toMatchObject({
      schemaVersion: 1,
      data: { action: 'reject', mutationToken, reason: 'The dependency evidence must be corrected.', feedback: [] },
    });
  });
});

describe('ReviewDecisionForm command outcome', () => {
  it('sends the approval with its note once and keeps the committed decision final', async () => {
    renderForm();
    type(textbox('reviewdecisionform.reviewNotesOptional'), 'Looks good');

    confirmApproval();

    expect(await screen.findByText(committedApproval)).toBeVisible();
    expect(approvedButton()).toBeDisabled();
    fireEvent.click(approvedButton());
    expect(api.posts).toHaveLength(1);
    expect(api.posts[0]).toMatchObject({
      schemaVersion: 1,
      data: { action: 'approve', mutationToken, note: 'Looks good' },
    });
  });

  it('reloads the mounted submission after the decision commits', async () => {
    await renderWithShownSubmission();

    confirmApproval();

    expect(await screen.findByText(committedApproval)).toBeVisible();
    await waitFor(() => expect(api.submissionReads()).toBe(2));
  });

  it('marks a committed decision stale when the shown submission fails to reload, without offering a resubmission', async () => {
    await renderWithShownSubmission();
    api.setSubmissionReadable(false);

    confirmApproval();

    expect(await screen.findByText(t('reviewdecisionform.theLatestStateCouldNotBeLoadedReloadOnly', {
      value1: committedApproval,
    }))).toBeVisible();
    expect(screen.getByRole('button', { name: t('reviewdecisionform.reloadSavedDecision') })).toBeEnabled();
    // The copied report names the read that failed and the decision that was saved.
    expect(screen.getByText(/Committed action: decide_submission/u)).toBeInTheDocument();
    expect(approvedButton()).toBeDisabled();
    expect(api.posts).toHaveLength(1);
  });

  it('reloads a stale decision without resubmitting it', async () => {
    await renderWithShownSubmission();
    api.setSubmissionReadable(false);
    confirmApproval();
    const reload = await screen.findByRole('button', { name: t('reviewdecisionform.reloadSavedDecision') });
    api.setSubmissionReadable(true);

    fireEvent.click(reload);

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: t('reviewdecisionform.reloadSavedDecision') })).not.toBeInTheDocument();
    });
    expect(screen.getByText(t('reviewdecisionform.reviewDecisionSavedLatestStateReloaded'))).toBeVisible();
    expect(api.posts).toHaveLength(1);
  });

  it('refreshes the analysis only after the commit, and its failure leaves the decision current', async () => {
    const commit = api.hold();
    const onDecisionCommitted = vi.fn(async () => {
      throw workshopDataMismatch('Analysis GET unavailable', { subsystem: 'review', operation: 'get_submission' });
    });
    renderForm({ onDecisionCommitted });
    confirmApproval();
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(onDecisionCommitted).not.toHaveBeenCalled();

    commit();

    expect(await screen.findByText(committedApproval)).toBeVisible();
    expect(onDecisionCommitted).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: t('reviewdecisionform.reloadSavedDecision') })).not.toBeInTheDocument();
    expect(approvedButton()).toBeDisabled();
  });

  it.each([
    ['approval', 'approve'],
    ['rejection', 'reject'],
  ] as const)('sends the analysis view token shown when the %s was prepared', async (_name, action) => {
    const view = renderForm({ analysisViewToken: 'analysis_view_shown' });
    if (action === 'reject') {
      selectRejection();
      type(textbox('reviewdecisionform.overallRejectionReason'), 'Needs another revision.');
    }
    fireEvent.click(action === 'approve' ? approveButton() : rejectButton());
    view.rerenderWith({ analysisViewToken: 'analysis_view_refreshed' });
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', {
      name: action === 'approve'
        ? t('reviewdecisionconfirmationpolicy.confirmApprovalAndPublication')
        : t('reviewdecisionform.confirmRejection'),
    }));

    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(api.posts[0]).toMatchObject({ data: { action, analysisViewToken: 'analysis_view_shown' } });
  });

  it('omits the analysis view token when no analysis view is shown', async () => {
    renderForm({ analysisViewToken: null });

    confirmApproval();

    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(api.posts[0]!.data).not.toHaveProperty('analysisViewToken');
  });
});

describe('ReviewDecisionForm rejected commands', () => {
  const dependencyInvalid: Reply = {
    status: 422, code: 'REVIEW_DEPENDENCY_INVALID', message: 'private catalog hash detail', failureId,
  };

  it('explains a failed current dependency check by its code and keeps the server detail private', async () => {
    api.fail(dependencyInvalid);
    renderForm();

    confirmApproval();

    expect(await screen.findByText(t('presentreviewdecisionfailure.currentPublicationChecksFailedSoApprovalDidNotComplete')))
      .toBeVisible();
    expect(screen.queryByText(t('presentreviewdecisionfailure.theReviewDecisionDidNotCompleteReloadAndRetry')))
      .not.toBeInTheDocument();
    expect(screen.getByText(new RegExp(failureId, 'u'))).toHaveTextContent('REVIEW_DEPENDENCY_INVALID');
    expect(screen.queryByText(/private catalog hash detail/u)).not.toBeInTheDocument();
  });

  it('keeps the note and both decisions available after a rejected approval, without a refresh', async () => {
    api.fail(dependencyInvalid);
    await renderWithShownSubmission();
    type(textbox('reviewdecisionform.reviewNotesOptional'), '保留这段审核备注');

    confirmApproval();

    expect(await screen.findByText(t('presentreviewdecisionfailure.currentPublicationChecksFailedSoApprovalDidNotComplete')))
      .toBeVisible();
    expect(textbox('reviewdecisionform.reviewNotesOptional')).toHaveValue('保留这段审核备注');
    expect(approveButton()).toBeEnabled();
    selectRejection();
    expect(rejectButton()).toBeEnabled();
    expect(api.submissionReads()).toBe(1);
  });

  it('explains that the current MOD owner state blocks approval and leaves rejection open', async () => {
    api.fail({ status: 409, code: 'REVIEW_OWNER_INELIGIBLE', message: 'private server detail' });
    renderForm();

    confirmApproval();

    expect(await screen.findByText(t('presentreviewdecisionfailure.theModAuthorIsNotEligibleToPublishSo'))).toBeVisible();
    selectRejection();
    expect(rejectButton()).toBeEnabled();
  });

  function prepareLocatedRejection() {
    selectRejection();
    type(textbox('reviewdecisionform.overallRejectionReason'), '请补充作品简介');
    addIssue('这个字段需要补充');
    fireEvent.click(screen.getByText(t('feedbacklocatoreditor.preciseLocationOptional')));
    type(textbox('feedbacklocatoreditor.fieldPath'), '/missing_field');
  }

  const locatorInvalid: Reply = {
    status: 422, code: 'REVIEW_FEEDBACK_LOCATOR_INVALID', message: 'private locator detail', failureId,
  };

  it('keeps the rejection drafts when the server refuses a feedback location', async () => {
    api.fail(locatorInvalid);
    renderForm();
    prepareLocatedRejection();

    confirmRejection();

    expect(await screen.findByText(t('presentreviewdecisionfailure.theFeedbackTargetOrLocationIsInvalidSoThe')))
      .toBeVisible();
    expect(textbox('reviewdecisionform.overallRejectionReason')).toHaveValue('请补充作品简介');
    expect(textbox('feedbacklocatoreditor.issueDescription')).toHaveValue('这个字段需要补充');
    expect(textbox('feedbacklocatoreditor.fieldPath')).toHaveValue('/missing_field');
    expect(screen.getByText(new RegExp(failureId, 'u'))).toHaveTextContent('REVIEW_FEEDBACK_LOCATOR_INVALID');
  });

  it('rejects without the refused location once the reviewer removes it', async () => {
    api.fail(locatorInvalid);
    renderForm();
    prepareLocatedRejection();
    confirmRejection();
    await screen.findByText(t('presentreviewdecisionfailure.theFeedbackTargetOrLocationIsInvalidSoThe'));

    fireEvent.click(screen.getByRole('button', { name: t('reviewdecisionform.removeLocationIssue', { value1: '1' }) }));
    confirmRejection();

    expect(await screen.findByRole('button', { name: t('reviewdecisionform.rejectionDecisionSaved') })).toBeDisabled();
    expect(api.posts).toHaveLength(2);
    expect(api.posts[0]!.data.feedback).toHaveLength(1);
    expect(api.posts[1]).toMatchObject({ data: { action: 'reject', reason: '请补充作品简介', feedback: [] } });
  });
});
