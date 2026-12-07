import { defineConfig, loadEnv } from 'vite';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { Plugin } from 'vite';

const propertyRoutes = {
  name: 'property-routes',
  configureServer(server: { middlewares: { use: (handler: (request: { url?: string }, response: unknown, next: () => void) => void) => void } }) {
    server.middlewares.use((request, _response, next) => {
      if (request.url?.startsWith('/property/')) request.url = '/property.html';
      if (request.url?.startsWith('/neighbourhood/')) request.url = '/neighbourhood.html';
      next();
    });
  },
  configurePreviewServer(server: { middlewares: { use: (handler: (request: { url?: string }, response: unknown, next: () => void) => void) => void } }) {
    server.middlewares.use((request, _response, next) => {
      if (request.url?.startsWith('/property/')) request.url = '/property.html';
      if (request.url?.startsWith('/neighbourhood/')) request.url = '/neighbourhood.html';
      next();
    });
  },
};

const publicPages = new Set(['index.html','properties.html','property.html','saved.html','about.html','contact.html','sell.html','resources.html','compare.html','how-to-buy-and-rent-safely.html','invest-from-abroad.html','neighbourhood-guides.html','neighbourhood.html','insights.html','developments.html']);
const companyContact = { phoneUri: '+260979972019', phoneLabel: '+260 979 972 019', email: 'admin@hilltopproperties.co.zm' };
const componentsDirectory = resolve(import.meta.dirname, 'src/components');
const accountIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="9" r="3"/><path d="M6 18c1-4 11-4 12 0"/></svg>`;
const accountControl = (destination: string) => { void destination; return `<a class="button button-dark account-button hilltop-login" href="/sign-in.html?returnTo=%2Faccount.html" data-account-entry>${accountIcon}<span data-account-label>Sign in</span></a>`; };
function propertyManagementControl(rawUrl: string) {
  try {
    const destination = new URL(rawUrl);
    if (destination.protocol !== 'https:' || destination.username || destination.password ||
        !destination.hostname.endsWith('.hilltopproperties.co.zm')) throw new Error('Invalid management URL');
    const href = destination.href
      .replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    return `<a class="button button-yellow hilltop-management-button" href="${href}">Property management</a>`;
  } catch {
    return `<button type="button" class="button button-yellow hilltop-management-button" disabled title="Property management is not yet available">Property management</button>`;
  }
}
const homepageCalculators = `<details class="footer-calculators" id="tools" open><summary>Calculators</summary><div class="footer-calculator-links"><button type="button" data-tool="mortgage">Mortgage calculator</button><button type="button" data-tool="affordability">Affordability calculator</button><button type="button" data-tool="rental">Rental yield calculator</button><button type="button" data-tool="cost">Buying cost estimator</button></div></details>`;

function readComponent(name: string): string {
  return readFileSync(resolve(componentsDirectory, name), 'utf8');
}

function fillComponent(template: string, replacements: Record<string, string>): string {
  let result = template;
  for (const [key, value] of Object.entries(replacements)) {
    result = result.replaceAll(`{{${key}}}`, () => value);
  }
  if (/\{\{[A-Z_]+\}\}/.test(result)) throw new Error('Unresolved Hilltop component placeholder.');
  return result;
}

function sharedSiteComponents(managementControl: string): Plugin {
  return {
    name: 'hilltop-shared-site-components',
    configureServer(server) {
      server.watcher.add(componentsDirectory);
      server.watcher.on('change', file => {
        if (file.startsWith(componentsDirectory) && file.endsWith('.html')) {
          server.ws.send({ type: 'full-reload', path: '*' });
        }
      });
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        const filename = basename(context.filename);
        if (!publicPages.has(filename)) return html;
        const isHomepage = filename === 'index.html';
        const headerMarker = '<!-- HILLTOP_SHARED_HEADER -->';
        const footerMarker = '<!-- HILLTOP_SHARED_FOOTER -->';
        if (html.split(headerMarker).length !== 2 || html.split(footerMarker).length !== 2) {
          throw new Error(`Invalid shared component markers in ${filename}`);
        }
        const socialLinks = readComponent('social-links.html');
        const common = { PHONE_URI: companyContact.phoneUri, PHONE_LABEL: companyContact.phoneLabel, EMAIL: companyContact.email, SOCIAL_LINKS: socialLinks };
        const pageDestination = isHomepage ? '/' : `/${filename}`;
        const header = fillComponent(readComponent('site-header.html'), { ...common, ACCOUNT_CONTROL: accountControl(pageDestination), PROPERTY_MANAGEMENT_CONTROL: managementControl });
        const footer = fillComponent(readComponent('site-footer.html'), {
          ...common,
          YEAR: String(new Date().getFullYear()),
          ALERT_ID: isHomepage ? 'id="contact"' : '',
          ALERT_HREF: isHomepage ? '#properties' : '/#properties',
          CALCULATORS: isHomepage ? homepageCalculators : '<a href="/#tools">Calculators</a>',
          MOTION_CONTROL: ''
        });
        return html.replace(headerMarker, () => header).replace(footerMarker, () => footer);
      }
    }
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const managementControl = propertyManagementControl(env.VITE_PROPERTY_MANAGEMENT_URL ?? '');
  return {
  plugins: [propertyRoutes, sharedSiteComponents(managementControl)],
  server: { port: 4173, strictPort: true, watch: { ignored: ['**/work/**', '**/docs/screenshots/**', '**/test-results/**', '**/playwright-report/**'] } },
  preview: { port: 4173 },
  build: { target: 'es2022', sourcemap: false,   rollupOptions: { input:   { main: resolve(import.meta.dirname, 'index.html'), homepagePrototype: resolve(import.meta.dirname, 'homepage-prototype.html'), resources: resolve(import.meta.dirname, 'resources.html'), safety: resolve(import.meta.dirname, 'how-to-buy-and-rent-safely.html'), diaspora: resolve(import.meta.dirname, 'invest-from-abroad.html'), neighbourhoods: resolve(import.meta.dirname, 'neighbourhood-guides.html'), neighbourhood: resolve(import.meta.dirname, 'neighbourhood.html'), insights: resolve(import.meta.dirname, 'insights.html'), developments: resolve(import.meta.dirname, 'developments.html'), properties: resolve(import.meta.dirname, 'properties.html'), saved: resolve(import.meta.dirname, 'saved.html'), sell: resolve(import.meta.dirname, 'sell.html'), about: resolve(import.meta.dirname, 'about.html'), contact: resolve(import.meta.dirname, 'contact.html'), admin: resolve(import.meta.dirname, 'admin.html'), editor: resolve(import.meta.dirname, 'editor.html'), agent: resolve(import.meta.dirname, 'agent.html'), account: resolve(import.meta.dirname, 'account.html'), property: resolve(import.meta.dirname, 'property.html'), compare: resolve(import.meta.dirname, 'compare.html'), signIn: resolve(import.meta.dirname, 'sign-in.html'), signUp: resolve(import.meta.dirname, 'sign-up.html'), acceptInvite: resolve(import.meta.dirname, 'accept-invite.html'), forgotPassword: resolve(import.meta.dirname, 'forgot-password.html'), resetPassword: resolve(import.meta.dirname, 'reset-password.html'), signOut: resolve(import.meta.dirname, 'sign-out.html') } } },
};
});
