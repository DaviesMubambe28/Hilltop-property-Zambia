import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createPropertySitemap, validateConfig } from './property-sitemap.mjs';
import { generateCatalogueCategories } from './catalogue-pages.mjs';
import { snapshotPublicImagesFromSupabase } from './property-image-snapshots.mjs';
import { generateNeighbourhoodPages } from './neighbourhood-pages.mjs';
import { releaseArtifactDigest } from './release-artifact-digest.mjs';
import { applyPublicationCandidates, fetchPublicationRequests, fetchCandidateRelations } from './publication-candidates.mjs';
import { fetchReleaseResource } from './release-network.mjs';

const SITE = 'https://hilltopproperties.co.zm';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LIMIT = 500;
const MAX_ROWS = 5000;
const PUBLIC_SELECT = 'id,reference,slug,title,summary,description,listing_type,status,review_status,is_available,price,price_period,currency,bedrooms,bathrooms,land_size,land_unit,floor_size,published_at,updated_at,location:locations(name,slug),property_type:property_types(name,slug),agent:agents(name,title,phone,email,public_card_visible),images:property_images(storage_path,alt_text,is_primary,position)';
// The release worker alone requests protected staging fields with its separate credential.
const STAGED_SELECT = PUBLIC_SELECT.replace('updated_at,location:', 'updated_at,release_verified_at,location_id,property_type_id,agent_id,location:');

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
export function readableDescription(value, limit = 160) {
  const source = clean(value);
  if (source.length <= limit) return source;
  const sentences = source.match(/[^.!?]+[.!?]+(?:\s|$)/g) ?? [];
  const complete = sentences.join('').trim();
  if (complete.length >= 70 && complete.length <= limit) return complete;
  const cut = source.slice(0, limit - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).trimEnd()}…`;
}
export function propertySeoTitle(row) {
  if (row.status === 'sold' || row.status === 'rented') return `${clean(row.title)} — ${row.status === 'sold' ? 'Sold' : 'Rented'} | Hilltop Properties Zambia`;
  let title = clean(row.title);
  const type = clean(row.property_type?.name);
  const place = clean(row.location?.name);
  if (type && !title.toLowerCase().includes(type.toLowerCase())) title += ` ${type}`;
  if (!/\b(for sale|for rent|to rent|to let|investment)\b/i.test(title)) {
    title += row.listing_type === 'rent' ? ' for Rent' : row.listing_type === 'sale' ? ' for Sale' : ' Investment';
  }
  if (place && !title.toLowerCase().includes(place.toLowerCase())) title += ` in ${place}`;
  const reference = clean(row.reference);
  if (reference && !title.toLowerCase().endsWith(`(${reference.toLowerCase()})`)) title += ` (${reference})`;
  return `${title} | Hilltop Properties Zambia`;
}
const json = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, char => char === '\u2028' ? '\\u2028' : '\\u2029');
const validDate = value => value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null;
const publicImage = path => typeof path === 'string' && /^\/assets\/[a-zA-Z0-9/_-]+\.(?:jpe?g|png|webp|avif)$/.test(path) ? `${SITE}${path}` : null;

export function propertySeo(row) {
  const active = row?.status === 'published' && row.is_available === true;
  const retired = ['sold','rented'].includes(row?.status) && row.is_available === false;
  if (!row || !SLUG.test(row.slug ?? '') || (!active && !retired) || row.review_status !== 'published' || row.slug.startsWith('demo-') || !clean(row.title)) throw new Error('Invalid public property record');
  if (!/^[A-Z]{3}$/.test(row.currency ?? '') || (row.price != null && (!Number.isFinite(Number(row.price)) || Number(row.price) < 0))) throw new Error('Invalid public property price or currency');
  const url = `${SITE}/property/${row.slug}/`;
  const title = propertySeoTitle(row);
  const description = readableDescription(`${retired ? `This property has been ${row.status}. ` : ''}${clean(row.summary || row.description) || `View ${clean(row.title)} with Hilltop Properties Zambia.`}`);
  const images = (row.images ?? []).map(image => publicImage(image.storage_path)).filter(Boolean);
  const agent = row.agent?.public_card_visible === true ? row.agent : null;
  const typeName = clean(row.property_type?.name).toLowerCase();
  const accommodation = /house|apartment|flat|villa|residence|home/.test(typeName);
  const about = {
    '@type': accommodation ? (/apartment|flat/.test(typeName) ? 'Apartment' : 'House') : 'Place', '@id': `${url}#property`, name: clean(row.title),
    ...(row.bedrooms != null && accommodation ? {numberOfBedrooms: row.bedrooms} : {}),
    ...(row.bathrooms != null && accommodation ? {numberOfBathroomsTotal: row.bathrooms} : {}),
    ...(row.floor_size != null && accommodation ? {floorSize:{'@type':'QuantitativeValue',value:Number(row.floor_size),unitCode:'MTK'}} : {}),
    address: {'@type':'PostalAddress', ...(clean(row.location?.name) ? {addressLocality: clean(row.location.name)} : {}), addressCountry:'ZM'},
  };
  const graph = {
    '@context':'https://schema.org', '@type':'RealEstateListing', '@id':`${url}#listing`,
    name: clean(row.title), description: clean(row.description || row.summary), url,
    ...(row.reference ? {identifier: clean(row.reference)} : {}),
    ...(images.length ? {image: images} : {}),
    ...(active && row.price != null && Number.isFinite(Number(row.price)) && /^[A-Z]{3}$/.test(row.currency ?? '') ? {offers:{'@type':'Offer',price:Number(row.price),priceCurrency:row.currency,availability:'https://schema.org/InStock',url}} : {}),
    ...(validDate(row.published_at) ? {datePosted: validDate(row.published_at)} : {}),
    about,
    publisher:{'@type':'RealEstateAgent','@id':`${SITE}/#organization`,name:'Hilltop Properties Zambia',url:SITE},
    ...(agent?.name ? {author:{'@type':'Person',name:clean(agent.name)}} : {}),
  };
  return {url,title,description,images,agent,graph};
}

export function renderPropertyHtml(template, row, available = []) {
  const seo = propertySeo(row);
  const retired = row.status === 'sold' || row.status === 'rented';
  const facts = [
    ['Location', row.location?.name], ['Type', row.property_type?.name],
    ['Availability', retired ? row.status === 'sold' ? 'Sold' : 'Rented' : 'Available'], ['Bedrooms', row.bedrooms], ['Bathrooms', row.bathrooms],
    ['Land area', row.land_size != null ? `${row.land_size} ${row.land_unit ?? ''}` : null],
    ['Floor area', row.floor_size != null ? `${row.floor_size} m²` : null],
  ].filter(([,value]) => value !== null && value !== undefined && clean(value));
  const price = retired ? row.status === 'sold' ? 'Sold' : 'Rented' : row.price == null ? 'Price on request' : `${escapeHtml(row.currency)} ${escapeHtml(Number(row.price).toLocaleString('en-US'))}${row.price_period ? ` ${escapeHtml(row.price_period)}` : ''}`;
  const image = seo.images.slice(0, 4).map((source, index) => {
    const alt = row.images.find(item => publicImage(item.storage_path) === source)?.alt_text || row.title;
    return `<button type="button" disabled><img src="${escapeHtml(source)}" alt="${escapeHtml(alt)}" loading="${index === 0 ? 'eager' : 'lazy'}">${index === 0 ? `<span>View gallery &middot; ${seo.images.length} image${seo.images.length === 1 ? '' : 's'}</span>` : ''}</button>`;
  }).join('');
  const updated = validDate(row.updated_at);
  const content = `<article data-prerendered-property="${escapeHtml(row.slug)}"><div class="property-gallery">${image}</div><div class="property-information hp-detail-layout"><div class="property-overview hp-detail-main"><p class="eyebrow">${escapeHtml(row.reference)} · ${escapeHtml(row.listing_type)}</p>${updated ? `<p class="detail-dates">Record updated <time datetime="${updated}">${escapeHtml(new Intl.DateTimeFormat('en-ZM',{year:'numeric',month:'short',day:'numeric',timeZone:'Africa/Lusaka'}).format(new Date(updated)))}</time></p>` : ''}<h1>${escapeHtml(row.title)}</h1><p class="detail-price hp-detail-price">${price}</p><p class="detail-dates">${retired ? 'This property is no longer available. Explore current listings below.' : 'Listing snapshot. Confirm current price and availability with Hilltop.'}</p><dl class="detail-meta hp-detail-specs">${facts.map(([label,value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl><h2>About this property</h2><p class="property-description">${escapeHtml(row.description || row.summary)}</p></div><aside class="enquiry-sidebar hp-detail-side"><h2>${escapeHtml(seo.agent?.name || 'Speak to Hilltop')}</h2><p>${retired ? 'This property is no longer available. Ask about similar properties.' : 'Ask about availability, property details or arrange a viewing.'}</p><a class="button button-yellow" href="${retired ? '/properties.html' : '/contact.html'}">${retired ? 'Browse available properties' : 'Contact Hilltop'}</a></aside></div></article>`;
  const head = `<link rel="canonical" href="${seo.url}"><meta property="og:url" content="${seo.url}">${seo.images[0] ? `<meta property="og:image" content="${escapeHtml(seo.images[0])}">` : ''}<meta name="twitter:card" content="${seo.images[0] ? 'summary_large_image' : 'summary'}"><script type="application/ld+json" data-public-property-seo>${json(seo.graph)}</script>`;
  const marker = '<div id="property-page-content" aria-live="polite">';
  if (!template.includes(marker) || !template.includes('<!-- HILLTOP_SHARED_HEADER -->') && !template.includes('id="property-main"')) throw new Error('Property template is incompatible');
  return template
    .replace(/<link rel="canonical" href="[^"]*"\s*\/?\s*>/, '')
    .replace(/<meta property="og:url" content="[^"]*"\s*\/?\s*>/, '')
    .replace(/<meta name="twitter:card" content="[^"]*"\s*\/?\s*>/, '')
    .replace(/<link rel="canonical" href="[^"]+"\s*\/?>/g, '')
    .replace(/<meta property="og:url" content="[^"]+"\s*\/?>/g, '')
    .replace(/<meta name="twitter:card" content="[^"]+"\s*\/?>/g, '')
    .replace('<meta name="robots" content="noindex,follow"/>', `<meta name="robots" content="${retired ? 'noindex,follow' : 'index,follow'}"/>`)
    .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(seo.title)}</title>`)
    .replace(/<meta name="description" content="[^"]*"\s*\/>/, `<meta name="description" content="${escapeHtml(seo.description)}"/>`)
    .replace(/<meta property="og:title" content="[^"]*"\s*\/>/, `<meta property="og:title" content="${escapeHtml(seo.title)}"/>`)
    .replace(/<meta property="og:description" content="[^"]*"\s*\/>/, `<meta property="og:description" content="${escapeHtml(seo.description)}"/>`)
    .replace('<meta property="og:type" content="website"/>', '<meta property="og:type" content="article"/>')
    .replace('</head>', `${head}</head>`)
    .replace(/(<div id="property-page-content" aria-live="polite">)[\s\S]*?(<section class="section"><h2>Similar properties)/, `$1${content}</div>$2`)
    .replace('<span id="property-breadcrumb">Listing</span>', `<span id="property-breadcrumb">${escapeHtml(row.title)}</span>`)
    .replace(/(<div class="property-grid" id="similar-properties">)[\s\S]*?(<\/div>)/,
      `$1${retired ? available.filter(item => item.id !== row.id && item.listing_type === row.listing_type).slice(0,3).map(item => `<article class="hp-card"><div class="hp-card-body"><h3><a href="/property/${escapeHtml(item.slug)}/">${escapeHtml(item.title)}</a></h3><p>${escapeHtml(item.location?.name || 'Zambia')}</p></div></article>`).join('') : ''}$2`)
    .replace(retired ? /<script type="module"[^>]*src="\/(?:assets\/property-[^"]+\.js|src\/property-detail\.ts)"[^>]*><\/script>/ : /$^/, '');
}

export async function fetchPublicProperties(env, fetcher = fetch) {
  const {key,backend} = validateConfig(env);
  const releaseKey = env.HILLTOP_PUBLICATION_GATE === '1' ? env.RELEASE_SUPABASE_SERVICE_ROLE_KEY : key;
  if (!releaseKey) throw new Error('Server-side release credential is required');
  const headers = {apikey:releaseKey,Accept:'application/json'};
  if (!releaseKey.startsWith('sb_publishable_') && !releaseKey.startsWith('sb_secret_')) headers.Authorization = `Bearer ${releaseKey}`;
  const rows = [];
  let cursor = null;
  for (let page = 0; page <= Math.ceil(MAX_ROWS / LIMIT); page++) {
    const url = new URL('/rest/v1/properties', backend);
    url.search = new URLSearchParams({select:env.HILLTOP_PUBLICATION_GATE === '1' ? STAGED_SELECT : PUBLIC_SELECT,status:env.HILLTOP_PUBLICATION_GATE === '1' ? 'in.(published,sold,rented)' : 'eq.published',review_status:'eq.published',...(env.HILLTOP_PUBLICATION_GATE === '1' ? {} : {is_available:'eq.true'}),order:'slug.asc',limit:String(LIMIT)}).toString();
    if (cursor) url.searchParams.set('slug', `gt.${cursor}`);
    const response = await fetchReleaseResource(fetcher, url, {headers,cache:'no-store',redirect:'error'}, {stage:`public inventory page ${page + 1}`});
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      const code = typeof error?.code === 'string' && /^[A-Z0-9]{5}$/.test(error.code) ? error.code : 'unknown';
      throw new Error(`Public property inventory unavailable: HTTP ${response.status}; PostgreSQL ${code}`);
    }
    const batch = await response.json();
    if (!Array.isArray(batch) || batch.length > LIMIT) throw new Error('Invalid property inventory response');
    if (!batch.length) {
      if (env.HILLTOP_PUBLICATION_GATE !== '1') return rows;
      const requests = await fetchPublicationRequests(env,fetcher);
      const relations = await fetchCandidateRelations(env,requests,rows,fetcher);
      return applyPublicationCandidates(rows,requests,relations);
    }
    for (const row of batch) {
      if (row?.slug?.startsWith('demo-')) continue;
      propertySeo(row);
      if (cursor && row.slug <= cursor) throw new Error('Inventory order invalid or duplicate slug');
      rows.push(row);
      cursor = row.slug;
      if (rows.length > MAX_ROWS) throw new Error('Property inventory exceeds generation limit');
    }
    // Demo records still advance the keyset cursor, but are never published.
    cursor = batch.at(-1).slug;
  }
  throw new Error('Property inventory exceeds generation limit');
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stableValue(value[key])]));
  return value;
}

export function inventoryFingerprint(rows) {
  const normalized = rows.map(row => {
    const publicRow={...row};
    for (const field of ['release_verified_at','release_fingerprint','location_id','property_type_id','agent_id']) delete publicRow[field];
    return stableValue({...publicRow,images:[...(row.images ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || String(a.storage_path).localeCompare(String(b.storage_path)))});
  }).sort((a, b) => a.slug.localeCompare(b.slug));
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

export function releaseFingerprint(rows, snapshotRows) {
  return createHash('sha256').update(inventoryFingerprint(rows)).update(inventoryFingerprint(snapshotRows)).digest('hex');
}

export function renderCatalogueHtml(template, rows) {
  const available = rows.filter(row => row.status === 'published' && row.is_available === true);
  const cards = available.slice(0, 24).map(row => {
    const seo = propertySeo(row);
    const price = row.price == null ? 'Price on request' : `${row.currency} ${Number(row.price).toLocaleString('en-US')}${row.price_period ? ` ${row.price_period}` : ''}`;
    return `<article class="hp-card"><div class="hp-card-body"><p class="hp-card-price">${escapeHtml(price)}</p><h3><a href="/property/${escapeHtml(row.slug)}/">${escapeHtml(row.title)}</a></h3><p>${escapeHtml(row.location?.name || 'Location on enquiry')}</p><p>${escapeHtml(row.property_type?.name || 'Property')} · ${escapeHtml(row.listing_type)}</p><p>${escapeHtml(seo.description)}</p></div></article>`;
  }).join('');
  const marker = /<p class="catalogue-state">Loading available properties[^<]*<\/p>/;
  if (!marker.test(template)) throw new Error('Catalogue template is incompatible');
  const categoryLinks = '<nav class="hp-quick-searches" aria-label="Crawlable property catalogues"><a href="/catalogue/buy/">All sale pages</a><a href="/catalogue/rent/">All rental pages</a><a href="/catalogue/investment/">Investment pages</a><a href="/catalogue/land/">Land pages</a><a href="/catalogue/farms/">Farm pages</a><a href="/catalogue/commercial/">Commercial pages</a></nav>';
  return template.replace(marker, cards || '<p class="catalogue-state">No public properties are currently available.</p>')
    .replace('<div class="catalogue-layout">', `${categoryLinks}<div class="catalogue-layout">`)
    .replace(/(<p id="catalogue-summary"[^>]*>)[\s\S]*?(<\/p>)/, `$1${available.length} available propert${available.length === 1 ? 'y' : 'ies'} in the last published snapshot. Live search refreshes when this page loads.$2`);
}

export async function generatePublicPropertyPages(env, dist, fetcher = fetch) {
  const staged = env.HILLTOP_PUBLICATION_GATE === '1';
  const releaseRequests = staged ? await fetchPublicationRequests(env,fetcher) : [];
  const [rows, template, catalogueTemplate] = await Promise.all([
    fetchPublicProperties(env, fetcher), readFile(join(dist, 'property.html'), 'utf8'), readFile(join(dist, 'properties.html'), 'utf8'),
  ]);
  const activeRows = rows.filter(row => row.status === 'published' && row.is_available === true);
  const sitemap = env.HILLTOP_PUBLICATION_GATE === '1'
    ? '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + activeRows.map(row => `  <url><loc>${SITE}/property/${row.slug}/</loc></url>`).join('\n') + '\n</urlset>\n'
    : await createPropertySitemap(env, fetcher);
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  const expected = activeRows.map(row => `${SITE}/property/${row.slug}/`);
  if (JSON.stringify(urls) !== JSON.stringify(expected)) throw new Error('Sitemap and HTML inventory differ');
  if (!rows.length && env.ALLOW_EMPTY_PUBLIC_INVENTORY !== '1') throw new Error('Public inventory is empty; explicit review is required before removing every static listing');
  const sourceImageSlugs = rows.filter(row => (row.images ?? []).length > 0).map(row => row.slug);
  if (rows.length && !sourceImageSlugs.length && env.ALLOW_EMPTY_PUBLIC_IMAGES !== '1') throw new Error('Public image inventory is empty; check image permissions or explicitly review an image-free release');
  const titles = rows.map(row => propertySeo(row).title.toLocaleLowerCase('en'));
  if (new Set(titles).size !== titles.length) throw new Error('Public properties share a title and reference; review listing identity before release');
  const imageSnapshot = await snapshotPublicImagesFromSupabase(rows, dist, env);
  for (const row of imageSnapshot.rows) {
    if (sourceImageSlugs.includes(row.slug) && !(row.images ?? []).length) throw new Error(`Public image lost during snapshot: ${row.slug}`);
  }
  // A release must describe one coherent inventory, even when an editor changes
  // a listing while images and pages are being generated. The next scheduled
  // reconciliation handles changes made after this final read.
  const finalRows = await fetchPublicProperties(env, fetcher);
  if (inventoryFingerprint(finalRows) !== inventoryFingerprint(rows)) {
    throw new Error('Public inventory changed during release generation; retry with a fresh build');
  }
  if (staged) {
    const finalRequests = await fetchPublicationRequests(env,fetcher);
    if (JSON.stringify(finalRequests) !== JSON.stringify(releaseRequests)) throw new Error('Publication queue changed during release generation');
  }
  const guideConfig = JSON.parse(await readFile(new URL('../content/seo-neighbourhoods.json', import.meta.url), 'utf8'));
  if (!Array.isArray(guideConfig)) throw new Error('Neighbourhood guide configuration must be an array');
  const availableSnapshots = imageSnapshot.rows.filter(row => row.status === 'published' && row.is_available === true);
  const neighbourhoodCount = await generateNeighbourhoodPages(dist, availableSnapshots, guideConfig);
  for (const row of imageSnapshot.rows) {
    const directory = join(dist, 'property', row.slug);
    await mkdir(directory, {recursive:true});
    await writeFile(join(directory, 'index.html'), renderPropertyHtml(template, row, availableSnapshots));
  }
  await writeFile(join(dist, 'property-sitemap.xml'), sitemap);
  await writeFile(join(dist, 'properties.html'), renderCatalogueHtml(catalogueTemplate, imageSnapshot.rows));
  const catalogue = await generateCatalogueCategories(catalogueTemplate, availableSnapshots, dist);
  const rootHtml = (await readdir(dist)).filter(name => name.endsWith('.html')).sort().map(name => join(dist,name));
  const releaseSources = await Promise.all([
    ...rootHtml, join(dist,'robots.txt'), join(dist,'sitemap.xml'), new URL('../firebase.json',import.meta.url),
    new URL('./public-property-pages.mjs',import.meta.url), new URL('./catalogue-pages.mjs',import.meta.url),
    new URL('./neighbourhood-pages.mjs',import.meta.url),
  ].map(file => readFile(file)));
  const fingerprintHash = createHash('sha256').update(releaseFingerprint(rows,imageSnapshot.rows))
    .update(JSON.stringify(guideConfig));
  for(const source of releaseSources) fingerprintHash.update(source);
  const fingerprint = fingerprintHash.digest('hex');
  const artifactDigest = await releaseArtifactDigest(dist);
  const publicationRequestDigest = createHash('sha256').update(releaseRequests.map(request => request.id).join('\n')).digest('hex');
  await writeFile(join(dist, 'inventory-manifest.json'), JSON.stringify({schemaVersion:2,origin:SITE,propertyCount:rows.length,sitemapCount:urls.length,retiredPageCount:rows.length-activeRows.length,canonicalPageCount:rows.length,structuredDataPageCount:rows.length,cataloguePageCount:catalogue.pageCount,catalogueIndexableCount:catalogue.indexableCount,neighbourhoodCount,imageSourceSlugs:sourceImageSlugs,imageInventoryException:rows.length>0&&!sourceImageSlugs.length,imageSnapshotCount:imageSnapshot.count,imageSnapshotBytes:imageSnapshot.bytes,sourceInventoryFingerprint:inventoryFingerprint(rows),fingerprint,artifactDigest,publicationRequestDigest,generatedAt:new Date().toISOString()}, null, 2) + '\n');
  return rows.length;
}
