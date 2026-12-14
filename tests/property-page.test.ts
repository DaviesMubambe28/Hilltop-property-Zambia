import { describe, expect, it } from 'vitest';
import { galleryIndex, galleryPositionLabel, propertySlugFromLocation, propertyStructuredData, propertyContactHref } from '../src/property-page';
import { propertyGalleryLayout, propertyGalleryPreviewCount } from '../src/property-photo-gallery';
import { publicApproximateCoordinates } from '../src/public-location';

describe('property page routing', () => {
  it('extracts a stable slug from a friendly URL', () => expect(propertySlugFromLocation('/property/foxdale-family-home', '')).toBe('foxdale-family-home'));
  it('supports the static-host query fallback', () => expect(propertySlugFromLocation('/property.html', '?slug=ibex-hill-villa')).toBe('ibex-hill-villa'));
  it('rejects malformed slugs', () => expect(propertySlugFromLocation('/property/<script>', '')).toBeNull());
});

describe('property structured data', () => {
  it('uses only supplied listing facts', () => {
    const data = propertyStructuredData({ title: 'Family Home', description: 'A real listing', reference: 'HT-1', price: 2_000_000, currency: 'ZMW', bedrooms: 3, bathrooms: 2, address: null, latitude: null, longitude: null, images: [], location: { name: 'Lusaka', slug: 'lusaka' } } as never, 'https://example.com/property/family-home', []);
    expect(data).toMatchObject({ '@type': 'RealEstateListing', name: 'Family Home', identifier: 'HT-1' });
    expect(data.about).not.toHaveProperty('geo');
  });
  it('keeps an exact street address and coordinates out of public metadata', () => {
    const data = propertyStructuredData({ title: 'Family Home', description: 'A real listing', reference: 'HT-2', price: 2_000_000, currency: 'ZMW', bedrooms: 3, bathrooms: 2, address: '12 Private Road', latitude: -15.4167, longitude: 28.2833, images: [], location: { name: 'Lusaka', slug: 'lusaka' } } as never, 'https://example.com/property/family-home', []);
    expect(JSON.stringify(data)).not.toContain('12 Private Road');
    expect(data.about.geo).toEqual({ '@type': 'GeoCoordinates', latitude: -15.42, longitude: 28.28 });
    expect(publicApproximateCoordinates(95, 28)).toBeNull();
  });
});

describe('property gallery navigation', () => {
  it('wraps forwards and backwards through the gallery', () => {
    expect(galleryIndex(2, 1, 3)).toBe(0);
    expect(galleryIndex(0, -1, 3)).toBe(2);
  });

  it('announces the current image position', () => {
    expect(galleryPositionLabel(1, 4)).toBe('Image 2 of 4');
  });
});

describe('property gallery composition', () => {
  it.each([[1, 'single'], [2, 'pair'], [3, 'accordion'], [12, 'accordion']] as const)('uses the %s-photo %s layout', (count, layout) => {
    expect(propertyGalleryLayout(count)).toBe(layout);
  });

  it('caps the accordion preview without duplicating inventory', () => {
    expect(propertyGalleryPreviewCount(0)).toBe(0);
    expect(propertyGalleryPreviewCount(4)).toBe(4);
    expect(propertyGalleryPreviewCount(12)).toBe(5);
  });
});

describe('property contact destination', () => {
  it('uses a valid agent number before the company number', () => {
    expect(propertyContactHref('+260 971 123 456', 'tel:+260979972019')).toBe('tel:+260971123456');
  });
  it('uses the shared company contact when an agent number is missing or invalid', () => {
    expect(propertyContactHref(null, 'tel:+260979972019')).toBe('tel:+260979972019');
    expect(propertyContactHref('not a number', 'tel:+260979972019')).toBe('tel:+260979972019');
  });
  it('provides a contact page instead of an invalid call link', () => {
    expect(propertyContactHref('', null)).toBe('/contact.html');
    expect(propertyContactHref('abc', 'https://example.invalid')).toBe('/contact.html');
  });
});
