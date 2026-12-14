import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const SITE = 'https://hilltopproperties.co.zm';
const PAGE_SIZE = 24;
const categories = [
  {slug:'buy',title:'Property for sale in Zambia',match:row=>row.listing_type==='sale'},
  {slug:'rent',title:'Property to rent in Zambia',match:row=>row.listing_type==='rent'},
  {slug:'investment',title:'Investment property in Zambia',match:row=>row.listing_type==='investment'},
  {slug:'land',title:'Land and plots in Zambia',match:row=>/^(plot|land|vacant-land)$/.test(row.property_type?.slug ?? '')},
  {slug:'farms',title:'Farms and agricultural land in Zambia',match:row=>/^(farm|farmland|agricultural-land|estate)$/.test(row.property_type?.slug ?? '')},
  {slug:'commercial',title:'Commercial property in Zambia',match:row=>/office|retail|shop|warehouse|commercial|industrial/.test(row.property_type?.slug ?? '')},
];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const xml = value => esc(value);
const stableImage = path => typeof path === 'string' && /^\/assets\/[a-zA-Z0-9/_-]+\.(?:jpe?g|png|webp|avif)$/.test(path) ? path : null;
const pathFor = (category,page) => `/catalogue/${category}/${page===1?'':`page/${page}/`}`;

export function renderCatalogueCategory(template, category, rows, page, totalPages) {
  const url = `${SITE}${pathFor(category.slug,page)}`;
  const title = `${category.title}${page>1?` — Page ${page}`:''} | Hilltop Properties Zambia`;
  const description = rows.length ? `Browse ${category.title.toLowerCase()} from Hilltop Properties Zambia. Confirm current price and availability with our team.` : `No ${category.title.toLowerCase()} are currently published by Hilltop Properties Zambia.`;
  const cards = rows.map(row => {
    const price = row.price == null ? 'Price on request' : `${row.currency} ${Number(row.price).toLocaleString('en-US')}${row.price_period ? ` ${row.price_period}` : ''}`;
    const image = (row.images ?? []).map(item => stableImage(item.storage_path)).find(Boolean);
    return `<article class="hp-card">${image?`<a class="hp-card-media" href="/property/${esc(row.slug)}/"><img src="${esc(image)}" alt="${esc(row.title)}" loading="lazy"></a>`:''}<div class="hp-card-body"><p class="hp-card-price">${esc(price)}</p><h3><a href="/property/${esc(row.slug)}/">${esc(row.title)}</a></h3><p>${esc(row.location?.name || 'Location on enquiry')} · ${esc(row.property_type?.name || 'Property')}</p><p>${esc(row.summary || row.description || '')}</p></div></article>`;
  }).join('');
  const nav = categories.map(item => `<a href="${pathFor(item.slug,1)}">${esc(item.title)}</a>`).join('');
  const pages = Array.from({length:totalPages},(_,i)=>i+1).map(number=>number===page?`<span aria-current="page">${number}</span>`:`<a href="${pathFor(category.slug,number)}">${number}</a>`).join(' ');
  const main = `<main id="main"><section class="page-hero catalogue-hero"><div class="container"><p class="eyebrow">Property catalogue</p><h1>${esc(category.title)}</h1><p>${esc(description)}</p><p>Listing snapshot. Confirm current price and availability with Hilltop.</p></div></section><section class="section container"><nav class="hp-quick-searches" aria-label="Browse property categories">${nav}<a href="/properties.html">Live search and map</a><a href="/developments.html">New developments</a></nav><p class="catalogue-summary">${rows.length?`${rows.length} listing${rows.length===1?'':'s'} on this page.`:'No eligible listings in this category yet.'}</p><div class="property-grid">${cards||'<p class="catalogue-state">No published properties in this category right now.</p>'}</div>${totalPages>1?`<nav class="catalogue-pagination" aria-label="Catalogue pages">${pages}</nav>`:''}</section></main>`;
  const list = {'@context':'https://schema.org','@type':'ItemList',itemListElement:rows.map((row,index)=>({'@type':'ListItem',position:(page-1)*PAGE_SIZE+index+1,url:`${SITE}/property/${row.slug}/`,name:row.title}))};
  const webpage = {'@context':'https://schema.org','@type':'WebPage','@id':`${url}#webpage`,url,name:title,description,isPartOf:{'@id':`${SITE}/#website`}};
  let html = template.replace(/<main id="main">[\s\S]*?<\/main>/,main)
    .replace(/<title>[^<]*<\/title>/,`<title>${esc(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*"\s*\/?\s*>/,`<meta name="description" content="${esc(description)}">`)
    .replace(/<link rel="canonical" href="[^"]*"\s*\/?\s*>/,`<link rel="canonical" href="${url}">`)
    .replace(/<meta property="og:url" content="[^"]*"\s*\/?\s*>/,`<meta property="og:url" content="${url}">`)
    .replace(/<meta property="og:title" content="[^"]*"\s*\/?\s*>/,`<meta property="og:title" content="${esc(title)}">`)
    .replace(/<meta property="og:description" content="[^"]*"\s*\/?\s*>/,`<meta property="og:description" content="${esc(description)}">`)
    .replace(/<script type="application\/ld\+json" data-hilltop-webpage>[\s\S]*?<\/script>/,'')
    .replace(/<script type="module"[^>]*src="\/assets\/(?!site-navigation-)[^"]+"[^>]*><\/script>/g,'');
  if (!rows.length) html=html.replace('</head>','<meta name="robots" content="noindex,follow"></head>');
  if (rows.length) html=html.replace('</head>',`<script type="application/ld+json" data-hilltop-catalogue>${JSON.stringify({'@context':'https://schema.org','@graph':[webpage,list]}).replace(/</g,'\\u003c')}</script></head>`);
  if (!html.includes(url) || !html.includes(main)) throw new Error('Category template is incompatible');
  return html;
}

export async function generateCatalogueCategories(template, rows, dist) {
  const urls=[];
  let count=0;
  for (const category of categories) {
    const selected=rows.filter(category.match);
    const totalPages=Math.max(1,Math.ceil(selected.length/PAGE_SIZE));
    for(let page=1;page<=totalPages;page++) {
      const subset=selected.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE);
      const path=pathFor(category.slug,page);
      const directory=join(dist,path.slice(1),'index.html');
      await mkdir(dirname(directory),{recursive:true});
      await writeFile(directory,renderCatalogueCategory(template,category,subset,page,totalPages));
      if (subset.length) urls.push(`${SITE}${path}`);
      count++;
    }
  }
  const sitemap='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+urls.map(url=>`  <url><loc>${xml(url)}</loc></url>`).join('\n')+'\n</urlset>\n';
  await writeFile(join(dist,'catalogue-sitemap.xml'),sitemap);
  return {pageCount:count,indexableCount:urls.length};
}
