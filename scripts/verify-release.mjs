import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { releaseArtifactDigest } from './release-artifact-digest.mjs';

const SITE='https://hilltopproperties.co.zm';
const locs=xml=>[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>match[1]);
const CATEGORIES=['buy','rent','investment','land','farms','commercial'];
const STATIC_PAGES=['/','/properties.html','/sell.html','/contact.html','/about.html','/resources.html','/how-to-buy-and-rent-safely.html','/invest-from-abroad.html','/neighbourhood-guides.html'];
function sitemapUrls(xml, name) {
  if (!/^<\?xml version="1\.0" encoding="UTF-8"\?>\s*<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">[\s\S]*<\/urlset>\s*$/.test(xml)) throw new Error(`Invalid XML sitemap: ${name}`);
  const urls=locs(xml);
  if (urls.some(url=>!url.startsWith(`${SITE}/`) || new URL(url).origin!==SITE) || /https?:\/\/www\.hilltopproperties\.co\.zm/i.test(xml)) throw new Error(`Invalid sitemap origin: ${name}`);
  if (urls.length!==[...xml.matchAll(/<url>/g)].length || urls.length!==[...xml.matchAll(/<\/url>/g)].length || new Set(urls).size!==urls.length) throw new Error(`Invalid sitemap entries: ${name}`);
  return urls;
}
export async function verifyBrandRelease(dist='dist'){
  const faviconPaths=['favicon-16x16.png','favicon-32x32.png','favicon-48x48.png','favicon-96x96.png','favicon-192x192.png','apple-touch-icon.png','android-chrome-192x192.png','android-chrome-512x512.png','hilltop-organization-logo.png'];
  for(const name of faviconPaths){
    const image=await readFile(join(dist,name));
    const expected=Number(name.match(/(\d+)x\d+/)?.[1]??(name==='apple-touch-icon.png'?180:1024));
    if(image.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||image.readUInt32BE(16)!==expected||image.readUInt32BE(20)!==expected)throw new Error(`Invalid brand image: ${name}`);
  }
  const ico=await readFile(join(dist,'favicon.ico'));
  if(ico.readUInt16LE(0)!==0||ico.readUInt16LE(2)!==1||ico.readUInt16LE(4)!==3)throw new Error('Invalid multi-size favicon.ico');
  const faviconLinks=[...((await readFile(join(dist,'index.html'),'utf8')).matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*>/g))].map(match=>match[0]);
  if(faviconLinks.length!==7||!faviconLinks[0].includes('/favicon-96x96.png')||faviconLinks.some(link=>!link.includes('v=20261211')))throw new Error('Invalid homepage favicon links');
  const homepage=await readFile(join(dist,'index.html'),'utf8');
  const graphs=[...homepage.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(match=>JSON.parse(match[1]));
  const entities=graphs.flatMap(graph=>graph['@graph']??[graph]);
  const website=entities.filter(item=>item['@type']==='WebSite');
  const businesses=entities.filter(item=>item['@type']==='RealEstateAgent'||item['@type']==='Organization');
  if(website.length!==1||website[0].name!=='Hilltop Properties Zambia'||website[0].alternateName!=='Hilltop Properties'||website[0].url!==`${SITE}/`||website[0]['@id']!==`${SITE}/#website`)throw new Error('Invalid WebSite entity');
  if(businesses.length!==1||businesses[0]['@id']!==`${SITE}/#organization`||businesses[0].logo!==`${SITE}/hilltop-organization-logo.png`)throw new Error('Invalid organization logo entity');
  if(!homepage.includes('property="og:site_name" content="Hilltop Properties Zambia"'))throw new Error('Invalid homepage social site name');
  return {brandImages:faviconPaths.length, faviconLinks:faviconLinks.length, websiteEntities:website.length, businessEntities:businesses.length};
}

export async function verifyRelease(dist='dist'){
  const manifest=JSON.parse(await readFile(join(dist,'inventory-manifest.json'),'utf8'));
  if(manifest.origin!==SITE||!/^[a-f0-9]{64}$/.test(manifest.fingerprint))throw new Error('Invalid release manifest');
  if(manifest.schemaVersion!==2||!Array.isArray(manifest.imageSourceSlugs)||
    manifest.imageSourceSlugs.some(slug=>typeof slug!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))||
    new Set(manifest.imageSourceSlugs).size!==manifest.imageSourceSlugs.length||
    (manifest.propertyCount>0&&manifest.imageSourceSlugs.length===0&&manifest.imageInventoryException!==true)||
    (manifest.imageSourceSlugs.length>0&&manifest.imageInventoryException===true))throw new Error('Invalid source photograph inventory');
  if(!Number.isInteger(manifest.propertyCount)||manifest.propertyCount<0||!Number.isInteger(manifest.cataloguePageCount)||manifest.cataloguePageCount<CATEGORIES.length)throw new Error('Incomplete release inventory');
  const robots=await readFile(join(dist,'robots.txt'),'utf8');
  const notFound=await readFile(join(dist,'404.html'),'utf8');
  if(!notFound.includes('name="robots" content="noindex, nofollow"') || notFound.includes('href="/styles.css"'))throw new Error('Invalid custom 404 page');
  const references=[...robots.matchAll(/^Sitemap:\s*(\S+)\s*$/gm)].map(match=>match[1]);
  if(JSON.stringify(references)!==JSON.stringify(['sitemap.xml','property-sitemap.xml','catalogue-sitemap.xml','neighbourhood-sitemap.xml'].map(file=>`${SITE}/${file}`))||/www\.hilltopproperties\.co\.zm/i.test(robots))throw new Error('Invalid robots sitemap references');
  const staticUrls=sitemapUrls(await readFile(join(dist,'sitemap.xml'),'utf8'),'sitemap.xml');
  const propertyUrls=sitemapUrls(await readFile(join(dist,'property-sitemap.xml'),'utf8'),'property-sitemap.xml');
  const catalogueUrls=sitemapUrls(await readFile(join(dist,'catalogue-sitemap.xml'),'utf8'),'catalogue-sitemap.xml');
  const neighbourhoodUrls=sitemapUrls(await readFile(join(dist,'neighbourhood-sitemap.xml'),'utf8'),'neighbourhood-sitemap.xml');
  if(neighbourhoodUrls.length!==manifest.neighbourhoodCount)throw new Error('Neighbourhood sitemap count differs from manifest');
  for(const url of neighbourhoodUrls){
    if(!/^https:\/\/hilltopproperties\.co\.zm\/neighbourhood\/[a-z0-9-]+\.html$/.test(url))throw new Error(`Invalid neighbourhood URL: ${url}`);
    const html=await readFile(join(dist,new URL(url).pathname.slice(1)),'utf8');
    if(!html.includes(`<link rel="canonical" href="${url}">`)||!html.includes('data-editorial-guide')||!html.includes('data-hilltop-neighbourhood'))throw new Error(`Incomplete neighbourhood page: ${url}`);
    const graph=html.match(/<script type="application\/ld\+json" data-hilltop-neighbourhood>([\s\S]*?)<\/script>/)?.[1];
    if(!graph||!Array.isArray(JSON.parse(graph)['@graph']))throw new Error(`Invalid neighbourhood JSON-LD: ${url}`);
  }
  if(JSON.stringify(staticUrls)!==JSON.stringify(STATIC_PAGES.map(path=>`${SITE}${path}`)))throw new Error('Static sitemap does not match public pages');
  for(const page of ['insights.html','developments.html','neighbourhood.html']){
    const html=await readFile(join(dist,page),'utf8');
    if(!/<meta name="robots" content="noindex,follow"\s*\/?\s*>/.test(html))throw new Error(`Unfinished public page is indexable: ${page}`);
    if(staticUrls.includes(`${SITE}/${page}`))throw new Error(`Unfinished public page in sitemap: ${page}`);
  }
  for(const url of staticUrls){const path=new URL(url).pathname;const file=join(dist,path==='/'?'index.html':path.slice(1));const html=await readFile(file,'utf8');if(!html.includes(`<link rel="canonical" href="${url}"`))throw new Error(`Invalid static canonical: ${url}`);}
  if(propertyUrls.length!==manifest.sitemapCount||new Set(propertyUrls).size!==propertyUrls.length||
    manifest.propertyCount-propertyUrls.length!==(manifest.retiredPageCount??0))throw new Error('Property sitemap count or uniqueness mismatch');
  if(manifest.canonicalPageCount!==undefined&&manifest.canonicalPageCount!==manifest.propertyCount)throw new Error('Canonical manifest count mismatch');
  if(manifest.structuredDataPageCount!==undefined&&manifest.structuredDataPageCount!==manifest.propertyCount)throw new Error('Structured data manifest count mismatch');
  if(catalogueUrls.length!==manifest.catalogueIndexableCount||new Set(catalogueUrls).size!==catalogueUrls.length)throw new Error('Catalogue sitemap count or uniqueness mismatch');
  let cataloguePageCount=0;
  for(const category of CATEGORIES){
    let page=1;
    while(true){
      const path=page===1?`/catalogue/${category}/`:`/catalogue/${category}/page/${page}/`;
      const file=join(dist,path.slice(1),'index.html');
      let html;
      try{html=await readFile(file,'utf8');}catch(error){if(error.code==='ENOENT'&&page>1)break;throw error;}
      const url=`${SITE}${path}`;
      if(!html.includes(`<link rel="canonical" href="${url}">`))throw new Error(`Invalid catalogue canonical: ${url}`);
      if(catalogueUrls.includes(url)===html.includes('name="robots" content="noindex,follow"'))throw new Error(`Catalogue indexability mismatch: ${url}`);
      cataloguePageCount++;page++;
    }
  }
  if(cataloguePageCount!==manifest.cataloguePageCount)throw new Error('Catalogue page count mismatch');
  const propertyRoot=join(dist,'property');
  const slugs=await readdir(propertyRoot,{withFileTypes:true}).then(items=>items.filter(item=>item.isDirectory()).map(item=>item.name)).catch(error=>{if(error.code==='ENOENT'&&manifest.propertyCount===0)return [];throw error;});
  if(slugs.length!==manifest.propertyCount)throw new Error('Property HTML count mismatch');
  if(manifest.imageSourceSlugs.some(slug=>!slugs.includes(slug)))throw new Error('Source photograph property is missing');
  const canonical=new Set();
  for(const slug of slugs){
    const url=`${SITE}/property/${slug}/`;
    const html=await readFile(join(propertyRoot,slug,'index.html'),'utf8');
    const retired=html.includes('This property is no longer available. Explore current listings below.');
    if(retired ? propertyUrls.includes(url) || !html.includes('name="robots" content="noindex,follow"') || html.includes('"offers"') :
      !propertyUrls.includes(url) || !html.includes('name="robots" content="index,follow"'))throw new Error(`Property indexability mismatch: ${slug}`);
    if(!html.includes('/favicon-96x96.png?v=20261211')||!html.includes('/favicon.ico?v=20261211'))throw new Error(`Missing property favicon: ${slug}`);
    const links=[...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map(match=>match[1]);
    if(links.length!==1||links[0]!==url||canonical.has(url))throw new Error(`Invalid property canonical: ${slug}`);
    canonical.add(url);
    const graph=html.match(/<script type="application\/ld\+json" data-public-property-seo>([\s\S]*?)<\/script>/)?.[1];
    if(!graph||JSON.parse(graph).url!==url)throw new Error(`Invalid property JSON-LD: ${slug}`);
    const images=JSON.parse(graph).image ?? [];
    if(manifest.imageSourceSlugs.includes(slug) &&
      (!images.length||!html.includes('<div class="property-gallery"><button')||
        !html.includes(`<meta property="og:image" content="${images[0]}">`)))
      throw new Error(`Approved source photograph missing from page: ${slug}`);
    for(const image of images){
      if(typeof image!=='string'||!image.startsWith(`${SITE}/assets/`))throw new Error(`Invalid static property image: ${slug}`);
      const file=join(dist,new URL(image).pathname.slice(1));
      if((await stat(file)).size===0)throw new Error(`Empty static property image: ${slug}`);
    }
    if(!/<h1>[^<]+<\/h1>/.test(html)||(!retired&&!html.includes('Listing snapshot.')))throw new Error(`Property content incomplete: ${slug}`);
  }
  for(const url of catalogueUrls){
    if(!url.startsWith(`${SITE}/catalogue/`))throw new Error('Invalid catalogue URL');
    const html=await readFile(join(dist,new URL(url).pathname.slice(1),'index.html'),'utf8');
    if(!html.includes('/favicon-96x96.png?v=20261211')||!html.includes('/favicon.ico?v=20261211'))throw new Error(`Missing catalogue favicon: ${url}`);
    if(!html.includes(`<link rel="canonical" href="${url}">`))throw new Error(`Invalid catalogue canonical: ${url}`);
    const schema=html.match(/<script type="application\/ld\+json" data-hilltop-catalogue>([\s\S]*?)<\/script>/)?.[1];
    if(!schema||!Array.isArray(JSON.parse(schema)['@graph']))throw new Error(`Invalid catalogue JSON-LD: ${url}`);
  }
  if(manifest.imageSnapshotCount!==undefined){
    const files=await readdir(join(dist,'assets','listing-snapshots')).catch(error=>{if(error.code==='ENOENT'&&manifest.imageSnapshotCount===0)return [];throw error;});
    const size=(await Promise.all(files.map(file=>stat(join(dist,'assets','listing-snapshots',file))))).reduce((sum,item)=>sum+item.size,0);
    if(files.length!==manifest.imageSnapshotCount||size!==manifest.imageSnapshotBytes)throw new Error('Static image snapshot count or size mismatch');
  }
  if(!/^[a-f0-9]{64}$/.test(manifest.artifactDigest??'') || await releaseArtifactDigest(dist)!==manifest.artifactDigest)throw new Error('Release artifact digest mismatch');
  return {propertyPages:slugs.length,propertySitemapEntries:propertyUrls.length,uniqueCanonicals:canonical.size,catalogueIndexablePages:catalogueUrls.length,generatedAt:manifest.generatedAt};
}
