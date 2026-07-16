import { getPublishedChangelog } from '@/modules/catalog/changelog/server';
import { ChangelogTimeline } from '@/modules/catalog/changelog/ui';

export const metadata = {
  title: '《道渊》版本更新日志',
  description: '《道渊》人物小全的版本更新记录，包含各版本人物新增、设定修改及头像更迭。',
};

export default function ChangelogPage() {
  return <ChangelogTimeline items={getPublishedChangelog()} />;
}
