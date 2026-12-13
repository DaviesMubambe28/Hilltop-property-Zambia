import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

if (process.env.HILLTOP_CI_LOCAL_STACK !== '1' || process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.SUPABASE_ACCESS_TOKEN || process.env.SUPABASE_DB_PASSWORD) {
  throw new Error('Isolated CI Hosting precondition failed');
}
const local = JSON.parse(await readFile('dist/inventory-manifest.json', 'utf8'));
assert.match(local.fingerprint, /^[a-f0-9]{64}$/);
assert.match(local.artifactDigest, /^[a-f0-9]{64}$/);
const response = await fetch('http://127.0.0.1:5000/inventory-manifest.json', {
  signal: AbortSignal.timeout(15000), cache: 'no-store'
});
assert.equal(response.status, 200);
const served = await response.json();
assert.equal(served.fingerprint, local.fingerprint);
assert.equal(served.artifactDigest, local.artifactDigest);
const slugs = await readdir('dist/property');
const synthetic = slugs.find(slug => slug.startsWith('ci-synthetic-plot-'));
assert.ok(synthetic, 'Synthetic property release page was not generated');
const page = await fetch(`http://127.0.0.1:5000/property/${synthetic}/index.html`, {
  signal: AbortSignal.timeout(15000), cache: 'no-store'
});
assert.equal(page.status, 200);
const html = await page.text();
assert.ok(html.includes('[SYNTHETIC CI] Updated property'));
assert.ok(html.includes('noindex,follow'), 'Retired property must not be indexed');
const pending = JSON.parse(await readFile(`${process.env.RUNNER_TEMP}/hilltop-ci-pending.json`, 'utf8'));
const staged = await fetch(`http://127.0.0.1:5000/property/${pending.slug}/index.html`, {
  signal: AbortSignal.timeout(15000), cache: 'no-store'
});
assert.equal(staged.status, 200);
assert.ok((await staged.text()).includes('[SYNTHETIC CI] Verified release'));
console.log('Firebase Hosting emulator served the release manifest, retired page and pending synthetic page.');
