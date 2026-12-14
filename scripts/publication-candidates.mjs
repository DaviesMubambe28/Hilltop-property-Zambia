const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED = new Set(['reference','slug','title','summary','description','listing_type','property_type_id','location_id','agent_id','price','currency','bedrooms','bathrooms','parking_spaces','floor_size','land_size','land_unit','is_featured','show_on_homepage']);

export function applyPublicationCandidates(rows, requests, relations = {}) {
  const approvedCreates = new Set(requests.filter(request => request.kind === 'create').map(request => request.property_id));
  const result = new Map(rows.filter(row => row.release_verified_at || approvedCreates.has(row.id)).map(row => [row.id, row]));
  const seen = new Set();
  for (const request of requests) {
    if (!UUID.test(request.id ?? '') || !UUID.test(request.property_id ?? '') || seen.has(request.property_id)) throw new Error('Duplicate or invalid publication request');
    seen.add(request.property_id);
    if (!['pending','processing','awaiting_verification','failed'].includes(request.state)) throw new Error('Invalid publication request state');
    if (request.kind === 'create') {
      const row = result.get(request.property_id);
      if (!row || row.status !== 'published' || row.review_status !== 'published' || row.is_available !== true) throw new Error('Approved new property is missing');
      continue;
    }
    if (request.kind === 'retire') {
      const row = result.get(request.property_id);
      if (!row || !row.release_verified_at || !['published','sold','rented'].includes(row.status) ||
        (request.changes?.status !== 'archived' && row.status !== 'published') ||
        row.updated_at !== request.expected_updated_at) throw new Error('Released retirement revision changed');
      if (!request.changes || !['sold','rented','archived'].includes(request.changes.status) ||
        request.changes.is_available !== false || request.changes.is_featured !== false ||
        request.changes.show_on_homepage !== false || Object.keys(request.changes).length !== 4) throw new Error('Invalid staged retirement');
      if (!request.requested_at || Number.isNaN(Date.parse(request.requested_at))) throw new Error('Staged retirement timestamp is invalid');
      if (request.changes.status === 'archived') result.delete(request.property_id);
      else result.set(request.property_id,{...row,...request.changes,updated_at:request.requested_at});
      continue;
    }
    if (request.kind !== 'update') throw new Error('Unsupported publication request');
    const row = result.get(request.property_id);
    if (!row || row.updated_at !== request.expected_updated_at) throw new Error('Published revision changed after publication request');
    if (!request.changes || Array.isArray(request.changes) || Object.keys(request.changes).some(key => !ALLOWED.has(key))) throw new Error('Invalid staged property changes');
    const changes = request.changes;
    if (changes.slug !== row.slug || changes.reference !== row.reference) throw new Error('Staged update changes a public URL or reference');
    if (!Array.isArray(request.images) || request.images.length < 1 || request.images.length > 30 || request.images.filter(image => image.primary === true).length !== 1) throw new Error('Invalid staged photographs');
    const images = request.images.map((image, position) => ({storage_path:image.path,alt_text:image.alt ?? '',is_primary:image.primary === true,position}));
    if (!request.requested_at || Number.isNaN(Date.parse(request.requested_at))) throw new Error('Staged revision timestamp is invalid');
    const next = {...row,...changes,images,updated_at:request.requested_at};
    for (const [field, alias] of [['location_id','location'],['property_type_id','property_type'],['agent_id','agent']]) {
      if (changes[field] !== undefined && changes[field] !== row[field]) {
        const related = relations[alias]?.get(changes[field]);
        if (!related) throw new Error(`Staged ${alias} is unavailable`);
        next[alias] = related;
      }
    }
    result.set(request.property_id,next);
  }
  return [...result.values()].sort((a,b) => a.slug.localeCompare(b.slug));
}

export async function fetchPublicationRequests(env, fetcher = fetch) {
  const key = env.RELEASE_SUPABASE_SERVICE_ROLE_KEY;
  if (!key || key === env.VITE_SUPABASE_ANON_KEY) throw new Error('Server-side release credential is required');
  const url = new URL('/rest/v1/property_publication_requests',env.VITE_SUPABASE_URL);
  if (!UUID.test(env.HILLTOP_RELEASE_TOKEN ?? '')) throw new Error('Release claim token is required');
  url.search = new URLSearchParams({select:'id,property_id,kind,state,expected_updated_at,changes,amenities,images,requested_at',state:'eq.processing',claim_token:`eq.${env.HILLTOP_RELEASE_TOKEN}`,order:'requested_at.asc',limit:'5000'}).toString();
  const headers={apikey:key,Accept:'application/json'};
  if (!key.startsWith('sb_secret_')) headers.Authorization=`Bearer ${key}`;
  const response = await fetcher(url,{headers,signal:AbortSignal.timeout(15000),cache:'no-store',redirect:'error'});
  if (!response.ok) throw new Error('Publication queue unavailable');
  const requests = await response.json();
  if (!Array.isArray(requests) || requests.length >= 5000) throw new Error('Publication queue is invalid or exceeds release limit');
  return requests;
}

export async function fetchCandidateRelations(env, requests, rows, fetcher = fetch) {
  const related = {location:new Map(),property_type:new Map(),agent:new Map()};
  const fields = {location:['locations','name,slug'],property_type:['property_types','name,slug'],agent:['agents','name,title,phone,email,public_card_visible']};
  const byId = new Map(rows.map(row => [row.id,row]));
  for (const request of requests.filter(item => item.kind === 'update')) {
    const row = byId.get(request.property_id);
    if (!row) throw new Error('Staged property is missing');
    for (const [field,alias] of [['location_id','location'],['property_type_id','property_type'],['agent_id','agent']]) {
      const id = request.changes?.[field];
      if (id === undefined || id === row[field]) continue;
      if (!UUID.test(id ?? '')) throw new Error(`Invalid staged ${alias}`);
      if (related[alias].has(id)) continue;
      const [table,select] = fields[alias];
      const url = new URL(`/rest/v1/${table}`,env.VITE_SUPABASE_URL);
      url.search = new URLSearchParams({select,id:`eq.${id}`,limit:'1'}).toString();
      const key = env.RELEASE_SUPABASE_SERVICE_ROLE_KEY;
      const headers={apikey:key,Accept:'application/json'};
      if (!key.startsWith('sb_secret_')) headers.Authorization=`Bearer ${key}`;
      const response = await fetcher(url,{headers,signal:AbortSignal.timeout(15000),cache:'no-store',redirect:'error'});
      if (!response.ok) throw new Error(`Staged ${alias} lookup failed`);
      const data = await response.json();
      if (!Array.isArray(data) || data.length !== 1) throw new Error(`Staged ${alias} is missing`);
      related[alias].set(id,data[0]);
    }
  }
  return related;
}
