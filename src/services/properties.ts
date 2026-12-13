import { requireSupabase } from '../supabase';
import type { Property, SearchFilters } from '../types';
import { persistedSearchFilters, samePersistedSearch, savedSearchName, SearchAlertAccessError } from '../saved-searches';
import { currentProfile } from './auth';
import { dataFailureMessage, reportDataFailure } from '../data-errors';
import { canDisplayPublishedProperty } from '../property-completeness';
import { HOMEPAGE_COLLECTION_LIMIT, LAND_FARM_SLUGS } from '../homepage-collection';

// Exact property coordinates and street addresses must never enter a public response.
// Location coordinates are shared neighbourhood points, subject to staging signoff.
const select = `id,reference,slug,title,summary,description,listing_type,price,price_period,currency,bedrooms,bathrooms,parking_spaces,land_size,land_unit,floor_size,furnished_status,condition,verification_status,is_available,is_featured,show_on_homepage,published_at,updated_at,
  location:locations(name,slug,latitude,longitude),property_type:property_types(name,slug),agent:agents(name,title,phone,email,photo_path,public_card_visible),images:property_images(storage_path,alt_text,is_primary,position),amenities:property_amenities(amenity:amenities(name,slug))`;

function hidePrivateAgent(property: Property): Property {
  return property.agent?.public_card_visible === false ? { ...property, agent: null } : property;
}

export async function listProperties(filters: SearchFilters): Promise<{ data: Property[]; total: number }> {
  if (filters.invalidCurrency) throw new Error('Choose a supported currency: ZMW or USD.');
  if (filters.missingPriceCurrency) throw new Error('Choose ZMW or USD before applying a minimum or maximum price.');
  if (filters.invalidPriceRange) throw new Error('Minimum price cannot exceed maximum price.');
  const client = requireSupabase();
  let propertyTypeId = filters.propertyTypeId;
  const landFarmTypeIdsForSearch = filters.propertyTypeSlug === 'land-farms' ? await landFarmTypeIds() : null;
  if (landFarmTypeIdsForSearch && !landFarmTypeIdsForSearch.length) return { data: [], total: 0 };
  if (!propertyTypeId && filters.propertyTypeSlug && !landFarmTypeIdsForSearch) {
    const typeResult = await client.from('property_types').select('id').eq('slug', filters.propertyTypeSlug).maybeSingle();
    if (typeResult.error) {
      reportDataFailure('property category', typeResult);
      throw new Error(dataFailureMessage('property category', typeResult));
    }
    propertyTypeId = typeResult.data?.id;
    if (!propertyTypeId) return { data: [], total: 0 };
  }
  const offset = (filters.page - 1) * filters.pageSize;
  const hasPriceOperation = filters.minPrice !== undefined || filters.maxPrice !== undefined
    || filters.sort === 'priceAsc' || filters.sort === 'priceDesc';
  const matched = await client.rpc('search_property_ids_v3', {
    p_query: filters.query ?? null, p_location_id: filters.locationId ?? null, p_province: filters.province ?? null,
    p_city_id: filters.cityId ?? null, p_neighborhood_id: filters.neighborhoodId ?? null,
    p_property_type_id: propertyTypeId ?? null, p_property_type_ids: landFarmTypeIdsForSearch,
    p_listing_type: filters.listingType ?? null,
    p_currency: filters.currency ?? (hasPriceOperation ? 'ZMW' : null), p_min_price: filters.minPrice ?? null, p_max_price: filters.maxPrice ?? null,
    p_bedrooms: filters.bedrooms ?? null, p_bathrooms: filters.bathrooms ?? null,
    p_min_land_size_sqm: filters.minLandSize ?? null, p_min_floor_size: filters.minFloorSize ?? null,
    p_furnished_status: filters.furnishedStatus ?? null, p_condition: filters.condition ?? null,
    p_verification_status: filters.verificationStatus ?? null, p_amenities: filters.amenities ?? [],
    p_sort: filters.sort ?? 'newest', p_limit: filters.pageSize, p_offset: offset,
  });
  if (matched.error) {
    reportDataFailure('property search', matched);
    throw new Error(dataFailureMessage('property search', matched));
  }
  const rows = (matched.data ?? []) as Array<{ property_id: string; total_count: number }>;
  if (!rows.length) return { data: [], total: 0 };
  const ids = rows.map((row) => row.property_id);
  const result = await client.from('properties').select(select).in('id', ids)
    .eq('status', 'published').eq('is_available', true);
  if (result.error) {
    reportDataFailure('catalogue properties', result);
    throw new Error(dataFailureMessage('catalogue properties', result));
  }
  const propertyRows = ((result.data ?? []) as unknown as Property[]).filter(canDisplayPublishedProperty).map(hidePrivateAgent);
  const byId = new Map(propertyRows.map((property) => [property.id, property]));
  return { data: ids.map((id) => byId.get(id)).filter((property): property is Property => Boolean(property)), total: Number(rows[0].total_count) };
}

async function landFarmTypeIds(): Promise<string[]> {
  const result = await requireSupabase().from('property_types').select('id').in('slug', [...LAND_FARM_SLUGS]);
  if (result.error) {
    reportDataFailure('land and farm categories', result);
    throw new Error(dataFailureMessage('land and farm categories', result));
  }
  return (result.data ?? []).map(type => type.id);
}

export async function listFeaturedProperties(limit = HOMEPAGE_COLLECTION_LIMIT): Promise<Property[]> {
  const client = requireSupabase();
  const result = await client
    .from('properties')
    .select(select)
    .eq('status', 'published')
    .eq('is_available', true)
    .eq('is_featured', true)
    .order('slug', { ascending: true })
    .limit(limit * 3);
  if (result.error) {
    reportDataFailure('featured properties', result);
    throw new Error(dataFailureMessage('featured properties', result));
  }
  return ((result.data ?? []) as unknown as Property[]).filter(canDisplayPublishedProperty).map(hidePrivateAgent).slice(0, limit);
}

/** Query the whole land and farm taxonomy before limiting, so neither type crowds out the other. */
export async function listLandFarmProperties(limit = HOMEPAGE_COLLECTION_LIMIT): Promise<Property[]> {
  const client = requireSupabase();
  const ids = await landFarmTypeIds();
  if (!ids.length) return [];
  const result = await client.from('properties').select(select)
    .eq('status', 'published').eq('is_available', true)
    .in('property_type_id', ids)
    .order('published_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(limit * 3);
  if (result.error) {
    reportDataFailure('land and farm properties', result);
    throw new Error(dataFailureMessage('land and farm properties', result));
  }
  return ((result.data ?? []) as unknown as Property[]).filter(canDisplayPublishedProperty).map(hidePrivateAgent).slice(0, limit);
}

export async function listMainHomepageProperties(limit = 6): Promise<Property[]> {
  const client = requireSupabase();
  const result = await client
    .from('properties')
    .select(select)
    .eq('status', 'published')
    .eq('review_status', 'published')
    .eq('is_available', true)
    .eq('show_on_homepage', true)
    .order('published_at', { ascending: false })
    .limit(limit);
  if (result.error) {
    reportDataFailure('main homepage properties', result);
    throw new Error(dataFailureMessage('main homepage properties', result));
  }
  return ((result.data ?? []) as unknown as Property[]).filter(canDisplayPublishedProperty).map(hidePrivateAgent);
}

export function listLocations() {
  return requireSupabase().from('locations').select('id,name,province,parent_id')
    .eq('is_published', true).order('name');
}

export function listPropertyTypes() {
  return requireSupabase().from('property_types').select('id,name,slug').order('name');
}

export async function listPublishedPropertyTypeSlugs(): Promise<string[]> {
  const client = requireSupabase();
  const result = await client
    .from('properties')
    .select('property_type:property_types(slug)')
    .eq('status', 'published')
    .eq('is_available', true);
  if (result.error) {
    reportDataFailure('category counts', result);
    throw new Error(dataFailureMessage('category counts', result));
  }
  return (result.data ?? []).map((row: unknown) => {
    const value = row as { property_type?: { slug?: string } | null };
    return value.property_type?.slug ?? '';
  }).filter(Boolean);
}

export { resolvePropertyImage as imageUrl } from './property-media';

export async function toggleSaved(propertyId: string): Promise<boolean> {
  const client = requireSupabase();
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) throw new Error('Sign in to save properties.');
  const user = userData.user;
  const existing = await client.from('saved_properties').select('property_id')
    .eq('user_id', user.id).eq('property_id', propertyId).maybeSingle();
  if (existing.error) throw new Error('Saved state could not be verified.');
  if (existing.data) {
    const removed = await client.from('saved_properties').delete()
      .eq('user_id', user.id).eq('property_id', propertyId).select('property_id').maybeSingle();
    if (removed.error || !removed.data) throw new Error('Property could not be removed.');
    return false;
  }
  const inserted = await client.from('saved_properties').insert({ user_id: user.id, property_id: propertyId })
    .select('property_id').single();
  if (inserted.error || !inserted.data) throw new Error('Property could not be saved.');
  return true;
}

export async function recordPropertyView(propertyId: string): Promise<void> {
  const { error } = await requireSupabase().functions.invoke('track-property-view', { body: { propertyId } });
  if (error) throw new Error(error.message);
}

export async function getPropertyBySlug(slug: string): Promise<Property | null> {
  const result = await requireSupabase().from('properties').select(select).eq('slug', slug).eq('status', 'published').eq('is_available', true).maybeSingle();
  if (result.error) throw new Error(result.error.message);
  const property = result.data as unknown as Property | null;
  return property && canDisplayPublishedProperty(property) ? hidePrivateAgent(property) : null;
}

export async function listSimilarProperties(property: Property): Promise<Property[]> {
  const relatedSelect = property.property_type?.slug ? select.replace('property_type:property_types(name,slug)', 'property_type:property_types!inner(name,slug)') : select;
  let query = requireSupabase().from('properties').select(relatedSelect).eq('status', 'published').eq('is_available', true).neq('id', property.id).eq('listing_type', property.listing_type);
  if (property.property_type?.slug) query = query.eq('property_type.slug', property.property_type.slug);
  const result = await query.limit(3);
  if (result.error) throw new Error(result.error.message);
  return ((result.data ?? []) as unknown as Property[]).filter(canDisplayPublishedProperty).map(hidePrivateAgent);
}

export async function getPropertiesBySlugs(slugs: string[]): Promise<Property[]> {
  if (!slugs.length) return [];
  const result = await requireSupabase().from('properties').select(select).in('slug', slugs).eq('status', 'published').eq('is_available', true);
  if (result.error) throw new Error(result.error.message);
  const rows = ((result.data ?? []) as unknown as Property[]).filter(canDisplayPublishedProperty).map(hidePrivateAgent);
  const bySlug = new Map(rows.map((property) => [property.slug, property]));
  return slugs.map((slug) => bySlug.get(slug)).filter((property): property is Property => Boolean(property));
}

export async function savePropertySearch(name:string,filters:SearchFilters):Promise<void>{
  if(filters.invalidCurrency)throw new Error('Choose a supported currency: ZMW or USD.');
  if(filters.invalidPriceRange)throw new Error('Minimum price cannot exceed maximum price.');
  const client=requireSupabase();
  const verified=await currentProfile();
  if(!verified)throw new SearchAlertAccessError('unauthenticated');
  if(!verified.profile.is_active)throw new SearchAlertAccessError('inactive');
  const normalized=persistedSearchFilters(filters);
  const normalizedName=savedSearchName(name);
  const existing=await client.from('saved_searches').select('id,user_id,name,filters,alert_enabled')
    .eq('user_id',verified.user.id).eq('name',normalizedName).limit(50);
  if(existing.error)throw new Error('Existing alerts could not be checked. Please retry.');
  const matching=(existing.data??[]).find(row=>samePersistedSearch(row.filters,normalized));
  if(matching){
    if(matching.user_id!==verified.user.id)throw new Error('Alert ownership could not be confirmed.');
    if(matching.alert_enabled)return;
    const resumed=await client.from('saved_searches').update({alert_enabled:true,last_checked_at:new Date().toISOString()})
      .eq('id',matching.id).eq('user_id',verified.user.id).select('id,user_id,alert_enabled').single();
    if(resumed.error||!resumed.data||resumed.data.user_id!==verified.user.id||!resumed.data.alert_enabled){
      throw new Error('Alert activation could not be confirmed. Please retry.');
    }
    return;
  }
  const inserted=await client.from('saved_searches').insert({
    user_id:verified.user.id,name:normalizedName,filters:normalized,alert_enabled:true,last_checked_at:new Date().toISOString(),
  }).select('id,user_id,alert_enabled').single();
  if(inserted.error||!inserted.data||inserted.data.user_id!==verified.user.id||inserted.data.alert_enabled!==true){
    throw new Error('Alert creation could not be confirmed. Please retry.');
  }
}
