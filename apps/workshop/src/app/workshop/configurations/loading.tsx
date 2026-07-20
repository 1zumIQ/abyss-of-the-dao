export default function ConfigurationLoading() {
  return (
    <div className="l-container c-config-skeleton" role="status" aria-label="正在读取配置">
      <span className="c-skeleton c-config-skeleton__head" aria-hidden="true" />
      <span className="c-skeleton c-config-skeleton__line" aria-hidden="true" />
      <span className="c-skeleton c-config-skeleton__panel" aria-hidden="true" />
      <span className="sr-only">正在读取配置…</span>
    </div>
  );
}
