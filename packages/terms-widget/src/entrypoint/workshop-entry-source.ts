import {
  workshopEntryIndexCodecV1,
  type WorkshopEntryIndexEnvelopeV1,
} from '@daoyuan/domain/entry-index';
import {
  workshopExactReleasePagePath,
  workshopModalEntryEmbedPath,
} from '@daoyuan/content/workshop-identity';
import type { TermRecord } from '@daoyuan/content/terms/index';
import { workshopEntryWikiKind } from '@daoyuan/domain/entry-content/facts';
import type { HostOperationScope } from '@daoyuan/tavern-runtime/host-operations';
import { WORKSHOP_ENTRY_INDEX_STATE_EVENT } from '@daoyuan/domain/entry-index';

import { isAdmissibleDeclaredOrigin } from './embed-origin-policy';

export type WorkshopTermOverlay = Readonly<{
  revision: number;
  workshopOrigin: string;
  records: readonly TermRecord[];
}>;

type WorkshopApiCapability = Readonly<{
  identity: object;
  getEntry: () => Promise<unknown>;
}>;

/**
 * Attach the one concrete dynamic source used by term-widget.
 *
 * The Host event is only an invalidation signal. Every payload crosses the
 * public API boundary as unknown and is decoded before it can replace the
 * synchronous matcher input. The source lasts as long as `scope`; each read
 * is a child that the next invalidation supersedes.
 */
export function attachWorkshopEntrySource(options: {
  scope: HostOperationScope;
  sourceWindow: Window;
  onChange(overlay: WorkshopTermOverlay | undefined): void;
}): void {
  const { scope } = options;
  let read: HostOperationScope | undefined;
  let acceptedIdentity: object | undefined;
  let acceptedState = 'missing';

  const publish = (
    capability: WorkshopApiCapability | undefined,
    stateKey: string,
    overlay: WorkshopTermOverlay | undefined,
  ): void => {
    const identity = capability?.identity;
    if (identity === acceptedIdentity && stateKey === acceptedState) {
      return;
    }
    acceptedIdentity = identity;
    acceptedState = stateKey;
    options.onChange(overlay);
  };

  const refresh = (): void => {
    if (scope.ended) {
      return;
    }

    read?.end('superseded');
    const current = read = scope.child('workshop entry read');
    const capability = readWorkshopApiCapability(options.sourceWindow);
    if (!capability) {
      current.end('completed');
      publish(undefined, 'missing', undefined);
      return;
    }

    void Promise.resolve()
      .then(() => capability.getEntry())
      .then((value) => {
        if (current.ended) {
          return;
        }
        const decoded = workshopEntryIndexCodecV1.safeDecode(value);
        if (!decoded.success || !isAdmissibleDeclaredOrigin(decoded.data.data.workshopOrigin)) {
          publish(capability, 'unavailable', undefined);
          return;
        }
        const stateKey = `available:${decoded.data.data.revision}`;
        if (capability.identity === acceptedIdentity && stateKey === acceptedState) {
          return;
        }
        if (decoded.data.data.entries.length === 0) {
          publish(capability, stateKey, undefined);
          return;
        }
        publish(capability, stateKey, projectWorkshopTermOverlay(decoded.data));
      })
      .catch(() => {
        if (!current.ended) {
          publish(capability, 'unavailable', undefined);
        }
      })
      .finally(() => {
        current.end('completed');
      });
  };

  options.sourceWindow.addEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, refresh);
  scope.defer(() => {
    options.sourceWindow.removeEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, refresh);
  });
  refresh();
}

function readWorkshopApiCapability(sourceWindow: Window): WorkshopApiCapability | undefined {
  try {
    const value = (sourceWindow as Window & Record<string, unknown>).DaoyuanWorkshopAPI;
    if (!isRecord(value) || typeof value.getEntry !== 'function') {
      return undefined;
    }
    return {
      identity: value,
      getEntry: value.getEntry.bind(value) as () => Promise<unknown>,
    };
  } catch {
    return undefined;
  }
}

function projectWorkshopTermOverlay(snapshot: WorkshopEntryIndexEnvelopeV1): WorkshopTermOverlay {
  const { workshopOrigin } = snapshot.data;
  return Object.freeze({
    revision: snapshot.data.revision,
    workshopOrigin,
    records: Object.freeze(snapshot.data.entries.map((entry): TermRecord => {
      const terms = workshopLiteralTerms(entry.displayName, entry.primaryKeys);
      return Object.freeze({
        id: `workshop:${entry.packageId}:${entry.version}:${entry.entryId}`,
        kind: workshopEntryWikiKind(entry.kind),
        title: entry.displayName,
        terms,
        summary: `——「${entry.packageDisplayName}」`,
        href: workshopOrigin
          + workshopExactReleasePagePath(entry.packageId, entry.version),
        embedHref: workshopOrigin
          + workshopModalEntryEmbedPath(entry.packageId, entry.version, entry.entryId),
        priority: 0,
      });
    })),
  });
}

function workshopLiteralTerms(
  displayName: string,
  primaryKeys: readonly string[],
): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();
  for (const value of [displayName, ...primaryKeys]) {
    const term = value.trim();
    if (term.length === 0 || seen.has(term)) continue;
    seen.add(term);
    terms.push(term);
  }
  Object.freeze(terms);
  return terms;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
