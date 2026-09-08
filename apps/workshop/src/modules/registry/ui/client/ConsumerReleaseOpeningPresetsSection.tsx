import { ConsumerReleaseEntryButton } from './ConsumerReleaseEntryButton';
import type { ConsumerReleaseContentV1 } from '@/modules/registry/domain/release-document-presentation';

export function ConsumerReleaseOpeningPresetsSection({
  presets, packageName, presetOnly, pending, regionId, onDetailShow,
}: Readonly<{
  presets: NonNullable<ConsumerReleaseContentV1['openingPresets']>;
  packageName: string;
  presetOnly: boolean;
  pending: boolean;
  regionId: string;
  onDetailShow(entryId: string): void;
}>) {
  return (
    <section className="c-pub-showcase__section" id={`${regionId}-opening`} aria-labelledby={`${regionId}-opening-title`}>
      <div className="c-pub-showcase__head">
        <h2 id={`${regionId}-opening-title`}>开局预设</h2>
        <span className="c-pub-showcase__count">共 {presets.length} 项</span>
      </div>
      <p className="c-pub-note">在道渊开局设置的工坊预设中搜索“{packageName}”即可选用。</p>
      {presetOnly ? <p className="c-pub-note" role="status">仅含预设，无可安装内容；选用后会复制到你的开局配置。</p> : null}
      <ol className="c-pub-entry-list" aria-busy={pending}>
        {presets.map((preset) => (
          <li className="c-pub-entry" key={preset.entryId}>
            <ConsumerReleaseEntryButton
              label={preset.displayName}
              pending={pending}
              onShow={() => onDetailShow(preset.entryId)}
            >
              <span className="c-pub-entry__state">{preset.scope === 'complete' ? '完整开局' : '局部组合'}</span>
            </ConsumerReleaseEntryButton>
          </li>
        ))}
      </ol>
    </section>
  );
}
