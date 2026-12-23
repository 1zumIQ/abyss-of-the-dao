/** The ornament between a reader panel's hero and its content. */
export function ReaderSeparator() {
  return (
    <div className="c-character-detail__separator" role="separator" aria-orientation="horizontal">
      <div className="c-character-detail__separator-line" />
      <span className="c-character-detail__separator-icon">✦</span>
      <div className="c-character-detail__separator-line" />
    </div>
  );
}
