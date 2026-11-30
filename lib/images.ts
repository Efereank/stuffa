import sharp from 'sharp';

export interface ImageOptimizationOptions {
  maxWidth: number;
  maxHeight: number;
  quality?: number;
}

export interface PreparedImage {
  data: Buffer | ArrayBuffer;
  contentType: string;
  extension: string;
}

async function optimizeImage(
  input: ArrayBuffer,
  { maxWidth, maxHeight, quality = 80 }: ImageOptimizationOptions,
) {
  const data = await sharp(Buffer.from(input))
    .rotate()
    .resize({
      width: maxWidth,
      height: maxHeight,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality })
    .toBuffer();

  return {
    data,
    contentType: 'image/webp',
    extension: 'webp',
  };
}

/**
 * Convierte la imagen a WebP y la limita a las dimensiones indicadas.
 * Si sharp no puede procesarla (por ejemplo, un HEIC sin soporte),
 * devuelve el original para no romper la subida.
 */
export async function prepareImageUpload(
  file: File,
  options: ImageOptimizationOptions,
): Promise<PreparedImage> {
  const input = await file.arrayBuffer();

  try {
    return await optimizeImage(input, options);
  } catch (error) {
    console.error('[images] no se pudo optimizar; se sube el original', error);
    const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';

    return {
      data: input,
      contentType: file.type,
      extension,
    };
  }
}
