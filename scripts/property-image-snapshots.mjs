import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { fetchReleaseResource } from './release-network.mjs';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_RELEASE_BYTES = 40 * 1024 * 1024;
const TYPES = new Map([['image/jpeg','jpg'],['image/png','png'],['image/webp','webp'],['image/avif','avif']]);
const LOCAL = /^\/assets\/[a-zA-Z0-9/_-]+\.(?:jpe?g|png|webp|avif)$/;

export async function snapshotPublicImages(rows, dist, signImage, fetchImage = fetch) {
  const directory = join(dist, 'assets', 'listing-snapshots');
  let bytes = 0;
  let count = 0;
  const result = [];
  for (const row of rows) {
    const image = [...(row.images ?? [])].sort((a,b) => Number(b.is_primary) - Number(a.is_primary) || (a.position ?? 0) - (b.position ?? 0))[0];
    if (!image) { result.push(row); continue; }
    const path = image.storage_path;
    if (LOCAL.test(path)) { result.push({...row, images:[image]}); continue; }
    if (typeof path !== 'string' || !path || path.includes('..') || path.startsWith('/') || path.includes('\\')) throw new Error(`Unsafe public image path: ${row.slug}`);
    const signed = await signImage(path);
    const response = await fetchReleaseResource(fetchImage, signed, {redirect:'error',cache:'no-store'}, {stage:`public photo ${row.slug}`,timeoutMs:20000});
    if (!response.ok) throw new Error(`Public image unavailable: ${row.slug}`);
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const extension = TYPES.get(type);
    if (!extension) throw new Error(`Unsupported public image type: ${row.slug}`);
    const announced = Number(response.headers.get('content-length'));
    if (announced > MAX_IMAGE_BYTES) throw new Error(`Public image exceeds 5 MiB: ${row.slug}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length || buffer.length > MAX_IMAGE_BYTES || bytes + buffer.length > MAX_RELEASE_BYTES) throw new Error(`Public image exceeds release size limit: ${row.slug}`);
    bytes += buffer.length;
    count++;
    const digest = createHash('sha256').update(buffer).digest('hex').slice(0, 16);
    const name = `${row.slug}-${digest}.${extension}`;
    await mkdir(directory, {recursive:true});
    await writeFile(join(directory,name),buffer);
    result.push({...row,images:[{...image,storage_path:`/assets/listing-snapshots/${name}`}]});
  }
  return {rows:result,count,bytes};
}

export async function snapshotPublicImagesFromSupabase(rows, dist, env) {
  const key = env.HILLTOP_PUBLICATION_GATE === '1' ? env.RELEASE_SUPABASE_SERVICE_ROLE_KEY : env.VITE_SUPABASE_ANON_KEY;
  if (!key) throw new Error('Image snapshot credential is unavailable');
  const client = createClient(env.VITE_SUPABASE_URL,key,{global:{fetch:(url,options) => fetchReleaseResource(fetch,url,options,{stage:'public photo signing',timeoutMs:15000})}});
  return snapshotPublicImages(rows,dist,async path => {
    const {data,error} = await client.storage.from('property-media').createSignedUrl(path,60);
    if (error || !data?.signedUrl) throw new Error('Public listing photo could not be signed');
    return data.signedUrl;
  });
}
