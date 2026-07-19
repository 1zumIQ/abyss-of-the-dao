export default function WorkshopLoading() {
  return (
    <div className="c-workshop-loading" role="status" aria-label="正在加载 Workshop 内容">
      <div className="c-workshop-loading__line" />
      <div className="c-workshop-loading__line c-workshop-loading__line--short" />
      <div className="c-workshop-loading__grid" aria-hidden="true">
        <div className="c-workshop-loading__card" />
        <div className="c-workshop-loading__card" />
        <div className="c-workshop-loading__card" />
      </div>
      <span className="sr-only">正在加载</span>
    </div>
  );
}
