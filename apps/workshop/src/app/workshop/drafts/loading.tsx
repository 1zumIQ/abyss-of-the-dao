export default function DraftEditorLoading() {
  return (
    <div className="l-container" role="status" aria-label="正在读取草稿">
      <div className="l-stack l-stack--lg" style={{ paddingBlock: 'var(--space-6)' }}>
        <div className="c-skeleton" style={{ height: '2rem', width: '40%' }} />
        <div className="c-skeleton" style={{ height: '16rem' }} />
        <span className="sr-only">正在读取草稿…</span>
      </div>
    </div>
  );
}
