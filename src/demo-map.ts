import type { Property } from './types';
import { safeText } from './validation';
import { mapPriceLabel } from './map-price';

export function renderDemoMap(properties: Property[], container: HTMLElement) {
  const positions = [[15,32],[38,32],[62,32],[85,32],[25,68],[50,68],[75,68]];
  container.innerHTML=`<div class="demo-map" role="group" aria-label="Approximate demonstration property locations"><p><b>Development map preview</b><br><small>Synthetic coordinates; not verified listing locations.</small></p>${properties.map((property,index)=>{const [x,y]=positions[index]??[50,50];return `<button type="button" data-map-property="${property.id}" style="--marker-x:${x}%;--marker-y:${y}%"><span>${safeText(mapPriceLabel(property))}</span><b>${safeText(property.location?.name??'Zambia')}</b><span class="sr-only">: ${safeText(property.title)}. Show in results.</span></button>`;}).join('')}</div>`;
  container.querySelectorAll<HTMLElement>('[data-map-property]').forEach((button)=>button.addEventListener('click',()=>{document.querySelectorAll('.is-map-selected').forEach(card=>card.classList.remove('is-map-selected'));const card=document.querySelector(`[data-property-id="${button.dataset.mapProperty}"]`);card?.classList.add('is-map-selected');card?.scrollIntoView({behavior:'smooth',block:'center'});}));
}
