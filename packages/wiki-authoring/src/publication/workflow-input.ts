import 'server-only';

import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

/**
 * Input of the publication Workflow. It names the run's task and carries no
 * selection: a publish run always projects whatever is selected when it runs.
 * Queued instances outlive a deployment, so this is a persisted lineage.
 */
export const wikiPublicationWorkflowInputCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({ task: z.enum(['publish', 'retain']) }),
});

export type WikiPublicationTask =
  ReturnType<typeof wikiPublicationWorkflowInputCodec.encode>['data']['task'];
