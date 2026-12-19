import { termIndexCodec, type TermIndex } from '@daoyuan/content/terms/index';
import {
  readHostFailure,
  readHostOperationEnding,
  withHostReadDeadline,
  type HostOperationScope,
} from '@daoyuan/tavern-runtime/host-operations';
import { z } from 'zod';

const TERM_INDEX_FETCH_TIMEOUT_MS = 20_000;

/** Which step of loading the public term index failed. */
type TermIndexLoadStage = 'fetch' | 'timeout' | 'http-status' | 'json' | 'schema';

/** A term-index failure that keeps its step, URL and status as properties. */
class TermIndexLoadError extends Error {
  override readonly name = 'TermIndexLoadError';
  readonly httpStatus?: number;

  constructor(
    readonly stage: TermIndexLoadStage,
    readonly url: string,
    message: string,
    options?: ErrorOptions & { httpStatus?: number },
  ) {
    super(message, options);
    if (options?.httpStatus !== undefined) this.httpStatus = options.httpStatus;
  }
}

type TermIndexResponse =
  | Readonly<{ ok: false; status: number }>
  | Readonly<{ ok: true; status: number; persisted: unknown }>;

/**
 * Loads the public term index as a read of `scope`. The read is aborted at its
 * deadline, which also bounds a body that stalls after the headers, or when
 * `scope` ends, in which case it rejects with that ending.
 */
export async function loadTermIndex(scope: HostOperationScope, indexUrl: string): Promise<TermIndex> {
  let stage: 'fetch' | 'json' = 'fetch';
  let httpStatus: number | undefined;
  let response: TermIndexResponse;
  try {
    response = await withHostReadDeadline(
      scope,
      { hostOperation: 'termIndex', timeoutMs: TERM_INDEX_FETCH_TIMEOUT_MS },
      async (signal): Promise<TermIndexResponse> => {
        const fetched = await fetch(indexUrl, { signal });
        httpStatus = fetched.status;
        if (!fetched.ok) return { ok: false, status: fetched.status };
        stage = 'json';
        return { ok: true, status: fetched.status, persisted: await fetched.json() as unknown };
      },
    );
  } catch (error) {
    if (readHostOperationEnding(error) !== null) throw error;
    const [failedStage, message] = readHostFailure(error)?.reason === 'host-operation-timeout'
      ? ['timeout', `DaoYuan term index request exceeded ${TERM_INDEX_FETCH_TIMEOUT_MS}ms: ${indexUrl}`] as const
      : stage === 'fetch'
        ? ['fetch', `Failed to fetch DaoYuan term index: ${indexUrl}`] as const
        : ['json', 'Failed to parse DaoYuan term index JSON.'] as const;
    throw new TermIndexLoadError(failedStage, indexUrl, message, {
      cause: error,
      ...(httpStatus === undefined ? {} : { httpStatus }),
    });
  }

  if (!response.ok) {
    throw new TermIndexLoadError(
      'http-status',
      indexUrl,
      `Failed to load DaoYuan term index: ${response.status}`,
      { httpStatus: response.status },
    );
  }
  try {
    return termIndexCodec.decode(response.persisted).data;
  } catch (error) {
    const schemaVersion = persistedSchemaVersionLabel(response.persisted);
    throw new TermIndexLoadError(
      'schema',
      indexUrl,
      `Failed to decode DaoYuan term index (schemaVersion: ${schemaVersion}).`,
      { cause: error, httpStatus: response.status },
    );
  }
}

const persistedSchemaVersionSchema = z.object({
  schemaVersion: z.union([z.number(), z.string()]),
});
const persistedSchemaVersionPresenceSchema = z.object({ schemaVersion: z.unknown() });

function persistedSchemaVersionLabel(value: unknown): string {
  const parsed = persistedSchemaVersionSchema.safeParse(value);
  if (parsed.success) return String(parsed.data.schemaVersion);
  return persistedSchemaVersionPresenceSchema.safeParse(value).success ? 'invalid' : 'missing';
}
