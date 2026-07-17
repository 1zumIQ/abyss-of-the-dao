export {
  buildTermIndex,
  type BuildTermIndexInput,
  type TermSummaryOverrides,
} from './term-index';
export {
  TERM_INDEX_SCHEMA_VERSION,
  decodeTermIndex,
  decodeTermIndexJson,
  encodeTermIndex,
  termIndexCodec,
  termIndexDataSchema,
  termRecordSchema,
  type TermIndex,
  type TermIndexEnvelope,
  type TermKind,
  type TermRecord,
} from './term-index-codec';
export { markdownPlainTextSummary } from './markdown-summary';
