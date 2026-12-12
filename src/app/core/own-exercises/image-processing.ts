import { InjectionToken } from '@angular/core';

/**
 * Preparación de las fotos de un ejercicio propio: redimensiona (lado mayor ≤ 1280 px) y recodifica a
 * WebP (o JPEG si el navegador no escribe WebP). Recodificar desde un canvas elimina los metadatos (EXIF,
 * GPS) de la foto original; createImageBitmap aplica antes la orientación para que no se gire.
 */
export const MAX_IMAGE_SIDE = 1280;
export const IMAGE_QUALITY = 0.8;
/** Tope del bucket (1 MiB): una foto procesada que lo supere se rechaza. */
export const MAX_IMAGE_BYTES = 1_048_576;

export type ImageMime = 'image/webp' | 'image/jpeg';

/** Dimensiones que caben en `max` px de lado mayor, sin agrandar y conservando la proporción. */
export function fitWithin(width: number, height: number, max = MAX_IMAGE_SIDE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) throw new RangeError('Dimensiones de imagen no válidas');
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Extensión del objeto en Storage (la admite la política y la validación de la base). */
export function extensionFor(mime: string): 'webp' | 'jpg' {
  return mime === 'image/webp' ? 'webp' : 'jpg';
}

/** Piezas del navegador, inyectables para probar sin canvas real. */
export interface ImagePipeline {
  decode(source: Blob): Promise<{ width: number; height: number; close?: () => void; bitmap: unknown }>;
  encode(bitmap: unknown, width: number, height: number, mime: ImageMime, quality: number): Promise<Blob | null>;
}

type Decoded = Awaited<ReturnType<ImagePipeline['decode']>>;

/** Funciones del navegador que usa la decodificación (inyectables para probar el respaldo). */
export interface DecodeEnv {
  createImageBitmap?: (source: Blob, options?: ImageBitmapOptions) => Promise<ImageBitmap>;
  /** Respaldo con <img> + decode(). */
  loadImage: (source: Blob) => Promise<Decoded>;
}

const imageElementLoader = async (source: Blob): Promise<Decoded> => {
  const url = URL.createObjectURL(source);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight, bitmap: img, close: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
};

/**
 * Decodifica aplicando la orientación EXIF. WebView antiguos: si createImageBitmap rechaza la opción
 * {imageOrientation:'from-image'} se reintenta sin opciones, y si no existe se usa <img> + decode().
 */
export async function decodeBlob(
  source: Blob,
  env: DecodeEnv = {
    createImageBitmap: typeof createImageBitmap === 'function' ? createImageBitmap.bind(globalThis) : undefined,
    loadImage: imageElementLoader,
  },
): Promise<Decoded> {
  const create = env.createImageBitmap;
  if (!create) return env.loadImage(source);
  let bitmap: ImageBitmap;
  try {
    bitmap = await create(source, { imageOrientation: 'from-image' });
  } catch {
    try {
      bitmap = await create(source);
    } catch {
      return env.loadImage(source);
    }
  }
  return { width: bitmap.width, height: bitmap.height, close: () => bitmap.close(), bitmap };
}

export const browserPipeline: ImagePipeline = {
  decode: (source) => decodeBlob(source),
  async encode(bitmap, width, height, mime, quality) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap as ImageBitmap, 0, 0, width, height);
    return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
  },
};

export class ImageProcessingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageProcessingError';
  }
}

/**
 * Devuelve la imagen reducida y recodificada (WebP; JPEG si el navegador devuelve otro formato).
 * Lanza ImageProcessingError si el archivo no es una imagen legible o el resultado supera MAX_IMAGE_BYTES.
 */
export async function processImage(source: Blob, pipeline: ImagePipeline = browserPipeline): Promise<Blob> {
  let decoded: Awaited<ReturnType<ImagePipeline['decode']>>;
  try {
    decoded = await pipeline.decode(source);
  } catch {
    throw new ImageProcessingError('No se pudo leer la imagen.');
  }
  try {
    const { width, height } = fitWithin(decoded.width, decoded.height);
    let out = await pipeline.encode(decoded.bitmap, width, height, 'image/webp', IMAGE_QUALITY);
    // Algunos navegadores no escriben WebP y devuelven PNG: se pide JPEG.
    if (!out || out.type !== 'image/webp')
      out = await pipeline.encode(decoded.bitmap, width, height, 'image/jpeg', IMAGE_QUALITY);
    if (!out || (out.type !== 'image/webp' && out.type !== 'image/jpeg')) {
      throw new ImageProcessingError('Tu navegador no pudo preparar la imagen.');
    }
    if (out.size > MAX_IMAGE_BYTES) throw new ImageProcessingError('La imagen pesa demasiado.');
    return out;
  } finally {
    decoded.close?.();
  }
}

/** Procesador de imágenes inyectable (la app usa processImage; las pruebas lo sustituyen). */
export const IMAGE_PROCESSOR = new InjectionToken<(source: Blob) => Promise<Blob>>('IMAGE_PROCESSOR', {
  providedIn: 'root',
  factory: () => processImage,
});
