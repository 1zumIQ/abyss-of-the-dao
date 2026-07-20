export default function WorkshopLoading() {
  return (
    <div className="l-container c-pub-loading" role="status" aria-label="正在加载 Workshop 内容">
      <div className="c-skeleton c-pub-loading__title" />
      <div className="c-skeleton c-pub-loading__line" />
      <div className="c-pub-loading__grid" aria-hidden="true">
        <div className="c-skeleton c-pub-loading__card" />
        <div className="c-skeleton c-pub-loading__card" />
        <div className="c-skeleton c-pub-loading__card" />
      </div>
      <span className="sr-only">正在加载</span>
    </div>
  );
}
