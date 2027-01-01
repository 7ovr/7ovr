const maxBytes = 3 * 1024 * 1024;
const maxPixels = 16_000_000;
const maxSide = 3000;

export function fittedScale(width: number, height: number, bytes: number) {
  if (bytes <= maxBytes && width * height <= maxPixels) return 1;
  return Math.min(1, maxSide / Math.max(width, height));
}

async function animated(file: File) {
  const head = new Uint8Array(await file.slice(0, 21).arrayBuffer());
  return String.fromCharCode(...head.slice(8, 16)) === "WEBPVP8X" && (head[20]! & 2) > 0;
}

function encode(bitmap: ImageBitmap, scale: number, type: string) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(bitmap.width * scale));
  canvas.height = Math.max(1, Math.floor(bitmap.height * scale));
  const context = canvas.getContext("2d")!;
  if (type === "image/jpeg") {
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
}

export async function fitImage(file: File): Promise<Blob> {
  if (typeof createImageBitmap === "undefined" || (await animated(file))) return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    if (file.size <= maxBytes) return file;
    throw new Error("Invalid image file");
  }
  try {
    let scale = fittedScale(bitmap.width, bitmap.height, file.size);
    if (scale === 1 && file.size <= maxBytes) return file;
    for (let tries = 0; tries < 8; tries++, scale *= 0.8)
      for (const type of ["image/webp", "image/jpeg"]) {
        const image = await encode(bitmap, scale, type);
        if (image && image.size <= maxBytes) return image;
        if (image?.type === "image/webp") break;
      }
  } catch {
    return file;
  } finally {
    bitmap.close();
  }
  return file;
}
