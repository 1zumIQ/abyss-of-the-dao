import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import type { WorkshopMutationFailureDetails } from '@daoyuan/workshop-client/shell/client-http';

export type ModerationActionNoticeState = Readonly<{
  message: string;
  tone: 'error' | 'success';
  /** Copyable facts of the failed action, such as a state conflict. */
  details?: WorkshopMutationFailureDetails | null;
}>;

export function ModerationActionNotice({
  notice,
}: Readonly<{
  notice: ModerationActionNoticeState | null;
}>) {
  if (!notice) return null;

  return (
    <>
      <p
        aria-live="polite"
        className="c-feedback-text"
        data-tone={notice.tone}
      >
        {notice.message}
      </p>
      {notice.details ? <FailureDetails {...notice.details} /> : null}
    </>
  );
}
