import { crc32, deflateSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { decodeCardFile, sha256Hex } from './card-file';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Uint8Array, options: Readonly<{ corruptCrc?: boolean }> = {}): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.byteLength);
  const typeAndData = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE((crc32(typeAndData) ^ (options.corruptCrc ? 1 : 0)) >>> 0);
  return Buffer.concat([length, typeAndData, crc]);
}

function text(keyword: string, value: string): Buffer {
  return chunk('tEXt', Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0]), Buffer.from(value, 'latin1')]));
}

/** A one-pixel PNG whose image chunks surround the card's text chunks. */
function png(texts: readonly Buffer[], options: Readonly<{ corruptCrc?: boolean }> = {}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 6;
  const image = [
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 0, 255])), options),
  ];
  const end = chunk('IEND', new Uint8Array());
  return {
    bytes: new Uint8Array(Buffer.concat([SIGNATURE, image[0]!, ...texts, image[1]!, end])),
    cover: Buffer.concat([SIGNATURE, ...image, end]),
  };
}

const card = {
  spec: 'chara_card_v3',
  spec_version: '3.0',
  data: {
    name: '《道渊》v9.9.1',
    character_book: { entries: [{ id: 1, comment: '条目', content: '内容' }] },
    extensions: {
      regex_scripts: [{ id: 'r', scriptName: '脚本', replaceString: '<script>globalThis.cardExecuted = true</script>' }],
      tavern_helper: { scripts: [{ name: 'loader', content: 'globalThis.cardExecuted = true' }] },
    },
  },
};
// Arbitrary spacing: the exact decoded bytes are the source, never a re-serialization.
const sourceBytes = Buffer.from(JSON.stringify(card, null, 1), 'utf8');
const base64 = sourceBytes.toString('base64');

describe('decodeCardFile', () => {
  it('returns the exact agreed chara/ccv3 bytes and a cover without text metadata, executing nothing', () => {
    const file = png([text('chara', base64), text('ccv3', base64)]);
    const decoded = decodeCardFile(file.bytes);

    expect(decoded.inspection.problems).toEqual([]);
    expect(decoded.inspection.payloadsAgree).toBe(true);
    expect(Buffer.from(decoded.sourceBytes!)).toEqual(sourceBytes);
    expect(decoded.inspection.source).toEqual({ sha256: sha256Hex(sourceBytes), byteLength: sourceBytes.byteLength });
    expect(Buffer.from(decoded.coverBytes!)).toEqual(file.cover);
    expect(decoded.inspection.png).toMatchObject({ allCrcValid: true, textKeywords: ['chara', 'ccv3'] });
    expect(decoded.inspection.card).toEqual({
      spec: 'chara_card_v3',
      specVersion: '3.0',
      name: '《道渊》v9.9.1',
      detectedCoreVersion: '9.9.1',
      worldbookEntries: 1,
      regexScripts: 1,
      sourceScripts: 1,
    });
    expect((globalThis as { cardExecuted?: boolean }).cardExecuted).toBeUndefined();
  });

  it('refuses to choose between disagreeing payloads', () => {
    const other = Buffer.from(JSON.stringify({ ...card, spec: 'chara_card_v2' })).toString('base64');
    const decoded = decodeCardFile(png([text('chara', base64), text('ccv3', other)]).bytes);
    expect(decoded.inspection.payloadsAgree).toBe(false);
    expect(decoded.sourceBytes).toBeNull();
    expect(decoded.inspection.problems).toContain('Decoded chara and ccv3 payloads differ; verify the source instead of choosing one');
  });

  it('rejects a card with a corrupt chunk CRC', () => {
    const decoded = decodeCardFile(png([text('chara', base64)], { corruptCrc: true }).bytes);
    expect(decoded.inspection.png?.allCrcValid).toBe(false);
    expect(decoded.sourceBytes).toBeNull();
    expect(decoded.inspection.problems.some((problem) => problem.includes('invalid CRC'))).toBe(true);
  });

  it('reads a JSON card as its own exact source', () => {
    const decoded = decodeCardFile(new Uint8Array(sourceBytes));
    expect(decoded.inspection.format).toBe('json');
    expect(Buffer.from(decoded.sourceBytes!)).toEqual(sourceBytes);
    expect(decoded.coverBytes).toBeNull();
  });
});
