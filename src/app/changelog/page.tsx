import { ChangelogTimeline, type ChangelogItem } from '@/components/ChangelogTimeline';
import { loadCatalogChangelog } from '@/modules/catalog/data/server';
import { PUBLISHED_VERSION_KEYS } from '@/modules/catalog/versioning';

const changelogData = loadCatalogChangelog().filter(({ version }) => (
  PUBLISHED_VERSION_KEYS.some((publishedVersion) => publishedVersion === version)
)) as ChangelogItem[];

export const metadata = {
  title: '《道渊》版本更新日志',
  description: '《道渊》人物小全的版本更新记录，包含各版本人物新增、设定修改及头像更迭。',
};

export default function ChangelogPage() {
  return <ChangelogTimeline items={changelogData} />;
}
