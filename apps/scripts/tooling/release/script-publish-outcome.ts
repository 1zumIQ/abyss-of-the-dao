import { scriptLatestPrefix, type ScriptChannel } from './script-release-manifest';

export type ScriptPublishPhase =
  | 'release_upload'
  | 'release_verify'
  | 'promote_read'
  | 'policy_upload'
  | 'latest_upload'
  | 'cdn_purge'
  | 'latest_verify';

type ObjectProgress = { completed: number; total: number };

/** Remote effects confirmed so far by one publish or promotion run. */
export class ScriptPublishProgress {
  phase: ScriptPublishPhase | null = null;
  release: ObjectProgress | null = null;
  latest: ObjectProgress | null = null;
  /** An object whose upload was started but not confirmed. */
  pendingKey: string | null = null;

  constructor(
    readonly channel: ScriptChannel,
    readonly releaseId: string,
  ) {}

  enter(phase: ScriptPublishPhase): void {
    this.phase = phase;
    this.pendingKey = null;
  }

  async upload(target: 'release' | 'latest', key: string, put: () => Promise<void>): Promise<void> {
    this.pendingKey = key;
    await put();
    this.pendingKey = null;
    this[target]!.completed += 1;
  }
}

function objects(progress: ObjectProgress | null): string {
  return progress === null ? 'not started' : `${progress.completed}/${progress.total} objects confirmed`;
}

/** What remote state an operator must assume after the run stopped in each phase. */
function remoteState(progress: ScriptPublishProgress): string {
  const latest = scriptLatestPrefix(progress.channel);
  switch (progress.phase) {
    case 'release_upload':
    case 'release_verify':
    case 'policy_upload':
    case 'promote_read':
      return `${latest} unchanged`;
    case 'latest_upload':
      return progress.latest?.completed === 0 && progress.pendingKey === null
        ? `${latest} unchanged`
        : `${latest} may serve a mix of releases until a publish or promotion completes`;
    case 'cdn_purge':
      return `${latest} replaced; CDN purge not confirmed, so edges may serve previous files until their TTL`;
    case 'latest_verify':
      return `${latest} replaced and purged; public verification failed`;
    case null:
      return 'no remote change';
  }
}

/**
 * A publish that stopped after remote writes may have started. The message
 * states the failed phase, confirmed objects and remaining uncertainty; the
 * cause keeps the provider failure.
 */
export class ScriptPublishError extends Error {
  readonly phase: ScriptPublishPhase | null;
  readonly releaseId: string;
  readonly releaseObjects: ObjectProgress | null;
  readonly latestObjects: ObjectProgress | null;
  readonly unconfirmedKey: string | null;

  constructor(progress: ScriptPublishProgress, options: ErrorOptions) {
    super([
      `Script ${progress.channel} publish of ${progress.releaseId} failed during ${progress.phase ?? 'setup'}.`,
      `Release: ${objects(progress.release)}. Latest: ${objects(progress.latest)}.`,
      ...(progress.pendingKey === null ? [] : [`Upload outcome unknown: ${progress.pendingKey}.`]),
      `State: ${remoteState(progress)}.`,
    ].join(' '), options);
    this.name = 'ScriptPublishError';
    this.phase = progress.phase;
    this.releaseId = progress.releaseId;
    this.releaseObjects = progress.release === null ? null : { ...progress.release };
    this.latestObjects = progress.latest === null ? null : { ...progress.latest };
    this.unconfirmedKey = progress.pendingKey;
  }
}
