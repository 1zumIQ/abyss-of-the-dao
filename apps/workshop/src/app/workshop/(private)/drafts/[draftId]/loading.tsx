export default function DraftEditorSectionLoading() {
  return (
    <div
      className="c-ed-section-loading"
      role="status"
      aria-label="正在读取编辑分区"
    >
      <div className="c-ed-section-loading__heading" aria-hidden="true">
        <div className="c-skeleton c-ed-section-loading__title" />
        <div className="c-skeleton c-ed-section-loading__description" />
      </div>
      <div className="c-skeleton c-ed-section-loading__panel" aria-hidden="true" />
      <span className="sr-only">正在读取编辑分区…</span>
    </div>
  );
}
