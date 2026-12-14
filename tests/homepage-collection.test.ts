import { describe, expect, it } from 'vitest';
import { demoProperties } from '../src/demo-catalogue';
import { HOMEPAGE_COLLECTION_LIMIT, LAND_FARM_SLUGS, selectHomepageCollection } from '../src/homepage-collection';

const sale = demoProperties.find(property => property.listing_type === 'sale' && property.property_type?.slug === 'house')!;
const rent = demoProperties.find(property => property.listing_type === 'rent')!;
const farm = demoProperties.find(property => property.property_type?.slug === 'farm')!;

describe('homepage collection', () => {
  it('shows zero, two, three and at most nine unique matching properties', () => {
    for (const count of [0, 2, 3, 9, 12]) {
      const items = Array.from({ length: count }, (_, index) => ({ ...sale, id: `sale-${index}` }));
      const selected = selectHomepageCollection(items, 'sale');
      expect(selected).toHaveLength(Math.min(count, HOMEPAGE_COLLECTION_LIMIT));
      expect(new Set(selected.map(property => property.id)).size).toBe(selected.length);
    }
  });

  it('does not relabel ordinary properties as featured or include unrelated tabs', () => {
    const items = [sale, rent, farm, { ...sale, id: sale.id }, { ...rent, id: 'unavailable', is_available: false }];
    expect(selectHomepageCollection(items, 'featured').every(property => property.is_featured)).toBe(true);
    expect(selectHomepageCollection(items, 'rent').every(property => property.listing_type === 'rent')).toBe(true);
    expect(selectHomepageCollection(items, 'land').every(property => LAND_FARM_SLUGS.some(slug => slug === property.property_type?.slug))).toBe(true);
    expect(selectHomepageCollection([{ ...farm, id: 'farmland', property_type: { name: 'Farmland', slug: 'farmland' } }], 'land')).toHaveLength(1);
    expect(selectHomepageCollection(items, 'sale').filter(property => property.id === sale.id)).toHaveLength(1);
  });
});
