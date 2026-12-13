import { updateCategoryFilters } from './catalogue-filters';
import { installPropertyImageFallbacks } from './property-images';
import { config } from './config';
import { supabase } from './supabase';
import { currentProfile } from './services/auth';
import { submitEnquiry, submitViewingRequest } from './services/enquiries';
import { listLocations, listPropertyTypes, listProperties, listFeaturedProperties, listLandFarmProperties, listPublishedPropertyTypeSlugs, recordPropertyView, savePropertySearch } from './services/properties';
import { createLookupTask } from './form-lookups';
import { resolvePropertyImage } from './services/property-media';
import type { ListingType, Property, SearchFilters } from './types';
import { safeText } from './validation';
import { track, trackConfirmedLead, trackConfirmedViewing } from './integrations/analytics';
import { parseSearchFilters, searchParamsFromFilters } from './search';
import { parseComparisonSlugs, toggleComparisonSlug } from './comparison';
import { renderPropertyMap } from './property-map';
import {
  propertyFacts,
  propertyImageFallbackMarkup,
  renderPropertyCard,
  renderPropertyPriceMarkup,
  hydratePropertyImages,
} from './property-presentation';
import './public-widgets';
import { lusakaLocalToIso, lusakaMinimumLocal } from './lead-submission';
import { buildAccountSignInUrl, buildSignInUrl, buildSignUpUrl } from './auth-navigation';
import { AccountAccessError } from './account-access';
import { SearchAlertAccessError } from './saved-searches';
import { propertyCategoryHref } from './category-links';
import { removeFeaturedDuplicateCards, renderPropertyGrid } from './homepage';
import { configuredProofItems } from './homepage-proof';
import { siteConfig } from './site-config';
import { createPropertyEnquiry, propertyEnquiryMessage } from './property-enquiry';
import { parseNaturalSearch } from './natural-language-search';
import { refreshShortlistUi } from './shortlist';
import { rememberSearch } from './search-memory';
import { selectHomepageProperties, selectHomepageSectionProperties } from './homepage-curation';
import { applyCategoryInventoryCounts } from './homepage-categories';
import { HOMEPAGE_COLLECTION_LIMIT, selectHomepageCollection, type HomepageCollectionView } from './homepage-collection';
import { installReturningVisitor } from './returning-visitor';


const grid = document.querySelector<HTMLElement>('#properties .property-grid');
const homepageSaleGrid = document.querySelector<HTMLElement>('#homepage-collection-grid');
const homepageRentGrid = document.querySelector<HTMLElement>('#homepage-rental-grid');
const pagination = document.querySelector<HTMLElement>('.catalogue-pagination');
const propertyDialog = document.querySelector<HTMLDialogElement>('#property-dialog');
const propertyDetail = document.querySelector<HTMLElement>('#property-detail');
const properties = new Map<string, Property>();
const demoPreview = import.meta.env.DEV && new URLSearchParams(location.search).get('preview') === 'demo';
// Keep the first homepage search focused on location. The existing inputs remain
// in the same form and are available from the expanded filters panel.
if (document.body.classList.contains('homepage')) {
  const primary = document.querySelector<HTMLElement>('.hp-search-primary');
  const advanced = document.querySelector<HTMLElement>('#advanced-search');
  if (primary && advanced) {
    primary.querySelectorAll<HTMLElement>(':scope > label:not(.ht-location)').forEach(field => advanced.prepend(field));
    const location = primary.querySelector<HTMLInputElement>('#search-query');
    if (location) {
      const compactSearch = window.matchMedia('(max-width: 720px)');
      const updatePlaceholder = () => {
        location.placeholder = compactSearch.matches
          ? 'City or neighbourhood'
          : 'Search by city, neighbourhood or property name';
      };
      updatePlaceholder();
      compactSearch.addEventListener('change', updatePlaceholder);
    }
  }
}
installReturningVisitor();
let catalogueGeneration=0;
let catalogueFilterCommitted=false;

function withDataTimeout<T>(request: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error('Property service timed out')), 12000);
    request.then(
      value => { window.clearTimeout(timeout); resolve(value); },
      error => { window.clearTimeout(timeout); reject(error); },
    );
  });
}

const catalogueTabs = document.querySelector<HTMLElement>('.catalogue-page .search-tabs [role="tablist"]');
if (catalogueTabs) {
  catalogueTabs.querySelector('[data-listing="investment"]')?.remove();
  if (!catalogueTabs.querySelector('[data-listing="all"]')) {
    const allTab = document.createElement('button');
    allTab.type = 'button';
    allTab.setAttribute('role', 'tab');
    allTab.setAttribute('aria-selected', 'false');
    allTab.dataset.listing = 'all';
    allTab.textContent = 'All';
    catalogueTabs.prepend(allTab);
  }
  catalogueTabs.setAttribute('aria-label', 'Transaction');
  const searchTabs = catalogueTabs.closest<HTMLElement>('.search-tabs');
  if (searchTabs && !searchTabs.querySelector('.investment-collection')) {
    const investment = document.createElement('a');
    investment.className = 'investment-collection';
    investment.href = '/properties.html?listing=investment#properties';
    investment.textContent = 'Investment opportunities';
    catalogueTabs.after(investment);
  }
  const filterButton = searchTabs?.querySelector<HTMLButtonElement>('.advanced');
  if (filterButton) {
    filterButton.textContent = 'Filters';
    filterButton.setAttribute('aria-label', 'Filters');
    filterButton.setAttribute('aria-controls', 'filter-dialog');
  }
  const resultsCopy = document.querySelector<HTMLElement>('#properties .section-heading > p');
  resultsCopy?.classList.add('catalogue-results-copy');
  const dialog = document.querySelector<HTMLDialogElement>('#filter-dialog');
  const apply = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (dialog && apply && !dialog.querySelector('[data-reset-filters]')) {
    const actions = document.createElement('div');
    actions.className = 'filter-dialog-actions';
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'button';
    reset.dataset.resetFilters = '';
    reset.textContent = 'Reset filters';
    apply.before(actions);
    actions.append(reset, apply);
    const status = dialog.querySelector<HTMLElement>('#apply-result-count');
    if (status) actions.before(status);
  }
}

if (demoPreview) {
  const banner = document.createElement('aside');
  banner.className = 'demo-data-banner';
  banner.setAttribute('role', 'note');
  banner.textContent = 'DEMO DATA — Synthetic listings only; not available for purchase or rent.';
  document.body.prepend(banner);
}

function notify(message: string) {
  const toast = document.querySelector<HTMLElement>('.toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('visible');
  window.setTimeout(() => toast.classList.remove('visible'), 3000);
}

function openAlertDialog(): void {
  if (demoPreview) {
    notify('Development preview only — property alerts are not persisted.');
    return;
  }
  const existing = document.querySelector<HTMLDialogElement>('#search-alert-dialog');
  if (existing) {
    existing.showModal();
    existing.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
    return;
  }
  const params = new URLSearchParams(location.search);
  params.set('alert', 'configure');
  const returnTo = `${location.pathname}?${params.toString()}${location.hash}`;
  const dialog = document.createElement('dialog');
  dialog.id = 'search-alert-dialog';
  dialog.className = 'search-alert-dialog';
  dialog.innerHTML = `<form method="dialog" class="admin-form" data-alert-form>
    <button type="button" class="dialog-close" data-alert-close aria-label="Close alert dialog">×</button>
    <p class="eyebrow">Saved search</p><h2>Create a property alert</h2>
    <p>Save the filters currently applied to this catalogue. Alerts are personal and can be paused or removed from My account.</p>
    <label for="search-alert-name">Alert name</label>
    <input id="search-alert-name" name="name" required minlength="2" maxlength="120" autocomplete="off"/>
    <p role="status" aria-live="polite" data-alert-status></p>
    <div class="form-actions"><button type="button" class="button" data-alert-close>Cancel</button><button type="submit" class="button button-yellow">Save alert</button></div>
    <p><a href="${safeText(buildSignUpUrl(returnTo))}">Create an account to save this alert</a></p>
  </form>`;
  const form = dialog.querySelector<HTMLFormElement>('[data-alert-form]')!;
  const status = dialog.querySelector<HTMLElement>('[data-alert-status]')!;
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  dialog.addEventListener('close', () => {
    dialog.remove();
    returnFocus?.focus();
  }, { once: true });
  dialog.querySelectorAll('[data-alert-close]').forEach(button => button.addEventListener('click', () => dialog.close()));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    status.textContent = 'Checking your account…';
    try {
      await savePropertySearch(String(new FormData(form).get('name') ?? ''), filtersFromPage());
      status.textContent = 'Alert saved. Manage its status from My account.';
      submit.textContent = 'Alert saved';
    } catch (error) {
      if (error instanceof SearchAlertAccessError && error.reason === 'unauthenticated') {
        window.location.assign(buildSignInUrl(returnTo));
        return;
      }
      status.textContent = error instanceof Error ? error.message : 'Alert creation could not be confirmed. Retry.';
      submit.disabled = false;
    }
  });
  dialog.addEventListener('cancel', () => returnFocus?.focus(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
}

function dispatchNavigationChange() {
  window.dispatchEvent(new Event('hilltop:navigation-change'));
}

function resetSearchParams(): URLSearchParams {
  const current = new URLSearchParams(location.search);
  const next = new URLSearchParams();
  const category = current.get('category');
  const listing = current.get('listing');
  if (category) next.set('category', category);
  if (category) next.set('listing', 'all');
  else if (listing && ['sale', 'rent', 'investment', 'all'].includes(listing)) next.set('listing', listing);
  if (demoPreview) next.set('preview', 'demo');
  return next;
}

function updateComparisonLink(){const selected=parseComparisonSlugs(new URLSearchParams(location.search).get('compare'));const link=document.querySelector<HTMLAnchorElement>('#comparison-link');if(!link)return;link.hidden=!selected.length;const params=new URLSearchParams({properties:selected.join(',')});if(demoPreview)params.set('preview','demo');link.href=`/compare.html?${params}`;link.textContent=`Compare selected properties (${selected.length}/4)`;}

function filtersFromPage(): SearchFilters {
  const params = new URLSearchParams(location.search);
  const selectedListing = document.querySelector<HTMLButtonElement>('.search-tabs [role="tab"][aria-selected="true"]')?.dataset.listing;
  if (!params.has('listing') && selectedListing === 'all') params.set('listing', 'all');
  const listingType = selectedListing === 'rent' || selectedListing === 'investment' ? selectedListing : 'sale';
  const filters = parseSearchFilters(params, listingType);
  const homepage = document.body.classList.contains('homepage');
  const normalizedParams = searchParamsFromFilters(filters);
  const hasExplicitSearch = params.has('listing') || [...normalizedParams.keys()].some(key => key !== 'listing');
  if (homepage && !hasExplicitSearch) delete filters.listingType;
  return filters;
}

function renderActiveFilters() {
  document.querySelector('#active-filters')?.remove();
  const params = new URLSearchParams(location.search);
  const labels: Record<string, string> = {
    q:'Keywords', area:'Neighbourhood', province:'Province', city:'City', neighbourhood:'Neighbourhood',
    type:'Property type', currency:'Currency', price:'Price', minPrice:'Minimum price',
    maxPrice:'Maximum price', bedrooms:'Bedrooms', bathrooms:'Bathrooms',
    minLandSize:'Land size', minFloorSize:'Floor size', furnished:'Furnishing',
    condition:'Condition', verification:'Verification', amenities:'Features'
  };
  const entries: Array<[string, string]> = [];
  params.forEach((value, key) => {
    if (!labels[key] || !value) return;
    if (key === 'amenities') value.split(',').filter(Boolean).forEach(item => entries.push([key, item]));
    else entries.push([key, value]);
  });
  if (!entries.length) return;
  const displayValue = (key: string, value: string) => {
    if (key === 'category') return value === 'farm' ? 'Farms' : value === 'land-farms' ? 'Land & farms' : ['plot', 'land'].includes(value) ? 'Land & plots' : value;
    const form = document.querySelector<HTMLFormElement>('#property-search');
    if (!form) return value;
    const fieldName = key === 'type' ? 'propertyType' : key;
    const field = form.elements.namedItem(fieldName) as HTMLInputElement | HTMLSelectElement | null;
    if (field instanceof HTMLSelectElement) {
      const option = Array.from(field.options).find(item => item.value === value);
      if (option) return option.textContent?.trim() || value;
    }
    return value;
  };
  const container = document.createElement('div');
  container.id = 'active-filters';
  container.className = 'active-filters';
  container.setAttribute('aria-label', 'Active property filters');
  container.innerHTML = `<span>Active filters</span>${entries.map(([key, value]) => {
    const label = labels[key];
    const shown = safeText(displayValue(key, value));
    return `<button type="button" data-remove-filter="${safeText(key)}" ${key === 'amenities' ? `data-remove-value="${shown}"` : ''} aria-label="Remove ${safeText(label)}: ${shown}">${safeText(label)}: ${shown} <b aria-hidden="true">×</b></button>`;
  }).join('')}`;
  document.querySelector('#catalogue-summary')?.after(container);
}

function updateComparisonButtons() {
  const selected = parseComparisonSlugs(new URLSearchParams(location.search).get('compare'));
  document.querySelectorAll<HTMLElement>('[data-compare]').forEach(button => button.setAttribute('aria-pressed', String(selected.includes(button.dataset.compare!))));
}

async function updateMapView() {
  const panel = document.querySelector<HTMLElement>('#property-map-panel');
  if (!panel) return;
  const show = new URLSearchParams(location.search).get('view') === 'map';
  panel.hidden = !show;
  document.querySelectorAll<HTMLElement>('[data-result-view]').forEach(button => button.setAttribute('aria-pressed', String((button.dataset.resultView === 'map') === show)));
  if (show) {
    try { await renderPropertyMap([...properties.values()], panel); }
    catch { panel.innerHTML = '<div class="catalogue-state"><h3>Map temporarily unavailable</h3><p>You can still browse all matching properties in the list.</p><button class="button button-dark" data-result-view="grid">Return to list</button></div>'; }
  }
}

function homepageSectionState(grid: HTMLElement, message: string, actions = ''): void {
  grid.innerHTML = `<div class="catalogue-state"><h3>${safeText(message)}</h3>${actions}</div>`;
}

// Retained as a rollback path for legacy cached homepage markup; the consolidated catalogue does not invoke it.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function loadHomepageSections(): Promise<void> {
  if (!homepageSaleGrid || !homepageRentGrid) return;
  if (demoPreview) {
    const saleTitle = document.querySelector<HTMLElement>('#properties-for-sale-title');
    const rentTitle = document.querySelector<HTMLElement>('#properties-to-rent-title');
    const inventoryKicker = document.querySelector<HTMLElement>('.homepage-inventory-heading .ht-kicker');
    const inventoryIntro = document.querySelector<HTMLElement>('.homepage-inventory-heading h2 + p');
    if (saleTitle) saleTitle.textContent = 'Example properties for sale.';
    if (rentTitle) rentTitle.textContent = 'Example properties to rent.';
    if (inventoryKicker) inventoryKicker.textContent = 'DEMONSTRATION CATALOGUE';
    if (inventoryIntro) inventoryIntro.textContent = 'Browse clearly labelled example homes, land and rentals.';
  }
  const generation = ++catalogueGeneration;
  const sections: Array<{ listing: 'sale' | 'rent'; grid: HTMLElement }> = [
    { listing: 'sale', grid: homepageSaleGrid },
    { listing: 'rent', grid: homepageRentGrid },
  ];
  properties.clear();
  pagination?.replaceChildren();
  sections.forEach(({ grid: sectionGrid, listing }) => {
    sectionGrid.setAttribute('aria-busy', 'true');
    sectionGrid.innerHTML = '<span class="sr-only">Loading available properties…</span>' + '<div class="ht-skeleton" aria-hidden="true"><div></div><span></span><span></span></div>'.repeat(listing === 'sale' ? 3 : 2);
  });
  if ((!config || !supabase) && !demoPreview) {
    const summary = document.querySelector<HTMLElement>('#catalogue-summary');
    if (summary) summary.textContent = 'Property search unavailable';
    sections.forEach(({ grid: sectionGrid }) => homepageSectionState(sectionGrid, 'Property search temporarily unavailable', '<p>Talk to Hilltop about the location, property type and budget you have in mind.</p><a class="button button-dark" href="/contact.html">Ask about properties →</a>'));
    sections.forEach(({ grid: sectionGrid }) => sectionGrid.removeAttribute('aria-busy'));
    return;
  }
  try {
    const baseFilters = filtersFromPage();
    delete baseFilters.listingType;
    delete baseFilters.allListingTypes;
    baseFilters.page = 1;
    baseFilters.pageSize = 3;
    renderActiveFilters();
    const demoModule = demoPreview ? await import('./demo-catalogue') : null;
    const results = await Promise.allSettled(sections.map(async ({ listing }) => {
      const filters: SearchFilters = { ...baseFilters, listingType: listing, page: 1, pageSize: 3 };
      return demoPreview
        ? demoModule!.filterDemoProperties(demoModule!.demoProperties, filters)
        : listProperties(filters);
    }));
    if (generation !== catalogueGeneration) return;
    const totalAvailable = results.reduce((sum, result) => result.status === 'fulfilled' ? sum + result.value.total : sum, 0);
    const summary = document.querySelector<HTMLElement>('#catalogue-summary');
    if (summary) summary.textContent = demoPreview
      ? `${totalAvailable} demonstration propert${totalAvailable === 1 ? 'y' : 'ies'}`
      : `${totalAvailable} available propert${totalAvailable === 1 ? 'y' : 'ies'}`;
    sections.forEach(({ listing, grid: sectionGrid }, index) => {
      const result = results[index];
      if (result.status === 'rejected') {
        homepageSectionState(sectionGrid, listing === 'sale' ? 'Sale listings are temporarily unavailable' : 'Rental listings are temporarily unavailable', '<p>We could not load this section. Retry or tell Hilltop what you are looking for.</p><button class="button button-dark" type="button" data-retry>Retry</button><a class="button" href="/contact.html">Contact Hilltop →</a>');
        sectionGrid.removeAttribute('aria-busy');
        return;
      }
      const unique = selectHomepageSectionProperties(result.value.data, listing, 3);
      unique.forEach(property => properties.set(property.id, property));
      const count = document.querySelector<HTMLElement>(`[data-section-count="${listing}"]`);
      if (count) count.textContent = String(result.value.total);
      const browse = document.querySelector<HTMLAnchorElement>(`[data-section-browse="${listing}"]`);
      if (browse) {
        const params = new URLSearchParams(location.search);
        params.delete('listing');
        params.delete('page');
        params.set('listing', listing);
        if (demoPreview) params.set('preview', 'demo');
        browse.href = `/properties.html?${params.toString()}`;
        browse.innerHTML = demoPreview
          ? listing === 'sale' ? 'View all sale examples <span aria-hidden="true">↗</span>' : 'View all rental examples <span aria-hidden="true">↗</span>'
          : listing === 'sale' ? 'View all properties for sale <span aria-hidden="true">↗</span>' : 'View all rentals <span aria-hidden="true">↗</span>';
      }
      if (!unique.length) {
        sectionGrid.dataset.cardCount = '0';
        homepageSectionState(sectionGrid, listing === 'sale' ? 'No properties for sale right now' : 'No rentals available right now', '<p>Tell Hilltop what you are looking for and we’ll help you find the next option.</p><a class="button button-dark" href="/contact.html">Ask about properties →</a>');
      } else {
        sectionGrid.dataset.cardCount = String(unique.length);
        sectionGrid.innerHTML = unique.map(property => renderPropertyCard(property, demoPreview, true, false, true)).join('');
      }
      sectionGrid.removeAttribute('aria-busy');
      void hydratePropertyImages(sectionGrid);
      refreshShortlistUi(sectionGrid);
      // The jump-link counts are the compact source-of-truth summary for each section.
    });
    const featuredGrid = document.querySelector<HTMLElement>('#homepage-featured-grid');
    if (featuredGrid) {
      removeFeaturedDuplicateCards(featuredGrid, homepageSaleGrid);
      removeFeaturedDuplicateCards(featuredGrid, homepageRentGrid);
      homepageSaleGrid.dataset.cardCount = String(homepageSaleGrid.querySelectorAll('.hp-card').length);
      homepageRentGrid.dataset.cardCount = String(homepageRentGrid.querySelectorAll('.hp-card').length);
    }
    updateComparisonButtons();
  } catch {
    if (generation !== catalogueGeneration) return;
    const summary = document.querySelector<HTMLElement>('#catalogue-summary');
    if (summary) summary.textContent = 'Property search unavailable';
    sections.forEach(({ grid: sectionGrid }) => homepageSectionState(sectionGrid, 'Listings are temporarily unavailable', '<p>We could not load the listings. Retry or contact Hilltop for help.</p><button class="button button-dark" type="button" data-retry>Retry</button><a class="button" href="/contact.html">Contact Hilltop →</a>'));
    sections.forEach(({ grid: sectionGrid }) => sectionGrid.removeAttribute('aria-busy'));
  }
}

async function loadCatalogue() {
  if (document.body.classList.contains('homepage')) {
    return;
  }
  if (!grid || !pagination) return;
  const generation=++catalogueGeneration;
  properties.clear();
  let summary=document.querySelector<HTMLElement>('#catalogue-summary');
  if(!summary){summary=document.createElement('p');summary.id='catalogue-summary';summary.className='catalogue-summary';const layout=grid.closest('.catalogue-layout');(layout??grid).before(summary);}
  summary.textContent='Checking available properties…';
  pagination.replaceChildren();
  const previousMap=document.querySelector<HTMLElement>('#property-map-panel');
  if(previousMap)previousMap.hidden=true;
  if ((!config || !supabase) && !demoPreview) {
    summary.textContent='Property search unavailable';
    grid.innerHTML = '<div class="catalogue-state premium-state"><p class="eyebrow">Let’s find your next move</p><h3>Property search is temporarily unavailable</h3><p>We cannot show current listings here yet. Talk to Hilltop about what you are looking for.</p><a class="button button-dark" href="/contact.html">Ask about properties →</a></div>';
    return;
  }
  grid.setAttribute('aria-busy', 'true');
  grid.innerHTML = document.body.classList.contains('homepage')
    ? '<span class="sr-only">Loading available properties…</span>' + '<div class="ht-skeleton" aria-hidden="true"><div></div><span></span><span></span></div>'.repeat(3)
    : '<p class="catalogue-state">Loading available properties…</p>';
  try {
    const homepage = document.body.classList.contains('homepage');
    const filters = { ...filtersFromPage(), ...(homepage ? { pageSize: 6 } : {}) };
    if(filters.invalidCurrency||filters.missingPriceCurrency||filters.invalidPriceRange){
      const message=filters.invalidCurrency?'Choose a supported currency: ZMW or USD.':filters.missingPriceCurrency?'Choose ZMW or USD before applying a minimum or maximum price.':'Minimum price cannot exceed maximum price.';
      summary.textContent='Check your search filters';
      grid.innerHTML=`<div class="catalogue-state"><h3>Check your search filters</h3><p>${message}</p><button class="button button-dark" data-clear-search>Clear search</button></div>`;
      return;
    }
    const areaName = new URLSearchParams(location.search).get('area');
    const supportedAreas = new Set(['Kabulonga', 'Roma', 'Leopards Hill', 'Ibex Hill', 'New Kasama']);
    let areaLocationId: string | undefined;
    if (areaName && supportedAreas.has(areaName) && !demoPreview) {
      const locations = await listLocations();
      if (locations.error) throw new Error('Neighbourhood search is temporarily unavailable.');
      const lusakaIds = new Set(locations.data?.filter(item => item.name.toLowerCase() === 'lusaka').map(item => item.id));
      areaLocationId = locations.data?.find(item => item.name.toLowerCase() === areaName.toLowerCase() && item.parent_id && (lusakaIds.has(item.parent_id) || item.province?.toLowerCase().startsWith('lusaka')))?.id;
    }
    const effectiveFilters = areaLocationId ? { ...filters, locationId: areaLocationId } : filters;
    const result = areaName && (!supportedAreas.has(areaName) || (!demoPreview && !areaLocationId))
      ? { data: [] as Property[], total: 0 }
      : demoPreview
        ? (await import('./demo-catalogue')).filterDemoProperties((await import('./demo-catalogue')).demoProperties, { ...filters, query: areaName ?? filters.query })
        : await withDataTimeout(listProperties(effectiveFilters));
    if(generation!==catalogueGeneration)return;
    if(!demoPreview&&result.data.length===0&&filters.page>1){
      const firstPage={...filters,page:1};
      const params=searchParamsFromFilters(firstPage);
      if (areaName) params.set('area', areaName);
      history.replaceState(null,'',`${location.pathname}?${params}${location.hash}`);
      await loadCatalogue();
      return;
    }
    properties.clear();
    result.data.forEach((property) => properties.set(property.id, property));
    const visibleProperties = homepage ? selectHomepageProperties(result.data) : result.data;
    if (homepage) {
      const browse = document.querySelector<HTMLAnchorElement>('#properties .featured-view-all');
      if (browse) {
        const params = new URLSearchParams(location.search);
        params.delete('page');
        if (demoPreview) params.set('preview', 'demo');
        const query = params.toString();
        browse.href = '/properties.html' + (query ? `?${query}` : '');
        browse.textContent = `View all ${result.total} propert${result.total === 1 ? 'y' : 'ies'} →`;
      }
    }
    summary.innerHTML=demoPreview?`<b>${result.total} demonstration propert${result.total===1?'y':'ies'}</b>`:`<b>${homepage && result.total > visibleProperties.length ? `Showing ${visibleProperties.length} of ` : ''}${result.total} available propert${result.total===1?'y':'ies'}</b>`;
    const applyCount = document.querySelector<HTMLElement>('#apply-result-count');
    if (applyCount) applyCount.textContent = `Show ${result.total} result${result.total === 1 ? '' : 's'}`;
    renderActiveFilters();
    grid.innerHTML = result.data.length ? visibleProperties.map(property => renderPropertyCard(property, demoPreview, homepage, homepage, homepage || document.body.classList.contains('catalogue-page'))).join('') : '<div class="catalogue-state"><h3>No matching properties</h3><p>Try removing one or more filters to see available properties.</p><button class="button button-dark" data-clear-search>Clear search</button></div>';
    if (homepage && !result.data.length && !searchParamsFromFilters(filters).size) {
      grid.innerHTML = '<div class="catalogue-state"><h3>No current listings to show</h3><p>Talk to Hilltop about the location, property type and budget you have in mind.</p><a class="button button-dark" href="/contact.html">Ask about properties →</a></div>';
    }
    if (homepage) {
      const featuredGrid = document.querySelector<HTMLElement>('#homepage-featured-grid');
      if (featuredGrid) removeFeaturedDuplicateCards(featuredGrid, grid);
    }
    void hydratePropertyImages(grid);
    refreshShortlistUi(grid);
    const pages = Math.ceil(result.total / filters.pageSize);
    pagination.innerHTML = !homepage && pages > 1 ? Array.from({ length: pages }, (_, index) => `<button data-page="${index + 1}" ${index + 1 === filters.page ? 'aria-current="page"' : ''}>${index + 1}</button>`).join('') : '';
    updateComparisonButtons();
    await updateMapView();
  } catch {
    if(generation!==catalogueGeneration)return;
    summary.textContent='Property search unavailable';
    grid.innerHTML = '<div class="catalogue-state"><h3>Properties are temporarily unavailable</h3><p>We could not load the listings. Your search is still here. Retry or tell Hilltop what you are looking for.</p><button class="button button-dark" type="button" data-retry>Retry</button><a class="button" href="/contact.html">Contact Hilltop →</a></div>';
  } finally {
    if(generation===catalogueGeneration)grid.removeAttribute('aria-busy');
  }
}

type HomepageDiscoveryView = HomepageCollectionView;
let homepageDiscoveryView: HomepageDiscoveryView = 'featured';
let homepageDiscoveryGeneration = 0;
const homepageDiscoveryCache = new Map<HomepageDiscoveryView, Promise<Property[]>>();

function homepageDiscoveryBrowse(view: HomepageDiscoveryView): { href: string; label: string } {
  const preview = demoPreview ? '&preview=demo' : '';
  if (view === 'sale') return { href: `/properties.html?listing=sale${preview}`, label: 'View all properties for sale' };
  if (view === 'rent') return { href: `/properties.html?listing=rent${preview}`, label: 'View all properties to rent' };
  if (view === 'land') return { href: `/properties.html?category=land-farms&listing=all${preview}`, label: 'View land and farms' };
  return { href: demoPreview ? '/properties.html?preview=demo' : '/properties.html', label: 'Explore all properties' };
}

async function homepageDiscoveryProperties(view: HomepageDiscoveryView): Promise<Property[]> {
  if (demoPreview) {
    const { demoProperties } = await import('./demo-catalogue');
    return selectHomepageCollection(demoProperties, view);
  }
  if (!config || !supabase) throw new Error('Property service unavailable');
  if (view === 'featured') return listFeaturedProperties(HOMEPAGE_COLLECTION_LIMIT);
  if (view === 'land') return listLandFarmProperties(HOMEPAGE_COLLECTION_LIMIT);
  return (await listProperties({ listingType: view, page: 1, pageSize: HOMEPAGE_COLLECTION_LIMIT })).data;
}

function cachedHomepageDiscovery(view: HomepageDiscoveryView): Promise<Property[]> {
  const existing = homepageDiscoveryCache.get(view);
  if (existing) return existing;
  const request = withDataTimeout(homepageDiscoveryProperties(view)).catch(error => {
    homepageDiscoveryCache.delete(view);
    throw error;
  });
  homepageDiscoveryCache.set(view, request);
  return request;
}

async function loadFeaturedGallery(view: HomepageDiscoveryView = homepageDiscoveryView) {
  const featuredGrid = document.querySelector<HTMLElement>('#homepage-featured-grid');
  if (!featuredGrid) return;
  const generation = ++homepageDiscoveryGeneration;
  homepageDiscoveryView = view;
  const section=featuredGrid.closest<HTMLElement>('section');
  const heading=section?.querySelector<HTMLElement>('.featured-gallery-heading');
  const browse=section?.querySelector<HTMLAnchorElement>('.hp-featured-browse');
  const viewMore=section?.querySelector<HTMLAnchorElement>('#homepage-view-more');
  const browseTarget = homepageDiscoveryBrowse(view);
  section?.querySelectorAll<HTMLElement>('[data-home-discovery-tab]').forEach(tab => {
    const selected = tab.dataset.homeDiscoveryTab === view;
    tab.setAttribute('aria-selected', String(selected));
    tab.classList.toggle('is-active', selected);
  });
  if(section)section.hidden=false;
  if(browse)browse.hidden=false;
  if(viewMore) { viewMore.hidden=true; viewMore.href=browseTarget.href; viewMore.setAttribute('aria-label', browseTarget.label); }
  featuredGrid.hidden=false;
  if(heading)heading.hidden=false;
  featuredGrid.setAttribute('aria-busy', 'true');
  featuredGrid.dataset.gridLayout = 'standard';
  featuredGrid.innerHTML = '<span class="sr-only">Loading properties…</span>' + '<div class="ht-skeleton hp-collection-skeleton" aria-hidden="true"><div></div><span></span><span></span></div>'.repeat(3);
  try {
  const featured = await cachedHomepageDiscovery(view);
    if (generation !== homepageDiscoveryGeneration) return;
    if (!featured.length) {
      featuredGrid.dataset.cardCount = '0';
      featuredGrid.dataset.gridLayout = 'empty';
      featuredGrid.innerHTML = '<div class="featured-gallery-state"><p>No published properties are available in this view yet.</p><a class="button button-dark" href="/contact.html">Tell Hilltop what you need</a></div>';
      if(viewMore)viewMore.hidden=false;
      return;
    }
    renderPropertyGrid(featuredGrid, featured, (property, index) => renderPropertyCard(property, demoPreview, true, true, false, index === 0));
    featured.forEach(property => properties.set(property.id, property));
    const controls = document.querySelector<HTMLElement>('#homepage-featured-carousel-controls');
    if (controls) { controls.hidden=true; controls.replaceChildren(); }
    updateComparisonButtons();
    void hydratePropertyImages(featuredGrid);
    refreshShortlistUi(featuredGrid);
    if(viewMore)viewMore.hidden=false;
  } catch {
    if (generation !== homepageDiscoveryGeneration) return;
    if(section)section.hidden=false;
    featuredGrid.innerHTML = '<div class="featured-gallery-state"><p>Properties are temporarily unavailable.</p><button class="button button-dark" type="button" data-retry-featured>Retry properties</button></div>';
  } finally {
    if (generation === homepageDiscoveryGeneration) featuredGrid.removeAttribute('aria-busy');
  }
}

async function openProperty(property: Property) {
  if (!propertyDialog || !propertyDetail) return;
  const images = property.images.sort((a, b) => a.position - b.position);
  const resolved=await Promise.all(images.map(async image=>{
    try{return await resolvePropertyImage(image.storage_path);}catch{return '';}
  }));
  const gallery = images.length ? images.map((image,index)=>`<img ${resolved[index]?`src="${safeText(resolved[index])}"`:''} alt="${safeText(image.alt_text)}" loading="lazy" />`).join('') : `<div class="property-placeholder property-image no-image">${propertyImageFallbackMarkup(property.property_type?.name, property.property_type?.slug)}</div>`;
  const whatsapp = config?.VITE_WHATSAPP_NUMBER ? `https://wa.me/${config.VITE_WHATSAPP_NUMBER}?text=${encodeURIComponent(`Hello Hilltop, I am interested in ${property.title} (${property.reference}).`)}` : '';
  const details = [
    ...(property.property_type?.name ? [{ label: 'Type', value: property.property_type.name }] : []),
    ...(property.location?.name ? [{ label: 'Location', value: property.location.name }] : []),
    ...propertyFacts(property),
  ];
  const detailMeta = details.map(fact => `<div><dt>${safeText(fact.label)}</dt><dd>${safeText(fact.value)}</dd></div>`).join('');
  const description = property.description?.trim() || property.summary?.trim();
  const price = property.price === null
    ? `<button class="detail-price price-request-action" type="button" data-enquire="${safeText(property.id)}">Request price</button>`
    : `<p class="detail-price">${renderPropertyPriceMarkup(property, 'detail-price-value')}</p>`;
  propertyDetail.innerHTML = `<div class="property-gallery">${gallery}</div><p class="eyebrow">${safeText(property.reference)} · ${safeText(property.listing_type)}</p><h2>${safeText(property.title)}</h2>${price}${description ? `<p>${safeText(description)}</p>` : ''}${detailMeta ? `<dl class="detail-meta">${detailMeta}</dl>` : ''}<div class="detail-actions"><button class="button button-yellow" data-enquire="${property.id}">Enquire now</button><button class="button button-dark" data-viewing="${property.id}">Request viewing</button>${whatsapp ? `<a class="button button-dark" href="${whatsapp}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</div><div id="enquiry-slot"></div>`;
  propertyDialog.showModal();
  void recordPropertyView(property.id).catch(() => undefined);
}

function showViewing(property: Property) {
  const slot=document.querySelector<HTMLElement>('#enquiry-slot');if(!slot)return;
  slot.innerHTML=`<form id="viewing-form" class="enquiry-form" data-property-id="${property.id}" data-idempotency-key="${crypto.randomUUID()}"><h3>Request a viewing</h3><label>Name<input name="name" autocomplete="name" required minlength="2" maxlength="120" /></label><label>Email<input name="email" type="email" autocomplete="email" required /></label><label>Phone<input name="phone" type="tel" autocomplete="tel" maxlength="30" /></label><label>Viewing type<select name="mode"><option value="physical">In person</option><option value="virtual">Virtual viewing</option></select></label><label>Preferred date and time (Africa/Lusaka)<input name="preferredStart" type="datetime-local" min="${lusakaMinimumLocal()}" required /></label><label class="hp-field" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off" /></label><label class="consent"><input name="consent" type="checkbox" required /> I consent to Hilltop contacting me about this viewing.</label><button class="button button-yellow" type="submit">Request viewing</button><p role="status" aria-live="polite"></p></form>`;
}

function showEnquiry(property: Property, requestPrice = false) {
  const slot = document.querySelector<HTMLElement>('#enquiry-slot');
  if (!slot) return;
  const message = propertyEnquiryMessage(property.title, property.reference, requestPrice);
  slot.innerHTML = `<form id="enquiry-form" class="enquiry-form" data-idempotency-key="${crypto.randomUUID()}"><h3>${requestPrice ? 'Request the price' : 'Enquire about this property'}</h3><label>Name<input name="name" autocomplete="name" required minlength="2" maxlength="120" /></label><label>Email<input name="email" type="email" autocomplete="email" required /></label><label>Phone<input name="phone" type="tel" autocomplete="tel" maxlength="30" /></label><label class="hp-field" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off" /></label><label>Message<textarea name="message" required minlength="10" maxlength="4000">${safeText(message)}</textarea></label><label class="consent"><input name="consent" type="checkbox" required /> I consent to Hilltop contacting me about this enquiry.</label><button class="button button-yellow" type="submit">Send enquiry</button><p role="status"></p></form>`;
}

function updateHomepageCategoryLinks(): void {
  const section = document.querySelector<HTMLElement>('#property-types');
  const typeSelect = document.querySelector<HTMLSelectElement>('#search-type');
  if (!section || !typeSelect) return;
  const options = Array.from(typeSelect.options);
  section.querySelectorAll<HTMLAnchorElement>('.property-type-card').forEach(card => {
    const slugs = (card.dataset.typeSlugs ?? '').split(/\s+/).filter(Boolean);
    const listing = card.dataset.typeListing;
    if (listing !== 'sale' && listing !== 'rent' && listing !== 'investment' && listing !== 'all') return;
    const action = card.querySelector<HTMLElement>('.property-type-action');
    const fallback = new URLSearchParams({ listing });
    if (listing !== 'investment' && slugs[0]) fallback.set('category', slugs[0]);
    if (demoPreview) fallback.set('preview', 'demo');
    card.href = `/properties.html?${fallback}#properties`;
    // Investment spans several property types; keep the broad listing route.
    if (listing === 'investment') return;
    if (action) action.innerHTML = 'Browse properties <span aria-hidden="true">→</span>';
    let matchedOption: HTMLOptionElement | undefined;
    for (const slug of slugs) {
      matchedOption = options.find(option => option.dataset.category === slug && Boolean(option.value));
      if (matchedOption) break;
    }
    if (!matchedOption) return;
    const categoryUrl = new URL(propertyCategoryHref(matchedOption.value, listing), location.origin);
    if (demoPreview) categoryUrl.searchParams.set('preview', 'demo');
    card.href = `${categoryUrl.pathname}${categoryUrl.search}${categoryUrl.hash}`;
    if (action) action.innerHTML = 'View listings <span aria-hidden="true">→</span>';
  });
}

function applyCategoryRoutePresentation(): void {
  if (!document.body.classList.contains('catalogue-page')) return;
  const params = new URLSearchParams(location.search);
  const category = params.get('category');
  const heading = document.querySelector<HTMLElement>('.catalogue-hero h1');
  const intro = document.querySelector<HTMLElement>('.catalogue-hero .container > p:not(.eyebrow):not(.catalogue-hero-disclosure)');
  const eyebrow = document.querySelector<HTMLElement>('.catalogue-hero .eyebrow');
  const resultsHeading = document.querySelector<HTMLElement>('#properties .section-heading h2');
  const resultsEyebrow = document.querySelector<HTMLElement>('#properties .section-heading .eyebrow');
  const categoryScoped = category === 'plot' || category === 'land' || category === 'farm' || category === 'land-farms' || category === 'office';
  document.body.dataset.catalogueCategory = categoryScoped ? (category === 'farm' ? 'farm' : category === 'office' ? 'commercial' : 'land') : '';
  document.body.dataset.catalogueListing = params.get('listing') === 'rent' ? 'rent' : 'sale';
  document.querySelectorAll<HTMLAnchorElement>('.hp-quick-searches a').forEach(link => {
    const target = new URL(link.href, location.origin);
    const sameCategory = (target.searchParams.get('category') ?? '') === (category ?? '');
    const sameListing = (target.searchParams.get('listing') ?? '') === (params.get('listing') ?? '');
    if (target.pathname === location.pathname && sameCategory && sameListing) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  const typeField = document.querySelector<HTMLSelectElement>('#search-type');
  const typeLabel = typeField?.closest<HTMLElement>('label');
  if (typeLabel) typeLabel.hidden = categoryScoped;
  const heroContainer = document.querySelector<HTMLElement>('.catalogue-hero .container');
  if (heroContainer && !heroContainer.querySelector('.catalogue-hero-disclosure')) {
    const disclosure = document.createElement('p');
    disclosure.className = 'catalogue-hero-disclosure';
    disclosure.textContent = 'Editorial imagery · Not a current listing';
    heroContainer.append(disclosure);
  }
  let scopeAction = heroContainer?.querySelector<HTMLAnchorElement>('.category-browse-all');
  if (categoryScoped && heroContainer) {
    if (!scopeAction) {
      scopeAction = document.createElement('a');
      scopeAction.className = 'category-browse-all';
      heroContainer.append(scopeAction);
    }
    scopeAction.href = `/properties.html${demoPreview ? '?preview=demo' : ''}`;
    scopeAction.textContent = 'Browse all property types';
    scopeAction.hidden = false;
  } else if (scopeAction) scopeAction.hidden = true;
  const investmentLink = document.querySelector<HTMLAnchorElement>('.investment-collection');
  if (investmentLink) {
    const investmentParams = new URLSearchParams({ listing: 'investment' });
    if (categoryScoped && category) investmentParams.set('category', category);
    if (demoPreview) investmentParams.set('preview', 'demo');
    investmentLink.href = `/properties.html?${investmentParams.toString()}#properties`;
    investmentLink.setAttribute('aria-current', params.get('listing') === 'investment' ? 'page' : 'false');
  }
  const resultsCopy = document.querySelector<HTMLElement>('.catalogue-results-copy');
  if (resultsCopy) resultsCopy.textContent = demoPreview
    ? 'Preview listing details and browse this clearly labelled synthetic catalogue.'
    : 'Compare listings and review the available property details.';
  if (category !== 'plot' && category !== 'land' && category !== 'farm' && category !== 'land-farms' && category !== 'office') {
    const listing = params.get('listing');
    const context = listing === 'rent'
      ? ['Properties to rent in Zambia.', 'Explore available rentals by location, property type and advertised price basis.', 'Properties to rent', 'Available rentals.']
      : listing === 'sale'
        ? ['Properties for sale in Zambia.', 'Explore available homes, land and commercial property for sale across Zambia.', 'Properties for sale', 'Available properties.']
        : ['Find your next property.', 'Search homes, rentals, land and investment opportunities across Zambia.', 'Property catalogue', 'Available properties.'];
    if (heading) heading.textContent = context[0];
    if (intro) intro.textContent = context[1];
    if (eyebrow) eyebrow.textContent = context[2];
    if (resultsEyebrow) resultsEyebrow.textContent = demoPreview ? 'Preview listings' : 'Live listings';
    if (resultsHeading) resultsHeading.textContent = demoPreview ? 'Preview listings.' : context[3];
    document.title = `${context[0]} | Hilltop Properties Zambia`;
    return;
  }
  const title = category === 'land-farms' ? 'Land & farms in Zambia.' : category === 'farm' ? 'Farms in Zambia.' : category === 'office' ? 'Commercial offices in Zambia.' : 'Land & plots in Zambia.';
  const copy = category === 'land-farms' ? 'Explore published land, plots and farms by location, size and budget.' : category === 'farm'
    ? 'Explore farms by location, land area and budget.'
    : category === 'office'
      ? 'Explore available office space by location and budget.'
    : 'Explore land and plots by location, size and budget.';
  if (heading) heading.textContent = title;
  if (intro) intro.textContent = copy;
  if (eyebrow) eyebrow.textContent = demoPreview ? (category === 'land-farms' ? 'Land & farms preview' : category === 'farm' ? 'Farms preview' : category === 'office' ? 'Offices preview' : 'Land & plots preview') : (category === 'land-farms' ? 'Land & farms catalogue' : category === 'farm' ? 'Farms catalogue' : category === 'office' ? 'Offices catalogue' : 'Land & plots catalogue');
  if (resultsEyebrow) resultsEyebrow.textContent = demoPreview ? 'Preview listings' : 'Live listings';
  if (resultsHeading) resultsHeading.textContent = demoPreview ? (category === 'land-farms' ? 'Example land & farm listings.' : category === 'farm' ? 'Example farm listings.' : category === 'office' ? 'Example office listings.' : 'Example land & plot listings.') : (category === 'land-farms' ? 'Available land & farms.' : category === 'farm' ? 'Available farms.' : category === 'office' ? 'Available offices.' : 'Available land & plots.');
  document.title = `${title} | Hilltop Properties Zambia`;
}

function installCategoryImageFallbacks(): void {
  const mediaItems = document.querySelectorAll<HTMLElement>('#property-types [data-category-image]');
  mediaItems.forEach(media => {
    const image = media.querySelector<HTMLImageElement>('img');
    if (!image) { media.classList.add('is-fallback'); return; }
    const update = () => {
      const failed = image.complete && image.naturalWidth === 0;
      media.classList.toggle('is-fallback', failed);
      image.hidden = failed;
    };
    image.addEventListener('load', update);
    image.addEventListener('error', update);
    update();
  });
}

async function updateCategoryCounts(): Promise<void> {
  let slugs: string[];
  if (demoPreview) {
    const { demoProperties } = await import('./demo-catalogue');
    slugs = demoProperties
      .filter(property => property.is_available)
      .map(property => property.property_type?.slug ?? '');
  } else {
    if (!supabase) return;
    try { slugs = await listPublishedPropertyTypeSlugs(); }
    catch { return; }
  }
  applyCategoryInventoryCounts(slugs, demoPreview);
  document.querySelectorAll<HTMLElement>('[data-category-card]').forEach(card => {
    const category = card.dataset.categoryCard;
    const accepted = category === 'farm' ? ['farm', 'farmland', 'agricultural-land'] : ['plot', 'land', 'vacant-land'];
    const count = slugs.filter(slug => accepted.includes(slug)).length;
    const status = card.querySelector<HTMLElement>('[data-category-status]');
    if (status) status.textContent = count > 0
      ? demoPreview ? `View ${count} demonstration ${category === 'farm' ? 'farm' : 'land'} listing${count === 1 ? '' : 's'}` : `View ${count} live ${category === 'farm' ? 'farm listing' : 'land listing'}${count === 1 ? '' : 's'}`
      : `Enquire about ${category === 'farm' ? 'farms' : 'land & plots'}`;
    const params = new URLSearchParams({ category: category === 'farm' ? 'farm' : 'plot', listing: 'all' });
    if (demoPreview) params.set('preview', 'demo');
    card.setAttribute('href', `/properties.html?${params.toString()}#properties`);
    card.removeAttribute('aria-label');
  });
}

function addSearchLookupControls(select: HTMLSelectElement | null, label: string) {
  if (!select) return null;
  const status = document.createElement('span');
  status.id = `${select.id}-lookup-status`;
  status.className = 'search-lookup-status';
  status.setAttribute('role', 'status');
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'link-button';
  retry.textContent = `Retry ${label.toLowerCase()}`;
  retry.hidden = true;
  const controls = document.createElement('div');
  controls.className = 'search-lookup-controls';
  controls.append(status, retry);
  const searchFeedback=document.querySelector<HTMLElement>(document.body.classList.contains('homepage')
    ? '#advanced-search' : '#catalogue-search-lookup-feedback');
  if(searchFeedback){
    searchFeedback.append(controls);
  }else{
    const fieldLabel=select.closest('label');
    if(fieldLabel)fieldLabel.after(controls);else select.after(controls);
  }
  select.setAttribute('aria-describedby', status.id);
  return { status, retry };
}

function syncHomepageTypeFields(reset = false): void {
  if (document.body.dataset.ui !== 'home-redesign') return;
  const routeCategory = new URLSearchParams(location.search).get('category') ?? '';
  const selected = document.querySelector<HTMLSelectElement>('#search-type')?.selectedOptions[0]?.dataset.category || routeCategory;
  const categoryWithoutRooms = ['plot', 'land', 'farm', 'land-farms', 'estate', 'office', 'retail', 'warehouse', 'commercial'].includes(selected);
  for (const name of ['bedrooms', 'bathrooms']) {
    const field = document.querySelector<HTMLInputElement>(`#property-search [name="${name}"]`);
    if (!field) continue;
    const label = field.closest<HTMLElement>('label');
    if (label) label.hidden = categoryWithoutRooms;
    field.disabled = categoryWithoutRooms;
    if (categoryWithoutRooms && reset) field.value = '';
  }
}

async function setupOptions() {
  if (!document.querySelector('#property-search')) return;
  if(demoPreview){const{demoProperties,demoTypeIds}=await import('./demo-catalogue');const province=document.querySelector<HTMLSelectElement>('#search-province');const type=document.querySelector<HTMLSelectElement>('#search-type');['Lusaka','Southern'].forEach((name)=>province?.insertAdjacentHTML('beforeend',`<option value="${name}">${name}</option>`));[...new Map(demoProperties.map((property)=>[property.property_type?.slug,property.property_type])).values()].filter(Boolean).forEach((item)=>type?.insertAdjacentHTML('beforeend',`<option value="${demoTypeIds[item!.slug]}" data-category="${safeText(item!.slug)}">${safeText(item!.name)}</option>`));syncSearchForm();updateHomepageCategoryLinks();return;}
  if (!supabase) return;
  const province = document.querySelector<HTMLSelectElement>('#search-province');
  const city = document.querySelector<HTMLSelectElement>('#search-city');
  const neighbourhood = document.querySelector<HTMLSelectElement>('#search-neighbourhood');
  const type = document.querySelector<HTMLSelectElement>('#search-type');
  type?.addEventListener('change', () => syncHomepageTypeFields(true));
  const locationControls = addSearchLookupControls(province, 'locations');
  const typeControls = addSearchLookupControls(type, 'property types');
  if (!province || !type || !locationControls || !typeControls) return;

  let locations: Array<{ id: string; name: string; province: string | null; parent_id: string | null }> = [];
  const renderNeighbourhoods = () => {
    if (!neighbourhood) return;
    const selected = neighbourhood.value || new URLSearchParams(location.search).get('neighbourhood') || '';
    neighbourhood.replaceChildren(new Option('All neighbourhoods', ''));
    locations.filter(item => item.parent_id && (!city?.value || item.parent_id === city.value))
      .forEach(item => neighbourhood.add(new Option(item.name, item.id)));
    if (selected && !Array.from(neighbourhood.options).some(option => option.value === selected)) {
      neighbourhood.add(new Option('Selected neighbourhood unavailable; retry locations', selected));
    }
    neighbourhood.value = selected;
  };
  city?.addEventListener('change', renderNeighbourhoods);

  const locationTask = createLookupTask({
    operation: 'catalogue locations',
    label: 'Locations',
    status: locationControls.status,
    retry: locationControls.retry,
    load: listLocations,
    render: rows => {
      locations = rows;
      const suggestions = document.querySelector<HTMLDataListElement>('#supported-locations');
      suggestions?.replaceChildren(...[...new Set(rows.map(item => item.name))].map(name => new Option(name)));
      province.replaceChildren(new Option('All provinces', ''));
      [...new Set(rows.map(item => item.province).filter((name): name is string => Boolean(name)))]
        .sort().forEach(name => province.add(new Option(name, name)));
      city?.replaceChildren(new Option('All cities', ''));
      rows.filter(item => !item.parent_id).forEach(item => city?.add(new Option(item.name, item.id)));
      renderNeighbourhoods();
    },
  });
  const typeTask = createLookupTask({
    operation: 'catalogue property types',
    label: 'Property types',
    status: typeControls.status,
    retry: typeControls.retry,
    load: listPropertyTypes,
    render: rows => {
      type.replaceChildren(new Option(document.body.classList.contains('homepage') ? 'Any type' : 'All property types', ''));
      rows.forEach(item => {
        const option = new Option(item.name, item.id);
        option.dataset.category = item.slug;
        type.add(option);
      });
      updateHomepageCategoryLinks();
      syncHomepageTypeFields();
    },
  });
  const restoreLocations = () => { if(locationControls.status.textContent==='Locations ready.')locationControls.status.textContent=''; syncSearchForm(); renderNeighbourhoods(); };
  const restoreTypes = () => { if(typeControls.status.textContent==='Property types ready.')typeControls.status.textContent=''; syncSearchForm(); updateHomepageCategoryLinks(); };
  locationControls.retry.addEventListener('click', () => { void locationTask.run().then(restoreLocations); });
  typeControls.retry.addEventListener('click', () => { void typeTask.run().then(restoreTypes); });
  void locationTask.run().then(restoreLocations);
  void typeTask.run().then(restoreTypes);
}

function syncSearchForm() {
  const params = new URLSearchParams(location.search);
  const form = document.querySelector<HTMLFormElement>('#property-search');
  if (!form) return;
  const values: Record<string, string> = {
    q: params.get('q') ?? '', price: params.get('price') ?? '', province: params.get('province') ?? '', city: params.get('city') ?? '',
    neighbourhood: params.get('neighbourhood') ?? '', propertyType: params.get('type') ?? '',
    minPrice: params.get('minPrice') ?? '', maxPrice: params.get('maxPrice') ?? '', currency: params.get('currency') ?? (document.body.classList.contains('homepage') ? 'ZMW' : ''), bedrooms: params.get('bedrooms') ?? '',
    bathrooms: params.get('bathrooms') ?? '', minLandSize: params.get('minLandSize') ?? '', minFloorSize: params.get('minFloorSize') ?? '',
    furnished: params.get('furnished') ?? '', condition: params.get('condition') ?? '', verification: params.get('verification') ?? '', sort: params.get('sort') ?? 'newest',
  };
  Object.entries(values).forEach(([name, value]) => {
    const field = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
    if (!field) return;
    if (field instanceof HTMLSelectElement && value &&
        ['province', 'city', 'neighbourhood', 'propertyType'].includes(name) &&
        !Array.from(field.options).some(option => option.value === value)) {
      const label = name === 'propertyType' ? 'Property type' : name;
      field.add(new Option(`${label} unavailable; retry lookup`, value));
    }
    field.value = value;
  });
  const amenities = new Set((params.get('amenities') ?? '').split(','));
  Array.from(form.elements).forEach((field) => {
    if (field instanceof HTMLInputElement && field.name === 'amenity' && field.type === 'checkbox') {
      field.checked = amenities.has(field.value);
    }
  });
  const listing = params.get('listing') ?? (document.body.classList.contains('catalogue-page') ? 'all' : 'sale');
  const listingValue = document.querySelector<HTMLInputElement>('#ht-listing-value');
  if (listingValue) listingValue.value = listing;
  if (document.body.dataset.ui === 'home-redesign') {
    const note = document.querySelector<HTMLElement>('#search-budget-note');
    if (note) note.hidden = listing !== 'rent';
    const label = document.querySelector<HTMLElement>('#homepage-budget-label');
    if (label) label.textContent = listing === 'rent' ? 'Maximum advertised rent (ZMW)' : 'Maximum budget (ZMW)';
    syncHomepageTypeFields();
  }
  const routeCategory = params.get('category') ?? '';
  document.querySelectorAll<HTMLButtonElement>('.search-tabs [data-listing]').forEach((button) => {
    const buttonCategory = button.dataset.category ?? '';
    const active = button.dataset.listing === listing && buttonCategory === routeCategory;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  syncListingPriceRanges(listing, params.get('price') ?? '');
  syncBudgetCurrency();
  updateCategoryFilters();
  const advancedKeys = ['province','neighbourhood','currency','minPrice','maxPrice','bathrooms','minLandSize','minFloorSize','furnished','condition','verification','amenities','sort'];
  const panel = document.querySelector<HTMLElement>('#advanced-search');
  const advancedButton = document.querySelector<HTMLButtonElement>('.advanced');
  const hasAdvancedFilter = advancedKeys.some((key) => params.has(key) && !(key === 'currency' && document.body.classList.contains('homepage') && params.get('currency') === 'ZMW'));
  if (panel && advancedButton && !(document.querySelector('#filter-dialog') && matchMedia('(max-width:720px)').matches) && hasAdvancedFilter) { panel.hidden = false; advancedButton.setAttribute('aria-expanded', 'true'); }
}

function filtersFromForm(form: HTMLFormElement): SearchFilters {
  const data = new FormData(form);
  const params = new URLSearchParams();
  for (const [key, value] of data.entries()) if (key !== 'amenity' && String(value).trim()) params.set(key === 'propertyType' ? 'type' : key, String(value));
  const amenities = data.getAll('amenity').map(String);
  if (amenities.length) params.set('amenities', amenities.join(','));
  const category = new URLSearchParams(location.search).get('category');
  if (category && !params.has('type')) params.set('category', category);
  const selectedListing = document.querySelector<HTMLButtonElement>('.search-tabs [role="tab"][aria-selected="true"]')?.dataset.listing
    ?? new URLSearchParams(location.search).get('listing')
    ?? (document.body.classList.contains('catalogue-page') ? 'all' : 'sale');
  if (selectedListing) params.set('listing', selectedListing);
  const fallbackListing: ListingType = selectedListing === 'rent' || selectedListing === 'investment' ? selectedListing : 'sale';
  return parseSearchFilters(params, fallbackListing);
}

async function setupAccount() {
  const account = document.querySelector<HTMLAnchorElement>('[data-account-entry]');
  if (!account) return;
  const label = account.querySelector<HTMLElement>('[data-account-label]') ?? account;
  if (!supabase) {
    label.textContent = 'Sign in';
    account.href = buildAccountSignInUrl();
    return;
  }
  try {
    const profile = await currentProfile();
    if (!profile) {
      label.textContent = 'Sign in';
      account.href = buildAccountSignInUrl();
    } else if (!profile.profile.is_active) {
      label.textContent = 'My account';
      account.href = '/account.html';
    } else {
      label.textContent = profile.profile.full_name || 'My account';
      account.href = '/account.html';
    }
  } catch (error) {
    if (error instanceof AccountAccessError) {
      if (error.stage === 'auth-user') {
        label.textContent = 'Sign in';
        account.href = buildAccountSignInUrl();
      } else {
        label.textContent = 'My account';
        account.href = '/account.html';
      }
    } else {
      label.textContent = 'My account';
      account.href = '/account.html';
    }
  }
}

document.querySelector('#property-search')?.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const filters = filtersFromForm(form);
  const filterStatus = document.querySelector<HTMLElement>('#apply-result-count');
  const validationMessage = filters.invalidCurrency
    ? 'Choose a supported currency: ZMW or USD.'
    : filters.missingPriceCurrency
      ? 'Choose ZMW or USD before applying a minimum or maximum price.'
      : filters.invalidPriceRange
        ? 'Minimum price cannot exceed maximum price.'
        : '';
  if (validationMessage) {
    if (filterStatus) filterStatus.textContent = validationMessage;
    const feedback = form.querySelector<HTMLElement>('.hp-search-feedback');
    if (feedback) feedback.textContent = validationMessage;
    const focusTarget = filters.missingPriceCurrency || filters.invalidCurrency
      ? form.elements.namedItem('currency')
      : form.elements.namedItem('maxPrice');
    if (focusTarget instanceof HTMLElement) focusTarget.focus();
    return;
  }
  const feedback = form.querySelector<HTMLElement>('.hp-search-feedback');
  if (feedback) feedback.textContent = '';
  if (!demoPreview) track('property_searched');
  const params = searchParamsFromFilters({ ...filters, page: 1 });
  if (!demoPreview) rememberSearch(params);
  if(demoPreview)params.set('preview','demo');
  const current = new URLSearchParams(location.search);
  if (current.get('view') === 'map') params.set('view', 'map');
  if (current.get('compare')) params.set('compare', current.get('compare')!);
  if(document.body.classList.contains('homepage')){
    history.replaceState(null, '', `${location.pathname}?${params}#property-search-section`);
    window.location.assign(`/properties.html?${params}#properties`);
    return;
  }
  history.pushState(null, '', `${location.pathname}?${params}#properties`);
  dispatchNavigationChange();
  catalogueFilterCommitted=true;
  filterDialog?.close();
  applyCategoryRoutePresentation();
  syncSearchForm();
  void loadCatalogue();
});

document.querySelector('#ai-property-search')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const prompt = String(new FormData(form).get('prompt') ?? '').trim();
  const status = form.querySelector<HTMLElement>('[role="status"]');
  const button = form.querySelector<HTMLButtonElement>('button');
  const parsed = parseNaturalSearch(prompt);
  let chipGroup = form.querySelector<HTMLElement>('.natural-search-chips');
  if (!chipGroup) {
    chipGroup = document.createElement('div');
    chipGroup.className = 'natural-search-chips active-filters';
    chipGroup.setAttribute('aria-label', 'Parsed search constraints');
    status?.before(chipGroup);
  }
  chipGroup.innerHTML = parsed.chips.map((chip, index) =>
    `<button type="button" data-natural-chip="${index}" aria-label="Edit ${safeText(chip.label)}">${safeText(chip.label)}: ${safeText(chip.value)} <b aria-hidden="true">×</b></button>`,
  ).join('');
  chipGroup.querySelectorAll<HTMLButtonElement>('button').forEach(buttonChip => {
    buttonChip.addEventListener('click', () => {
      const index = Number(buttonChip.dataset.naturalChip);
      const chip = parsed.chips[index];
      if (!chip) return;
      const replacement = window.prompt(`Edit ${chip.label}`, chip.value);
      if (replacement?.trim()) {
        parsed.chips[index] = { ...chip, value: replacement.trim() };
        buttonChip.firstChild!.textContent = `${chip.label}: ${replacement.trim()} `;
      } else if (replacement === '') {
        parsed.chips.splice(index, 1);
        buttonChip.remove();
      }
    });
  });
  if (button) button.disabled = true;
  if (status) status.textContent = parsed.clarifyingQuestion || 'Review parsed constraints, then search.';
  try {
    if (!supabase) throw new Error('Natural-language search fallback');
    const { data, error } = await supabase.functions.invoke('ai-property-search', { body: { prompt } });
    if (error) throw error;
    const filters = parseSearchFilters(new URLSearchParams(data.params), 'sale');
    const params = searchParamsFromFilters({ ...filters, page: 1 });
    history.pushState(null, '', `${location.pathname}?${params}#properties`);
    dispatchNavigationChange();
    syncSearchForm();
    await loadCatalogue();
  } catch {
    const params = new URLSearchParams(location.search);
    const maxPrice = parsed.chips.find(chip => chip.key === 'maxPrice');
    const bedrooms = parsed.chips.find(chip => chip.key === 'bedrooms');
    const locationChip = parsed.chips.find(chip => chip.key === 'neighbourhood' || chip.key === 'city');
    const typeChip = parsed.chips.find(chip => chip.key === 'propertyType');
    if (maxPrice) params.set('maxPrice', maxPrice.value);
    if (bedrooms) params.set('bedrooms', bedrooms.value);
    if (locationChip) params.set('q', locationChip.value);
    if (typeChip) params.set('q', [params.get('q'), typeChip.value].filter(Boolean).join(' '));
    const listingChip = parsed.chips.find(chip => chip.key === 'listing');
    if (listingChip) params.set('listing', listingChip.value);
    params.set('page', '1');
    history.pushState(null, '', `${location.pathname}?${params}#properties`);
    dispatchNavigationChange();
    syncSearchForm();
    await loadCatalogue();
  } finally {
    if (button) button.disabled = false;
  }
});

const filterDialog = document.querySelector<HTMLDialogElement>('#filter-dialog');
const filterTrigger = document.querySelector<HTMLButtonElement>('.advanced');
const catalogueMobile = matchMedia('(max-width:720px)');
function arrangeCatalogueFields(): void {
  if (!document.body.classList.contains('catalogue-page')) return;
  const form = document.querySelector<HTMLFormElement>('#property-search');
  const advancedFilters = document.querySelector<HTMLElement>('#advanced-search');
  const submit = form?.querySelector<HTMLButtonElement>('.search-button');
  if (!form || !advancedFilters || !submit) return;
  const labelFor = (selector: string) => document.querySelector<HTMLElement>(selector)?.closest<HTMLElement>('label') ?? null;
  const keywords = labelFor('#search-query');
  const city = labelFor('#search-city');
  const propertyType = labelFor('#search-type');
  const price = labelFor('#search-price');
  const currency = labelFor('select[name="currency"]');
  const minPrice = labelFor('input[name="minPrice"]');
  const maxPrice = labelFor('input[name="maxPrice"]');
  const bedrooms = labelFor('#primary-bedrooms');
  const landArea = labelFor('#advanced-min-land');
  const moveBeforeSubmit = (label: HTMLElement | null) => { if (label) form.insertBefore(label, submit); };
  const moveToMore = (label: HTMLElement | null) => { if (label) advancedFilters.prepend(label); };
  const pricePreset = document.querySelector<HTMLSelectElement>('#search-price');
  if (price) price.hidden = true;
  if (pricePreset) { pricePreset.disabled = true; pricePreset.value = ''; }
  const currencySelect = form.elements.namedItem('currency');
  if (currencySelect instanceof HTMLSelectElement && currencySelect.options[0]) currencySelect.options[0].textContent = 'Price filter off';
  [minPrice, maxPrice, landArea].forEach(label => {
    const input = label?.querySelector<HTMLInputElement>('input');
    if (input) input.inputMode = 'decimal';
  });
  const unsupportedPlotUnit = advancedFilters.querySelector<HTMLSelectElement>('select[name="plotUnit"]')?.closest<HTMLElement>('label');
  if (unsupportedPlotUnit) unsupportedPlotUnit.hidden = true;
  const duplicateClear = advancedFilters.querySelector<HTMLElement>('.clear-search');
  if (duplicateClear) duplicateClear.hidden = catalogueMobile.matches;
  if (catalogueMobile.matches) {
    moveBeforeSubmit(city);
    [bedrooms, propertyType, keywords].forEach(moveToMore);
    [currency, minPrice, maxPrice, landArea].reverse().forEach(moveToMore);
  } else {
    if (keywords) form.prepend(keywords);
    moveBeforeSubmit(propertyType);
    [currency, minPrice, maxPrice, bedrooms, landArea].forEach(moveToMore);
  }
  const advancedSort = advancedFilters.querySelector<HTMLSelectElement>('select[name="sort"]')?.closest<HTMLElement>('label');
  if (advancedSort) advancedSort.hidden = true;
}
arrangeCatalogueFields();
catalogueMobile.addEventListener('change', arrangeCatalogueFields);
if (filterDialog) {
  filterDialog.addEventListener('close', () => {
    if (!catalogueFilterCommitted) syncSearchForm();
    catalogueFilterCommitted=false;
    const panel = document.querySelector<HTMLElement>('#advanced-search');
    if (panel) { document.querySelector('#property-search')?.append(panel); panel.hidden = true; }
    const lookupFeedback = document.querySelector('#catalogue-search-lookup-feedback');
    for (const id of ['search-province-lookup-status', 'search-type-lookup-status']) {
      const controls = document.getElementById(id)?.closest('.search-lookup-controls');
      if (controls && lookupFeedback) lookupFeedback.append(controls);
    }
    arrangeCatalogueFields();
    const status = filterDialog.querySelector<HTMLElement>('#apply-result-count');
    if (status) status.textContent = '';
    filterTrigger?.setAttribute('aria-expanded', 'false');
    filterTrigger?.focus();
  });
  filterDialog.querySelector('[data-close-filters]')?.addEventListener('click', () => filterDialog.close());
  filterDialog.querySelector('[data-reset-filters]')?.addEventListener('click', () => {
    const form = document.querySelector<HTMLFormElement>('#property-search');
    if (!form) return;
    Array.from(form.elements).forEach(field => {
      if (field instanceof HTMLInputElement) {
        if (field.type === 'checkbox' || field.type === 'radio') field.checked = false;
        else if (field.type !== 'hidden') field.value = '';
      } else if (field instanceof HTMLSelectElement) {
        field.value = field.name === 'sort' ? 'newest' : field.name === 'plotUnit' ? 'sqm' : '';
      }
    });
    updateCategoryFilters(true);
    const status = filterDialog.querySelector<HTMLElement>('#apply-result-count');
    if (status) status.textContent = 'Filters reset. Apply to update results.';
  });
}

document.querySelector('.advanced')?.addEventListener('click', (event) => {
  const button = event.currentTarget as HTMLButtonElement;
  if (filterDialog && matchMedia('(max-width:720px)').matches) {
    const panel = document.querySelector<HTMLElement>('#advanced-search');
    if (panel) {
      const minimumPrice = document.querySelector<HTMLInputElement>('#property-search input[name="minPrice"]')?.closest('label');
      if (minimumPrice && document.body.classList.contains('homepage')) panel.prepend(minimumPrice);
      const bedrooms = document.querySelector<HTMLSelectElement>('#property-search #search-bedrooms')?.closest('label');
      if (bedrooms && document.body.classList.contains('homepage')) panel.prepend(bedrooms);
      const city = document.querySelector('#search-city')?.closest('label');
      const province = panel.querySelector('#search-province')?.closest('label');
      const neighbourhood = panel.querySelector('#search-neighbourhood')?.closest('label');
      if (city && province) province.after(city);
      if (neighbourhood && city) city.after(neighbourhood);
      panel.hidden = false;
      panel.querySelectorAll('input,select,button').forEach(field => field.setAttribute('form', 'property-search'));
      document.querySelector('#filter-dialog-fields')?.append(panel);
      if (document.body.classList.contains('catalogue-page')) {
        for (const id of ['search-province', 'search-type']) {
          const select = document.getElementById(id);
          const controls = document.getElementById(`${id}-lookup-status`)?.closest('.search-lookup-controls');
          const label = select?.closest('label');
          if (label && controls) label.after(controls);
        }
      }
    }
    catalogueFilterCommitted=false;
    filterDialog.showModal();
    button.setAttribute('aria-expanded', 'true');
    filterDialog.querySelector<HTMLElement>('[data-close-filters]')?.focus();
    return;
  }
  const panel = document.querySelector<HTMLElement>('#advanced-search');
  if (!panel) return;
  panel.hidden = !panel.hidden;
  button.setAttribute('aria-expanded', String(!panel.hidden));
});

document.querySelector('.clear-search')?.addEventListener('click', () => {
  const params = resetSearchParams();
  history.pushState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}#properties`);
  applyCategoryRoutePresentation();
  syncSearchForm();
  void loadCatalogue();
});

function syncListingPriceRanges(listing: string, selected = ''): void {
  const price = document.querySelector<HTMLSelectElement>('#search-price');
  if (!price) return;
  const options = listing === 'rent' ? [
    ['', 'Any rent (check payment period)'],
    ['0-3000', 'Under K3,000'],
    ['3000-6500', 'K3,000 – K6,500'],
    ['6500-10000', 'K6,500 – K10,000'],
    ['0-10000', 'Under K10,000'],
    ['10000-30000', 'K10,000 – K30,000'],
    ['30000-', 'K30,000+'],
  ] : [
    ['', 'Any price'], ['0-1000000', 'Under K1,000,000'],
    ['1000000-5000000', 'K1m – K5m'], ['5000000-', 'K5m+'],
  ];
  price.replaceChildren(...options.map(([value,label]) => new Option(label,value)));
  if (options.some(([value]) => value === selected)) price.value = selected;
  const note = document.querySelector<HTMLElement>('#search-budget-note');
  if (note) note.hidden = listing !== 'rent';
  const label = document.querySelector<HTMLElement>('#search-budget-label');
  if (label) label.textContent = listing === 'rent' ? 'Rent budget (ZMW)' : 'Budget (ZMW)';
}

function syncBudgetCurrency(): void {
  const form = document.querySelector<HTMLFormElement>('#property-search');
  const preset = document.querySelector<HTMLSelectElement>('#search-price');
  const currency = form?.elements.namedItem('currency');
  if (!preset || !(currency instanceof HTMLSelectElement)) return;
  if (document.body.classList.contains('catalogue-page')) {
    preset.disabled = true;
    preset.value = '';
    const note = document.querySelector<HTMLElement>('#search-budget-note');
    if (note) {
      const rent = document.querySelector('[data-listing="rent"][aria-selected="true"]') !== null;
      note.hidden = !rent;
      note.textContent = 'Rental price filters use the advertised amount. Compare each listing’s stated payment period.';
    }
    return;
  }
  preset.disabled = currency.value === 'USD';
  if (preset.disabled) preset.value = '';
  preset.title = preset.disabled ? 'Use the minimum and maximum USD fields in advanced filters.' : '';
  const note = document.querySelector<HTMLElement>('#search-budget-note');
  if (note) {
    const rent = document.querySelector('[data-listing="rent"][aria-selected="true"]') !== null;
    note.hidden = !rent && !preset.disabled;
    note.textContent = preset.disabled ? 'USD: use minimum and maximum price in advanced filters.' : 'Rental budgets match the advertised amount. Check each listing’s payment period.';
  }
}

document.addEventListener('change', event => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement) || target.form?.id !== 'property-search') return;
  if (catalogueMobile.matches && target.id === 'search-city' && document.body.classList.contains('catalogue-page')) {
    target.form.requestSubmit();
    return;
  }
  if (target.name === 'currency') syncBudgetCurrency();
  if (target.name === 'price' && target.value) {
    for (const key of ['minPrice', 'maxPrice']) {
      const field = target.form.elements.namedItem(key);
      if (field instanceof HTMLInputElement) field.value = '';
    }
  }
  if (['minPrice', 'maxPrice'].includes(target.name)) {
    const preset = document.querySelector<HTMLSelectElement>('#search-price');
    if (preset) preset.value = '';
  }
});

document.querySelectorAll<HTMLButtonElement>('.search-tabs [data-listing]').forEach((button) => button.addEventListener('click', () => {
  const searchForm = document.querySelector<HTMLFormElement>('#property-search');
  const params = searchForm ? searchParamsFromFilters(filtersFromForm(searchForm)) : new URLSearchParams(location.search);
  if (demoPreview) params.set('preview', 'demo');
  const nextListing = button.dataset.listing ?? 'sale';
  const previousListing = new URLSearchParams(location.search).get('listing') ?? (document.body.classList.contains('catalogue-page') ? 'all' : 'sale');
  if ((previousListing === 'rent') !== (nextListing === 'rent')) {
    for (const key of ['price', 'minPrice', 'maxPrice']) params.delete(key);
  }
  params.set('listing', nextListing);
  if (button.dataset.category) params.set('category', button.dataset.category);
  else params.delete('category');
  params.delete('page');
  const current = new URLSearchParams(location.search);
  if (current.get('view') === 'map') params.set('view', 'map');
  if (current.get('compare')) params.set('compare', current.get('compare')!);
  const anchor = document.body.classList.contains('homepage') ? '#property-search-section' : '#properties';
  history.pushState(null, '', `${location.pathname}?${params}${anchor}`);
  dispatchNavigationChange();
  filterDialog?.close();
  applyCategoryRoutePresentation();
  syncSearchForm();
  void loadCatalogue();
}));

window.addEventListener('popstate', () => { applyCategoryRoutePresentation(); syncSearchForm(); void loadCatalogue(); });

document.addEventListener('click', async (event) => {
  const target = event.target as HTMLElement;
  const discoveryTab = target.closest<HTMLElement>('[data-home-discovery-tab]');
  if (discoveryTab) {
    void loadFeaturedGallery(discoveryTab.dataset.homeDiscoveryTab as HomepageDiscoveryView);
    return;
  }
  if (target.closest('[data-retry-featured]')) {
    void loadFeaturedGallery(homepageDiscoveryView);
    return;
  }
  const view = target.closest<HTMLElement>('[data-result-view]');
  if (view) { const params = new URLSearchParams(location.search); params.set('view', view.dataset.resultView!); history.pushState(null, '', `${location.pathname}?${params}#properties`); void updateMapView(); return; }
  const details = target.closest<HTMLElement>('[data-details]');
  const requestPrice = target.closest<HTMLElement>('[data-request-price]');
  const page = target.closest<HTMLElement>('[data-page]');
  const compare = target.closest<HTMLElement>('[data-compare]');
  const removeFilter=target.closest<HTMLElement>('[data-remove-filter]');
  if(removeFilter){
    const params=new URLSearchParams(location.search);
    const key=removeFilter.dataset.removeFilter??'';
    if(key==='amenities'){
      const value=removeFilter.dataset.removeValue;
      if(value){
        const remaining=(params.get('amenities')??'').split(',').filter(item=>item&&item!==value);
        if(remaining.length)params.set('amenities',remaining.join(','));else params.delete('amenities');
      }else params.delete('amenities');
    }else params.delete(key);
    params.delete('page');
    history.pushState(null,'',`${location.pathname}?${params}#properties`);
    dispatchNavigationChange();
    applyCategoryRoutePresentation();
    syncSearchForm();
    void loadCatalogue();
    return;
  }
  if (target.closest('[data-retry]')) void loadCatalogue();
  if (target.closest('[data-clear-search]')) { const params = resetSearchParams(); history.pushState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}#properties`); applyCategoryRoutePresentation(); syncSearchForm(); void loadCatalogue(); }
  if (details) { const property = properties.get(details.dataset.details ?? ''); if (property) void openProperty(property); }
  if (requestPrice) {
    const property = properties.get(requestPrice.dataset.requestPrice ?? '');
    if (property) {
      await openProperty(property);
      showEnquiry(property, true);
    }
    return;
  }
  if (page) { const params = new URLSearchParams(location.search); params.set('page', page.dataset.page ?? '1'); history.pushState(null, '', `?${params}#properties`); void loadCatalogue(); }
  if(compare){try{const params=new URLSearchParams(location.search);const selected=toggleComparisonSlug(parseComparisonSlugs(params.get('compare')),compare.dataset.compare!);if(selected.length)params.set('compare',selected.join(','));else params.delete('compare');history.replaceState(null,'',`${location.pathname}?${params}#properties`);updateComparisonLink();updateComparisonButtons();notify(selected.length?`${selected.length} propert${selected.length===1?'y':'ies'} selected for comparison.`:'Comparison cleared.');}catch(error){notify(error instanceof Error?error.message:'Unable to compare.');}}
  if(target.closest('[data-save-search]'))openAlertDialog();
  const enquire = target.closest<HTMLElement>('[data-enquire]');
  if (enquire) { const property = properties.get(enquire.dataset.enquire ?? ''); if (property) showEnquiry(property); }
  const viewing = target.closest<HTMLElement>('[data-viewing]');
  if (viewing) { const property = properties.get(viewing.dataset.viewing ?? ''); if (property) showViewing(property); }
  const close = target.closest<HTMLElement>('[data-close]');
  if (close?.dataset.close === 'property') propertyDialog?.close();
});

document.addEventListener('submit', async (event) => {
  const form = event.target as HTMLFormElement;
  if (form.id === 'viewing-form') {
    event.preventDefault();const data=new FormData(form);const status=form.querySelector<HTMLElement>('[role="status"]');const submit=form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if(demoPreview){if(status)status.textContent='Preview submissions are not sent. Visit Contact for genuine assistance.';return;}
    if(submit?.disabled)return;if(submit){submit.disabled=true;submit.textContent='Sending…';}
    try{const preferred=lusakaLocalToIso(String(data.get('preferredStart')));const result=await submitViewingRequest({propertyId:form.dataset.propertyId??'',name:String(data.get('name')),email:String(data.get('email')),phone:String(data.get('phone')||''),preferredStart:preferred,mode:String(data.get('mode')) as 'physical'|'virtual',consent:data.get('consent')==='on',idempotencyKey:form.dataset.idempotencyKey??crypto.randomUUID(),website:String(data.get('website')||'')});trackConfirmedViewing(result.id);if(status)status.textContent=`Your viewing request has been received. Our team will contact you to confirm availability. Reference: ${result.id.slice(0,8)}.`;if(submit)submit.textContent='Request sent';}
    catch(error){if(status)status.textContent=error instanceof Error?error.message:'Unable to request a viewing.';if(submit){submit.disabled=false;submit.textContent='Request viewing';}}
    return;
  }
  if (form.id !== 'enquiry-form') return;
  event.preventDefault();
  const propertyId = form.closest('#property-detail')?.querySelector<HTMLElement>('[data-enquire]')?.dataset.enquire;
  const data = new FormData(form);
  const status = form.querySelector<HTMLElement>('[role="status"]');
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (demoPreview) { if (status) status.textContent = 'Preview submissions are not sent. Visit Contact for genuine assistance.'; return; }
  if (submit?.disabled) return;
  if (submit) { submit.disabled = true; submit.textContent = 'Sending…'; }
  try {
    if (!propertyId) throw new Error('Property reference unavailable. Please close this form and try again.');
    const result = await submitEnquiry(createPropertyEnquiry(propertyId, {
      name: String(data.get('name')),
      email: String(data.get('email')),
      phone: String(data.get('phone') || ''),
      message: String(data.get('message')),
      consent: data.get('consent') === 'on',
      idempotencyKey: form.dataset.idempotencyKey ?? crypto.randomUUID(),
      website: String(data.get('website') || ''),
    }));
    trackConfirmedLead(result.id, propertyId ? 'property' : 'general');
    form.reset(); if (status) status.textContent = `Thank you. Your enquiry has been received. A Hilltop Properties representative will contact you. Reference: ${result.id.slice(0, 8)}.`;
    if (submit) submit.textContent = 'Enquiry sent';
  } catch (error) {
    if (status) status.textContent = error instanceof Error ? error.message : 'Unable to submit your enquiry.';
    if (submit) { submit.disabled = false; submit.textContent = 'Send enquiry'; }
  }
});

if(new URLSearchParams(location.search).get('alert')==='configure'){
  const params=new URLSearchParams(location.search);
  params.delete('alert');
  history.replaceState(null,'',`${location.pathname}${params.size?`?${params}`:''}${location.hash}`);
  window.setTimeout(openAlertDialog,0);
}
syncSearchForm();
updateComparisonLink();
installCategoryImageFallbacks();
applyCategoryRoutePresentation();
const proofBar = document.querySelector<HTMLElement>('#homepage-proof-bar');
if (proofBar) {
  const proofItems = configuredProofItems(siteConfig);
  proofBar.replaceChildren(...proofItems.map(item => {
    const entry = document.createElement('div');
    const value = document.createElement('span');
    value.className = 'hp-trust-value';
    value.textContent = item.value;
    const label = document.createElement('span');
    label.textContent = item.label;
    entry.append(value, label);
    return entry;
  }));
  proofBar.hidden = proofItems.length === 0;
}
void Promise.all([setupOptions(), setupAccount(), loadCatalogue(), loadFeaturedGallery(), updateCategoryCounts()]);

const quickSort = document.querySelector<HTMLSelectElement>('#quick-sort');
function syncQuickSort() { if (quickSort) quickSort.value = new URLSearchParams(location.search).get('sort') || 'newest'; }
syncQuickSort();
quickSort?.addEventListener('change', () => { const params = new URLSearchParams(location.search); params.set('sort', quickSort.value); params.delete('page'); history.pushState(null, '', `${location.pathname}?${params}#properties`); dispatchNavigationChange(); syncSearchForm(); void loadCatalogue(); });
window.addEventListener('popstate', () => { syncQuickSort(); updateComparisonButtons(); void updateMapView(); });

// Keep primary location, type, price and bedrooms visible at every width.
// Close the existing filter drawer on a desktop transition; its close handler
// restores the advanced controls to the original form.
const mobileFilters = matchMedia('(max-width:720px)');
mobileFilters.addEventListener('change', () => {
  if (filterDialog?.open) filterDialog.close();
});

installPropertyImageFallbacks();

// Arrow-key navigation keeps listing tabs operable without a pointer.
const listingTabs=[...document.querySelectorAll<HTMLButtonElement>('.search-tabs [role="tab"]')];
listingTabs.forEach((tab,index)=>tab.addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();
  const next=event.key==='Home'?0:event.key==='End'?listingTabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+listingTabs.length)%listingTabs.length;
  listingTabs[next].focus();listingTabs[next].click();
}));

document.querySelector('#search-type')?.addEventListener('change', () => updateCategoryFilters(true));
