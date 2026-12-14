import { beforeEach, expect, it, vi } from 'vitest';

const signed = vi.hoisted(() => vi.fn());
vi.mock('../src/supabase', () => ({
  requireSupabase: () => ({ storage: { from: () => ({ createSignedUrl: signed }) } }),
}));
vi.mock('../src/services/property-media', () => ({
  resolvePropertyImage: async (path: string) => `/legacy/${path}`,
}));

import { resolveAgentPhoto } from '../src/services/agent-photo';

beforeEach(() => signed.mockReset());

it('requests a short lived signed URL for a stored agent avatar', async () => {
  const path = 'avatars/20000000-0000-4000-8000-000000000005/30000000-0000-4000-8000-000000000005.webp';
  signed.mockResolvedValue({ data: { signedUrl: 'https://example.invalid/signed-avatar' }, error: null });
  expect(await resolveAgentPhoto(path)).toBe('https://example.invalid/signed-avatar');
  expect(signed).toHaveBeenCalledWith(path, 300);
});

it('rejects malformed avatar paths before requesting storage', async () => {
  await expect(resolveAgentPhoto('avatars/../private.png')).rejects.toThrow('Invalid agent photograph path');
  expect(signed).not.toHaveBeenCalled();
});

it('keeps a historic property-media photograph when no avatar object exists', async () => {
  const path = 'avatars/20000000-0000-4000-8000-000000000005/30000000-0000-4000-8000-000000000005.webp';
  signed.mockResolvedValue({ data: null, error: { message: 'not found' } });
  expect(await resolveAgentPhoto(path)).toBe(`/legacy/${path}`);
});
