export default function ConfigurationLoading() {
  return (
    <div
      className="l-container c-preview-skeleton"
      role="status"
      aria-label="正在准备本地配置预览"
    >
      <span className="c-skeleton c-preview-skeleton__head" aria-hidden="true" />
      <span className="c-skeleton c-preview-skeleton__line" aria-hidden="true" />
      <span className="c-skeleton c-preview-skeleton__panel" aria-hidden="true" />
      <span className="sr-only">正在准备本地配置预览</span>
    </div>
  );
}
