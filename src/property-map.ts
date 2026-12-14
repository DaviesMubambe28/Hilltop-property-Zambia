import type { Map as LeafletMap } from 'leaflet';
import type { Property } from './types';
import { safeText } from './validation';
import { mapPriceLabel } from './map-price';
import { publicApproximateCoordinates } from './public-location';

let activeMap: LeafletMap | null = null;

export function publicMapCoordinates(property: Pick<Property, 'location'>): [number, number] | null {
  return publicApproximateCoordinates(property.location?.latitude ?? null, property.location?.longitude ?? null);
}

export async function renderPropertyMap(properties: Property[], container: HTMLElement): Promise<void> {
  activeMap?.remove(); activeMap = null;
  const mapped = properties.map((property) => ({ property, coordinates: publicMapCoordinates(property) })).filter((item): item is { property: Property; coordinates: [number, number] } => item.coordinates !== null);
  container.hidden = false;
  if (!mapped.length) { container.innerHTML = '<div class="catalogue-state"><h3>Map locations unavailable</h3><p>These listings do not have approved public coordinates.</p></div>'; return; }
  const preview=import.meta.env.DEV&&new URLSearchParams(location.search).get('preview')==='demo';
  if(preview){(await import('./demo-map')).renderDemoMap(mapped.map(({property})=>property),container);return;}
  container.innerHTML = '<div class="map-toolbar"><span>Map of this results page</span><button type="button" class="map-reset" aria-label="Reset map view">Reset map</button></div><div id="results-map" aria-label="Map of matching properties"></div><p class="map-note">Markers show approximate locations for listings on this page. Listings without public coordinates are omitted.</p>';
  const L = await import('leaflet'); await import('leaflet/dist/leaflet.css');
  const map = L.map('results-map', { scrollWheelZoom: false }); activeMap = map;
  const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap contributors', maxZoom: 18 }).addTo(map);
  tiles.on('tileerror', () => { const note=container.querySelector<HTMLElement>('.map-note'); if(note) { note.setAttribute('role','status'); note.textContent='Map imagery is temporarily unavailable. Continue browsing the property list, or switch to List above.'; } });
  const bounds = L.latLngBounds([]);
  const markers = new Map<string, L.Marker>();
  mapped.forEach(({ property, coordinates }) => {
    bounds.extend(coordinates);
    const marker=L.marker(coordinates, {title:`${mapPriceLabel(property)} — ${property.title}`, icon:L.divIcon({className:'hilltop-map-marker',html:`<span>${safeText(mapPriceLabel(property))}</span>`,iconSize:[112,38],iconAnchor:[56,38]})}).addTo(map);
    markers.set(property.id, marker);
    marker.bindPopup(`<b>${safeText(property.title)}</b><br>${safeText(property.location?.name ?? 'Zambia')}<br><a href="/property/${safeText(property.slug)}">View property</a>`);
    marker.on('click',()=>{document.querySelectorAll('.is-map-selected').forEach(card=>card.classList.remove('is-map-selected'));const card=document.querySelector(`[data-property-id="${property.id}"]`);card?.classList.add('is-map-selected');card?.scrollIntoView({behavior:'smooth',block:'center'});});
  });
  const resetView = () => {
    if (mapped.length === 1) map.setView(mapped[0].coordinates, 13);
    else map.fitBounds(bounds, { padding: [24, 24], maxZoom: 14 });
  };
  resetView();
  container.querySelector<HTMLButtonElement>('.map-reset')?.addEventListener('click', resetView);
  const selectCard = (event: Event) => {
    const card = (event.target as HTMLElement).closest<HTMLElement>('[data-property-id]');
    const marker = card && markers.get(card.dataset.propertyId ?? '');
    if (marker) marker.setZIndexOffset(1000);
  };
  const clearCard = (event: Event) => {
    const card = (event.target as HTMLElement).closest<HTMLElement>('[data-property-id]');
    const marker = card && markers.get(card.dataset.propertyId ?? '');
    if (marker) marker.setZIndexOffset(0);
  };
  const cardGrid = document.querySelector<HTMLElement>('.catalogue-layout .property-grid');
  cardGrid?.addEventListener('mouseover', selectCard);
  cardGrid?.addEventListener('focusin', selectCard);
  cardGrid?.addEventListener('mouseout', clearCard);
  cardGrid?.addEventListener('focusout', clearCard);
  map.on('remove', () => {
    cardGrid?.removeEventListener('mouseover', selectCard);
    cardGrid?.removeEventListener('focusin', selectCard);
    cardGrid?.removeEventListener('mouseout', clearCard);
    cardGrid?.removeEventListener('focusout', clearCard);
  });
}
