import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const SITE = 'https://hilltopproperties.co.zm';
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const esc = value => clean(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

export function validateGuide(guide) {
  if (!guide || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(guide.slug ?? '') ||
      !clean(guide.name) || !clean(guide.city) || !clean(guide.title) ||
      clean(guide.description).length < 60 || clean(guide.description).length > 160 ||
      clean(guide.introduction).length < 120 ||
      !Array.isArray(guide.localFacts) || guide.localFacts.length < 2 ||
      guide.localFacts.some(fact => !clean(fact.label) || clean(fact.text).length < 30) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(guide.reviewedAt ?? '') ||
      Number.isNaN(Date.parse(guide.reviewedAt)) || !clean(guide.sourceNotes)) {
    throw new Error(`Incomplete approved neighbourhood guide: ${guide?.slug ?? 'unknown'}`);
  }
}

export function renderNeighbourhoodPage(template, guide, properties = []) {
  validateGuide(guide);
  const url = `${SITE}/neighbourhood/${guide.slug}.html`;
  const title = `${clean(guide.title)} | Hilltop Properties Zambia`;
  const matching = properties.filter(row => row.location?.slug === guide.slug && row.status === 'published' && row.review_status === 'published' && row.is_available === true);
  const links = matching.slice(0, 12).map(row => `<li><a href="/property/${esc(row.slug)}/">${esc(row.title)}</a></li>`).join('');
  const facts = guide.localFacts.map(fact => `<div><dt>${esc(fact.label)}</dt><dd>${esc(fact.text)}</dd></div>`).join('');
  const main = `<main id="main"><section class="neighbourhood-hero"><div class="container"><p class="eyebrow">Neighbourhood guide</p><h1>${esc(guide.title)}</h1><p>${esc(guide.introduction)}</p></div></section><section class="container neighbourhood-content"><div><nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/neighbourhood-guides.html">Area guides</a> / <span>${esc(guide.name)}</span></nav><h2>About ${esc(guide.name)}</h2><p>${esc(guide.introduction)}</p><p>Reviewed <time datetime="${esc(guide.reviewedAt)}">${esc(guide.reviewedAt)}</time>.</p><h2>Published properties in ${esc(guide.name)}</h2>${links ? `<ul>${links}</ul>` : '<p>No matching published properties are available in the latest release.</p>'}<a class="button button-yellow" href="/properties.html?q=${encodeURIComponent(guide.name)}">Search current listings</a></div><dl class="neighbourhood-facts">${facts}</dl></section></main>`;
  const graph = {'@context':'https://schema.org','@graph':[
    {'@type':'WebPage','@id':`${url}#webpage`,url,name:title,description:clean(guide.description),dateModified:guide.reviewedAt,isPartOf:{'@id':`${SITE}/#website`}},
    {'@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'Home',item:`${SITE}/`},{'@type':'ListItem',position:2,name:'Area guides',item:`${SITE}/neighbourhood-guides.html`},{'@type':'ListItem',position:3,name:clean(guide.name),item:url}]},
  ]};
  return template.replace(/<main id="main">[\s\S]*?<\/main>/,main.replace('<main id="main">','<main id="main" data-editorial-guide>'))
    .replace(/<title>[^<]*<\/title>/,`<title>${esc(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*"\s*\/?\s*>/,`<meta name="description" content="${esc(guide.description)}">`)
    .replace(/<meta name="robots" content="noindex,follow"\s*\/?\s*>/,'<meta name="robots" content="index,follow">')
    .replace(/<link rel="canonical" href="[^"]*"\s*\/?\s*>/,`<link rel="canonical" href="${url}">`)
    .replace(/<meta property="og:url" content="[^"]*"\s*\/?\s*>/,`<meta property="og:url" content="${url}">`)
    .replace(/<meta property="og:title" content="[^"]*"\s*\/?\s*>/,`<meta property="og:title" content="${esc(title)}">`)
    .replace(/<meta property="og:description" content="[^"]*"\s*\/?\s*>/,`<meta property="og:description" content="${esc(guide.description)}">`)
    .replace(/<script type="application\/ld\+json" data-hilltop-webpage>[\s\S]*?<\/script>/,'')
    .replace('</head>',`<script type="application/ld+json" data-hilltop-neighbourhood>${JSON.stringify(graph).replace(/</g,'\\u003c')}</script></head>`);
}

export async function generateNeighbourhoodPages(dist, properties, guides) {
  const template = await readFile(join(dist,'neighbourhood.html'),'utf8');
  const seen = new Set();
  const urls = [];
  for (const guide of guides) {
    if (guide.approved !== true) continue;
    validateGuide(guide);
    if (seen.has(guide.slug)) throw new Error(`Duplicate approved neighbourhood slug: ${guide.slug}`);
    seen.add(guide.slug);
    const directory = join(dist,'neighbourhood');
    await mkdir(directory,{recursive:true});
    await writeFile(join(directory,`${guide.slug}.html`),renderNeighbourhoodPage(template,guide,properties));
    urls.push(`${SITE}/neighbourhood/${guide.slug}.html`);
  }
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(url => `  <url><loc>${esc(url)}</loc></url>`).join('\n') + '\n</urlset>\n';
  await writeFile(join(dist,'neighbourhood-sitemap.xml'),xml);
  return urls.length;
}
