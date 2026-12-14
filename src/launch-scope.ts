// Unverified operations are available only in the explicitly enabled synthetic test workspace.
// This is a UI release boundary, not an authorization mechanism.
export function staffPreviewAllowed(url: unknown, key: unknown, enabled: unknown): boolean {
  return url === 'https://hilltop-test.invalid' && key === 'synthetic-public-test-key-only' && enabled === 'true';
}
export const staffPreview = import.meta.env.DEV && staffPreviewAllowed(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, import.meta.env.VITE_STAFF_PREVIEW);
export const staffDeferredMessage = 'This feature is reserved for a later release, after database and security verification.';
export function branchValue(previous: string | null, lookupAvailable: boolean, submitted: FormDataEntryValue | null): string | null {
  return lookupAvailable ? String(submitted ?? '').trim() || null : previous;
}
