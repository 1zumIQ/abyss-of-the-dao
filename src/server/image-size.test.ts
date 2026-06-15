import { resolveImageSize } from './image-size';

function makePngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0x00, 0x00, 0x00, 0x0d], 8);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

describe('resolveImageSize', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reads png dimensions from a ranged image response', async () => {
    const pngHeader = makePngHeader(1049, 1500);
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      arrayBuffer: async () => pngHeader.buffer,
    } as Response);

    await expect(resolveImageSize('https://example.test/xiao-d.png')).resolves.toEqual({
      width: 1049,
      height: 1500,
    });
    expect(fetchMock).toHaveBeenCalledWith('https://example.test/xiao-d.png', {
      headers: { range: 'bytes=0-65535' },
      next: { revalidate: 2592000 },
    });
  });

  it('returns undefined when dimensions cannot be read', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'));

    await expect(resolveImageSize('https://example.test/missing.png')).resolves.toBeUndefined();
  });
});
