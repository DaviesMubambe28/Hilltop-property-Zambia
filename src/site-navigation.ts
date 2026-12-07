import { initializeAnalytics } from './integrations/analytics';
import './site-motion';
import { installCurrencyDisplay } from './currency-display';
import { installShortlist } from './shortlist';
import '../brand-continuity.css';

installCurrencyDisplay();
installShortlist();

const header = document.querySelector<HTMLElement>('.hilltop-header');

if (header) {
  const menuButton = header.querySelector<HTMLButtonElement>('.menu-button');
  const mobileMenu = header.querySelector<HTMLElement>('#mobile-menu');
  const desktopBreakpoint = window.matchMedia(document.body.dataset.ui === 'home-redesign' ? '(min-width: 901px)' : '(min-width: 1101px)');
  const compactHeader = window.matchMedia('(max-width: 720px)');
  const dropdowns = Array.from(header.querySelectorAll<HTMLDetailsElement>('.hilltop-nav-dropdown'));
  // Keep every public route on the shared header pattern. The menu remains in
  // the actions group so mobile reads logo, Saved, then Menu in that order.
  const mainNav = header.querySelector<HTMLElement>('.hilltop-main-nav');
  if (menuButton && mainNav && mobileMenu && document.body.dataset.ui === 'competitive') {
    header.classList.add('hp-navigation-refined');
  }
  const headerAccount = header.querySelector<HTMLElement>('.hilltop-nav-actions .hilltop-login');
  const syncHeaderAccount = () => {
    if (!headerAccount || document.body.dataset.ui !== 'competitive') return;
    headerAccount.hidden = compactHeader.matches;
    if (compactHeader.matches) headerAccount.style.setProperty('display', 'none', 'important');
    else headerAccount.style.removeProperty('display');
  };
  syncHeaderAccount();
  compactHeader.addEventListener('change', syncHeaderAccount);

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
  const syncScrollState = () => header.classList.toggle('is-scrolled', window.scrollY > 12);
  syncScrollState();
  window.addEventListener('scroll', syncScrollState, { passive: true });
  window.addEventListener('popstate', updateActiveNavigation);
  window.addEventListener('hilltop:navigation-change', updateActiveNavigation);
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
