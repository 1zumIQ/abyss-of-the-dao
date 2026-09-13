import '@/modules/authoring/ui/editor/editor.css';

export default function DraftEditorLoading() {
  return (
    <div className="c-ed-shell l-container" role="status" aria-label="正在读取草稿">
      <aside className="c-ed-side" aria-hidden="true">
        <div className="c-ed-side__body">
          <div className="c-skeleton c-ed-loading__title" />
          <div className="c-ed-nav__list">
            {Array.from({ length: 6 }, (_, index) => (
              <div className="c-skeleton c-ed-nav__link" key={index} />
            ))}
          </div>
        </div>
      </aside>
      <div className="c-ed-content" aria-hidden="true">
        <div className="c-skeleton c-ed-loading__panel" />
      </div>
      <span className="sr-only">正在读取草稿…</span>
    </div>
  );
}
