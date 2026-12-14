import type { Property } from './types';

export const HOMEPAGE_COLLECTION_LIMIT = 9;
export const LAND_FARM_SLUGS = ['plot', 'land', 'vacant-land', 'farm', 'farmland', 'agricultural-land', 'estate'] as const;

export type HomepageCollectionView = 'featured' | 'sale' | 'rent' | 'land';

export function selectHomepageCollection(properties: readonly Property[], view: HomepageCollectionView): Property[] {
  const seen = new Set<string>();
  return properties.filter(property => {
    if (!property.is_available || seen.has(property.id)) return false;
    const matches = view === 'featured' ? property.is_featured
      : view === 'land' ? LAND_FARM_SLUGS.includes(property.property_type?.slug as typeof LAND_FARM_SLUGS[number])
        : property.listing_type === view;
    if (matches) seen.add(property.id);
    return matches;
  }).slice(0, HOMEPAGE_COLLECTION_LIMIT);
}
