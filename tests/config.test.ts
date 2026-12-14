import { describe, expect, it } from 'vitest';
import { readConfig } from '../src/config';

describe('runtime configuration', () => {
  const publicKey = `e30.${btoa(JSON.stringify({ role: 'anon', ref: 'gqeysaqfholtxkkbvemy' })).replace(/=/g, '')}.signature`;

  it('accepts public Supabase configuration', () => {
    expect(readConfig({ VITE_SUPABASE_URL: 'https://gqeysaqfholtxkkbvemy.supabase.co', VITE_SUPABASE_ANON_KEY: publicKey, VITE_SITE_URL: 'https://example.com' })).toMatchObject({ VITE_SUPABASE_URL: 'https://gqeysaqfholtxkkbvemy.supabase.co' });
  });
  it('rejects missing or malformed configuration', () => {
    expect(readConfig({ VITE_SUPABASE_URL: 'not-a-url', VITE_SUPABASE_ANON_KEY: 'short' })).toBeNull();
  });
  it('rejects a different Supabase project and privileged browser keys', () => {
    expect(readConfig({ VITE_SUPABASE_URL: 'https://other-project.supabase.co', VITE_SUPABASE_ANON_KEY: publicKey })).toBeNull();
    const serviceKey = `e30.${btoa(JSON.stringify({ role: 'service_role' })).replace(/=/g, '')}.signature`;
    expect(readConfig({ VITE_SUPABASE_URL: 'https://gqeysaqfholtxkkbvemy.supabase.co', VITE_SUPABASE_ANON_KEY: serviceKey })).toBeNull();
    expect(readConfig({ VITE_SUPABASE_URL: 'https://gqeysaqfholtxkkbvemy.supabase.co', VITE_SUPABASE_ANON_KEY: 'sb_secret_do-not-use' })).toBeNull();
  });
  it('accepts an explicitly configured isolated staging project only with its own public key', () => {
    const stagingRef = 'abcdefghijklmnopqrst';
    const stagingKey = `e30.${btoa(JSON.stringify({ role: 'anon', ref: stagingRef })).replace(/=/g, '')}.signature`;
    const staging = { VITE_SUPABASE_URL: `https://${stagingRef}.supabase.co`, VITE_SUPABASE_PROJECT_REF: stagingRef, VITE_SUPABASE_ANON_KEY: stagingKey };
    expect(readConfig(staging)).toMatchObject(staging);
    expect(readConfig({ ...staging, VITE_SUPABASE_ANON_KEY: publicKey })).toBeNull();
  });
  it('accepts only the designated synthetic test endpoint and public test key', () => {
    const synthetic = {
      VITE_SUPABASE_URL: 'https://hilltop-test.invalid',
      VITE_SUPABASE_ANON_KEY: 'synthetic-public-test-key-only',
      VITE_SITE_URL: 'http://127.0.0.1:4176',
    };
    expect(readConfig(synthetic)).toMatchObject({ VITE_SUPABASE_URL: synthetic.VITE_SUPABASE_URL });
    expect(readConfig({ ...synthetic, VITE_SUPABASE_ANON_KEY: 'other-synthetic-key' })).toBeNull();
    expect(readConfig({ ...synthetic, VITE_SUPABASE_URL: 'https://other.invalid' })).toBeNull();
  });
});
