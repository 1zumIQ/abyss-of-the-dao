export default function Loading() {
  return (
    <div className="l-modal-backdrop" role="presentation">
      <div className="l-modal-wrapper">
        <section
          className="c-character-modal c-character-modal--state c-character-modal--fg"
          role="dialog"
          aria-modal="true"
          aria-label="人物详情"
        >
          <div className="c-character-modal__content c-character-modal__content--state">
            <section className="c-character-modal__state" role="status" data-tone="muted">
              <p>正在读取人物详情...</p>
            </section>
          </div>
        </section>
      </div>
    </div>
  );
}
