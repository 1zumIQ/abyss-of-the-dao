export default function ConfigurationLoading() {
  return (
    <div
      className="l-container c-config-skeleton"
      role="status"
      aria-label="正在准备本地配置预览"
    >
      <span className="c-skeleton c-config-skeleton__head" aria-hidden="true" />
      <span className="c-skeleton c-config-skeleton__line" aria-hidden="true" />
      <span className="c-skeleton c-config-skeleton__panel" aria-hidden="true" />
      <span className="sr-only">正在准备本地配置预览</span>
    </div>
  );
}
