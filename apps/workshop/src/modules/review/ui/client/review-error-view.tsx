'use client';

import {
  RefreshActionButton,
} from '@/modules/shell/ui/RefreshActionButton';

export function ReviewErrorView({
  reset,
}: Readonly<{
  reset: () => void;
}>) {
  return (
    <div className="l-container c-review-page">
      <div className="c-empty c-empty--full">
        <h1 className="c-empty__title">审核数据暂时不可用</h1>
        <p className="c-empty__description">
          未对提交或发布任务执行任何变更。请稍后重试;如果问题持续存在,请保留当前页面地址。
        </p>
        <div className="c-empty__action">
          <RefreshActionButton
            label="重新读取"
            onClick={reset}
            presentation="label"
          />
        </div>
      </div>
    </div>
  );
}
