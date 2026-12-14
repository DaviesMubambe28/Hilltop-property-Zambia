import { supabase } from './supabase';
import { currentProfile } from './services/auth';
import { buildAccountSignInUrl } from './auth-navigation';
import { AccountAccessError } from './account-access';
import '../property-assistant.css';

const icon = (paths: string) => `<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
const conversationIcon = icon('<path d="M20 11.5a8 8 0 0 1-8 8 8.5 8.5 0 0 1-3.4-.7L4 20l1.2-4.3A8 8 0 1 1 20 11.5Z"/><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" stroke-width="2.6"/>');
const actionIcons = [
  icon('<path d="m3 10 9-7 9 7v10H3V10Z"/><path d="M9 20v-7h6v7"/>'),
  icon('<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9 2 2-2 2 1 1-2 2-1-1-4 4"/>'),
  icon('<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z"/><path d="M9 3v15m6-12v15"/>'),
  icon('<path d="M3 20h18M5 16l5-5 4 3 6-8"/><path d="M16 6h4v4"/>'),
  icon('<path d="M4 20V7l8-4 8 4v13H4Z"/><path d="M8 10h2m4 0h2M8 14h2m4 0h2M10 20v-3h4v3"/>'),
  icon('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-11 5h4"/>'),
  icon('<path d="M4 13v-2a8 8 0 0 1 16 0v2M4 13H3v5h4v-5H4Zm16 0h1v5h-4v-5h4ZM20 18a5 5 0 0 1-5 3h-3"/>'),
];

export function whatsappUrl(number: string, message: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export interface AssistantSearchFilters {
  listing: 'sale' | 'rent' | 'investment';
  query?: string;
  bedrooms?: number;
  maxPrice?: number;
  currency?: 'ZMW' | 'USD';
  amenities?: string[];
}

export function parseAssistantSearch(message: string): AssistantSearchFilters {
  const text = message.toLowerCase();
  const listing: AssistantSearchFilters['listing'] = text.includes('rent') || text.includes('rental')
    ? 'rent'
    : text.includes('invest') ? 'investment' : 'sale';
  const knownLocations=['lusaka','livingstone','chongwe','ndola','kitwe','kabwe','kasama','chipata','roma','kabulonga','woodlands','chamba valley','salama park','meanwood'];
  const query=knownLocations.find(place=>text.includes(place));
  const bedroomsMatch=text.match(/(\d{1,2})[\s-]*(?:bed|bedroom)/);
  const bedrooms=bedroomsMatch?Number(bedroomsMatch[1]):undefined;
  const usd=/\b(?:usd|\$)\b/i.test(text);
  const priceMatch=text.match(/(?:under|below|max(?:imum)?|budget(?: of)?|k|zmw|usd|\$)\s*([0-9][0-9,.]*(?:[kKmM])?)/i);
  let maxPrice: number|undefined;
  if(priceMatch){
    const raw=priceMatch[1].trim().replace(/,/g,'').toLowerCase();
    const multiplier=raw.endsWith('m')?1_000_000:raw.endsWith('k')?1_000:1;
    const base=Number(raw.replace(/[km]$/,''));
    if(Number.isFinite(base)&&base>=0)maxPrice=base*multiplier;
  }
  const amenities = ['borehole','solar','gated-community','title-deeds','serviced-plot','water-tank','road-frontage','electricity']
    .filter(feature => text.includes(feature === 'gated-community' ? 'gated' : feature));
  if(/not in lusaka|without lusaka|exclude lusaka/.test(text)) return {listing,currency:usd?'USD':'ZMW',amenities};
  return {listing,query,bedrooms,maxPrice,currency:usd?'USD':'ZMW',amenities};
}

export function searchUrl(message: string): string {
  const filters=parseAssistantSearch(message);
  const params=new URLSearchParams();
  params.set('listing',filters.listing);
  if(filters.query)params.set('q',filters.query);
  if(filters.bedrooms!==undefined)params.set('bedrooms',String(filters.bedrooms));
  if(filters.maxPrice!==undefined){params.set('maxPrice',String(filters.maxPrice));params.set('currency',filters.currency??'ZMW');}
  if(filters.amenities?.length)params.set('amenities',filters.amenities.join(','));
  return `/properties.html?${params}`;
}

export function installSafetyNotice(): void {
  const strip = document.querySelector<HTMLElement>('#property-safety');
  if (!strip) return;
  try {
    if (localStorage.getItem('hilltop-safety-dismissed') === 'true') {
      strip.hidden = true;
      return;
    }
  } catch {
    // Storage may be unavailable; keep the notice visible.
  }
  strip.querySelector('[data-dismiss-safety]')?.addEventListener('click', () => {
    strip.hidden = true;
    try { localStorage.setItem('hilltop-safety-dismissed', 'true'); } catch { /* Notice remains dismissed for this page. */ }
  });
}

export function installPublicWidgets(): void {
  if (document.querySelector('.floating-support')) return;
  const support = document.createElement('div');
  support.className = 'floating-support';

  const assistant = document.createElement('section');
  assistant.className = 'property-assistant';
  assistant.hidden = true;
  assistant.setAttribute('role', 'dialog');
  assistant.setAttribute('aria-labelledby', 'assistant-title');
  const actions = [
    ['Find a property', '/properties.html?listing=sale'],
    ['Find a rental', '/properties.html?listing=rent'],
    ['Buy land', '/properties.html?q=land'],
    ['Explore investments', '/properties.html?listing=investment'],
    ['Sell my property', '/sell.html'],
    ['Request a viewing', '/contact.html?type=viewing'],
    ['Contact an agent', '/contact.html'],
  ];
  assistant.innerHTML = `<div class="assistant-header"><span class="assistant-header-avatar">${conversationIcon}</span><div class="assistant-heading"><b id="assistant-title">Hilltop Property Assistant</b><small>Your personal property guide</small></div><button type="button" data-chat-close aria-label="Close property assistant">${icon('<path d="M5 5 19 19M19 5 5 19"/>')}</button></div><div class="assistant-conversation" role="log" aria-live="polite" aria-relevant="additions"><div class="assistant-welcome"><span class="assistant-message-avatar">${conversationIcon}</span><p class="assistant-message"><strong>Hello! Welcome to Hilltop.</strong><br/>I'm here to help you find the right property in Zambia. What are you looking for today?</p></div><p class="assistant-section-label">How can we help you?</p><div class="assistant-actions">${actions.map(([label, href], index) => `<a href="${href}"${index === 6 ? ' class="assistant-agent-action"' : ''}>${actionIcons[index]}<span>${label}</span>${index === 6 ? icon('<path d="M5 12h14m-5-5 5 5-5 5"/>') : ''}</a>`).join('')}</div><p class="assistant-suggestion-label">Or try a search</p><div class="assistant-suggestions"><button type="button" data-suggestion="3-bedroom houses in Lusaka">3-bedroom houses in Lusaka</button><button type="button" data-suggestion="Apartments to rent in Roma">Apartments to rent in Roma</button></div></div><div class="assistant-composer"><form class="assistant-form"><label class="sr-only" for="assistant-message">Describe your ideal property</label><input id="assistant-message" name="message" maxlength="300" placeholder="Describe your ideal property..." required/><button type="submit" aria-label="Search properties">${icon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>')}</button></form><p>Property guidance by Hilltop Properties Zambia</p></div>`;

  const launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.className = 'assistant-launcher';
  launcher.setAttribute('aria-label', 'Open Hilltop Property Assistant');
  launcher.setAttribute('aria-expanded', 'false');
  launcher.dataset.tooltip = 'Chat with Hilltop';
  launcher.title = 'Chat with Hilltop';
  launcher.innerHTML = conversationIcon;

  const mobile = window.matchMedia('(max-width: 720px)');
  let previousOverflow = '';
  let closeTimer: number | undefined;
  launcher.addEventListener('click', () => {
    if (!assistant.hidden && closeTimer === undefined) { closeAssistant(); return; }
    if (closeTimer !== undefined) {
      window.clearTimeout(closeTimer);
      closeTimer = undefined;
      assistant.classList.remove('is-closing');
      assistant.inert = false;
    }
    assistant.hidden = false;
    launcher.setAttribute('aria-expanded', 'true');
    launcher.setAttribute('aria-label', 'Close Hilltop Property Assistant');
    if (mobile.matches) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      assistant.setAttribute('aria-modal', 'true');
      assistant.querySelector<HTMLButtonElement>('[data-chat-close]')?.focus();
    } else assistant.querySelector<HTMLInputElement>('input')?.focus();
  });
  const closeAssistant = () => {
    assistant.inert = true;
    assistant.classList.add('is-closing');
    closeTimer = window.setTimeout(() => {
      assistant.hidden = true;
      assistant.classList.remove('is-closing');
      assistant.inert = false;
      closeTimer = undefined;
    }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200);
    if (assistant.hasAttribute('aria-modal')) document.body.style.overflow = previousOverflow;
    assistant.removeAttribute('aria-modal');
    launcher.setAttribute('aria-expanded', 'false');
    launcher.setAttribute('aria-label', 'Open Hilltop Property Assistant');
    launcher.focus();
  };
  assistant.querySelector('[data-chat-close]')?.addEventListener('click', closeAssistant);
  assistant.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeAssistant();
    } else if (event.key === 'Tab' && mobile.matches) {
      const focusable = [...assistant.querySelectorAll<HTMLElement>('a,button,input')];
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  });
  assistant.querySelector<HTMLFormElement>('form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = assistant.querySelector<HTMLInputElement>('input');
    if (!input?.value.trim()) return;
    location.href = searchUrl(input.value.trim());
  });
  assistant.querySelectorAll<HTMLButtonElement>('[data-suggestion]').forEach((button) => button.addEventListener('click', () => {
    location.href = searchUrl(button.dataset.suggestion ?? '');
  }));

  support.append(assistant, launcher);
  const whatsappNumber = import.meta.env.VITE_WHATSAPP_NUMBER;
  if (typeof whatsappNumber === 'string' && /^\d{8,15}$/.test(whatsappNumber)) {
    const propertyTitle = document.querySelector('h1')?.textContent?.trim();
    const propertyReference = document.querySelector<HTMLElement>('[data-property-reference]')?.dataset.propertyReference;
    const message = location.pathname.startsWith('/property') && propertyTitle
      ? `Hello Hilltop Properties Zambia. I am interested in ${propertyTitle}${propertyReference ? ` (${propertyReference})` : ''}. ${location.href}`
      : 'Hello Hilltop Properties Zambia. I would like assistance finding a property.';
    const whatsapp = document.createElement('a');
    whatsapp.className = 'whatsapp-float';
    whatsapp.href = whatsappUrl(whatsappNumber, message);
    whatsapp.target = '_blank';
    whatsapp.rel = 'noopener';
    whatsapp.setAttribute('aria-label', 'Chat with Hilltop on WhatsApp');
    whatsapp.dataset.tooltip = 'WhatsApp Hilltop';
    whatsapp.innerHTML = '<svg aria-hidden="true" viewBox="0 0 32 32" width="27" height="27" fill="currentColor"><path d="M16 3a12 12 0 0 0-10.3 18.2L4 28l7-1.6A12 12 0 1 0 16 3Zm0 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-4.1 1 1.1-4-.3-.4A9.7 9.7 0 1 1 16 24.8Zm5.3-7.2c-.3-.2-1.7-.8-2-.9-.3-.1-.5-.2-.7.2-.2.3-.8.9-1 1.1-.2.2-.4.2-.7.1-1.9-.9-3.2-1.7-4.5-3.9-.3-.6.3-.6.9-1.4.1-.2.1-.4 0-.6l-.9-2.1c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.2-1.2 2.9s1.2 3.3 1.4 3.6c.2.2 2.4 3.7 5.9 5.2.8.4 1.5.6 2 .7.8.3 1.6.2 2.2.1.7-.1 1.7-.7 1.9-1.4.2-.7.2-1.3.2-1.4-.1-.1-.4-.2-.7-.3Z"/></svg>';
    support.append(whatsapp);
  }
  const footer = document.querySelector<HTMLElement>('.hilltop-footer');
  if (document.body.classList.contains('catalogue-page') && footer) footer.before(support);
  else document.body.append(support);
}

async function updateAccountLinks() {
  let profile = null;
  let accountUnavailable = false;
  if (supabase) {
    try {
      profile = await currentProfile();
    } catch (error) {
      accountUnavailable = error instanceof AccountAccessError &&
        error.stage !== 'auth-user';
    }
  }
  document.querySelectorAll<HTMLAnchorElement>('a[href="/account.html"]').forEach((link)=>{
    if(link.classList.contains('hilltop-saved-link')) return;
    if(profile || accountUnavailable){
      if(/account|saved/i.test(link.textContent??''))link.textContent='My account';
      link.href='/account.html';
      return;
    }
    link.href=buildAccountSignInUrl();
    if(/account|saved/i.test(link.textContent??''))link.textContent='Sign in';
  });
}

if (typeof document !== 'undefined'){
  installSafetyNotice();
  installPublicWidgets();
  void updateAccountLinks();
}
