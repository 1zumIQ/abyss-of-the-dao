export type ModerationActionNoticeState = Readonly<{
  message: string;
  tone: 'error' | 'success';
}>;

export function ModerationActionNotice({
  notice,
}: Readonly<{
  notice: ModerationActionNoticeState | null;
}>) {
  if (!notice) return null;

  return (
    <p
      aria-live="polite"
      className="c-feedback-text"
      data-tone={notice.tone}
    >
      {notice.message}
    </p>
  );
}
