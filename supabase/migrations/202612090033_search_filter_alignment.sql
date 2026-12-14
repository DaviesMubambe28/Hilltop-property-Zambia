-- Keep all catalogue categories on one search contract. This preserves the
-- v2 signature for existing clients and introduces an array of taxonomy IDs.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION public.search_property_ids_v3(
  p_query text DEFAULT NULL, p_location_id uuid DEFAULT NULL, p_province text DEFAULT NULL,
  p_city_id uuid DEFAULT NULL, p_neighborhood_id uuid DEFAULT NULL,
  p_property_type_id uuid DEFAULT NULL, p_property_type_ids uuid[] DEFAULT NULL,
  p_listing_type public.listing_type DEFAULT NULL, p_currency char(3) DEFAULT NULL,
  p_min_price numeric DEFAULT NULL, p_max_price numeric DEFAULT NULL,
  p_bedrooms integer DEFAULT NULL, p_bathrooms integer DEFAULT NULL,
  p_min_land_size_sqm numeric DEFAULT NULL, p_min_floor_size numeric DEFAULT NULL,
  p_furnished_status text DEFAULT NULL, p_condition text DEFAULT NULL,
  p_verification_status text DEFAULT NULL, p_amenities text[] DEFAULT '{}',
  p_sort text DEFAULT 'newest', p_limit integer DEFAULT 8, p_offset integer DEFAULT 0
) RETURNS TABLE(property_id uuid, total_count bigint)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT p.id, count(*) OVER ()
  FROM public.properties p
  LEFT JOIN public.locations location ON location.id = p.location_id
  WHERE p.status = 'published' AND p.review_status = 'published' AND p.is_available
    AND (p_currency IS NULL OR p.currency = p_currency)
    AND (p_min_price IS NULL OR p.price >= p_min_price)
    AND (p_max_price IS NULL OR p.price <= p_max_price)
    AND (p_min_land_size_sqm IS NULL OR public.land_area_sqm(p.land_size, p.land_unit) >= p_min_land_size_sqm)
    AND (p_min_floor_size IS NULL OR p.floor_size >= p_min_floor_size)
    AND (p_location_id IS NULL OR p.location_id = p_location_id)
    AND (p_property_type_id IS NULL OR p.property_type_id = p_property_type_id)
    AND (p_property_type_ids IS NULL OR p.property_type_id = ANY(p_property_type_ids))
    AND (p_listing_type IS NULL OR p.listing_type = p_listing_type)
    AND (p_province IS NULL OR lower(location.province) = lower(p_province))
    AND (p_city_id IS NULL OR coalesce(location.parent_id, location.id) = p_city_id)
    AND (p_neighborhood_id IS NULL OR location.id = p_neighborhood_id)
    AND (p_bedrooms IS NULL OR p.bedrooms >= p_bedrooms)
    AND (p_bathrooms IS NULL OR p.bathrooms >= p_bathrooms)
    AND (p_furnished_status IS NULL OR p.furnished_status = p_furnished_status)
    AND (p_condition IS NULL OR p.condition = p_condition)
    AND (p_verification_status IS NULL OR p.verification_status = p_verification_status)
    AND (p_query IS NULL OR btrim(p_query) = '' OR lower(p.reference) = lower(btrim(p_query))
         OR p.search_document @@ websearch_to_tsquery('english', p_query))
    AND NOT EXISTS (
      SELECT 1 FROM unnest(coalesce(p_amenities, '{}')) required_slug
      WHERE NOT EXISTS (
        SELECT 1 FROM public.property_amenities pa
        JOIN public.amenities amenity ON amenity.id = pa.amenity_id
        WHERE pa.property_id = p.id AND amenity.slug = required_slug
      )
    )
  ORDER BY
    CASE WHEN p_sort = 'priceAsc' THEN p.price END ASC NULLS LAST,
    CASE WHEN p_sort = 'priceDesc' THEN p.price END DESC NULLS LAST,
    CASE WHEN p_sort = 'sizeDesc' THEN public.land_area_sqm(p.land_size, p.land_unit) END DESC NULLS LAST,
    CASE WHEN p_sort = 'newest' OR p_sort NOT IN ('priceAsc','priceDesc','sizeDesc') THEN p.published_at END DESC NULLS LAST,
    p.id
  LIMIT least(greatest(p_limit, 1), 50) OFFSET greatest(p_offset, 0)
$$;

REVOKE ALL ON FUNCTION public.search_property_ids_v3(text,uuid,text,uuid,uuid,uuid,uuid[],public.listing_type,char(3),numeric,numeric,integer,integer,numeric,numeric,text,text,text,text[],text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_property_ids_v3(text,uuid,text,uuid,uuid,uuid,uuid[],public.listing_type,char(3),numeric,numeric,integer,integer,numeric,numeric,text,text,text,text[],text,integer,integer) TO anon, authenticated;
COMMIT;
