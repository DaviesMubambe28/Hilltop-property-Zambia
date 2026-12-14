import { z } from 'zod';

const schema = z.object({
  VITE_SUPABASE_URL: z.string().url(),
  VITE_SUPABASE_ANON_KEY: z.string().min(20),
  VITE_SUPABASE_PROJECT_REF: z.string().regex(/^[a-z0-9]{20}$/).optional(),
  VITE_SITE_URL: z.string().url().optional(),
  VITE_WHATSAPP_NUMBER: z.string().regex(/^\d{8,15}$/).optional().or(z.literal('')),
  VITE_GA_MEASUREMENT_ID: z.string().optional(),
});

export type AppConfig = z.infer<typeof schema>;
const expectedProjectRef = 'gqeysaqfholtxkkbvemy';

function isPublicSupabaseKey(value: string, expectedRef: string): boolean {
  if (value.startsWith('sb_secret_')) return false;
  const parts = value.split('.');
  if (parts.length !== 3) return value.startsWith('sb_publishable_');
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as {
      role?: string;
      ref?: string;
    };
    return payload.role === 'anon' && (!payload.ref || payload.ref === expectedRef);
  } catch {
    return false;
  }
}

export function readConfig(environment: Record<string, string | undefined> = import.meta.env): AppConfig | null {
  const result = schema.safeParse(environment);
  if (!result.success) return null;
  const url = new URL(result.data.VITE_SUPABASE_URL);
  const projectRef = result.data.VITE_SUPABASE_PROJECT_REF ?? expectedProjectRef;
  if (url.hostname.endsWith('.supabase.co') &&
      (url.protocol !== 'https:' || url.hostname !== `${projectRef}.supabase.co`)) return null;
  const isSyntheticTestConfig = import.meta.env.DEV &&
    result.data.VITE_SUPABASE_URL === 'https://hilltop-test.invalid' &&
    result.data.VITE_SUPABASE_ANON_KEY === 'synthetic-public-test-key-only';
  if (!isSyntheticTestConfig && !isPublicSupabaseKey(result.data.VITE_SUPABASE_ANON_KEY, projectRef)) return null;
  return result.data;
}

export const config = readConfig();
