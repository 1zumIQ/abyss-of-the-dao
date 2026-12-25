import { writeSync } from 'node:fs';

import { redactCliText } from '@daoyuan/cli/failure';
import * as z from 'zod';
import { operationStatusSchema, type OperationStatus, type StepRecord } from '@daoyuan/cli/operation';

// Progress files and child runs read this subset. Older results can omit the duration.
export const outcomeFields = {
  status: operationStatusSchema,
  durationMs: z.number().optional(),
  failedStep: z.string().optional(),
  reason: z.string().optional(),
  debugCommand: z.string().optional(),
};

const outcomeSchema = z.object(outcomeFields).required({ durationMs: true });

/** The single JSON document every command writes to stdout. */
export type Envelope = Readonly<z.output<typeof outcomeSchema> & {
  command: string;
  runId?: string;
  startedAt: string;
  steps: readonly StepRecord[];
  missing?: readonly string[];
  logPath?: string;
  /** Repository-relative `outcome.json`: progress while running, then this envelope. */
  outcomePath?: string;
  artifactPath?: string;
  diffPath?: string;
  data?: unknown;
}>;

const EXIT_CODES: Readonly<Record<OperationStatus, number>> = {
  passed: 0,
  failed: 1,
  blocked: 2,
  manual_required: 3,
};

export function exitCodeFor(status: OperationStatus): number {
  return EXIT_CODES[status];
}

function redactDeep(value: unknown): unknown {
  if (typeof value === 'string') return redactCliText(value);
  if (Array.isArray(value)) return value.map(redactDeep);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactDeep(item)]));
  }
  return value;
}

function serializeEnvelope(envelope: Envelope): string {
  return `${JSON.stringify(redactDeep(envelope))}\n`;
}

/** Writes the envelope synchronously so it is complete before the process exits. */
export function emitEnvelope(envelope: Envelope): number {
  writeSync(1, serializeEnvelope(envelope));
  return exitCodeFor(envelope.status);
}
