import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const origin = 'http://127.0.0.1:54321';
if (process.env.HILLTOP_CI_LOCAL_STACK !== '1' || process.env.SUPABASE_ACCESS_TOKEN ||
    process.env.SUPABASE_DB_PASSWORD || process.env.HILLTOP_PUBLICATION_GATE !== '0' ||
    process.env.VITE_SUPABASE_URL || process.env.RELEASE_SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('CI local stack isolation precondition failed');
}

async function health(path) {
  const response = await fetch(`${origin}${path}`, { signal: AbortSignal.timeout(10000) });
  assert.ok(response.status < 500, `${path} is unavailable`);
}

await health('/auth/v1/health');
await health('/rest/v1/');
await health('/storage/v1/status');
if (process.argv[2] === 'health') {
  console.log('Local Auth, REST and Storage services responded.');
  process.exit(0);
}
if (process.argv[2] !== 'smoke') throw new Error('Expected health or smoke');

const serviceKey = process.env.SERVICE_ROLE_KEY;
const anonKey = process.env.ANON_KEY;
assert.ok(serviceKey && anonKey && serviceKey !== anonKey, 'Local service keys are required');
const service = createClient(origin, serviceKey, { auth: { persistSession: false } });
const anon = createClient(origin, anonKey, { auth: { persistSession: false } });
const sessionClient = createClient(origin, anonKey, { auth: { persistSession: false } });
const stamp = randomUUID().slice(0, 8);
const email = `ci-admin-${stamp}@example.invalid`;
const password = `Ci-only-${randomUUID()}!`;
const created = await service.auth.admin.createUser({ email, password, email_confirm: true,
  user_metadata: { full_name: 'Synthetic CI Admin' } });
assert.ifError(created.error);
const userId = created.data.user?.id;
assert.ok(userId);
const elevated = await service.from('profiles').update({ role: 'admin' }).eq('id', userId);
assert.ifError(elevated.error);
const signedIn = await sessionClient.auth.signInWithPassword({ email, password });
assert.ifError(signedIn.error);
assert.ok(signedIn.data.session?.access_token);

const ref = `CI-PLOT-${stamp.toUpperCase()}`;
const slug = `ci-synthetic-plot-${stamp}`;
const inserted = await service.from('properties').insert({ reference: ref, slug,
  title: '[SYNTHETIC CI] Property', summary: 'Temporary isolated test property',
  description: 'No real listing or customer data.', listing_type: 'sale', status: 'draft',
  created_by: userId }).select('id').single();
assert.ifError(inserted.error);
const propertyId = inserted.data.id;
const photo = await readFile('.staging-cli/ci-local/fixtures/staging-house-front.jpg');
const storagePath = `ci-synthetic/${propertyId}/front.jpg`;
const uploaded = await service.storage.from('property-media').upload(storagePath, photo,
  { contentType: 'image/jpeg', upsert: false });
assert.ifError(uploaded.error);
const image = await service.from('property_images').insert({ property_id: propertyId,
  storage_path: storagePath, alt_text: 'Synthetic CI property illustration',
  is_primary: true });
assert.ifError(image.error);
const stored = await service.storage.from('property-media').download(storagePath);
assert.ifError(stored.error);
assert.equal((await stored.data.arrayBuffer()).byteLength, photo.byteLength);
const publicRow = await anon.from('properties').select('id').eq('id', propertyId);
assert.ifError(publicRow.error);
assert.equal(publicRow.data.length, 0, 'A draft must not be publicly readable');
const publicFile = await anon.storage.from('property-media').download(storagePath);
assert.ok(publicFile.error, 'A draft photo must not be publicly downloadable');
console.log('Synthetic Auth sign-in, draft property, photo upload, REST RLS and Storage denial passed.');
