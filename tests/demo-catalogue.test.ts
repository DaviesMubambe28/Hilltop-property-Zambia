import { describe, expect, it } from 'vitest';
import { demoProperties, filterDemoProperties } from '../src/demo-catalogue';

describe('development catalogue', () => {
  it('contains eleven visibly labelled synthetic listings', () => {
    expect(demoProperties).toHaveLength(11);
    expect(demoProperties.every((property) => property.title.startsWith('[DEMO]'))).toBe(true);
  });

  it('filters by listing type, location text, price and bedrooms', () => {
    const result = filterDemoProperties(demoProperties, {
      query: 'Kabulonga', listingType: 'sale', minPrice: 1_000_000, maxPrice: 5_000_000, bedrooms: 4, page: 1, pageSize: 12,
    });
    expect(result.data.map((property) => property.reference)).toEqual(['DEMO-SALE-001']);
  });

  it('sorts priced listings and paginates without exposing unavailable inventory', () => {
    const result = filterDemoProperties(demoProperties, { listingType: 'sale', sort: 'priceAsc', page: 1, pageSize: 2 });
    expect(result.total).toBeGreaterThan(2);
    expect(result.data).toHaveLength(2);
    expect(result.data[0].price ?? Infinity).toBeLessThanOrEqual(result.data[1].price ?? Infinity);
    expect(result.data.every((property) => property.is_available)).toBe(true);
  });

  it('filters canonical square-metre land area across recorded units', () => {
    const result = filterDemoProperties(demoProperties, {
      propertyTypeSlug: 'farm', minLandSize: 100_000, page: 1, pageSize: 12,
    });
    expect(result.data.map((property) => property.reference)).toEqual(['DEMO-FARM-001']);
  });

  it('uses distinct, type-appropriate lead imagery for the core property categories', () => {
    const expectedImages = new Map([
      ['DEMO-SALE-001', '/assets/hero/selected-01-villa.jpg'],
      ['DEMO-RENT-001', '/assets/hero/country-estate.webp'],
      ['DEMO-APT-001', '/assets/categories/apartments-500w.jpg'],
      ['DEMO-PLOT-001', '/assets/categories/land-720w.jpg'],
      ['DEMO-OFFICE-001', '/assets/categories/commercial-422w.jpg'],
      ['DEMO-FARM-001', '/assets/categories/farms-720w.jpg'],
      ['DEMO-ESTATE-001', '/assets/categories/estates-500w.jpg'],
    ]);
    const leadImages = [...expectedImages].map(([reference, expectedPath]) => {
      const property = demoProperties.find((item) => item.reference === reference);
      expect(property, `missing ${reference} fixture`).toBeDefined();
      expect(property!.images[0]?.storage_path).toBe(expectedPath);
      return property!.images[0]?.storage_path;
    });

    expect(new Set(leadImages).size).toBe(expectedImages.size);
  });
});
