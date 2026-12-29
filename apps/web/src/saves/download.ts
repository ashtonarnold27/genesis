/** What a file about a world is called, whatever its seed is made of. */
export const fileName = (seed: string) => `genesis-${seed.replace(/[^\p{L}\p{N}]+/gu, '-')}`;

export function download(file: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** A smaller copy of a picture, for the list of saved worlds. */
export async function shrink(picture: Blob, width: number): Promise<Blob> {
  const bitmap = await createImageBitmap(picture);
  const height = Math.round((width * bitmap.height) / bitmap.width);
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
}
