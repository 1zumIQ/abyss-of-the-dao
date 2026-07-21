import { isWellFormedUnicode } from '@daoyuan/schema/text';
import { visit, type JSONVisitor } from 'jsonc-parser';

import {
  LocalSnapshotDecodeError,
  type LocalSnapshotResourceViolation,
} from './errors';
import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from './limits';

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const utf8Encoder = new TextEncoder();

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

export type LocalJsonResourceUsage = Readonly<{
  utf8Bytes: number;
  jsonDepth: number;
  jsonNodes: number;
  maxStringUtf8Bytes: number;
}>;

export type BoundedLocalJsonDocument = Readonly<{
  value: unknown;
  resourceUsage: LocalJsonResourceUsage;
}>;

export type BrowserJsonFile = Pick<File, 'size' | 'arrayBuffer'>;

type JsonContainerFrame =
  | Readonly<{ kind: 'array' }>
  | Readonly<{ kind: 'object'; properties: Set<string> }>;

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

function invalidJson(cause?: unknown): LocalSnapshotDecodeError {
  return new LocalSnapshotDecodeError(
    'LOCAL_SNAPSHOT_INVALID_JSON',
    'Local snapshot must contain one strict JSON value with unique object keys',
    cause === undefined ? undefined : { cause },
  );
}

function inspectJsonText(text: string, utf8Bytes: number): LocalJsonResourceUsage {
  const limits = LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1;
  const containers: JsonContainerFrame[] = [];
  let jsonDepth = 0;
  let jsonNodes = 0;
  let maxStringUtf8Bytes = 0;

  function countNode(): void {
    jsonNodes += 1;
    if (jsonNodes > limits.jsonNodes) {
      throw resourceError(
        'LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED',
        'Local snapshot exceeds the JSON node limit',
        {
          resource: 'json-nodes',
          limit: limits.jsonNodes,
          actual: jsonNodes,
          stage: 'json-structure',
        },
      );
    }
  }

  function inspectString(value: string): void {
    if (!isWellFormedUnicode(value)) throw invalidJson();
    const bytes = utf8Encoder.encode(value).byteLength;
    maxStringUtf8Bytes = Math.max(maxStringUtf8Bytes, bytes);
    if (bytes > limits.stringUtf8Bytes) {
      throw resourceError(
        'LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED',
        'Local snapshot contains a string that exceeds the UTF-8 byte limit',
        {
          resource: 'string-utf8-bytes',
          limit: limits.stringUtf8Bytes,
          actual: bytes,
          stage: 'json-structure',
        },
      );
    }
  }

  function beginContainer(frame: JsonContainerFrame): void {
    countNode();
    const nextDepth = containers.length + 1;
    if (nextDepth > limits.jsonDepth) {
      throw resourceError(
        'LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED',
        'Local snapshot exceeds the JSON nesting-depth limit',
        {
          resource: 'json-depth',
          limit: limits.jsonDepth,
          actual: nextDepth,
          stage: 'json-structure',
        },
      );
    }
    containers.push(frame);
    jsonDepth = Math.max(jsonDepth, nextDepth);
  }

  function endContainer(expectedKind: JsonContainerFrame['kind']): void {
    const frame = containers.pop();
    if (frame?.kind !== expectedKind) throw invalidJson();
  }

  const visitor: JSONVisitor = {
    onObjectBegin() {
      beginContainer({ kind: 'object', properties: new Set() });
    },
    onObjectProperty(property) {
      const frame = containers.at(-1);
      if (frame?.kind !== 'object' || frame.properties.has(property)) {
        throw invalidJson();
      }
      frame.properties.add(property);
      countNode();
      inspectString(property);
    },
    onObjectEnd() {
      endContainer('object');
    },
    onArrayBegin() {
      beginContainer({ kind: 'array' });
    },
    onArrayEnd() {
      endContainer('array');
    },
    onLiteralValue(value: unknown) {
      countNode();
      if (typeof value === 'string') {
        inspectString(value);
        return;
      }
      if (
        value !== null
        && typeof value !== 'boolean'
        && (typeof value !== 'number' || !Number.isFinite(value))
      ) {
        throw invalidJson();
      }
    },
    onError(error) {
      throw invalidJson(error);
    },
  };

  visit(text, visitor, {
    allowEmptyContent: false,
    allowTrailingComma: false,
    disallowComments: true,
  });

  if (containers.length !== 0 || jsonNodes === 0) throw invalidJson();

  return Object.freeze({
    utf8Bytes,
    jsonDepth,
    jsonNodes,
    maxStringUtf8Bytes,
  });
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

  const resourceUsage = inspectJsonText(text, byteLength);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw invalidJson(error);
  }
  return Object.freeze({ value, resourceUsage });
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
