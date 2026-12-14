import type { Property, VerificationLevel } from './types';
import { safeText } from './validation';
import { resolvePropertyImage } from './services/property-media';
import { explicitPriceCurrency, freshExchangeRate, formatDisplayedPrice, type DisplayCurrency } from './currency-presentation';
import { siteConfig } from './site-config';
import { resolveAgentPhoto } from './services/agent-photo';
import '../property-card-redesign.css';

export interface PropertyFact { label: string; value: string }

export function presentationTitle(property: Pick<Property, 'title' | 'location'>): string {
  const original = property.title.trim();
  if (!original) return original;
  let title = original.toLocaleLowerCase('en').replace(/(^|[.!?]\s+)([a-z])/g, (_, lead: string, letter: string) => lead + letter.toLocaleUpperCase('en'));
  title = title.replace(/\b(in|at|near) ([a-z][a-z-]*)/g, (_, lead: string, place: string) => `${lead} ${place[0].toLocaleUpperCase('en')}${place.slice(1)}`);
  title = title.replace(/\b(cbd|zmw|usd)\b/gi, value => value.toLocaleUpperCase('en'));
  title = title.replace(/\[demo\]/gi, '[DEMO]');
  const location = property.location?.name?.trim();
  if (location) {
    for (const part of location.split(/[,/]/).map(value => value.trim()).filter(value => value.length > 2)) {
      title = title.replace(new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), part);
    }
  }
  return title;
}

const imageGenerations = new WeakMap<ParentNode, number>();
function validImagePath(path: string | undefined): path is string {
  return Boolean(path?.trim() && !path.includes('..') && !path.includes('\\'));
}

function primaryImage(property: Property) {
  return [...property.images]
    .filter(image => validImagePath(image.storage_path))
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.position - b.position)[0];
}

export function propertyImageFallbackMarkup(typeName?: string | null, typeSlug?: string | null): string {
  const label = typeName?.trim() || 'Property';
  const icon = ['plot', 'farm', 'estate', 'land'].includes(typeSlug || '')
    ? '<path d="m5 17 19-11 19 11-19 11Z"/><path d="M5 17v12l19 11 19-11V17M24 28v12"/>'
    : ['office', 'retail', 'commercial', 'warehouse', 'apartment'].includes(typeSlug || '')
      ? '<path d="M12 5h24v37H12z"/><path d="M7 42h34M18 12h4m6 0h4m-14 8h4m6 0h4m-14 8h4m6 0h4m-7 14V34h6v8"/>'
      : '<path d="m5 22 19-15 19 15"/><path d="M10 19v23h28V19M19 42V28h10v14"/>';
  return `<div class="missing-photo" role="img" aria-label="${safeText(`${label} photograph unavailable`)}"><svg aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${icon}</svg><span>${safeText(`${label} image unavailable`)}</span></div>`;
}

export function renderPropertyPriceMarkup(property: Property, className = 'price'): string {
  if (property.price === null) {
    return `<button type="button" class="${safeText(className)} price-request-action" data-request-price="${safeText(property.id)}" aria-label="Request price for ${safeText(property.title)}">Request price</button>`;
  }
  const config = siteConfig.currency;
  const rate = freshExchangeRate(config);
  const requestedCurrency = getPreferredDisplayCurrency(rate);
  const displayed = formatDisplayedPrice(
    property.price,
    property.currency,
    property.price_period,
    requestedCurrency,
    rate,
  );
  const note = displayed.note
    ? `<small class="price-conversion-note" data-price-note>${safeText(displayed.note)}</small>`
    : '<small class="price-conversion-note" data-price-note hidden></small>';
  const periodNote = property.listing_type === 'rent' && (!property.price_period || property.price_period === 'once')
    ? '<small class="rent-period-note">Rental period on enquiry</small>' : '';
  return `<span class="${safeText(className)}" data-price-display data-price-amount="${property.price}" data-price-currency="${safeText(property.currency)}" data-price-period="${safeText(property.price_period || '')}"><span data-price-value>${safeText(explicitPriceCurrency(displayed.label))}</span>${note}${periodNote}</span>`;
}

export function getPreferredDisplayCurrency(rate = freshExchangeRate(siteConfig.currency)): DisplayCurrency {
  if (!rate) return 'ZMW';
  try {
    return localStorage.getItem('hilltop-display-currency') === 'USD' ? 'USD' : 'ZMW';
  } catch {
    return 'ZMW';
  }
}

function removePropertyImageLoadingState(image: HTMLImageElement): void {
  image.closest('a')?.querySelector(':scope > .property-image-loading')?.remove();
  image.closest<HTMLElement>('.property-image')?.removeAttribute('aria-busy');
}

function bindPropertyImageLoadingState(image: HTMLImageElement): void {
  const loading = image.closest('a')?.querySelector('.property-image-loading');
  if (!loading) return;
  image.closest<HTMLElement>('.property-image')?.setAttribute('aria-busy', 'true');
  image.addEventListener('load', () => removePropertyImageLoadingState(image), { once: true });
  // Cached images can already be complete before the listener is attached.
  if (image.complete && image.naturalWidth > 0) removePropertyImageLoadingState(image);
}

export async function hydratePropertyImages(root:ParentNode):Promise<void>{
  const generation = (imageGenerations.get(root) ?? 0) + 1;
  imageGenerations.set(root, generation);
  const elements=Array.from(root.querySelectorAll<HTMLImageElement>('img[data-storage-path]'));
  const agentImages=Array.from(root.querySelectorAll<HTMLImageElement>('img[data-agent-photo]'));
  agentImages.forEach(element=>element.addEventListener('error',()=>{
    element.hidden=true;
    if(element.nextElementSibling instanceof HTMLElement)element.nextElementSibling.hidden=false;
  },{once:true}));
  void Promise.all(agentImages.map(async element=>{
    try { element.src=await resolveAgentPhoto(element.dataset.agentPhoto || ''); }
    catch { element.hidden=true; if(element.nextElementSibling instanceof HTMLElement)element.nextElementSibling.hidden=false; }
  }));
  elements.forEach(bindPropertyImageLoadingState);
  const firstVisibleImage = elements[0];
  if (firstVisibleImage) {
    firstVisibleImage.loading = 'eager';
    firstVisibleImage.fetchPriority = 'high';
  }
  const paths=[...new Set(elements.map(element=>element.dataset.storagePath||''))];
  await Promise.all(paths.map(async path=>{
    let url:string|null=null;
    try{url=await resolvePropertyImage(path);}catch{/* Keep the honest unavailable state. */}
    if(generation!==imageGenerations.get(root))return;
    for(const element of elements){
      if(!element.isConnected||element.dataset.storagePath!==path)continue;
      if(url){
        element.src=url;
        // A memory-cached response may complete synchronously when src is assigned.
        if(element.complete&&element.naturalWidth>0)removePropertyImageLoadingState(element);
      }
      else {
        const region=element.closest<HTMLElement>('.property-image');
        if(region){
          region.removeAttribute('aria-busy');
          element.closest('a')?.remove();
          element.remove();
          region.classList.add('no-image');
          if(!region.querySelector('.missing-photo')){
            region.insertAdjacentHTML('beforeend', propertyImageFallbackMarkup(
              region.dataset.propertyTypeName,
              region.dataset.propertyTypeSlug,
            ));
          }
        }else{
          element.removeAttribute('src');
          element.hidden=true;
        }
      }
    }
  }));
}

export function propertyPrice(property: Property): string {
  if (property.price === null) return 'Price on request';
  const amount = new Intl.NumberFormat('en-ZM', { maximumFractionDigits: 2 }).format(property.price);
  const price = property.currency === 'ZMW' ? `K${amount}` : property.currency === 'USD' ? `US$${amount}` : `${property.currency} ${amount}`;
  return property.price_period && property.price_period !== 'once' ? `${price} / ${property.price_period}` : price;
}

export function renderFeaturedPropertyTile(property: Property, preview = false): string {
  const image = primaryImage(property);
  const href = `/property/${encodeURIComponent(property.slug)}${preview ? '?preview=demo' : ''}`;
  const title = safeText(property.title);
  const price = renderPropertyPriceMarkup(property, 'featured-tile-price');
  const label = property.listing_type === 'sale'
    ? 'For sale'
    : property.listing_type === 'rent'
      ? 'To rent'
      : 'Investment';
  const facts = propertyFacts(property)
    .filter(fact => fact.value !== 'Not provided' && fact.label !== 'Type')
    .slice(0, 2);
  const factsMarkup = facts.map(fact => `
    <span class="featured-tile-fact">
      ${safeText(fact.value)}
      <span>${safeText(fact.label)}</span>
    </span>
  `).join('');
  const imageMarkup = image
    ? `<img data-storage-path="${safeText(image.storage_path)}" alt="" width="720" height="480" loading="lazy" decoding="async" />`
    : propertyImageFallbackMarkup(property.property_type?.name, property.property_type?.slug);

  return `
    <article class="featured-property-tile">
      <div class="featured-tile-photo property-image${image ? '' : ' no-image'}" data-property-type-name="${safeText(property.property_type?.name || '')}" data-property-type-slug="${safeText(property.property_type?.slug || '')}">
        ${imageMarkup}
      </div>
      <a class="featured-tile-link" href="${href}">
        <span class="featured-tile-status">${label}</span>
        ${preview ? '<span class="featured-tile-demo">Demonstration listing</span>' : ''}
        <div class="featured-tile-content">
          <h3>${title}</h3>
          <p class="featured-tile-location">${safeText(property.location?.name || 'Location on enquiry')}</p>
          <div class="featured-tile-meta">
            <span class="featured-tile-price">${price}</span>
            ${factsMarkup}
          </div>
        </div>
      </a>
    </article>
  `;
}

export function propertyFacts(property: Property): PropertyFact[] {
  const number = (value: number | null, unit = '') => value === null ? null : `${value}${unit}`;
  const land = { label: 'Land area', value: number(property.land_size, ` ${property.land_unit || 'm²'}`) };
  const floor = { label: 'Floor area', value: number(property.floor_size, ' m²') };
  const bedrooms = { label: 'Bedrooms', value: number(property.bedrooms) };
  const bathrooms = { label: 'Bathrooms', value: number(property.bathrooms) };
  const parking = { label: 'Parking', value: number(property.parking_spaces ?? null) };
  const washrooms = { label: 'Washrooms', value: number(property.bathrooms) };
  const category = property.property_type?.slug;
  const available = (facts: Array<{ label: string; value: string | null }>) =>
    facts.filter((fact): fact is PropertyFact => fact.value !== null);
  if (['plot', 'farm', 'estate', 'land'].includes(category || '')) return available([land]);
  if (['office', 'retail', 'commercial', 'warehouse'].includes(category || '')) return available([floor, washrooms, land]);
  return available([bedrooms, bathrooms, floor, land, parking]);
}

export function verificationBadge(level: VerificationLevel | undefined, status: Property['verification_status']): {
  label: string;
  title: string;
  dateLabel: string;
} | null {
  if (level === 'inspected_by_hilltop') {
    return {
      label: 'Verified',
      title: 'Inspected by Hilltop: a Hilltop representative checked the property in person.',
      dateLabel: 'Inspection date shown on the listing',
    };
  }
  if (level === 'documents_checked') {
    return {
      label: 'Verified',
      title: 'Documents checked: ownership or title evidence was reviewed by Hilltop.',
      dateLabel: 'Document-check date shown on the listing',
    };
  }
  if (level === 'owner_confirmed') {
    return {
      label: 'Verified',
      title: 'Owner confirmed: the property owner or authorised representative confirmed the listing details.',
      dateLabel: 'Confirmation date shown on the listing',
    };
  }
  if (status === 'verified') return null;
  return null;
}

// Decorative icons supplement (never replace) the visible specification labels.
function referenceFactIcon(label: string): string {
  const paths = label === 'Bedrooms'
    ? '<path d="M3 18v3m18-3v3M3 8v10h18v-5a2 2 0 0 0-2-2h-8v7M3 11h6a2 2 0 0 1 2 2v5"/>'
    : label === 'Bathrooms' || label === 'Washrooms'
      ? '<path d="M3 12h18M5 12v3a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4v-3M7 19l-1 2m12-2 1 2M7 12V6a2 2 0 1 1 4 0"/>'
      : label === 'Land area' || label === 'Floor area'
        ? '<path d="m3 15 12-12 6 6L9 21 3 15Zm5-5 3 3m1-7 3 3m-11 5 3 3"/>'
        : '<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 9h6m-6 4h6"/>';
  return `<svg class="hp-reference-fact-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
}

function publicTelephone(number: string): string | null {
  const compact = number.replace(/[\s().-]/g, '');
  if (/^0\d{9}$/.test(compact)) return `+260${compact.slice(1)}`;
  if (/^260\d{9}$/.test(compact)) return `+${compact}`;
  if (/^\+\d{8,15}$/.test(compact)) return compact;
  return null;
}

export function renderPropertyCard(property: Property, preview = false, homepage = false, featured = false, collection = false, priorityImage = false): string {
  const image = primaryImage(property);
  const href = `/property/${safeText(property.slug)}${preview ? '?preview=demo' : ''}`;
  const label = property.listing_type === 'sale'
    ? 'For sale'
    : property.listing_type === 'rent'
      ? 'To rent'
      : 'Investment';
  const verification = verificationBadge(property.verification_level, property.verification_status);
  const verificationMarkup = verification
    ? `<a class="hp-verification-badge" href="/resources.html#verified-listings" title="${safeText(`${verification.title} ${verification.dateLabel}.`)}">${safeText(verification.label)}</a>`
    : '';
  const allFacts = propertyFacts(property);
  const homepageFacts = allFacts.filter(fact => fact.value !== 'Not provided').slice(0, 3);
  const facts = collection ? homepageFacts.filter(fact => fact.label !== 'Type') : homepageFacts.length ? homepageFacts : allFacts.slice(0, 2);
  const cardClass = (homepage ? 'property-card homepage-listing-card' : 'property-card') + (featured ? ' hp-featured-compact' : !homepage && collection ? ' hp-catalogue-compact' : '');
  const publicAgent = property.agent?.public_card_visible === false ? null : property.agent;
  const agentName = publicAgent?.name?.trim();
  const agentInitials = agentName ? agentName.split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase() : '';
  const avatarPath = publicAgent?.photo_path;
  const avatar = avatarPath
    ? `<span class="hp-reference-avatar"><img data-agent-photo="${safeText(avatarPath)}" alt="" width="44" height="44" loading="lazy"/><span hidden>${safeText(agentInitials)}</span></span>`
    : `<span class="hp-reference-avatar" aria-hidden="true">${safeText(agentName ? agentInitials : 'HP')}</span>`;
  const telephone = publicAgent?.phone ? publicTelephone(publicAgent.phone) : null;
  const contact = telephone
    ? `tel:${telephone}`
    : publicAgent?.email?.trim()
      ? `mailto:${encodeURIComponent(publicAgent.email)}?subject=${encodeURIComponent(`Enquiry about ${property.title}`)}`
      : `/contact.html?property=${encodeURIComponent(property.slug)}`;
  const agentMarkup = `<div class="hp-reference-agent">${avatar}<span class="hp-reference-agent-text"><strong>${safeText(agentName || 'Hilltop Properties')}</strong><small>${safeText(agentName ? publicAgent?.title?.trim() || 'Property agent' : 'Property enquiries')}</small></span><a class="hp-agent-contact" href="${safeText(contact)}" aria-label="Contact ${safeText(agentName || 'Hilltop Properties')} about ${safeText(property.title)}">Contact</a></div>`;
  const propertyTypeMarkup = property.property_type?.name
    ? `<span class="hp-reference-type">${safeText(property.property_type.name)}</span>`
    : '';
  const displayTitle = presentationTitle(property);
  const localImageSource = image?.storage_path.startsWith('/assets/') ? ` src="${safeText(image.storage_path)}"` : '';
  const imageMarkup = image
    ? `<a href="${href}" aria-label="View ${safeText(displayTitle)}"><img data-storage-path="${safeText(image.storage_path)}"${localImageSource} alt="${safeText(image.alt_text || displayTitle)}" width="720" height="480" loading="${homepage && (!featured || priorityImage) ? 'eager' : 'lazy'}" decoding="async"${priorityImage ? ' fetchpriority="high"' : ''} />${localImageSource ? '' : '<span class="property-image-loading" aria-hidden="true">Loading photograph&hellip;</span>'}</a>`
    : propertyImageFallbackMarkup(property.property_type?.name, property.property_type?.slug);
  const factsMarkup = facts
    .map(fact => `<div><dt>${referenceFactIcon(fact.label)}${safeText(fact.label)}</dt><dd>${safeText(fact.value)}</dd></div>`)
    .join('');

  const priceMarkup = `<p class="price hp-ledger hp-card-price">${property.price === null ? 'Price on request' : renderPropertyPriceMarkup(property, 'hp-card-price-value')}</p>`;
  const titleMarkup = `<h3><a href="${href}">${safeText(displayTitle)}</a></h3>`;
  return `<article class="${cardClass} hp-card hp-reference-card" data-property-id="${safeText(property.id)}">
    <div class="property-image hp-card-media${image ? '' : ' no-image'}" data-property-type-name="${safeText(property.property_type?.name || '')}" data-property-type-slug="${safeText(property.property_type?.slug || '')}">
      ${imageMarkup}
      <div class="hp-reference-badges">${property.is_featured ? '<span class="hp-reference-featured">Featured</span>' : ''}${verificationMarkup}<span class="hp-reference-status">${label}</span></div>
      ${propertyTypeMarkup}
      <button type="button" data-save="${safeText(property.id)}" data-save-slug="${safeText(property.slug)}" data-save-title="${safeText(displayTitle)}" aria-pressed="false" aria-label="Save ${safeText(displayTitle)} to saved properties">♡</button>
      ${preview && image ? '<small class="card-image-note">Demonstration image</small>' : ''}
    </div>
    <div class="property-body hp-card-body">
      ${priceMarkup}
      ${titleMarkup}
      <p class="property-location">${safeText(property.location?.name || 'Location on enquiry')}</p>
      ${factsMarkup ? `<dl class="ledger">${factsMarkup}</dl>` : ''}
      <div class="hp-reference-bottom">${agentMarkup}</div>
      <div class="card-actions">
        <a class="property-link" href="${href}">View property</a>
        ${homepage ? '' : `<button type="button" class="link-button property-compare" data-compare="${safeText(property.slug)}" aria-pressed="false">Compare</button>`}
        <a class="property-enquire-link" href="/contact.html?property=${encodeURIComponent(property.slug)}">Enquire</a>
      </div>
    </div>
  </article>`;
}
