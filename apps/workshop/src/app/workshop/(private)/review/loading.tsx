import { ReviewPage } from '@/modules/review/ui/review-page';

export default function WorkshopReviewLoading() {
  return (
    <ReviewPage
      busy
      lead="正在校验当前会话、权限与提交数据，读取期间不会变更任何内容。"
      title="正在读取审核内容…"
    >
      <div aria-hidden="true" className="c-review-skeleton-stack">
        <div className="c-skeleton c-review-skeleton--panel" />
        <div className="c-skeleton c-review-skeleton--panel" />
        <div className="c-skeleton c-review-skeleton--panel" />
      </div>
    </ReviewPage>
  );
}
