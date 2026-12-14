import { requireSupabase } from '../supabase';
import { resolvePropertyImage } from './property-media';

export const AGENT_PHOTO_BUCKET = 'agent-avatars';

export async function resolveAgentPhoto(path: string): Promise<string> {
  if (!path || path.startsWith('/') || path.includes('..') || path.includes('\\')) throw new Error('Invalid agent photograph path.');
  if (/^avatars\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|png|webp)$/.test(path)) {
    const { data, error } = await requireSupabase().storage.from(AGENT_PHOTO_BUCKET).createSignedUrl(path, 300);
    if (!error && data?.signedUrl) return data.signedUrl;
    // Historic photo_path records may use this folder name in property-media.
  }
  return resolvePropertyImage(path);
}

export async function prepareAgentPhoto(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error('The selected photograph could not be opened. Choose a valid image file.'); }
  if (file.size <= 1024 * 1024) { bitmap.close(); return file; }
  try {
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const optimized = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', .86));
    if (optimized && optimized.size < file.size) return new File([optimized], 'agent-photo.webp', { type: 'image/webp' });
  } catch { /* Keep the validated original when browser image processing is unavailable. */ }
  finally { bitmap.close(); }
  return file;
}
