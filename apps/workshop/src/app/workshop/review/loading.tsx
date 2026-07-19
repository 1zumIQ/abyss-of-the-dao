import { ReviewNotice, ReviewPage } from '@/modules/review/ui';

export default function WorkshopReviewLoading() {
  return (
    <ReviewPage
      busy
      lead="正在校验当前会话、权限与不可变提交数据。"
      title="正在读取审核事实…"
    >
      <ReviewNotice>读取期间不会变更 submission 或发布任务。</ReviewNotice>
    </ReviewPage>
  );
}
