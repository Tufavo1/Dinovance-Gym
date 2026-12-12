import {
  decodeBlob,
  extensionFor,
  fitWithin,
  IMAGE_QUALITY,
  ImageProcessingError,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_SIDE,
  processImage,
  type ImagePipeline,
} from './image-processing';

describe('fitWithin', () => {
  it.each([
    { w: 4000, h: 3000, expected: { width: 1280, height: 960 } },
    { w: 3000, h: 4000, expected: { width: 960, height: 1280 } },
    { w: 1280, h: 1280, expected: { width: 1280, height: 1280 } },
    { w: 800, h: 600, expected: { width: 800, height: 600 } },
    { w: 12800, h: 1, expected: { width: 1280, height: 1 } },
    { w: 1281, h: 1, expected: { width: 1280, height: 1 } },
  ])('$w x $h cabe en $expected.width x $expected.height', ({ w, h, expected }) => {
    expect(fitWithin(w, h)).toEqual(expected);
  });

  it('nunca agranda y respeta el máximo indicado', () => {
    expect(fitWithin(100, 50)).toEqual({ width: 100, height: 50 });
    expect(fitWithin(1000, 500, 200)).toEqual({ width: 200, height: 100 });
    expect(MAX_IMAGE_SIDE).toBe(1280);
  });

  it.each([
    [0, 10],
    [10, 0],
    [-5, 10],
    [Number.NaN, 10],
  ])('rechaza dimensiones no válidas (%s x %s)', (w, h) => {
    expect(() => fitWithin(w, h)).toThrow(RangeError);
  });
});

describe('extensionFor', () => {
  it('usa webp para WebP y jpg para lo demás', () => {
    expect(extensionFor('image/webp')).toBe('webp');
    expect(extensionFor('image/jpeg')).toBe('jpg');
  });
});

function pipeline(opts: { width?: number; height?: number; webp?: boolean; size?: number; fail?: boolean } = {}) {
  const close = vi.fn();
  const encode = vi.fn(async (_b: unknown, _w: number, _h: number, mime: string) => {
    const type = mime === 'image/webp' && opts.webp === false ? 'image/png' : mime;
    return new Blob([new Uint8Array(opts.size ?? 100)], { type });
  });
  const p: ImagePipeline = {
    decode: async () => {
      if (opts.fail) throw new Error('no es imagen');
      return { width: opts.width ?? 4000, height: opts.height ?? 3000, bitmap: {}, close };
    },
    encode,
  };
  return { p, close, encode };
}

describe('processImage', () => {
  const source = new Blob(['x'], { type: 'image/heic' });

  it('reduce a 1280 px y recodifica a WebP con calidad fija', async () => {
    const { p, encode, close } = pipeline();
    const out = await processImage(source, p);
    expect(out.type).toBe('image/webp');
    expect(encode).toHaveBeenCalledTimes(1);
    expect(encode).toHaveBeenCalledWith(expect.anything(), 1280, 960, 'image/webp', IMAGE_QUALITY);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('usa JPEG si el navegador no escribe WebP', async () => {
    const { p, encode } = pipeline({ webp: false });
    const out = await processImage(source, p);
    expect(out.type).toBe('image/jpeg');
    expect(encode).toHaveBeenLastCalledWith(expect.anything(), 1280, 960, 'image/jpeg', IMAGE_QUALITY);
  });

  it('no agranda una imagen pequeña', async () => {
    const { p, encode } = pipeline({ width: 640, height: 480 });
    await processImage(source, p);
    expect(encode).toHaveBeenCalledWith(expect.anything(), 640, 480, 'image/webp', IMAGE_QUALITY);
  });

  it('rechaza un archivo que no se puede leer', async () => {
    await expect(processImage(source, pipeline({ fail: true }).p)).rejects.toBeInstanceOf(ImageProcessingError);
  });

  it('rechaza un resultado más grande que el tope del bucket y libera el bitmap', async () => {
    const { p, close } = pipeline({ size: MAX_IMAGE_BYTES + 1 });
    await expect(processImage(source, p)).rejects.toBeInstanceOf(ImageProcessingError);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('acepta justo el tope', async () => {
    const out = await processImage(source, pipeline({ size: MAX_IMAGE_BYTES }).p);
    expect(out.size).toBe(MAX_IMAGE_BYTES);
  });

  it('falla si el navegador no puede codificar', async () => {
    const p: ImagePipeline = { decode: async () => ({ width: 10, height: 10, bitmap: {} }), encode: async () => null };
    await expect(processImage(source, p)).rejects.toBeInstanceOf(ImageProcessingError);
  });
});

describe('decodeBlob (respaldos de WebView antiguo)', () => {
  const blob = new Blob(['x']);
  const bmp = { width: 4, height: 3, close: vi.fn() } as unknown as ImageBitmap;
  const loadImage = vi.fn(async () => ({ width: 9, height: 8, bitmap: 'img' }));

  it('usa createImageBitmap con la orientación del archivo', async () => {
    const cib = vi.fn(async () => bmp);
    const d = await decodeBlob(blob, { createImageBitmap: cib, loadImage });
    expect(cib).toHaveBeenCalledWith(blob, { imageOrientation: 'from-image' });
    expect(d.width).toBe(4);
  });

  it('si rechaza la opción, reintenta sin opciones', async () => {
    const cib = vi.fn().mockRejectedValueOnce(new TypeError('enum')).mockResolvedValueOnce(bmp);
    const d = await decodeBlob(blob, { createImageBitmap: cib, loadImage });
    expect(cib).toHaveBeenLastCalledWith(blob);
    expect(d.width).toBe(4);
  });

  it('si createImageBitmap no existe, usa <img> + decode()', async () => {
    const d = await decodeBlob(blob, { loadImage });
    expect(d.width).toBe(9);
  });

  it('si createImageBitmap falla siempre, cae a <img>', async () => {
    const cib = vi.fn().mockRejectedValue(new Error('x'));
    const d = await decodeBlob(blob, { createImageBitmap: cib, loadImage });
    expect(d.height).toBe(8);
  });
});
