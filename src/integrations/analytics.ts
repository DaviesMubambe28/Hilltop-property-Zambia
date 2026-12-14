import { config } from '../config';

declare global { interface Window { dataLayer: unknown[]; gtag?: (...args: unknown[]) => void } }
type Choice = 'granted' | 'denied';
type EventName = 'generate_lead' | 'viewing_requested' | 'property_viewed' | 'property_searched' | 'property_saved' | 'phone_clicked' | 'whatsapp_clicked';
type Source = 'property' | 'general' | 'valuation' | 'viewing';
type AiReferral = 'chatgpt' | 'perplexity' | 'gemini' | 'copilot';
const recordedEvents = new Set<string>();
let initialized = false;
let loaded = false;
const publicPaths = new Set(['/', '/index.html', '/properties.html', '/property.html', '/about.html', '/contact.html', '/sell.html', '/resources.html', '/compare.html']);

export function oncePerSessionEvent(key: string, send: () => void): boolean {
  if (!key || recordedEvents.has(key)) return false;
  send();
  recordedEvents.add(key);
  return true;
}

// Never send search terms, form values, query strings, fragments or unverified slugs.
export function analyticsPage(url: URL): string | null {
  if (url.searchParams.has('preview')) return null;
  if (url.pathname.startsWith('/property/') || url.pathname === '/property.html') return `${url.origin}/property/`;
  if (!publicPaths.has(url.pathname)) return null;
  return `${url.origin}${url.pathname === '/index.html' ? '/' : url.pathname}`;
}

export function safeAnalyticsParameters(name: EventName, source?: Source): Record<string, string> {
  return name === 'generate_lead' && source && ['property', 'general', 'valuation', 'viewing'].includes(source) ? { source } : {};
}

export function aiReferralSource(referrer: string): AiReferral | null {
  try {
    const host = new URL(referrer).hostname.toLowerCase();
    if (host === 'chatgpt.com' || host === 'chat.openai.com' || host.endsWith('.chatgpt.com')) return 'chatgpt';
    if (host === 'perplexity.ai' || host.endsWith('.perplexity.ai')) return 'perplexity';
    if (host === 'gemini.google.com') return 'gemini';
    if (host === 'copilot.microsoft.com') return 'copilot';
  } catch { /* Missing or malformed referrer. */ }
  return null;
}

function aiReferral(): AiReferral | null {
  try {
    const incoming = aiReferralSource(document.referrer);
    if (incoming) sessionStorage.setItem('hilltop:ai-referral', incoming);
    const saved = sessionStorage.getItem('hilltop:ai-referral');
    return saved === 'chatgpt' || saved === 'perplexity' || saved === 'gemini' || saved === 'copilot' ? saved : null;
  } catch { return aiReferralSource(document.referrer); }
}

function consent(): Choice | null {
  const value = document.cookie.match(/(?:^|;\s*)hilltop_analytics=(granted|denied)(?:;|$)/)?.[1];
  return value === 'granted' || value === 'denied' ? value : null;
}
function measurementId(): string | null {
  const id = config?.VITE_GA_MEASUREMENT_ID;
  return id && /^G-[A-Z0-9]+$/.test(id) ? id : null;
}
function setDisabled(id: string, disabled: boolean) {
  (window as unknown as Record<string, unknown>)[`ga-disable-${id}`] = disabled;
}
function loadAnalytics() {
  const id = measurementId();
  const page = analyticsPage(new URL(location.href));
  if (!id || !page || consent() !== 'granted' || loaded) return;
  loaded = true;
  setDisabled(id, false);
  window.dataLayer = window.dataLayer ?? [];
  window.gtag = (...args: unknown[]) => { window.dataLayer.push(args); };
  window.gtag('js', new Date());
  window.gtag('config', id, {
    send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
    page_location: page, page_referrer: '', page_title: 'Hilltop Properties Zambia',
  });
  window.gtag('event', 'page_view', { page_location: page, page_referrer: '', page_title: 'Hilltop Properties Zambia', ...(aiReferral() ? { ai_referral: aiReferral() } : {}) });
  const script = document.createElement('script');
  script.async = true;
  script.referrerPolicy = 'no-referrer';
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.append(script);
}

export function track(name: EventName, source?: Source) {
  if (!loaded || consent() !== 'granted') return;
  const page = analyticsPage(new URL(location.href));
  if (!page) return;
  try { window.gtag?.('event', name, { ...safeAnalyticsParameters(name, source), ...(aiReferral() ? { ai_referral: aiReferral() } : {}), page_location: page, page_referrer: '', page_title: 'Hilltop Properties Zambia' }); }
  catch { /* Analytics failure must not affect a customer transaction. */ }
}

export function trackConfirmedLead(id: string, source: Source) {
  if (!loaded || consent() !== 'granted') return;
  oncePerSessionEvent(`lead:${id}`, () => track('generate_lead', source));
}
export function trackConfirmedViewing(id: string) {
  if (!loaded || consent() !== 'granted') return;
  oncePerSessionEvent(`viewing:${id}`, () => track('viewing_requested'));
}

function showPreferences() {
  if (document.querySelector('.consent-banner')) return;
  const banner = document.createElement('aside');
  banner.className = 'consent-banner';
  banner.setAttribute('role', 'region');
  banner.setAttribute('aria-label', 'Analytics preferences');
  banner.innerHTML = '<p>Optional analytics help us improve the website. You may decline or change your choice at any time.</p><div><button type="button" data-consent="denied">Decline</button><button type="button" class="button button-yellow" data-consent="granted">Allow analytics</button></div>';
  banner.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const choice = event.target.closest<HTMLElement>('[data-consent]')?.dataset.consent;
    if (choice !== 'granted' && choice !== 'denied') return;
    document.cookie = `hilltop_analytics=${choice}; Max-Age=31536000; Path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
    if (consent() !== choice) return;
    banner.remove();
    const id = measurementId();
    if (choice === 'denied' && id) {
      setDisabled(id, true);
      if (loaded) location.reload();
    } else if (choice === 'granted') loadAnalytics();
    document.querySelector<HTMLElement>('[data-analytics-preferences]')?.focus();
  });
  document.body.append(banner);
  // The homepage notice is in document flow; do not move a new visitor to the footer.
  if (document.body.classList.contains('homepage')) {
    if (document.activeElement?.matches('[data-analytics-preferences]')) banner.querySelector<HTMLButtonElement>('button')?.focus();
  } else banner.querySelector<HTMLButtonElement>('button')?.focus();
}

export function initializeAnalytics() {
  if (initialized || !measurementId() || !analyticsPage(new URL(location.href))) return;
  initialized = true;
  document.querySelectorAll<HTMLButtonElement>('[data-analytics-preferences]').forEach(button => { button.hidden = false; });
  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-analytics-preferences]')) { showPreferences(); return; }
    const href = event.target.closest<HTMLAnchorElement>('a[href]')?.getAttribute('href');
    if (!href) return;
    if (href.startsWith('tel:')) track('phone_clicked');
    else { try { if (new URL(href, location.origin).hostname === 'wa.me') track('whatsapp_clicked'); } catch { /* invalid link */ } }
  });
  if (consent() === 'granted') loadAnalytics();
  else if (!consent()) showPreferences();
}
