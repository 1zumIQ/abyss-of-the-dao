import { getPublishedChangelog } from '@/modules/catalog/changelog/server';
import { ChangelogTimeline } from '@/modules/catalog/changelog/ui';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';

export const metadata = {
  title: formatWikiTitle('版本更新日志'),
  description: '《道渊》WIKI 的版本更新记录，包含各版本人物新增、设定修改及头像更迭。',
};

export default function ChangelogPage() {
  return <ChangelogTimeline items={getPublishedChangelog()} />;
}
