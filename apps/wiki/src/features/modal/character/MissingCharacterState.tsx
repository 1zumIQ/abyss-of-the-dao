import { useState, type CSSProperties } from 'react';
import { animationsSettled } from '@/shared/layout/animations-settled';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import {
  PUBLISHED_VERSION_KEYS,
  VERSION_LABELS,
  type VersionKey,
} from '@daoyuan/content/versioning';

import { messages } from '../messages';
import { ModalVersionSelect } from './ModalVersionSelect';

type VersionTrackNode = {
  version: VersionKey;
  state: 'current' | 'available' | 'absent';
  note: 'current' | 'first' | 'latest' | null;
};

/**
 * The versions the track shows, oldest first: from the earlier of the current
 * version and the first version that has the character, to the latest
 * published version.
 */
export function missingCharacterVersionTrack(
  version: VersionKey,
  availableVersions: readonly VersionKey[],
): VersionTrackNode[] {
  const available = new Set(availableVersions);
  const indexes = [version, ...availableVersions]
    .map((key) => PUBLISHED_VERSION_KEYS.indexOf(key))
    .filter((index) => index >= 0);
  if (!indexes.length) return [];
  const start = Math.min(...indexes);
  const keys = PUBLISHED_VERSION_KEYS.slice(start) as readonly VersionKey[];
  const ordered = keys.filter((key) => available.has(key));
  const first = ordered[0];
  const latest = ordered[ordered.length - 1];
  return keys.map((key) => ({
    version: key,
    state: key === version ? 'current' : available.has(key) ? 'available' : 'absent',
    note: key === version ? 'current' : key === first ? 'first' : key === latest ? 'latest' : null,
  }));
}

/**
 * A character with no entry in the open version: an empty portrait slot, the
 * name with its version switch, the versions that do have the entry, and a
 * way to open the latest or the first of them.
 */
export function MissingCharacterState({
  name,
  version,
  availableVersions,
  aliases = [],
  onVersionChange,
}: {
  name: string;
  version: VersionKey;
  availableVersions: readonly VersionKey[];
  /** The aliases the character goes by in the versions that have it. */
  aliases?: readonly string[];
  onVersionChange: (version: VersionKey) => void;
}) {
  const t = useTranslations(messages);
  const track = missingCharacterVersionTrack(version, availableVersions);
  const withEntry = track.filter((node) => node.state === 'available');
  const first = withEntry[0]?.version;
  const latest = withEntry[withEntry.length - 1]?.version;
  const versionLabel = VERSION_LABELS[version];
  // The state enters once. Its keyframes are scoped to is-entering, which drops when the last of them ends: left on
  // the steady state they would replay each time its scroll region remeasures (a window resize) and hides it.
  const [entering, setEntering] = useState(true);

  return (
    <section
      className={entering ? 'c-missing-state is-entering' : 'c-missing-state'}
      role="status"
      onAnimationEnd={entering ? (event) => {
        if (animationsSettled(event.currentTarget)) setEntering(false);
      } : undefined}
    >
      <div className="c-missing-state__portrait" role="img" aria-label={t('missingPortraitLabel', { name, version: versionLabel })}>
        <span className="c-missing-state__portrait-name" aria-hidden="true">{name}</span>
        <span className="c-missing-state__stamp" aria-hidden="true">{t('notIncluded')}</span>
      </div>
      <div className="c-missing-state__body">
        <div className="c-character-modal__title-row c-missing-state__title">
          <h2>{name}</h2>
          <ModalVersionSelect
            version={version}
            availableVersions={availableVersions}
            onVersionChange={onVersionChange}
          />
        </div>
        {aliases.length > 0 ? <p className="c-missing-state__alias">{aliases.join(t('aliasSeparator'))}</p> : null}
        <p className="c-missing-state__message">{t('missingCharacterLore', { name, version: versionLabel })}</p>
        {first && latest ? (
          <>
            <p className="c-missing-state__hint">
              {t('missingCharacterAvailable', { first: VERSION_LABELS[first], count: withEntry.length })}
            </p>
            <ol className="c-version-track" aria-label={t('versionsWithEntry')}>
              {track.map((node, index) => (
                <li
                  key={node.version}
                  className={[
                    'c-version-track__item',
                    `is-${node.state}`,
                    node.note ? `is-${node.note}` : '',
                    // A solid line joins two versions that both have the entry; any other join is dashed.
                    node.state === 'available' && track[index - 1]?.state === 'available' ? 'is-linked' : '',
                  ].filter(Boolean).join(' ')}
                  style={{ '--i': index } as CSSProperties}
                >
                  {node.state === 'available' ? (
                    <button
                      type="button"
                      className="c-version-track__node"
                      aria-label={t('openVersionEntry', { name, version: VERSION_LABELS[node.version] })}
                      onClick={() => onVersionChange(node.version)}
                    >
                      <VersionTrackNodeContent node={node} />
                    </button>
                  ) : (
                    <span
                      className="c-version-track__node"
                      aria-current={node.state === 'current' ? 'true' : undefined}
                      title={node.state === 'current' ? `${VERSION_LABELS[node.version]} · ${t('notIncluded')}` : undefined}
                    >
                      <VersionTrackNodeContent node={node} />
                    </span>
                  )}
                </li>
              ))}
            </ol>
            <div className="c-missing-state__actions">
              <button
                type="button"
                className="c-missing-state__action c-missing-state__action--primary"
                onClick={() => onVersionChange(latest)}
              >
                {t('viewVersionLore', { version: VERSION_LABELS[latest] })}
                <ArrowRight aria-hidden="true" className="size-4" />
              </button>
              {first !== latest ? (
                <button
                  type="button"
                  className="c-missing-state__action"
                  onClick={() => onVersionChange(first)}
                >
                  {t('startFromVersion', { version: VERSION_LABELS[first] })}
                </button>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}

function VersionTrackNodeContent({ node }: { node: VersionTrackNode }) {
  const t = useTranslations(messages);
  const note = node.note === 'current'
    ? t('versionCurrent')
    : node.note === 'first'
      ? t('versionFirstIncluded')
      : node.note === 'latest'
        ? t('versionLatest')
        : '';
  return (
    <>
      <span className="c-version-track__dot" aria-hidden="true" />
      <span className="c-version-track__label">{VERSION_LABELS[node.version]}</span>
      <span className="c-version-track__note">{note}</span>
    </>
  );
}
