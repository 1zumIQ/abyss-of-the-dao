import { describe, expect, it } from 'vitest';

import { WorkshopRebaselineError } from './rebaseline-errors';
import { runWorkshopRegistryPublicationWindow } from './rebaseline-registry-publication';

function operation(
  events: string[],
  name: string,
  failure?: Error,
): () => Promise<void> {
  return async () => {
    events.push(name);
    if (failure !== undefined) throw failure;
  };
}

function publicationWindow(
  events: string[],
  failures: Readonly<{
    publish?: Error;
    wait?: Error;
    restore?: Error;
  }> = {},
) {
  return {
    openWriteWindow: operation(events, 'unfence'),
    publishReconciliation: operation(events, 'push', failures.publish),
    waitForCertification: operation(events, 'wait', failures.wait),
    restoreReadOnlyFence: operation(events, 'refence', failures.restore),
  };
}

describe('Workshop rebaseline Registry publication window', () => {
  it('refences only after Queue publication and exact certification succeed', async () => {
    const events: string[] = [];

    await expect(runWorkshopRegistryPublicationWindow(
      publicationWindow(events),
    )).resolves.toBeUndefined();

    expect(events).toEqual(['unfence', 'push', 'wait', 'refence']);
  });

  it('refences and propagates when Queue publication fails', async () => {
    const events: string[] = [];
    const publishFailure = new Error('Queue push failed');

    const failure = await runWorkshopRegistryPublicationWindow(
      publicationWindow(events, { publish: publishFailure }),
    ).catch((error: unknown) => error);

    expect(events).toEqual(['unfence', 'push', 'refence']);
    expect(failure).toBeInstanceOf(WorkshopRebaselineError);
    expect(failure).toMatchObject({
      code: 'EMPTY_REGISTRY_PUBLICATION_FAILED',
      cause: publishFailure,
    });
  });

  it('refences and propagates when exact certification fails', async () => {
    const events: string[] = [];
    const certificationFailure = new Error('exact certification failed');

    const failure = await runWorkshopRegistryPublicationWindow(
      publicationWindow(events, { wait: certificationFailure }),
    ).catch((error: unknown) => error);

    expect(events).toEqual(['unfence', 'push', 'wait', 'refence']);
    expect(failure).toBeInstanceOf(WorkshopRebaselineError);
    expect(failure).toMatchObject({
      code: 'EMPTY_REGISTRY_PUBLICATION_FAILED',
      cause: certificationFailure,
    });
  });

  it('preserves publication and refence failures together', async () => {
    const events: string[] = [];
    const certificationFailure = new Error('exact certification failed');
    const restorationFailure = new Error('read-only restoration failed');

    const failure = await runWorkshopRegistryPublicationWindow(
      publicationWindow(events, {
        wait: certificationFailure,
        restore: restorationFailure,
      }),
    ).catch((error: unknown) => error);

    expect(events).toEqual(['unfence', 'push', 'wait', 'refence']);
    expect(failure).toBeInstanceOf(WorkshopRebaselineError);
    expect(failure).toMatchObject({
      code: 'REGISTRY_WRITE_FENCE_RESTORATION_FAILED',
    });
    expect((failure as Error).cause).toBeInstanceOf(AggregateError);
    expect(((failure as Error).cause as AggregateError).errors).toEqual([
      restorationFailure,
      certificationFailure,
    ]);
  });
});
