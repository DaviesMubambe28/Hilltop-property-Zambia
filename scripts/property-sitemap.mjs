const SITE = 'https://hilltopproperties.co.zm';
const BACKEND = 'https://gqeysaqfholtxkkbvemy.supabase.co';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PAGE_SIZE = 500;
const MAX_URLS = 5000; // V1 safety cap; partition larger inventories.
import { fetchReleaseResource } from './release-network.mjs';

function publicKey(key, projectRef = 'gqeysaqfholtxkkbvemy') {
  if (typeof key !== 'string') return false;
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  try {
    const parts = key.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return payload.role === 'anon' && (projectRef === 'ci-local'
      ? !payload.ref || payload.ref === 'hilltop-ci-local'
      : payload.ref === projectRef);
  } catch { return false; }
}
export function validateConfig(env) {
  const site = env.VITE_SITE_URL?.replace(/\/$/, '');
  const backend = env.VITE_SUPABASE_URL?.replace(/\/$/, '');
  const key = env.VITE_SUPABASE_ANON_KEY;
  const ciLocal = env.HILLTOP_CI_LOCAL_STACK === '1' && env.GITHUB_ACTIONS === 'true';
  if (ciLocal) {
    if (site !== SITE || backend !== 'http://127.0.0.1:54321' ||
        env.SUPABASE_ACCESS_TOKEN || env.SUPABASE_DB_PASSWORD ||
        typeof key !== 'string' || !publicKey(key, 'ci-local')) {
      throw new Error('Invalid isolated CI release configuration');
    }
    return { site, backend, key };
  }
  const staging = env.HILLTOP_STAGING_BUILD === '1';
  const projectRef = staging ? env.VITE_SUPABASE_PROJECT_REF : 'gqeysaqfholtxkkbvemy';
  const validBackend = staging
    ? /^[a-z0-9]{20}$/.test(projectRef ?? '') && projectRef !== 'gqeysaqfholtxkkbvemy' && backend === `https://${projectRef}.supabase.co`
    : backend === BACKEND;
  if (site !== SITE || !validBackend || !publicKey(key, projectRef)) throw new Error('Invalid sitemap configuration');
  return { site, backend, key };
}
function xmlEscape(value) {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
}
export async function createPropertySitemap(env, fetcher = fetch) {
  const { site, backend, key } = validateConfig(env);
  const headers = { apikey: key, Accept: 'application/json' };
  if (!key.startsWith('sb_publishable_')) headers.Authorization = `Bearer ${key}`;
  const seen = new Set();
  const urls = [];
  let cursor = null;
  // Keyset pagination, with no assumption about the server's response-size cap.
  for (let page = 0; page <= 500; page++) {
    const url = new URL('/rest/v1/properties', backend);
    url.search = new URLSearchParams({select:'slug,status,review_status,is_available',status:'eq.published',review_status:'eq.published',is_available:'eq.true',order:'slug.asc',limit:String(PAGE_SIZE)}).toString();
    if (cursor !== null) url.searchParams.set('slug', `gt.${cursor}`);
    const result = await fetchReleaseResource(fetcher, url, { headers, redirect: 'error', cache: 'no-store' }, {stage:`public sitemap page ${page + 1}`});
    if (!result.ok) throw new Error('Property inventory unavailable');
    const rows = await result.json();
    if (!Array.isArray(rows) || rows.length > PAGE_SIZE) throw new Error('Invalid inventory response');
    if (!rows.length) {
      return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.map(loc => `  <url><loc>${xmlEscape(loc)}</loc></url>`).join('\n') + '\n</urlset>\n';
    }
    for (const row of rows) {
      if (!row || typeof row.slug !== 'string' || row.slug.length > 200 || !SLUG.test(row.slug) || row.status !== 'published' || row.review_status !== 'published' || row.is_available !== true || seen.has(row.slug) || (cursor && row.slug <= cursor)) throw new Error('Invalid public inventory row');
      seen.add(row.slug);
      cursor = row.slug;
      if (seen.size > MAX_URLS) throw new Error('Inventory requires sitemap partitioning');
      // The local preview fixtures use demo-* slugs; never advertise those.
      if (!row.slug.startsWith('demo-')) urls.push(`${site}/property/${row.slug}/`);
    }
  }
  throw new Error('Pagination limit exceeded');
}
export function makeHandler(env, fetcher = fetch) {
  return async request => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', {status:405, headers:{Allow:'GET, HEAD','Cache-Control':'no-store'}});
    try {
      const xml = await createPropertySitemap(env, fetcher);
      return new Response(request.method === 'HEAD' ? null : xml, {headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    } catch {
      // Never disclose upstream errors, keys, private rows or partial sitemaps.
      return new Response(request.method === 'HEAD' ? null : 'Property sitemap temporarily unavailable.', {status:503, headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Retry-After':'300'}});
    }
  };
}
