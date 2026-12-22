import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { env } from 'cloudflare:workers';

import {
  publicationWorkflowRunIdSchema,
} from '@daoyuan/publication/domain/shared';
import type {
  PublicationCleanupWorkflowStatusPort,
} from '@daoyuan/publication/server/cleanup-service';

import { isTerminalWorkflowStatus, readWorkshopWorkflowStatus } from './workflow-start';

export const workshopPublicationWorkflowStatus:
PublicationCleanupWorkflowStatusPort = Object.freeze({
  isTerminal(rawWorkflowRunId) {
    return runPromise(Effect.gen(function* () {
      const workflowRunId = publicationWorkflowRunIdSchema.parse(rawWorkflowRunId);
      return isTerminalWorkflowStatus(
        yield* portStep(() => readWorkshopWorkflowStatus('publication', workflowRunId, env)),
      );
    }));
  },
});
