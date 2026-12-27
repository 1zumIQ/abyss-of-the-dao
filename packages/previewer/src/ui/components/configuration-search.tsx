import type { ConfigurationSearchHitV1 } from '@daoyuan/previewer/view-model';

export function highlightConfigurationMatch(text: string, match: ConfigurationSearchHitV1['match']) {
  if (!match) return text;
  return (
    <>
      {text.slice(0, match.start)}
      <mark>{text.slice(match.start, match.end)}</mark>
      {text.slice(match.end)}
    </>
  );
}
