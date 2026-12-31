import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { crc32, inflateSync } from 'node:zlib';

import { extractDaoYuanCoreVersion } from '@daoyuan/content/versioning/core-version';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import * as z from 'zod';

/**
 * Reads a supplied character card (a SillyTavern PNG or its exact JSON)
 * strictly as data: PNG chunks are walked and CRC-checked, `chara`/`ccv3`
 * text payloads are base64-decoded and parsed as JSON, and nothing embedded
 * in the card is ever evaluated.
 */
const PNG_SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const TEXT_CHUNK_TYPES = new Set(['tEXt', 'zTXt', 'iTXt']);
const CARD_PAYLOAD_KEYS = ['chara', 'ccv3'] as const;
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/u;

type PayloadKey = typeof CARD_PAYLOAD_KEYS[number];

export type CardFileFormat = 'png' | 'json';

export type CardDigest = Readonly<{ sha256: string; byteLength: number }>;

export type PngChunkRecord = Readonly<{ type: string; length: number; crcValid: boolean }>;

export type CardSummary = Readonly<{
  spec: string | null;
  specVersion: string | null;
  name: string;
  /** The SemVer `data.name` names, when it follows the DaoYuan naming rule. */
  detectedCoreVersion: string | null;
  worldbookEntries: number;
  regexScripts: number;
  sourceScripts: number;
}>;

export type CardFileInspection = Readonly<{
  format: CardFileFormat;
  file: CardDigest;
  png: Readonly<{
    chunks: readonly PngChunkRecord[];
    allCrcValid: boolean;
    textKeywords: readonly string[];
    /** Digest of the metadata-free cover: every non-text chunk, byte for byte. */
    cover: CardDigest;
  }> | null;
  payloads: Readonly<Partial<Record<PayloadKey, CardDigest>>>;
  /** `true` when both payloads decode to identical bytes, `null` when fewer than two exist. */
  payloadsAgree: boolean | null;
  source: CardDigest | null;
  card: CardSummary | null;
  problems: readonly string[];
}>;

export type DecodedCardFile = Readonly<{
  inspection: CardFileInspection;
  /** The exact source JSON bytes, or `null` when the card is unusable. */
  sourceBytes: Uint8Array | null;
  /** PNG cover without text metadata; `null` for a JSON card. */
  coverBytes: Uint8Array | null;
}>;

const cardSummarySchema = z.looseObject({
  spec: z.string().optional(),
  spec_version: z.string().optional(),
  data: z.looseObject({
    name: z.string(),
    character_book: z.looseObject({ entries: z.array(z.unknown()) }).optional(),
    extensions: z.looseObject({
      regex_scripts: z.array(z.unknown()).optional(),
      tavern_helper: z.looseObject({ scripts: z.array(z.unknown()).optional() }).optional(),
    }).optional(),
  }),
});

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function digest(bytes: Uint8Array): CardDigest {
  return { sha256: sha256Hex(bytes), byteLength: bytes.byteLength };
}

function isPng(bytes: Uint8Array): boolean {
  return bytes.byteLength >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((value, index) => bytes[index] === value);
}

type RawChunk = Readonly<{ type: string; data: Uint8Array; raw: Uint8Array; crcValid: boolean }>;

function readPngChunks(bytes: Uint8Array, problems: string[]): RawChunk[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: RawChunk[] = [];
  let offset = PNG_SIGNATURE.length;
  while (offset < bytes.byteLength) {
    if (offset + 12 > bytes.byteLength) {
      problems.push(`Truncated PNG chunk header at byte ${offset}`);
      break;
    }
    const length = view.getUint32(offset);
    const end = offset + 12 + length;
    if (end > bytes.byteLength) {
      problems.push(`Truncated PNG chunk at byte ${offset}`);
      break;
    }
    const typeAndData = bytes.subarray(offset + 4, offset + 8 + length);
    const type = Buffer.from(bytes.subarray(offset + 4, offset + 8)).toString('latin1');
    const crcValid = crc32(typeAndData) === view.getUint32(offset + 8 + length);
    if (!crcValid) problems.push(`PNG chunk ${type} at byte ${offset} has an invalid CRC`);
    chunks.push({ type, data: bytes.subarray(offset + 8, offset + 8 + length), raw: bytes.subarray(offset, end), crcValid });
    offset = end;
    if (type === 'IEND') break;
  }
  if (chunks.at(-1)?.type !== 'IEND') problems.push('PNG has no IEND chunk');
  else if (offset !== bytes.byteLength) problems.push('PNG has trailing bytes after IEND');
  return chunks;
}

/** One PNG text chunk as keyword and text, or `null` for an unreadable chunk. */
function readTextChunk(chunk: RawChunk): Readonly<{ keyword: string; text: string }> | null {
  const separator = chunk.data.indexOf(0);
  if (separator <= 0) return null;
  const keyword = Buffer.from(chunk.data.subarray(0, separator)).toString('latin1');
  const rest = chunk.data.subarray(separator + 1);
  try {
    if (chunk.type === 'tEXt') return { keyword, text: Buffer.from(rest).toString('latin1') };
    if (chunk.type === 'zTXt') return { keyword, text: inflateSync(rest.subarray(1)).toString('latin1') };
    // iTXt: compression flag, method, language tag\0, translated keyword\0, text.
    const compressed = rest[0] === 1;
    const languageEnd = rest.indexOf(0, 2);
    const translatedEnd = languageEnd < 0 ? -1 : rest.indexOf(0, languageEnd + 1);
    if (translatedEnd < 0) return null;
    const text = rest.subarray(translatedEnd + 1);
    return { keyword, text: (compressed ? inflateSync(text) : Buffer.from(text)).toString('utf8') };
  } catch {
    // A chunk that does not inflate is unreadable, which the card reader lists as a problem.
    return null;
  }
}

function decodeBase64(text: string): Uint8Array | null {
  const compact = text.trim();
  if (compact.length % 4 !== 0 || !BASE64_PATTERN.test(compact)) return null;
  return new Uint8Array(Buffer.from(compact, 'base64'));
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && Buffer.compare(left, right) === 0;
}

function summarizeCard(sourceBytes: Uint8Array, problems: string[]): CardSummary | null {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(sourceBytes));
  } catch {
    problems.push('Card source is not valid UTF-8 JSON');
    return null;
  }
  const parsed = cardSummarySchema.safeParse(value);
  if (!parsed.success) {
    problems.push('Card source has no data.name');
    return null;
  }
  const card = parsed.data;
  const detected = extractDaoYuanCoreVersion(card.data.name);
  return {
    spec: card.spec ?? null,
    specVersion: card.spec_version ?? null,
    name: card.data.name,
    detectedCoreVersion: detected.success ? detected.coreVersion : null,
    worldbookEntries: card.data.character_book?.entries.length ?? 0,
    regexScripts: card.data.extensions?.regex_scripts?.length ?? 0,
    sourceScripts: card.data.extensions?.tavern_helper?.scripts?.length ?? 0,
  };
}

export type CardSourceReference = Readonly<{ coreVersion?: string; cardPath?: string }>;

/**
 * The parsed source an exact version (`data/cards/<version>/source.json`) or
 * a supplied card names; fails when the card cannot be used as a source.
 */
export function readReferencedCardSource(
  reference: CardSourceReference,
  repositoryRoot: string,
): Readonly<{ label: string; source: unknown; formalName: string | null }> {
  if ((reference.coreVersion === undefined) === (reference.cardPath === undefined)) {
    throw new Error('Name exactly one exact version or card file');
  }
  if (reference.coreVersion !== undefined) {
    const sourcePath = catalogDataCardSourcePath(reference.coreVersion);
    if (!fs.existsSync(sourcePath)) throw new Error(`Exact source ${reference.coreVersion} is not extracted: ${path.relative(repositoryRoot, sourcePath)}`);
    const decoded = decodeCardFile(new Uint8Array(fs.readFileSync(sourcePath)));
    if (!decoded.sourceBytes) throw new Error(`Exact source ${reference.coreVersion} is unusable: ${decoded.inspection.problems.join('; ')}`);
    return { label: reference.coreVersion, source: JSON.parse(Buffer.from(decoded.sourceBytes).toString('utf8')), formalName: decoded.inspection.card?.name ?? null };
  }
  const cardPath = path.resolve(repositoryRoot, reference.cardPath!);
  const decoded = decodeCardFile(new Uint8Array(fs.readFileSync(cardPath)));
  if (!decoded.sourceBytes) throw new Error(`Card ${reference.cardPath} is unusable: ${decoded.inspection.problems.join('; ')}`);
  return {
    label: path.basename(cardPath),
    source: JSON.parse(Buffer.from(decoded.sourceBytes).toString('utf8')),
    formalName: decoded.inspection.card?.name ?? null,
  };
}

/** Decodes a PNG or JSON card without executing any of its content. */
export function decodeCardFile(bytes: Uint8Array): DecodedCardFile {
  const problems: string[] = [];
  if (!isPng(bytes)) {
    const card = summarizeCard(bytes, problems);
    return {
      inspection: {
        format: 'json',
        file: digest(bytes),
        png: null,
        payloads: {},
        payloadsAgree: null,
        source: card ? digest(bytes) : null,
        card,
        problems,
      },
      sourceBytes: card ? bytes : null,
      coverBytes: null,
    };
  }

  const chunks = readPngChunks(bytes, problems);
  const payloads: Partial<Record<PayloadKey, Uint8Array>> = {};
  const textKeywords: string[] = [];
  for (const chunk of chunks.filter(({ type }) => TEXT_CHUNK_TYPES.has(type))) {
    const text = readTextChunk(chunk);
    if (!text) {
      problems.push(`PNG ${chunk.type} chunk cannot be read`);
      continue;
    }
    textKeywords.push(text.keyword);
    const key = CARD_PAYLOAD_KEYS.find((candidate) => candidate === text.keyword.toLowerCase());
    if (!key) continue;
    if (payloads[key]) {
      problems.push(`PNG has more than one ${key} payload`);
      continue;
    }
    const decoded = decodeBase64(text.text);
    if (decoded) payloads[key] = decoded;
    else problems.push(`PNG ${key} payload is not valid base64`);
  }
  const cover = Buffer.concat([PNG_SIGNATURE, ...chunks.filter(({ type }) => !TEXT_CHUNK_TYPES.has(type)).map(({ raw }) => raw)]);

  const decoded = CARD_PAYLOAD_KEYS.flatMap((key) => (payloads[key] ? [payloads[key]] : []));
  const payloadsAgree = decoded.length < 2 ? null : sameBytes(decoded[0]!, decoded[1]!);
  if (decoded.length === 0) problems.push('PNG has no chara or ccv3 payload');
  if (payloadsAgree === false) problems.push('Decoded chara and ccv3 payloads differ; verify the source instead of choosing one');
  const candidate = payloadsAgree === false ? null : decoded[0] ?? null;
  const card = candidate ? summarizeCard(candidate, problems) : null;
  const usable = card !== null && chunks.every(({ crcValid }) => crcValid);

  return {
    inspection: {
      format: 'png',
      file: digest(bytes),
      png: {
        chunks: chunks.map(({ type, data, crcValid }) => ({ type, length: data.byteLength, crcValid })),
        allCrcValid: chunks.every(({ crcValid }) => crcValid),
        textKeywords,
        cover: digest(cover),
      },
      payloads: Object.fromEntries(CARD_PAYLOAD_KEYS.flatMap((key) => (payloads[key] ? [[key, digest(payloads[key])]] : []))),
      payloadsAgree,
      source: candidate && card ? digest(candidate) : null,
      card,
      problems,
    },
    sourceBytes: usable ? candidate : null,
    coverBytes: new Uint8Array(cover),
  };
}
