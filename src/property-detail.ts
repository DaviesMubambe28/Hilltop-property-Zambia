import { track, trackConfirmedLead, trackConfirmedViewing } from './integrations/analytics';
import { installPropertyImageFallbacks } from './property-images';
import { config } from './config';
import { propertyFacts, propertyImageFallbackMarkup, renderPropertyPriceMarkup, renderPropertyCard, hydratePropertyImages, presentationTitle } from './property-presentation';
import { resolveAgentPhoto } from './services/agent-photo';
import { getPropertyBySlug, listSimilarProperties, recordPropertyView } from './services/properties';
import { resolvePropertyImage } from './services/property-media';
import { submitEnquiry, submitViewingRequest } from './services/enquiries';
import { galleryIndex, galleryPositionLabel, propertySlugFromLocation, propertyStructuredData, propertyContactHref } from './property-page';
import { safeText } from './validation';
import type { Property } from './types';
import { createSubmissionController, lusakaLocalToIso, lusakaMinimumLocal } from './lead-submission';
import { requireSupabase } from './supabase';
import { validateOffer } from './ecosystem';
import { recordRecentlyViewed } from './recently-viewed';
import { refreshShortlistUi } from './shortlist';
import { lastSearch } from './search-memory';
import { installPropertyGalleryInteractions, propertyGalleryMarkup } from './property-photo-gallery';
import { publicApproximateCoordinates } from './public-location';

const content=document.querySelector<HTMLElement>('#property-page-content')!;
const similarTarget=document.querySelector<HTMLElement>('#similar-properties')!;
const lightbox=document.querySelector<HTMLDialogElement>('#gallery-lightbox')!;
const lightboxImage=document.querySelector<HTMLImageElement>('#gallery-lightbox-image')!;
const lightboxCaption=document.querySelector<HTMLElement>('#gallery-lightbox-caption')!;
const lightboxCounter=document.createElement('span');
lightboxCounter.className='gallery-lightbox-counter';
lightboxCounter.setAttribute('aria-live','polite');
const lightboxThumbnails=document.createElement('nav');
lightboxThumbnails.className='gallery-lightbox-thumbnails';
lightboxThumbnails.setAttribute('aria-label','Property photo thumbnails');
const lightboxShell=document.createElement('div');
lightboxShell.className='gallery-lightbox-shell';
const lightboxHeader=document.createElement('header');
const lightboxStage=document.createElement('div');
lightboxStage.className='gallery-lightbox-stage';
const lightboxTitle=lightbox.querySelector<HTMLElement>('#gallery-lightbox-title')!;
const lightboxClose=lightbox.querySelector<HTMLButtonElement>('[data-gallery-close]')!;
const lightboxPrevious=lightbox.querySelector<HTMLButtonElement>('[data-gallery-previous]')!;
const lightboxNext=lightbox.querySelector<HTMLButtonElement>('[data-gallery-next]')!;
const lightboxFigure=lightbox.querySelector<HTMLElement>('figure')!;
lightboxHeader.append(lightboxTitle,lightboxCounter,lightboxClose);
lightboxStage.append(lightboxPrevious,lightboxFigure,lightboxNext);
lightboxShell.append(lightboxHeader,lightboxStage,lightboxThumbnails);
lightbox.replaceChildren(lightboxShell);
let galleryImages:Array<{path:string;alt:string;url?:string}>=[];
const galleryRequests = new Map<number, Promise<string>>();
let gallerySelection = 0;
let disposeGalleryInteractions: (() => void) | null = null;

function resolveGalleryImage(index:number):Promise<string> {
  const image=galleryImages[index];
  if(!image)return Promise.resolve('');
  if(image.url!==undefined)return Promise.resolve(image.url);
  const pending=galleryRequests.get(index);
  if(pending)return pending;
  const request=resolvePropertyImage(image.path).catch(()=> '').then(url=>{
    image.url=url;
    galleryRequests.delete(index);
    return url;
  });
  galleryRequests.set(index,request);
  return request;
}

async function hydrateGalleryPreview(index:number):Promise<void> {
  const button=content.querySelector<HTMLButtonElement>(`[data-gallery-index="${index}"]`);
  if(!button)return;
  const url=await resolveGalleryImage(index);
  if(!button.isConnected)return;
  const placeholder=button.querySelector('.gallery-slot-status');
  if(!url){
    if(placeholder)placeholder.textContent='Photograph unavailable';
    button.classList.add('no-image');
    // Preserve an accessible route to the other photographs if the cover fails.
    if(index===0 && galleryImages.length>1)button.disabled=false;
    else button.querySelector('span:not(.sr-only)')?.remove();
    return;
  }
  const img=document.createElement('img');
  img.alt=galleryImages[index]?.alt||'';
  img.width=720;img.height=480;
  img.loading=index===0?'eager':'lazy';
  img.fetchPriority=index===0?'high':'auto';
  img.decoding='async';
  placeholder?.remove();
  button.prepend(img);
  button.disabled=false;
  img.src=url;
}
let activeImage=0;
let activeProperty: Property | null = null;
const preview = import.meta.env.DEV && new URLSearchParams(location.search).get('preview') === 'demo';
let galleryTrigger:HTMLElement|null=null;
const submissionControllers = new WeakMap<HTMLFormElement, ReturnType<typeof createSubmissionController>>();

function installMobileActionOffset(root: HTMLElement = document.documentElement): void {
  const measure = () => {
    const bar=document.querySelector<HTMLElement>('.mobile-enquiry-bar');
    const visible=!!bar&&getComputedStyle(bar).display!=='none'&&bar.getClientRects().length>0;
    const height=visible&&bar?Math.ceil(bar.getBoundingClientRect().height):0;
    root.style.setProperty('--hp-bottom-actions',`${height}px`);
  };
  const resize=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);
  const bar=document.querySelector<HTMLElement>('.mobile-enquiry-bar');
  if(bar&&resize)resize.observe(bar);
  window.addEventListener('resize',measure);
  measure();
}

function showGalleryImage(index:number){
  activeImage=galleryIndex(index,0,galleryImages.length);
  const image=galleryImages[activeImage];if(!image)return;
  const selection=++gallerySelection;
  const position=galleryPositionLabel(activeImage,galleryImages.length);
  lightboxCounter.textContent=`${activeImage+1} / ${galleryImages.length}`;
  lightboxThumbnails.querySelectorAll<HTMLButtonElement>('[data-gallery-thumbnail]').forEach((button,thumbnailIndex)=>button.setAttribute('aria-current',thumbnailIndex===activeImage?'true':'false'));
  lightboxImage.hidden=true;
  lightboxImage.removeAttribute('src');
  lightboxCaption.textContent=`${position} — Loading photograph…`;
  void resolveGalleryImage(activeImage).then(url=>{
    if(selection!==gallerySelection)return;
    if(!url){lightboxCaption.textContent=`${position} — This photograph is unavailable. Close the gallery or try another image.`;return;}
    lightboxImage.alt=image.alt;
    lightboxImage.hidden=false;
    lightboxCaption.textContent=`${position} — ${image.alt}`;
    lightboxImage.src=url;
  });
}
function hydrateLightboxThumbnails(){
  if(lightboxThumbnails.childElementCount===galleryImages.length)return;
  lightboxThumbnails.innerHTML=galleryImages.map((image,index)=>`<button type="button" data-gallery-thumbnail="${index}" aria-label="Show photograph ${index+1} of ${galleryImages.length}: ${safeText(image.alt)}"><span aria-hidden="true">${index+1}</span></button>`).join('');
  galleryImages.forEach((image,index)=>void resolveGalleryImage(index).then(url=>{
    const button=lightboxThumbnails.querySelector<HTMLButtonElement>(`[data-gallery-thumbnail="${index}"]`);
    if(!button||!url)return;
    const img=document.createElement('img');img.src=url;img.alt='';img.loading='lazy';img.decoding='async';button.replaceChildren(img);
  }));
}
function openGallery(index:number,trigger:HTMLElement){galleryTrigger=trigger;hydrateLightboxThumbnails();showGalleryImage(index);lightboxPrevious.disabled=galleryImages.length<2;lightboxNext.disabled=galleryImages.length<2;lightbox.showModal();lightboxClose.focus();}
function closeGallery(){lightbox.close();galleryTrigger?.focus();}

const seoOrigin = 'https://hilltopproperties.co.zm';
function setMeta(attribute: 'name' | 'property', key: string, value: string) {
  let node = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!node) { node = document.createElement('meta'); node.setAttribute(attribute, key); document.head.append(node); }
  node.content = value;
}
function markNonIndexable() { setMeta('name', 'robots', 'noindex,follow'); }
function formatPropertyDate(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('en-ZM', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Africa/Lusaka' }).format(date)
    : '';
}
function updateMetadata(property: Property, images: string[], preview: boolean) {
  const clean = (value: string | null | undefined) => (value || '').replace(/\s+/g, ' ').trim();
  let heading = clean(property.title);
  const type = clean(property.property_type?.name);
  const place = clean(property.location?.name);
  if (type && !heading.toLowerCase().includes(type.toLowerCase())) heading += ` ${type}`;
  if (!/\b(for sale|for rent|to rent|to let|investment)\b/i.test(heading)) heading += property.listing_type === 'rent' ? ' for Rent' : property.listing_type === 'sale' ? ' for Sale' : ' Investment';
  if (place && !heading.toLowerCase().includes(place.toLowerCase())) heading += ` in ${place}`;
  const reference = clean(property.reference);
  if (reference && !heading.toLowerCase().endsWith(`(${reference.toLowerCase()})`)) heading += ` (${reference})`;
  const title = `${heading} | Hilltop Properties Zambia`;
  const source = clean(property.summary || property.description) || `View ${clean(property.title)} with Hilltop Properties Zambia.`;
  const sentences = source.match(/[^.!?]+[.!?]+(?:\s|$)/g) ?? [];
  const complete = sentences.join('').trim();
  const cut = source.slice(0, 159);
  const description = source.length <= 160 ? source : complete.length >= 70 && complete.length <= 160 ? complete : `${cut.slice(0, cut.lastIndexOf(' ')).trimEnd()}…`;
  document.title = title;
  setMeta('name', 'description', description);
  setMeta('property', 'og:title', title);
  setMeta('property', 'og:description', description);
  if (preview) { markNonIndexable(); return; }
  setMeta('name', 'robots', 'index,follow');
  const canonical = `${seoOrigin}/property/${property.slug}/`;
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.append(link); }
  link.href = canonical;
  setMeta('property', 'og:url', canonical);
  // Private Storage signed URLs are intentionally excluded from permanent metadata.
  const stableImages = images.filter(url => url.startsWith('/assets/') && !url.includes('..') && !/[?#%\\]/.test(url)).map(url => new URL(url, seoOrigin).href);
  setMeta('property', 'og:image', stableImages[0] ?? `${seoOrigin}/assets/locations/lusaka-aerial.jpg`);
  setMeta('name', 'twitter:card', 'summary_large_image');
  const schema = document.head.querySelector<HTMLScriptElement>('script[data-public-property-seo]') ?? document.createElement('script');
  schema.type = 'application/ld+json';
  schema.dataset.publicPropertySeo = '';
  schema.textContent = JSON.stringify(propertyStructuredData(property, canonical, stableImages)).replace(/</g, '\\u003c');
  if (!schema.isConnected) document.head.append(schema);
}

async function render(property:Property,preview=false){activeProperty = property;if(!preview)recordRecentlyViewed(property.slug,property.title);const search=lastSearch();const back=document.querySelector<HTMLAnchorElement>('#property-main nav[aria-label="Breadcrumb"] a[href="/properties.html"]');if(back&&search){back.href=`/properties.html?${search}#properties`;back.textContent='Back to search';}const requestedImages=[...property.images].sort((a,b)=>Number(b.is_primary)-Number(a.is_primary)||a.position-b.position);
 galleryRequests.clear();
 lightboxThumbnails.replaceChildren();
 galleryImages=requestedImages.map(image=>({path:image.storage_path,alt:image.alt_text||property.title}));
 updateMetadata(property,requestedImages.map(image=>image.storage_path),preview);document.querySelector('#property-breadcrumb')!.textContent=property.title;const whatsapp=!preview&&config?.VITE_WHATSAPP_NUMBER?`https://wa.me/${config.VITE_WHATSAPP_NUMBER}?text=${encodeURIComponent(`Hello Hilltop, I am interested in ${property.title} (${property.reference}). ${location.href}`)}`:'';const amenities=property.amenities.map((item)=>item.amenity?.name).filter(Boolean);const coordinates=publicApproximateCoordinates(property.location?.latitude??null,property.location?.longitude??null);const lat=coordinates?.[0]??null,lng=coordinates?.[1]??null;const map=lat!==null&&lng!==null?`<details class="map-disclosure"><summary>Show approximate map</summary><iframe class="property-map" title="Approximate property location" loading="lazy" referrerpolicy="no-referrer" src="https://www.openstreetmap.org/export/embed.html?bbox=${lng-.01}%2C${lat-.01}%2C${lng+.01}%2C${lat+.01}&amp;layer=mapnik&amp;marker=${lat}%2C${lng}"></iframe></details><small>Approximate location shown for privacy. <a href="https://www.openstreetmap.org/?mlat=${lat}&amp;mlon=${lng}#map=14/${lat}/${lng}" target="_blank" rel="noopener">Open map in a new tab →</a></small>`:'<p>Map location is not available for this property. <a href="/contact.html">Ask Hilltop about the location →</a></p>';
const contactHref = preview?'/contact.html':propertyContactHref(property.agent?.phone, document.querySelector<HTMLAnchorElement>('.hilltop-phone')?.getAttribute('href'));const description=property.description?.trim()||property.summary?.trim();const priceMarkup=property.price===null?'<button type="button" class="detail-price hp-detail-price price-request-action" data-action="request-price">Request price</button>':`<p class="detail-price hp-detail-price">${renderPropertyPriceMarkup(property,'hp-detail-price-value')}</p>`;
content.innerHTML=`<article>${import.meta.env.DEV&&property.reference.startsWith('DEMO-')?'<p class="demo-notice" role="note"><b>Development preview</b> — synthetic listing and demonstration imagery; not public inventory.</p>':''}<div class="property-gallery">${galleryImages.length?galleryImages.slice(0,4).map((image,index)=>`<button type="button" data-gallery-index="${index}" disabled><div class="gallery-slot-status" aria-hidden="true">Loading photograph…</div>${index===0?`<span>View gallery · ${galleryImages.length} image${galleryImages.length===1?'':'s'}</span>`:''}<span class="sr-only">Open image ${index+1} of ${galleryImages.length}: ${safeText(image.alt)}</span></button>`).join(''):'<div class="property-placeholder property-image no-image">${propertyImageFallbackMarkup(property.property_type?.name,property.property_type?.slug)}</div>'}</div><div class="property-information hp-detail-layout"><div class="property-overview hp-detail-main"><p class="eyebrow">${safeText(property.reference)} · ${safeText(property.listing_type)}</p><p class="detail-dates">${property.published_at ? `Listed on ${safeText(formatPropertyDate(property.published_at))}` : ''}${property.published_at && property.updated_at ? ' · ' : ''}${property.updated_at ? `Record updated ${safeText(formatPropertyDate(property.updated_at))}` : ''}</p><h1>${safeText(presentationTitle(property))}</h1>${priceMarkup}<div class="hp-detail-utilities"><button type="button" class="button hp-detail-save" data-save="${safeText(property.id)}" data-save-slug="${safeText(property.slug)}" data-save-title="${safeText(presentationTitle(property))}" aria-pressed="false" aria-label="Save ${safeText(presentationTitle(property))} to saved properties">♡</button><button type="button" class="button" data-action="share">Share property</button></div><dl class="detail-meta hp-detail-specs"><div><dt>Location</dt><dd>${safeText(property.location?.name || 'On enquiry')}</dd></div><div><dt>Type</dt><dd>${safeText(property.property_type?.name || 'Property')}</dd></div>${propertyFacts(property).filter(fact => fact.label !== 'Type' && fact.value !== 'Not provided').map(fact => `<div><dt>${safeText(fact.label)}</dt><dd>${safeText(fact.value)}</dd></div>`).join('')}</dl>${description?`<h2>About this property</h2><p class="property-description">${safeText(description)}</p>`:''}${amenities.length?`<h2>Amenities</h2><ul class="amenity-list">${amenities.map((name)=>`<li>${safeText(name)}</li>`).join('')}</ul>`:''}</div><aside class="enquiry-sidebar hp-detail-side"><p class="eyebrow">Your property enquiry</p><h2>${property.agent?.name ? safeText(property.agent.name) : 'Speak to Hilltop'}</h2><p>Ask about availability, property details or arrange a viewing.</p><div class="detail-actions"><button class="button button-yellow" data-action="viewing">Request viewing</button><button class="button button-dark" data-action="enquiry">Enquire</button><a class="button hp-detail-call" href="${safeText(contactHref)}">${contactHref.startsWith('tel:') ? 'Call our team' : 'Contact Hilltop'}</a>${whatsapp?`<a class="button button-dark" href="${whatsapp}" target="_blank" rel="noopener">WhatsApp</a>`:''}</div><div id="property-action"></div></aside></div><section class="property-location-section"><h2>Location</h2>${map}</section>${property.agent?`<section class="agent-panel"><p class="eyebrow">Property advisor</p><h2>Your agent</h2><p><b>${safeText(property.agent.name)}</b><br/>${safeText(property.agent.phone||'')} ${property.agent.email?`· <a href="mailto:${safeText(property.agent.email)}">Email agent</a>`:''}</p></section>`:''}<div class="mobile-enquiry-bar" aria-label="Property contact actions"><a href="${safeText(contactHref)}">${contactHref.startsWith('tel:')?'Call':'Contact'}</a>${whatsapp?`<a class="hp-detail-mobile-whatsapp" href="${safeText(whatsapp)}" target="_blank" rel="noopener">WhatsApp</a>`:'<button type="button" class="hp-detail-mobile-enquire" data-action="enquiry" aria-label="Enquire about this property">Enquire</button>'}<button type="button" class="hp-detail-mobile-viewing" data-action="viewing" aria-label="Request viewing for this property">Request viewing</button></div></article>`;
const agentPanel=content.querySelector<HTMLElement>('.agent-panel');
if(agentPanel && property.agent){
  const identity=document.createElement('div');identity.className='hp-detail-agent';
  const avatar=document.createElement('span');avatar.className='hp-detail-agent-avatar';
  avatar.textContent=property.agent.name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();
  if(property.agent.photo_path){
    const image=document.createElement('img');image.alt=`Portrait of ${property.agent.name}`;image.loading='lazy';
    image.addEventListener('error',()=>image.remove(),{once:true});
    avatar.append(image);
    void resolveAgentPhoto(property.agent.photo_path).then(url=>image.src=url).catch(()=>image.remove());
  }
  const details=document.createElement('p');details.textContent=property.agent.title?.trim()||'Property agent';
  identity.append(avatar,details);agentPanel.querySelector('h2')?.after(identity);
}
const legacyGallery=content.querySelector<HTMLElement>('.property-gallery');
if(galleryImages.length&&legacyGallery){
  legacyGallery.outerHTML=propertyGalleryMarkup(galleryImages);
  const gallery=content.querySelector<HTMLElement>('.property-gallery')!;
  const article=gallery.closest('article');
  if(article)article.prepend(gallery);
  disposeGalleryInteractions?.();
  disposeGalleryInteractions=installPropertyGalleryInteractions(gallery,openGallery);
}
refreshShortlistUi(content);
const propertyPlaceholder = content.querySelector<HTMLElement>('.property-gallery .property-placeholder');
if (propertyPlaceholder) {
  propertyPlaceholder.innerHTML = propertyImageFallbackMarkup(property.property_type?.name, property.property_type?.slug);
}
content.addEventListener('click',(event)=>handleAction(event,property));
const primary=hydrateGalleryPreview(0);
for(let index=1;index<Math.min(galleryImages.length,5);index++)void hydrateGalleryPreview(index);
installMobileActionOffset();
if (!preview) { track('property_viewed'); void recordPropertyView(property.id).catch(()=>undefined); }
await primary;
}

function formShell(property:Property,type:'enquiry'|'viewing',requestPrice=false){
  const action=document.querySelector<HTMLElement>('#property-action')!;
  const name=presentationTitle(property);
  const common=`<label>Name<input name="name" autocomplete="name" required minlength="2" maxlength="120"/></label><label>Email<input name="email" autocomplete="email" type="email" required/></label><label>Phone<input name="phone" autocomplete="tel" type="tel" maxlength="30"/></label><label class="hp-field" aria-hidden="true">Website<input name="website" tabindex="-1"/></label>`;
  const message=requestPrice?`Please send me the price and details for ${name} (Reference ${property.reference}).`:`I would like more information about ${name} (Reference ${property.reference}).`;
  action.innerHTML=type==='enquiry'
    ?`<form id="detail-enquiry" data-idempotency="${crypto.randomUUID()}"><h3>${requestPrice?'Request the price':'Enquire about this property'}</h3><p>Ask Hilltop about this listing. We will respond to your chosen contact route.</p>${common}<label>Preferred contact<select name="preferredContact"><option value="Email">Email</option><option value="Phone">Phone</option><option value="WhatsApp">WhatsApp</option></select></label><label>Message<textarea name="message" required minlength="10" maxlength="3800">${safeText(message)}</textarea></label><label><input name="consent" type="checkbox" required/> I consent to being contacted.</label><button type="submit" class="button button-yellow">Send enquiry</button><p role="status" aria-live="polite"></p></form>`
    :`<form id="detail-viewing" data-idempotency="${crypto.randomUUID()}"><h3>Request a viewing</h3><p>Choose your preferred time. Hilltop will confirm availability.</p>${common}<label>Mode<select name="mode"><option value="physical">In person</option><option value="virtual">Virtual request, if available</option></select></label><label>Preferred date and time (Africa/Lusaka)<input name="preferredStart" type="datetime-local" min="${lusakaMinimumLocal()}" required/></label><label><input name="consent" type="checkbox" required/> I consent to being contacted.</label><button type="submit" class="button button-yellow">Request viewing</button><p role="status" aria-live="polite"></p></form>`;
  const preferred=action.querySelector<HTMLSelectElement>('[name="preferredContact"]');
  const phone=action.querySelector<HTMLInputElement>('[name="phone"]');
  preferred?.addEventListener('change',()=>{if(phone)phone.required=preferred.value!=='Email';});
  action.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
  action.scrollIntoView({block:'start',behavior:'instant'});
}

async function handleAction(event:Event,property:Property){const action=(event.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;if(action==='enquiry')formShell(property,'enquiry');if(action==='request-price')formShell(property,'enquiry',true);if(action==='viewing')formShell(property,'viewing');if(action==='offer'){const target=document.querySelector<HTMLElement>('#property-action')!;target.innerHTML=`<form id="property-offer"><label>Offer amount (${safeText(property.currency)})<input name="amount" type="number" min="1" step="0.01" required/></label><label>Conditions<textarea name="conditions" maxlength="4000"></textarea></label><label>Offer expiry<input name="expires_at" type="date"/></label><button class="button button-yellow">Submit offer</button><p role="status"></p></form>`;}if(action==='share'){try{if(navigator.share)await navigator.share({title:property.title,url:location.href});else{await navigator.clipboard.writeText(location.href);document.querySelector<HTMLElement>('.toast')!.textContent='Property link copied.';document.querySelector<HTMLElement>('.toast')!.classList.add('visible');}}catch{document.querySelector<HTMLElement>('.toast')!.textContent='You can copy the property address from your browser.';document.querySelector<HTMLElement>('.toast')!.classList.add('visible');}}}

lightbox.addEventListener('click',(event)=>{const target=event.target as HTMLElement;const thumbnail=target.closest<HTMLElement>('[data-gallery-thumbnail]');if(target.closest('[data-gallery-close]'))closeGallery();if(target.closest('[data-gallery-previous]'))showGalleryImage(galleryIndex(activeImage,-1,galleryImages.length));if(target.closest('[data-gallery-next]'))showGalleryImage(galleryIndex(activeImage,1,galleryImages.length));if(thumbnail)showGalleryImage(Number(thumbnail.dataset.galleryThumbnail));if(event.target===lightbox)closeGallery();});
lightbox.addEventListener('close', () => galleryTrigger?.focus());
lightbox.addEventListener('keydown',(event)=>{if(event.key==='ArrowLeft'){event.preventDefault();showGalleryImage(galleryIndex(activeImage,-1,galleryImages.length));}if(event.key==='ArrowRight'){event.preventDefault();showGalleryImage(galleryIndex(activeImage,1,galleryImages.length));}});
let galleryTouchStart=0;
lightbox.addEventListener('touchstart',event=>{galleryTouchStart=event.changedTouches[0]?.clientX??0;},{passive:true});
lightbox.addEventListener('touchend',event=>{const distance=(event.changedTouches[0]?.clientX??galleryTouchStart)-galleryTouchStart;if(Math.abs(distance)>48)showGalleryImage(galleryIndex(activeImage,distance<0?1:-1,galleryImages.length));},{passive:true});

document.addEventListener('submit',async(event)=>{
  const form=event.target as HTMLFormElement;
  if(!['detail-enquiry','detail-viewing','property-offer'].includes(form.id))return;
  event.preventDefault();
  const property=activeProperty;
  const data=new FormData(form),status=form.querySelector<HTMLElement>('[role="status"]')!;
  const button=form.querySelector<HTMLButtonElement>('button');
  let controller=submissionControllers.get(form);
  if(!controller){controller=createSubmissionController();submissionControllers.set(form,controller);}
  const fingerprint=JSON.stringify(Object.fromEntries(data));
  const attemptKey=controller.begin(fingerprint);
  if(!attemptKey)return;
  form.dataset.idempotency=attemptKey;
  if(button)button.disabled=true;
  status.textContent='Sending…';
  try{
    if(!property)throw new Error('Property unavailable');
    if(preview)throw new Error('Preview submissions are not sent. Please contact Hilltop about a live property.');
    if(form.id==='detail-enquiry'){
      const message=`${String(data.get('message'))}\nPreferred contact: ${String(data.get('preferredContact')||'Email')}.`;
      const result=await submitEnquiry({type:'property',propertyId:property.id,name:String(data.get('name')),email:String(data.get('email')),phone:String(data.get('phone')||''),message,consent:data.get('consent')==='on',idempotencyKey:attemptKey,website:String(data.get('website')||'')});
      controller.finish('confirmed');
      trackConfirmedLead(result.id, 'property');
      status.textContent=`Thank you. Your enquiry has been received. A Hilltop Properties representative will contact you. Reference: ${result.id.slice(0,8)}.`;
      form.reset();
    }else if(form.id==='detail-viewing'){
      const preferredStart=lusakaLocalToIso(String(data.get('preferredStart')));
      const result=await submitViewingRequest({propertyId:property.id,name:String(data.get('name')),email:String(data.get('email')),phone:String(data.get('phone')||''),preferredStart,mode:String(data.get('mode')) as 'physical'|'virtual',consent:data.get('consent')==='on',idempotencyKey:attemptKey,website:String(data.get('website')||'')});
      controller.finish('confirmed');
      trackConfirmedViewing(result.id);
      status.textContent=`Your viewing request has been received. Our team will contact you to confirm availability. Reference: ${result.id.slice(0,8)}.`;
      form.reset();
    }else{
      const client=requireSupabase();const{data:{user}}=await client.auth.getUser();if(!user)throw new Error('Sign in before submitting an offer.');
      const amount=Number(data.get('amount'));const expiry=String(data.get('expires_at')||'');const offerError=validateOffer(amount,expiry);if(offerError)throw new Error(offerError);
      const result=await client.from('property_offers').insert({property_id:property.id,buyer_id:user.id,amount,currency:property.currency,conditions:String(data.get('conditions')||'')||null,expires_at:expiry?new Date(`${expiry}T23:59:59Z`).toISOString():null}).select('id').single();if(result.error)throw result.error;
      controller.finish('confirmed');status.textContent=`Offer submitted: ${result.data.id.slice(0,8)}. Track it in your account.`;form.reset();
    }
  }catch(error){
    controller.finish(error instanceof Error && /could not be confirmed|network|timeout/i.test(error.message)?'unknown':'rejected');
    status.textContent=preview?'Preview submissions are not sent. Please contact Hilltop about a live property.':error instanceof Error?error.message:'We could not confirm whether your request was received. Please retry or contact Hilltop.';
  }finally{if(button)button.disabled=false;}
});

async function init(){
  const preview=import.meta.env.DEV&&new URLSearchParams(location.search).get('preview')==='demo';
  if(!config&&!preview){
    markNonIndexable();
    content.innerHTML='<section class="hp-empty-state"><h1>Property service unavailable</h1><p>Current property details could not be loaded. Your next search is still available.</p><div><a class="hp-action hp-action--primary" href="/properties.html">Browse properties</a><a class="hp-quiet-link" href="/contact.html">Speak to Hilltop</a></div></section>';
    return;
  }
  const slug=propertySlugFromLocation(location.pathname,location.search);
  if(!slug){
    markNonIndexable();
    content.innerHTML='<section class="hp-empty-state"><h1>Property not found</h1><p>The property address is incomplete or this listing is no longer available.</p><div><a class="hp-action hp-action--primary" href="/properties.html">Browse properties</a><a class="hp-quiet-link" href="/contact.html">Ask about alternatives</a></div></section>';
    return;
  }
  try{
    const previewListings=preview?(await import('./demo-catalogue')).demoProperties:[];
    const property=preview?previewListings.find((item)=>item.slug===slug)??null:await getPropertyBySlug(slug);
    if(!property){
      markNonIndexable();
      document.title='Property not found | Hilltop Properties Zambia';
      content.innerHTML='<section class="hp-empty-state"><h1>This property is no longer available</h1><p>Explore current listings or tell us what you are looking for.</p><div><a class="hp-action hp-action--primary" href="/properties.html">Browse properties</a><a class="hp-quiet-link" href="/contact.html">Speak to Hilltop</a></div></section>';
      return;
    }
    await render(property,preview);
    if(preview){
      const similar=previewListings.filter((item)=>item.is_available&&item.id!==property.id&&item.listing_type===property.listing_type).slice(0,3);
      similarTarget.innerHTML=similar.length?similar.map(item=>renderPropertyCard(item,preview)).join(''):'<p>No similar demonstration properties found.</p>';
      void hydratePropertyImages(similarTarget);
      return;
    }
    similarTarget.innerHTML='<p role="status">Finding related properties…</p>';
    try{
      const similar=await listSimilarProperties(property);
      similarTarget.innerHTML=similar.length?similar.map(item=>renderPropertyCard(item,preview)).join(''):'<p>No similar available properties found.</p>';
      void hydratePropertyImages(similarTarget);
    }catch{
      similarTarget.innerHTML='<p>Related properties are temporarily unavailable. You can still browse the <a href="/properties.html">property catalogue</a>.</p>';
    }
  }catch{
    content.innerHTML='<section class="hp-empty-state"><h1>Property temporarily unavailable</h1><p>The listing could not be confirmed. Try again or browse current properties.</p><div><a class="hp-action hp-action--primary" href="/properties.html">Browse properties</a><button type="button" class="hp-action" onclick="location.reload()">Retry</button></div></section>';
  }
}
void init();

installPropertyImageFallbacks();
