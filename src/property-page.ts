import type { Property } from './types';
import { publicApproximateCoordinates } from './public-location';

export function galleryIndex(current: number, change: number, total: number): number {
  if (total < 1) return 0;
  return (current + change + total) % total;
}

export function galleryPositionLabel(index: number, total: number): string {
  return `Image ${index + 1} of ${total}`;
}

export function propertySlugFromLocation(pathname: string, search: string): string | null {
  const pathMatch = pathname.match(/^\/property\/([a-z0-9-]+)\/?$/);
  const candidate = pathMatch?.[1] ?? new URLSearchParams(search).get('slug');
  return candidate && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(candidate) ? candidate : null;
}

export function propertyStructuredData(property: Property, url: string, imageUrls: string[]) {
  const coordinates = publicApproximateCoordinates(property.latitude, property.longitude);
  const typeName = property.property_type?.name?.toLowerCase() ?? '';
  const accommodation = /house|apartment|flat|villa|residence|home/.test(typeName);
  return {
    '@context': 'https://schema.org', '@type': 'RealEstateListing', '@id': `${url}#listing`, name: property.title,
    description: property.description || property.summary, identifier: property.reference, url,
    ...(imageUrls.length ? { image: imageUrls } : {}),
    ...(property.price !== null ? { offers: { '@type': 'Offer', price: property.price, priceCurrency: property.currency, availability: 'https://schema.org/InStock' } } : {}),
    about: {
      '@type': accommodation ? (/apartment|flat/.test(typeName) ? 'Apartment' : 'House') : 'Place',
      '@id': `${url}#property`, name: property.title,
      address: { '@type': 'PostalAddress', addressLocality: property.location?.name, addressCountry: 'ZM' },
      ...(accommodation && property.bedrooms !== null ? { numberOfBedrooms: property.bedrooms } : {}),
      ...(accommodation && property.bathrooms !== null ? { numberOfBathroomsTotal: property.bathrooms } : {}),
      ...(coordinates ? { geo: { '@type': 'GeoCoordinates', latitude: coordinates[0], longitude: coordinates[1] } } : {}),
    },
    publisher: { '@type': 'RealEstateAgent', '@id': 'https://hilltopproperties.co.zm/#organization', name: 'Hilltop Properties Zambia' },
  };
}

/** Prefer a usable agent number; otherwise use the published company contact. */
export function propertyContactHref(agentPhone: string | null | undefined, companyHref: string | null | undefined): string {
  const phone = agentPhone?.trim().replace(/[\s().-]/g, '') ?? '';
  if (/^\+?[0-9]{7,15}$/.test(phone)) return `tel:${phone}`;
  if (companyHref && /^tel:\+?[0-9]{7,15}$/.test(companyHref)) return companyHref;
  return '/contact.html';
}
