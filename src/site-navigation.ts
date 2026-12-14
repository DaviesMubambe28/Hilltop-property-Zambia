import { initializeAnalytics } from './integrations/analytics';
import './site-motion';
import { installCurrencyDisplay } from './currency-display';
import { installShortlist } from './shortlist';
import { supabase } from './supabase';
import '../brand-continuity.css';
import '../public-luxury.css';
import '../footer-redesign.css';

installCurrencyDisplay();
installShortlist();

const footerAccount = document.querySelector<HTMLAnchorElement>('.hilltop-footer [data-account-entry]');
if (footerAccount && supabase) {
  const syncFooterAccount = (signedIn: boolean) => {
    const label = footerAccount.querySelector<HTMLElement>('[data-account-label]');
    if (label) label.textContent = signedIn ? 'My account' : 'Sign in';
    footerAccount.href = signedIn ? '/account.html' : '/sign-in.html?returnTo=%2Faccount.html';
  };
  void supabase.auth.getSession().then(({ data }) => syncFooterAccount(Boolean(data.session)));
  supabase.auth.onAuthStateChange((_event, session) => syncFooterAccount(Boolean(session)));
}

const header = document.querySelector<HTMLElement>('.hilltop-header');

if (header) {
  const menuButton = header.querySelector<HTMLButtonElement>('.menu-button');
  const mobileMenu = header.querySelector<HTMLElement>('#mobile-menu');
  const desktopBreakpoint = window.matchMedia('(min-width: 1360px)');
  const dropdowns = Array.from(header.querySelectorAll<HTMLDetailsElement>('.hilltop-nav-dropdown'));
  // Keep every public route on the shared header pattern. The menu remains in
  // the actions group so mobile reads logo, Saved, then Menu in that order.
  const mainNav = header.querySelector<HTMLElement>('.hilltop-main-nav');
  if (menuButton && mainNav && mobileMenu && document.body.dataset.ui === 'competitive') {
    header.classList.add('hp-navigation-refined');
  }

  const syncScrolledState = () => header.classList.toggle('is-scrolled', window.scrollY > 48);
  syncScrolledState();
  window.addEventListener('scroll', syncScrolledState, { passive: true });
  window.addEventListener('pageshow', syncScrolledState);

  function closeDropdowns(exception?: HTMLDetailsElement): void {
    dropdowns.forEach(dropdown => {
      if (dropdown !== exception) dropdown.open = false;
    });
  }

  function setMobileMenu(open: boolean, restoreFocus = false): void {
    if (!menuButton || !mobileMenu) return;
    if (open && desktopBreakpoint.matches) return;
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    mobileMenu.hidden = !open;
    document.body.classList.toggle('menu-open', open);
    if (open) {
      closeDropdowns();
      mobileMenu.querySelector<HTMLElement>('a[href]')?.focus();
    } else if (restoreFocus) {
      menuButton.focus();
    }
  }

  menuButton?.addEventListener('click', () => {
    const isOpen = menuButton.getAttribute('aria-expanded') === 'true';
    setMobileMenu(!isOpen, isOpen);
  });

  mobileMenu?.querySelectorAll<HTMLAnchorElement>('a[href]').forEach(link => {
    link.addEventListener('click', () => setMobileMenu(false, true));
  });

  dropdowns.forEach(dropdown => {
    const summary = dropdown.querySelector('summary');
    dropdown.addEventListener('toggle', () => {
      if (dropdown.open) closeDropdowns(dropdown);
    });
    dropdown.addEventListener('focusout', event => {
      if (event.relatedTarget instanceof Node && !dropdown.contains(event.relatedTarget)) dropdown.open = false;
    });
    dropdown.addEventListener('keydown', event => {
      if (event.key === 'Escape' && dropdown.open) {
        event.preventDefault();
        dropdown.open = false;
        summary?.focus();
      }
    });
    dropdown.querySelectorAll('a').forEach(link => {
      link.addEventListener('click', () => { dropdown.open = false; });
    });
  });

  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    if (!event.target.closest('.hilltop-nav-dropdown')) closeDropdowns();
    if (mobileMenu && !mobileMenu.hidden && !header.contains(event.target)) setMobileMenu(false, true);
  });

  desktopBreakpoint.addEventListener('change', event => {
    closeDropdowns();
    if (event.matches) setMobileMenu(false);
  });

  document.addEventListener('keydown', event => {
    if (!menuButton || !mobileMenu || mobileMenu.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      setMobileMenu(false, true);
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [menuButton, ...mobileMenu.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (!focusable.some(element => element === active)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
      return;
    }
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first?.focus();
    }
  });

  function updateActiveNavigation(): void {
    const path = location.pathname === '/index.html' ? '/' : location.pathname;
    const params = new URLSearchParams(location.search);
    const primaryLinks = Array.from(header!.querySelectorAll<HTMLAnchorElement>('.hilltop-desktop-nav a, #mobile-menu a'));
    primaryLinks.forEach(link => {
      link.removeAttribute('aria-current');
      const url = new URL(link.href, location.origin);
      if (url.origin !== location.origin || url.pathname !== path) return;
      if (path === '/properties.html') {
        const listing = params.get('listing');
        const category = params.get('category');
        if (category) {
          if (url.searchParams.get('category') === category) link.setAttribute('aria-current', 'page');
          return;
        }
        if (listing) {
          if (!url.searchParams.get('category') && url.searchParams.get('listing') === listing) link.setAttribute('aria-current', 'page');
          return;
        }
        if (!url.search) link.setAttribute('aria-current', 'page');
        return;
      }
      if (url.hash) return;
      if (!url.search) link.setAttribute('aria-current', 'page');
    });
    dropdowns.forEach(dropdown => {
      dropdown.classList.toggle('is-current', Boolean(dropdown.querySelector('[aria-current="page"]')));
    });
  }

  updateActiveNavigation();
  window.addEventListener('popstate', updateActiveNavigation);
  window.addEventListener('hilltop:navigation-change', updateActiveNavigation);
}

const heroSlideshow = document.querySelector<HTMLElement>('[data-hero-slideshow]');
if (heroSlideshow) {
  const slides = Array.from(heroSlideshow.querySelectorAll<HTMLElement>('.hero-slide'));
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let active = 0;
  let timer: number | undefined;
  const loadSlide = (index: number) => {
    const slide = slides[index];
    const image = slide?.querySelector<HTMLImageElement>('img');
    if (!image) return;
    slide.querySelectorAll<HTMLSourceElement>('source[data-hero-srcset]').forEach(source => {
      source.srcset = source.dataset.heroSrcset || '';
      delete source.dataset.heroSrcset;
    });
    if (image.dataset.heroSrc) {
      image.src = image.dataset.heroSrc;
      delete image.dataset.heroSrc;
    }
  };
  const schedule = () => {
    window.clearTimeout(timer);
    if (document.hidden || reducedMotion.matches || slides.length < 2 || document.querySelector('.ht-hero.has-hero-cinematic')) return;
    timer = window.setTimeout(() => {
      const next = (active + 1) % slides.length;
      loadSlide(next);
      const image = slides[next].querySelector<HTMLImageElement>('img');
      const show = () => {
        if (!image?.naturalWidth || document.hidden) { schedule(); return; }
        slides[active].classList.remove('is-active');
        slides[next].classList.add('is-active');
        active = next;
        loadSlide((active + 1) % slides.length);
        schedule();
      };
      if (image?.complete) show();
      else {
        image?.addEventListener('load', show, { once: true });
        image?.addEventListener('error', schedule, { once: true });
      }
    }, 6000);
  };
  window.setTimeout(() => { if (!document.querySelector('.ht-hero.has-hero-cinematic')) loadSlide(1); schedule(); }, 200);
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('hilltop:hero-media-change', schedule);
  reducedMotion.addEventListener('change', schedule);
  window.addEventListener('pagehide', () => window.clearTimeout(timer));
}

initializeAnalytics();

document.querySelector<HTMLAnchorElement>('.skip-link[href^="#"]')?.addEventListener('click', event => {
  const link = event.currentTarget as HTMLAnchorElement;
  const target = document.querySelector<HTMLElement>(link.hash);
  if (!target) return;
  event.preventDefault();
  history.replaceState(null, '', link.hash);
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start' });
});
