const SITE = 'https://hilltopproperties.co.zm';
const nonIndexable = new Set(['saved.html', 'compare.html', 'property.html']);

function attribute(html, pattern) {
  return html.match(pattern)?.[1] ?? '';
}
function escape(value) {
  return value.replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
}
function meta(property, value) {
  return `<meta property="${property}" content="${escape(value)}"/>`;
}

export function enhancePublicHead(html, filename) {
  const title = attribute(html, /<title>([^<]+)<\/title>/i);
  const description = attribute(html, /<meta\s+name="description"\s+content="([^"]*)"\s*\/?\s*>/i);
  const canonical = attribute(html, /<link\s+rel="canonical"\s+href="([^"]+)"\s*\/?\s*>/i) ||
    `${SITE}/${filename === 'index.html' ? '' : filename}`;
  if (!title || !description || !canonical.startsWith(`${SITE}/`)) throw new Error(`Public metadata incomplete: ${filename}`);
  const additions = [];
  if (!html.includes('rel="canonical"')) additions.push(`<link rel="canonical" href="${escape(canonical)}"/>`);
  if (nonIndexable.has(filename) && !html.includes('name="robots"')) additions.push('<meta name="robots" content="noindex,follow"/>');
  for (const [name, value] of [['og:title', title], ['og:description', description], ['og:url', canonical], ['og:site_name', 'Hilltop Properties Zambia'], ['og:type', 'website']]) {
    if (!html.includes(`property="${name}"`)) additions.push(meta(name, value));
  }
  if (!html.includes('name="twitter:card"')) additions.push('<meta name="twitter:card" content="summary"/>');
  if (!nonIndexable.has(filename) && !html.includes('data-hilltop-webpage')) {
    const graph = { '@context':'https://schema.org', '@type':'WebPage', '@id':`${canonical}#webpage`, url:canonical, name:title,
      description, isPartOf:{'@id':`${SITE}/#website`}, about:{'@id':`${SITE}/#organization`} };
    additions.push(`<script type="application/ld+json" data-hilltop-webpage>${JSON.stringify(graph).replace(/</g, '\\u003c')}</script>`);
  }
  return html.replace('</head>', `${additions.join('')}</head>`);
}
