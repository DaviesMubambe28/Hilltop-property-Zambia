const allowed = new Set([
  'kabulonga','roma','woodlands','chamba-valley','salama-park','meanwood','livingstone-central','livingstone-riverfront',
]);

if (!document.querySelector('[data-editorial-guide]')) {
const segment = (window.location.pathname.split('/').filter(Boolean).at(-1) as string | undefined)?.replace(/\.html$/, '') ?? '';
const area = allowed.has(segment) ? segment : 'neighbourhood';
const areaName = area.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
const title = document.querySelector<HTMLElement>('[data-neighbourhood-title]');
if (title) title.textContent = `${areaName} area guide`;
document.title = `${areaName} property guide | Hilltop Properties Zambia`;
const link = document.querySelector<HTMLAnchorElement>('[data-neighbourhood-listings]');
if (link) link.href = `/properties.html?q=${encodeURIComponent(areaName.replace(/-/g, ' '))}`;
}
export {};

