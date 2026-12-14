import assert from 'node:assert/strict';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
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
if (!['smoke', 'claim-verified', 'finish-verified'].includes(process.argv[2]))
  throw new Error('Expected health, smoke, claim-verified or finish-verified');

const serviceKey = process.env.SERVICE_ROLE_KEY;
const anonKey = process.env.ANON_KEY;
assert.ok(serviceKey && anonKey && serviceKey !== anonKey, 'Local service keys are required');
const service = createClient(origin, serviceKey, { auth: { persistSession: false } });
const anon = createClient(origin, anonKey, { auth: { persistSession: false } });
const sessionClient = createClient(origin, anonKey, { auth: { persistSession: false } });
if (['claim-verified', 'finish-verified'].includes(process.argv[2])) {
  assert.ok(process.env.RUNNER_TEMP);
  assert.match(process.env.HILLTOP_RELEASE_TOKEN ?? '', /^[0-9a-f-]{36}$/i);
  const statePath = `${process.env.RUNNER_TEMP}/hilltop-ci-pending.json`;
  const state = JSON.parse(await readFile(statePath, 'utf8'));
  if (process.argv[2] === 'claim-verified') {
    const claimed = await service.rpc('release_claim_publications', {
      p_ids: [state.requestId], p_token: process.env.HILLTOP_RELEASE_TOKEN
    });
    assert.ifError(claimed.error);
    assert.equal(claimed.data, 1);
    console.log('Pending synthetic publication claimed for the isolated release build.');
    process.exit(0);
  }
  const manifest = JSON.parse(await readFile('dist/inventory-manifest.json', 'utf8'));
  assert.match(manifest.fingerprint, /^[a-f0-9]{64}$/);
  const pending = await service.from('property_publication_requests').select('state')
    .eq('id', state.requestId).single();
  assert.ifError(pending.error);
  assert.equal(pending.data.state, 'processing');
  const finished = await service.rpc('release_finish_publications', {
    p_ids: [state.requestId], p_token: process.env.HILLTOP_RELEASE_TOKEN,
    p_fingerprint: manifest.fingerprint
  });
  assert.ifError(finished.error);
  assert.equal(finished.data, 1);
  const visible = await anon.from('properties').select('id').eq('id', state.propertyId).single();
  assert.ifError(visible.error);
  assert.equal(visible.data.id, state.propertyId);
  await unlink(statePath);
  console.log('Emulator-verified synthetic page finalized through the local publication API.');
  process.exit(0);
}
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
const agentCreated = await service.auth.admin.createUser({
  email: `ci-agent-${stamp}@example.invalid`, password: `Ci-only-${randomUUID()}!`,
  email_confirm: true, user_metadata: { full_name: 'Synthetic CI Agent' }
});
assert.ifError(agentCreated.error);
const agentUserId = agentCreated.data.user?.id;
assert.ok(agentUserId);
assert.ifError((await service.from('profiles').update({ role: 'agent' }).eq('id', agentUserId)).error);
const agent = await service.from('agents').select('id').eq('profile_id', agentUserId).single();
assert.ifError(agent.error);
const type = await service.from('property_types').upsert({ name: 'Synthetic CI House',
  slug: `ci-house-${stamp}` }, { onConflict: 'slug' }).select('id').single();
const location = await service.from('locations').upsert({ name: 'Synthetic CI Area',
  slug: `ci-area-${stamp}`, province: 'Synthetic CI' }, { onConflict: 'slug' }).select('id').single();
assert.ifError(type.error);
assert.ifError(location.error);

const ref = `CI-PLOT-${stamp.toUpperCase()}`;
const slug = `ci-synthetic-plot-${stamp}`;
const inserted = await sessionClient.from('properties').insert({ reference: ref, slug,
  title: '[SYNTHETIC CI] Property', summary: 'Temporary isolated test property',
  description: 'This is a synthetic listing with no real property or customer data.',
  listing_type: 'sale', status: 'draft', property_type_id: type.data.id,
  location_id: location.data.id, agent_id: agent.data.id, price: 100000,
  created_by: userId }).select('id,updated_at').single();
assert.ifError(inserted.error);
const propertyId = inserted.data.id;
const photo = await readFile('.staging-cli/ci-local/fixtures/staging-house-front.jpg');
const storagePath = `${propertyId}/front.jpg`;
const uploaded = await sessionClient.storage.from('property-media').upload(storagePath, photo,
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

async function rpc(client, name, args = {}) {
  const result = await client.rpc(name, args);
  assert.ifError(result.error);
  return result.data;
}
assert.ifError((await service.from('property_release_control').update({ gate_active: true }).eq('singleton', true)).error);
const draft = await service.from('properties').select('updated_at').eq('id', propertyId).single();
assert.ifError(draft.error);
const request = await rpc(sessionClient, 'admin_request_property_publication', {
  p_property_id: propertyId, p_expected_updated_at: draft.data.updated_at,
  p_show_on_homepage: false, p_is_featured: false
});
assert.equal(request.kind, 'create');
const beforeRelease = await anon.from('properties').select('id').eq('id', propertyId);
assert.ifError(beforeRelease.error);
assert.equal(beforeRelease.data.length, 0, 'Approved listing is hidden until release verification');
const pending = await rpc(service, 'release_pending_publications');
assert.ok(pending.some(item => item.id === request.id));
let token = randomUUID();
assert.equal(await rpc(service, 'release_claim_publications', { p_ids: [request.id], p_token: token }), 1);
assert.equal(await rpc(service, 'release_fail_publications', {
  p_ids: [request.id], p_token: token, p_reason: 'Synthetic Hosting verification failure'
}), 1);
const failed = await service.from('property_publication_requests').select('state,attempt_count')
  .eq('id', request.id).single();
assert.ifError(failed.error);
assert.equal(failed.data.state, 'failed');
assert.equal(failed.data.attempt_count, 1);
const retried = await rpc(sessionClient, 'admin_retry_property_publication', { p_request_id: request.id });
assert.equal(retried.state, 'pending');
token = randomUUID();
assert.equal(await rpc(service, 'release_claim_publications', { p_ids: [request.id], p_token: token }), 1);
assert.equal(await rpc(service, 'release_finish_publications', {
  p_ids: [request.id], p_token: token, p_fingerprint: 'a'.repeat(64)
}), 1);
const released = await anon.from('properties').select('id,title,updated_at').eq('id', propertyId).single();
assert.ifError(released.error);
assert.equal(released.data.id, propertyId);
const publicPhoto = await anon.storage.from('property-media').download(storagePath);
assert.ifError(publicPhoto.error);

const newTitle = '[SYNTHETIC CI] Updated property';
const update = await rpc(sessionClient, 'admin_request_published_update', {
  p_property_id: propertyId, p_expected_updated_at: released.data.updated_at,
  p_changes: { reference: ref, slug, title: newTitle }, p_amenities: [],
  p_images: [{ path: storagePath, alt: 'Synthetic CI property illustration', primary: true }]
});
assert.equal(update.kind, 'update');
const oldPublic = await anon.from('properties').select('title').eq('id', propertyId).single();
assert.ifError(oldPublic.error);
assert.equal(oldPublic.data.title, released.data.title, 'Update stays staged until verification');
token = randomUUID();
assert.equal(await rpc(service, 'release_claim_publications', { p_ids: [update.id], p_token: token }), 1);
assert.equal(await rpc(service, 'release_finish_publications', {
  p_ids: [update.id], p_token: token, p_fingerprint: 'b'.repeat(64)
}), 1);
const updated = await anon.from('properties').select('title,updated_at').eq('id', propertyId).single();
assert.ifError(updated.error);
assert.equal(updated.data.title, newTitle);

const retirement = await rpc(sessionClient, 'admin_request_property_retirement', {
  p_property_id: propertyId, p_expected_updated_at: updated.data.updated_at, p_status: 'sold'
});
assert.equal(retirement.kind, 'retire');
token = randomUUID();
assert.equal(await rpc(service, 'release_claim_publications', { p_ids: [retirement.id], p_token: token }), 1);
assert.equal(await rpc(service, 'release_finish_publications', {
  p_ids: [retirement.id], p_token: token, p_fingerprint: 'c'.repeat(64)
}), 1);
const retired = await anon.from('properties').select('status,is_available').eq('id', propertyId).single();
assert.ifError(retired.error);
assert.equal(retired.data.status, 'sold');
assert.equal(retired.data.is_available, false);
console.log('Real local publication approval, claim, failure, retry, finalize, update and retirement passed.');

// Rehearse a Storage object restore using only the synthetic object and runner disk.
const backupPath = `${process.env.RUNNER_TEMP}/hilltop-ci-photo-backup.jpg`;
assert.ok(process.env.RUNNER_TEMP);
const digest = data => createHash('sha256').update(data).digest('hex');
await writeFile(backupPath, photo);
try {
  const removed = await service.storage.from('property-media').remove([storagePath]);
  assert.ifError(removed.error);
  const restored = await service.storage.from('property-media').upload(storagePath,
    await readFile(backupPath), { contentType: 'image/jpeg', upsert: false });
  assert.ifError(restored.error);
  const roundtrip = await service.storage.from('property-media').download(storagePath);
  assert.ifError(roundtrip.error);
  assert.equal(digest(Buffer.from(await roundtrip.data.arrayBuffer())), digest(photo));
  console.log('Synthetic Storage photograph backup and recovery passed.');
} finally {
  await unlink(backupPath);
}

// Leave a separate approved listing pending until the Hosting emulator serves its release.
const verifiedRef = `CI-VERIFY-${stamp.toUpperCase()}`;
const verifiedSlug = `ci-verified-plot-${stamp}`;
const verified = await sessionClient.from('properties').insert({
  reference: verifiedRef, slug: verifiedSlug, title: '[SYNTHETIC CI] Verified release',
  summary: 'Temporary listing verified by the Hosting emulator',
  description: 'Synthetic data for the isolated CI release ordering test.',
  listing_type: 'sale', status: 'draft', property_type_id: type.data.id,
  location_id: location.data.id, agent_id: agent.data.id, price: 120000,
  created_by: userId
}).select('id,updated_at').single();
assert.ifError(verified.error);
const verifiedPath = `${verified.data.id}/front.jpg`;
assert.ifError((await sessionClient.storage.from('property-media').upload(verifiedPath, photo,
  { contentType: 'image/jpeg', upsert: false })).error);
assert.ifError((await service.from('property_images').insert({ property_id: verified.data.id,
  storage_path: verifiedPath, alt_text: 'Synthetic verified CI property photograph',
  is_primary: true })).error);
const verifiedDraft = await service.from('properties').select('updated_at')
  .eq('id', verified.data.id).single();
assert.ifError(verifiedDraft.error);
const verifiedRequest = await rpc(sessionClient, 'admin_request_property_publication', {
  p_property_id: verified.data.id, p_expected_updated_at: verifiedDraft.data.updated_at,
  p_show_on_homepage: false, p_is_featured: false
});
assert.equal(verifiedRequest.kind, 'create');
assert.equal((await anon.from('properties').select('id').eq('id', verified.data.id)).data.length, 0);
await writeFile(`${process.env.RUNNER_TEMP}/hilltop-ci-pending.json`, JSON.stringify({
  requestId: verifiedRequest.id, propertyId: verified.data.id, slug: verifiedSlug
}));
console.log('Second synthetic publication is pending emulator verification.');
