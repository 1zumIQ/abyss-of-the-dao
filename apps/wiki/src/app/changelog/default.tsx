import { getPublishedChangelog } from '@/modules/catalog/changelog/server';
import { ChangelogTimeline } from '@/modules/catalog/changelog/ui';

export default function ChangelogDefault() {
  return <ChangelogTimeline items={getPublishedChangelog()} />;
}
