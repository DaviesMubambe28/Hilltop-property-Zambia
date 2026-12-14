// Deploy only with the staged publication workflow and a configured database webhook.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function equalSecret(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([a,b].map(value => crypto.subtle.digest('SHA-256',encoder.encode(value))));
  return Array.from(new Uint8Array(left)).every((byte,index) => byte === new Uint8Array(right)[index]);
}

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response(null,{status:405});
  const secret = Deno.env.get('PUBLICATION_WEBHOOK_SECRET');
  const supplied = request.headers.get('x-hilltop-publication-secret') ?? '';
  if (!secret || !supplied || !(await equalSecret(supplied,secret))) return new Response(null,{status:401});
  const token = Deno.env.get('GITHUB_DISPATCH_TOKEN');
  const repository = Deno.env.get('GITHUB_REPOSITORY_TARGET');
  if (!token || !repository || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) return new Response('Dispatch not configured',{status:503});
  let payload: {type?:unknown;table?:unknown;record?:{id?:unknown;state?:unknown}};
  try { payload = await request.json(); }
  catch { return new Response(null,{status:400}); }
  if (!['INSERT','UPDATE'].includes(String(payload?.type)) || payload.table !== 'property_publication_requests'
    || payload.record?.state !== 'pending' || !uuid.test(String(payload.record?.id ?? ''))) return new Response(null,{status:400});
  const response = await fetch(`https://api.github.com/repos/${repository}/dispatches`,{
    method:'POST',headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${token}`,'X-GitHub-Api-Version':'2026-03-10','Content-Type':'application/json'},
    body:JSON.stringify({event_type:'public-property-changed',client_payload:{request_id:payload.record.id}}),
  });
  if (!response.ok) {
    console.error('GitHub publication dispatch failed',response.status);
    return new Response('Dispatch failed',{status:502});
  }
  return new Response(null,{status:204});
});

