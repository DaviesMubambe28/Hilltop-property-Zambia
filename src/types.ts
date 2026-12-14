export type ListingType = 'sale' | 'rent' | 'investment';
export type VerificationLevel = 'owner_confirmed' | 'documents_checked' | 'inspected_by_hilltop';

export interface Property {
  id: string;
  reference: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  listing_type: ListingType;
  price: number | null;
  price_period: string | null;
  currency: string;
  bedrooms: number | null;
  bathrooms: number | null;
  parking_spaces?: number | null;
  land_size: number | null;
  land_unit: string | null;
  floor_size: number | null;
  furnished_status: 'furnished' | 'unfurnished' | 'part-furnished' | null;
  condition: 'new' | 'excellent' | 'good' | 'renovation' | null;
  verification_status: 'unverified' | 'pending' | 'verified' | 'rejected';
  verification_level?: VerificationLevel;
  is_available: boolean;
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  is_featured: boolean;
  show_on_homepage: boolean;
  published_at?: string | null;
  updated_at?: string | null;
  location: { name: string; slug: string; latitude?: number | null; longitude?: number | null } | null;
  property_type: { name: string; slug: string } | null;
  agent: { name: string; title?: string | null; phone: string | null; email: string | null; photo_path?: string | null; public_card_visible?: boolean } | null;
  images: Array<{ storage_path: string; alt_text: string; is_primary: boolean; position: number }>;
  amenities: Array<{ amenity: { name: string; slug: string } | null }>;
}

export interface SearchFilters {
  query?: string;
  locationId?: string;
  province?: string;
  cityId?: string;
  neighborhoodId?: string;
  propertyTypeId?: string;
  /** Canonical property-type slug used by shareable category destinations. */
  propertyTypeSlug?: string;
  listingType?: ListingType;
  allListingTypes?: boolean;
  minPrice?: number;
  maxPrice?: number;
  currency?: 'ZMW'|'USD';
  invalidCurrency?: boolean;
  missingPriceCurrency?: boolean;
  invalidPriceRange?: boolean;
  bedrooms?: number;
  bathrooms?: number;
  minLandSize?: number;
  minFloorSize?: number;
  furnishedStatus?: 'furnished' | 'unfurnished' | 'part-furnished';
  condition?: 'new' | 'excellent' | 'good' | 'renovation';
  verificationStatus?: 'unverified' | 'pending' | 'verified';
  amenities?: string[];
  sort?: 'newest' | 'priceAsc' | 'priceDesc' | 'sizeDesc';
  page: number;
  pageSize: number;
}

export interface EnquiryInput {
  type: 'property' | 'general' | 'viewing' | 'valuation';
  propertyId?: string;
  name: string;
  email: string;
  phone?: string;
  message: string;
  preferredDate?: string;
  consent: boolean;
  idempotencyKey: string;
  website?: string;
}

export interface ViewingRequestInput {
  propertyId: string;
  name: string;
  email: string;
  phone?: string;
  preferredStart: string;
  mode: 'physical' | 'virtual';
  consent: boolean;
  idempotencyKey: string;
  website?: string;
}
