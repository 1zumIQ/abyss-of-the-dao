import 'server-only';

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { instrumentWorkflowWithSentry } from '@sentry/cloudflare';

import {
  publishWikiCatalog,
  retainWikiDatasets,
  wikiPublicationWorkflowInputCodec,
  WikiPublicationSourceError,
} from '@daoyuan/wiki-authoring/publication';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';

import {
  registerWorkshopObservability,
  workshopCloudflareWorkflowSentryOptions,
} from '@/platform/providers/cloudflare/observability';
import { createWikiDatasetStore } from '@/platform/providers/cloudflare/wiki-publication';
import { readWorkshopWikiPublicationSelections } from '@/platform/wiki/publication-source';

// KV limits one key to one write per second; a retry must outwait it.
const RETRIES = Object.freeze({
  limit: 5,
  backoff: 'exponential' as const,
  delay: 2_000,
});

/**
 * Projects current selections into the Wiki Dataset namespace, or removes
 * expired keys. Wrangler limits it to one running instance, which makes it the
 * sole writer of the catalog pointer.
 *
 * Each task is one step: a waiting instance releases its slot, so a snapshot
 * read and a pointer write split across steps could publish an older state
 * over a newer one.
 */
class WikiPublicationWorkflowBase extends WorkflowEntrypoint<CloudflareEnv, unknown> {
  async run(event: Readonly<WorkflowEvent<unknown>>, step: WorkflowStep) {
    registerWorkshopObservability();
    const input = wikiPublicationWorkflowInputCodec.safeDecode(event.payload);
    const task = input.success ? input.data.data.task : undefined;
    try {
      if (task === undefined) {
        throw new NonRetryableError('Wiki publication Workflow input is invalid');
      }
      const namespace = this.env.WIKI_DATASETS;
      if (namespace === undefined) {
        throw new NonRetryableError('The Wiki Dataset namespace is not bound');
      }
      const store = createWikiDatasetStore(namespace);
      return await step.do(
        task === 'retain' ? 'retain wiki datasets' : 'publish wiki catalog',
        { retries: RETRIES },
        async () => {
          if (task === 'retain') return retainWikiDatasets({ store });
          try {
            return await publishWikiCatalog({
              store,
              readSelections: readWorkshopWikiPublicationSelections,
            });
          } catch (error) {
            // A selected document that cannot be projected stays unprojectable.
            throw error instanceof WikiPublicationSourceError
              ? Object.assign(new NonRetryableError(error.message), { cause: error })
              : error;
          }
        },
      );
    } catch (error) {
      reportWorkshopFailure(error, {
        boundary: 'workflow',
        subsystem: 'publication',
        operation: task === 'retain' ? 'retain_wiki_datasets' : 'publish_wiki_catalog',
        executionId: event.instanceId,
      });
      throw error;
    }
  }
}

const InstrumentedWikiPublicationWorkflow = instrumentWorkflowWithSentry(
  workshopCloudflareWorkflowSentryOptions,
  WikiPublicationWorkflowBase,
);

export class WikiPublicationWorkflow extends InstrumentedWikiPublicationWorkflow {}
