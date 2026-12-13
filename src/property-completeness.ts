export interface PropertyPhotoRecord {
  storage_path: string | null;
  is_primary: boolean;
}

export interface CompletenessListing {
  reference?: string | null;
  title?: string | null;
  listing_type?: string | null;
  property_type?: { name?: string | null; slug?: string | null } | null;
  price?: number | null;
  currency?: string | null;
  price_period?: string | null;
  location?: { name?: string | null; slug?: string | null } | null;
  address?: string | null;
  description?: string | null;
  summary?: string | null;
  agent?: { name?: string | null; phone?: string | null; email?: string | null } | null;
  images?: PropertyPhotoRecord[] | null;
  latitude?: number | null;
  longitude?: number | null;
  verification_status?: string | null;
  verification_level?: string | null;
}

export interface CompletenessResult {
  publishable: boolean;
  score: number;
  missing: string[];
  warnings: string[];
}

export function validateListingCompleteness(
  listing: CompletenessListing,
  options: { recommendMapAndVerification?: boolean } = {},
): CompletenessResult {
  const missing: string[] = [];
  const warnings: string[] = [];
  const text = (value: string | null | undefined) => Boolean(value?.trim());
  const validPrimary = hasValidPrimaryPhoto(listing.images);
  const priceProvided = listing.price === null
    ? true
    : typeof listing.price === 'number' && Number.isFinite(listing.price) && listing.price >= 0;

  if (!text(listing.title)) missing.push('Title');
  if (!text(listing.reference)) missing.push('Reference ID');
  if (!['sale', 'rent', 'investment'].includes(listing.listing_type || '')) missing.push('Purpose');
  if (!text(listing.property_type?.name) && !text(listing.property_type?.slug)) missing.push('Property type');
  if (!priceProvided) missing.push('Price or price-on-request flag');
  if (listing.price !== null && !text(listing.currency)) missing.push('Currency');
  if (!text(listing.location?.name)) missing.push('Location');
  if (!validPrimary) missing.push('At least 1 valid image');
  const description = (listing.description || listing.summary || '').trim();
  if (description.length < 20) missing.push('Description of at least 20 characters');
  if (!text(listing.agent?.phone) && !text(listing.agent?.email)) missing.push('Contact route');

  const images = listing.images?.filter(image =>
    text(image.storage_path) && !image.storage_path?.includes('..') && !image.storage_path?.includes('\\'),
  ) ?? [];
  if (images.length < 8) warnings.push('Fewer than 8 images');
  if (options.recommendMapAndVerification !== false) {
    if (listing.latitude === null || listing.longitude === null || listing.latitude === undefined || listing.longitude === undefined) {
      warnings.push('No map coordinates');
    }
    if (!listing.verification_status || listing.verification_status === 'unverified') warnings.push('No verification level');
  }

  const requiredCount = 10;
  const recommendedCount = options.recommendMapAndVerification === false ? 1 : 3;
  const score = Math.round(((requiredCount + recommendedCount - missing.length - warnings.length) /
    (requiredCount + recommendedCount)) * 100);
  return {
    publishable: missing.length === 0,
    score: Math.max(0, Math.min(100, score)),
    missing,
    warnings,
  };
}

export function hasValidPrimaryPhoto(images: PropertyPhotoRecord[] | null | undefined): boolean {
  return Boolean(images?.some(image =>
    image.is_primary &&
    Boolean(image.storage_path?.trim()) &&
    !image.storage_path?.includes('..') &&
    !image.storage_path?.includes('\\'),
  ));
}

/** Public browsing can use a known city, Hilltop's company enquiry route and
 * an honest missing-photo state. Authoring/publication requirements stay strict. */
export function canDisplayPublishedProperty(listing: CompletenessListing): boolean {
  const supportedFallbacks = new Set(['Contact route', 'At least 1 valid image']);
  return Boolean(listing.location?.name?.trim()) &&
    validateListingCompleteness(listing).missing.every(field => supportedFallbacks.has(field));
}
