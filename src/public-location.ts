/** Public map points are rounded to a neighbourhood-scale location. */
export function publicApproximateCoordinates(
  latitude: number | null,
  longitude: number | null,
): [number, number] | null {
  if (latitude === null || longitude === null ||
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return [Number(latitude.toFixed(2)), Number(longitude.toFixed(2))];
}
