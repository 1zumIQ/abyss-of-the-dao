import {
  WorkshopBoundedJsonError,
  decodeWorkshopBoundedJsonText,
  type WorkshopBoundedJsonUsage,
} from '@/modules/content/domain';

import {
  LocalSnapshotDecodeError,
  type LocalSnapshotResourceViolation,
} from './errors';
import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from './limits';

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export type LocalJsonPrimitive = null | boolean | number | string;
export type LocalJsonValue =
  | LocalJsonPrimitive
  | LocalJsonObject
  | LocalJsonArray;
export interface LocalJsonObject {
  readonly [key: string]: LocalJsonValue;
}
export interface LocalJsonArray extends ReadonlyArray<LocalJsonValue> {
  readonly length: number;
}

export type LocalJsonResourceUsage = WorkshopBoundedJsonUsage;

export type BoundedLocalJsonDocument = Readonly<{
  value: unknown;
  resourceUsage: LocalJsonResourceUsage;
}>;

export type BrowserJsonFile = Pick<File, 'size' | 'arrayBuffer'>;

function resourceError(
  code:
    | 'LOCAL_SNAPSHOT_DECLARED_BYTES_EXCEEDED'
    | 'LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED'
    | 'LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED'
    | 'LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED'
    | 'LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED',
  message: string,
  resourceViolation: LocalSnapshotResourceViolation,
): LocalSnapshotDecodeError {
  return new LocalSnapshotDecodeError(code, message, { resourceViolation });
}

function invalidJson(): LocalSnapshotDecodeError {
  return new LocalSnapshotDecodeError(
    'LOCAL_SNAPSHOT_INVALID_JSON',
    'Local snapshot must contain one strict JSON value with unique object keys',
  );
}

function decodeJsonText(text: string, utf8Bytes: number): BoundedLocalJsonDocument {
  try {
    return decodeWorkshopBoundedJsonText(
      text,
      LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1,
      utf8Bytes,
    );
  } catch (error) {
    if (!(error instanceof WorkshopBoundedJsonError)) throw error;
    const limit = error.limit ?? 0;
    const actual = error.actual ?? 0;
    if (error.code === 'input-bytes-exceeded') {
      throw resourceError(
        'LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED',
        'Local snapshot exceeds the input byte limit',
        { resource: 'utf8-bytes', limit, actual, stage: 'decoded-input' },
      );
    }
    if (error.code === 'nesting-depth-exceeded') {
      throw resourceError(
        'LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED',
        'Local snapshot exceeds the JSON nesting-depth limit',
        { resource: 'json-depth', limit, actual, stage: 'json-structure' },
      );
    }
    if (error.code === 'node-limit-exceeded') {
      throw resourceError(
        'LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED',
        'Local snapshot exceeds the JSON node limit',
        { resource: 'json-nodes', limit, actual, stage: 'json-structure' },
      );
    }
    if (error.code === 'string-bytes-exceeded') {
      throw resourceError(
        'LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED',
        'Local snapshot contains a string that exceeds the UTF-8 byte limit',
        { resource: 'string-utf8-bytes', limit, actual, stage: 'json-structure' },
      );
    }
    throw invalidJson();
  }
}

export function decodeBoundedLocalJsonBytes(
  bytes: Uint8Array,
): BoundedLocalJsonDocument {
  const byteLength = bytes.byteLength;
  const byteLimit = LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.utf8Bytes;
  if (byteLength > byteLimit) {
    throw resourceError(
      'LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED',
      'Local snapshot exceeds the input byte limit',
      {
        resource: 'utf8-bytes',
        limit: byteLimit,
        actual: byteLength,
        stage: 'decoded-input',
      },
    );
  }

  let text: string;
  try {
    text = utf8Decoder.decode(bytes);
  } catch (error) {
    throw new LocalSnapshotDecodeError(
      'LOCAL_SNAPSHOT_INVALID_UTF8',
      'Local snapshot must contain valid UTF-8',
      { cause: error },
    );
  }

  return decodeJsonText(text, byteLength);
}

export async function readBoundedLocalJsonFile(
  file: BrowserJsonFile,
): Promise<BoundedLocalJsonDocument> {
  if (!Number.isSafeInteger(file.size) || file.size < 0) {
    throw new LocalSnapshotDecodeError(
      'LOCAL_SNAPSHOT_FILE_INVALID',
      'Local snapshot file metadata is invalid',
    );
  }

  const byteLimit = LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.utf8Bytes;
  if (file.size > byteLimit) {
    throw resourceError(
      'LOCAL_SNAPSHOT_DECLARED_BYTES_EXCEEDED',
      'Local snapshot file exceeds the declared byte limit',
      {
        resource: 'utf8-bytes',
        limit: byteLimit,
        actual: file.size,
        stage: 'file-preflight',
      },
    );
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    throw new LocalSnapshotDecodeError(
      'LOCAL_SNAPSHOT_FILE_READ_FAILED',
      'Local snapshot file could not be read',
    );
  }
  return decodeBoundedLocalJsonBytes(new Uint8Array(buffer));
}
