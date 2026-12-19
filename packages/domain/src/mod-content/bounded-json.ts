import { isWellFormedUnicode } from '@daoyuan/schema/text';
import { visit, type JSONPath, type JSONVisitor } from 'jsonc-parser';

export const WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS = Object.freeze({
  utf8Bytes: 16 * 1024 * 1024,
  jsonDepth: 32,
  jsonNodes: 200_000,
  stringUtf8Bytes: 6 * 1024 * 1024,
});

/**
 * Worldbook, Regex and script entries one local Tavern JSON document may carry,
 * counted after bounded decoding: a card the preview admits, or a Worldbook,
 * Regex or script export the Editor imports.
 */
export const WORKSHOP_LOCAL_JSON_MAX_ENTRIES = 4_096;

type WorkshopBoundedJsonLimits = typeof WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS;

export type WorkshopBoundedJsonUsage = Readonly<{
  utf8Bytes: number;
  jsonDepth: number;
  jsonNodes: number;
  maxStringUtf8Bytes: number;
}>;

type WorkshopBoundedJsonDocument = Readonly<{
  value: unknown;
  resourceUsage: WorkshopBoundedJsonUsage;
}>;

type WorkshopBoundedJsonErrorCode =
  | 'duplicate-key'
  | 'input-bytes-exceeded'
  | 'invalid-json'
  | 'node-limit-exceeded'
  | 'nesting-depth-exceeded'
  | 'string-bytes-exceeded';

type WorkshopBoundedJsonErrorContext = Readonly<{
  actual?: number;
  column?: number;
  limit?: number;
  line?: number;
  path?: readonly (string | number)[];
}>;

export class WorkshopBoundedJsonError extends Error {
  readonly code: WorkshopBoundedJsonErrorCode;
  readonly actual?: number;
  readonly column?: number;
  readonly limit?: number;
  readonly line?: number;
  readonly path?: readonly (string | number)[];

  constructor(
    code: WorkshopBoundedJsonErrorCode,
    message: string,
    context: WorkshopBoundedJsonErrorContext = {},
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopBoundedJsonError';
    this.code = code;
    this.actual = context.actual;
    this.column = context.column;
    this.limit = context.limit;
    this.line = context.line;
    this.path = context.path === undefined ? undefined : Object.freeze([...context.path]);
  }
}

const utf8Encoder = new TextEncoder();
const WORKSHOP_JSON_DIAGNOSTIC_PATH_SEGMENT_LENGTH = 256;

export function workshopJsonDiagnosticPathSegment(
  segment: string | number,
): string | number {
  return typeof segment === 'string'
    && segment.length > WORKSHOP_JSON_DIAGNOSTIC_PATH_SEGMENT_LENGTH
    ? '<oversized-key>'
    : segment;
}

function diagnosticPath(path: JSONPath): JSONPath {
  return path.map(workshopJsonDiagnosticPathSegment);
}

function location(
  startLine: number,
  startCharacter: number,
  path: JSONPath,
): WorkshopBoundedJsonErrorContext {
  return {
    line: startLine + 1,
    column: startCharacter + 1,
    path: diagnosticPath(path),
  };
}

export function decodeWorkshopBoundedJsonText(
  text: string,
  limits: WorkshopBoundedJsonLimits = WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS,
  sourceUtf8Bytes?: number,
): WorkshopBoundedJsonDocument {
  const encodedUtf8Bytes = utf8Encoder.encode(text).byteLength;
  const utf8Bytes = sourceUtf8Bytes !== undefined
    && Number.isSafeInteger(sourceUtf8Bytes)
    && sourceUtf8Bytes >= 0
    ? Math.max(sourceUtf8Bytes, encodedUtf8Bytes)
    : encodedUtf8Bytes;
  if (utf8Bytes > limits.utf8Bytes) {
    throw new WorkshopBoundedJsonError(
      'input-bytes-exceeded',
      'JSON input exceeds the UTF-8 byte limit',
      { actual: utf8Bytes, limit: limits.utf8Bytes },
    );
  }

  type ContainerFrame =
    | Readonly<{ kind: 'array' }>
    | Readonly<{ kind: 'object'; properties: Set<string> }>;
  const containers: ContainerFrame[] = [];
  let jsonDepth = 0;
  let jsonNodes = 0;
  let maxStringUtf8Bytes = 0;

  function countNode(
    startLine: number,
    startCharacter: number,
    path: JSONPath,
  ): void {
    jsonNodes += 1;
    if (jsonNodes > limits.jsonNodes) {
      throw new WorkshopBoundedJsonError(
        'node-limit-exceeded',
        'JSON input exceeds the node limit',
        {
          ...location(startLine, startCharacter, path),
          actual: jsonNodes,
          limit: limits.jsonNodes,
        },
      );
    }
  }

  function inspectString(
    value: string,
    startLine: number,
    startCharacter: number,
    path: JSONPath,
  ): void {
    if (!isWellFormedUnicode(value)) {
      throw new WorkshopBoundedJsonError(
        'invalid-json',
        'JSON input contains malformed Unicode',
        location(startLine, startCharacter, path),
      );
    }
    const bytes = utf8Encoder.encode(value).byteLength;
    maxStringUtf8Bytes = Math.max(maxStringUtf8Bytes, bytes);
    if (bytes > limits.stringUtf8Bytes) {
      throw new WorkshopBoundedJsonError(
        'string-bytes-exceeded',
        'JSON input contains a string that exceeds the UTF-8 byte limit',
        {
          ...location(startLine, startCharacter, path),
          actual: bytes,
          limit: limits.stringUtf8Bytes,
        },
      );
    }
  }

  function beginContainer(
    frame: ContainerFrame,
    startLine: number,
    startCharacter: number,
    path: JSONPath,
  ): void {
    countNode(startLine, startCharacter, path);
    const nextDepth = containers.length + 1;
    if (nextDepth > limits.jsonDepth) {
      throw new WorkshopBoundedJsonError(
        'nesting-depth-exceeded',
        'JSON input exceeds the nesting-depth limit',
        {
          ...location(startLine, startCharacter, path),
          actual: nextDepth,
          limit: limits.jsonDepth,
        },
      );
    }
    containers.push(frame);
    jsonDepth = Math.max(jsonDepth, nextDepth);
  }

  function endContainer(expectedKind: ContainerFrame['kind']): void {
    const frame = containers.pop();
    if (frame?.kind !== expectedKind) {
      throw new WorkshopBoundedJsonError('invalid-json', 'JSON containers are unbalanced');
    }
  }

  const visitor: JSONVisitor = {
    onObjectBegin(_offset, _length, startLine, startCharacter, pathSupplier) {
      beginContainer(
        { kind: 'object', properties: new Set() },
        startLine,
        startCharacter,
        pathSupplier(),
      );
    },
    onObjectProperty(property, _offset, _length, startLine, startCharacter, pathSupplier) {
      const frame = containers.at(-1);
      const path = [...pathSupplier(), property];
      if (frame?.kind !== 'object') {
        throw new WorkshopBoundedJsonError(
          'invalid-json',
          'JSON property is outside an object',
          location(startLine, startCharacter, path),
        );
      }
      if (frame.properties.has(property)) {
        throw new WorkshopBoundedJsonError(
          'duplicate-key',
          'JSON object contains a duplicate key',
          location(startLine, startCharacter, path),
        );
      }
      frame.properties.add(property);
      countNode(startLine, startCharacter, path);
      inspectString(property, startLine, startCharacter, path);
    },
    onObjectEnd() {
      endContainer('object');
    },
    onArrayBegin(_offset, _length, startLine, startCharacter, pathSupplier) {
      beginContainer({ kind: 'array' }, startLine, startCharacter, pathSupplier());
    },
    onArrayEnd() {
      endContainer('array');
    },
    onLiteralValue(value, _offset, _length, startLine, startCharacter, pathSupplier) {
      const path = pathSupplier();
      countNode(startLine, startCharacter, path);
      if (typeof value === 'string') {
        inspectString(value, startLine, startCharacter, path);
        return;
      }
      if (
        value !== null
        && typeof value !== 'boolean'
        && (typeof value !== 'number' || !Number.isFinite(value))
      ) {
        throw new WorkshopBoundedJsonError(
          'invalid-json',
          'JSON input contains an invalid literal',
          location(startLine, startCharacter, path),
        );
      }
    },
    onError(_error, _offset, _length, startLine, startCharacter) {
      throw new WorkshopBoundedJsonError(
        'invalid-json',
        'JSON input is not strict JSON',
        { line: startLine + 1, column: startCharacter + 1 },
      );
    },
  };

  // The structural scan and JSON.parse must see the same text. The input budget includes the BOM.
  const json = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  visit(json, visitor, {
    allowEmptyContent: false,
    allowTrailingComma: false,
    disallowComments: true,
  });
  if (containers.length !== 0 || jsonNodes === 0) {
    throw new WorkshopBoundedJsonError('invalid-json', 'JSON input must contain one value');
  }

  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    // eslint-disable-next-line daoyuan-errors/caught-error-cause -- JSON.parse's SyntaxError quotes the user's JSON input.
    throw new WorkshopBoundedJsonError('invalid-json', 'JSON input is not strict JSON');
  }
  return Object.freeze({
    value,
    resourceUsage: Object.freeze({
      utf8Bytes,
      jsonDepth,
      jsonNodes,
      maxStringUtf8Bytes,
    }),
  });
}
