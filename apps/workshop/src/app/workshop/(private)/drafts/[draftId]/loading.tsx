export default function DraftEditorSectionLoading() {
  return (
    <div
      className="c-ed-section-loading"
      role="status"
      aria-live="polite"
      aria-label="正在打开编辑分区"
    >
      <span className="c-ed-section-loading__content">
        <span className="c-ed-section-loading__indicator" aria-hidden="true" />
        <span>正在打开编辑分区…</span>
      </span>
    </div>
  );
}
