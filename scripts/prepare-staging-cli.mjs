import { copyFile, cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const ref=process.argv[2];
const unlinked=ref==='--unlinked' || ref==='--ci-local';
const ciLocal=ref==='--ci-local';
if (!unlinked && (!/^[a-z0-9]{20}$/.test(ref ?? '') || ref==='gqeysaqfholtxkkbvemy')) throw new Error('An isolated 20-character staging project ref is required');
if (!unlinked && process.env.VITE_SUPABASE_PROJECT_REF && process.env.VITE_SUPABASE_PROJECT_REF !== ref) throw new Error('Staging environment and CLI project references differ');
const target=ciLocal ? 'ci-local' : unlinked ? 'unlinked' : ref;
const root=resolve('.staging-cli',target,'supabase');
const source=resolve('supabase');
if (ciLocal) {
  for (const name of ['phase3_demo_data.sql','rls.sql','staff_completion_behavior.sql']) {
    await rm(join(root,'tests',name),{force:true});
  }
}
for (const directory of ['migrations','tests']) {
  await mkdir(join(root,directory),{recursive:true});
  const ciLegacyTests=new Set(['phase3_demo_data.sql','rls.sql','staff_completion_behavior.sql']);
  const names=(await readdir(join(source,directory))).filter(name=>name.endsWith('.sql') &&
    !(ciLocal && directory==='tests' && ciLegacyTests.has(name)));
  for (const name of names) {
    const input=join(source,directory,name);
    const output=join(root,directory,name);
    if (directory==='migrations') {
      let sql=await readFile(input,'utf8');
      if (ciLocal && name==='202611270012_property_workflow_repair.sql') {
        if (!sql.includes('DRY RUN DEFAULT') || !sql.trimEnd().endsWith('ROLLBACK;')) {
          throw new Error('Rollback-only hosted diagnostic changed; review CI baseline fixture');
        }
        // Hosted migration 012 is a rollback-only diagnostic, not an installable
        // migration. Recreate its documented hosted preconditions locally so
        // migration 013 can retain and exercise every original preflight guard.
        sql=`begin;
create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;
update storage.buckets set public=false where id='property-media';
revoke insert,update,delete,truncate on public.properties from public,anon,authenticated;
revoke insert(title),update(title) on public.properties from authenticated;
revoke select on public.property_ownerships from public,anon,authenticated;
drop function if exists public.finalize_property_draft(uuid,timestamptz,uuid[],jsonb,boolean);
do $$ begin
  if not exists(select 1 from storage.buckets where id='property-media' and not public)
    or has_column_privilege('authenticated','public.properties','title','INSERT')
    or has_column_privilege('authenticated','public.properties','title','UPDATE')
    or to_regprocedure('public.finalize_property_draft(uuid,timestamptz,uuid[],jsonb,boolean)') is not null then
    raise exception 'CI hosted-state fixture failed';
  end if;
end $$;
commit;\n`;
      }
      const old='https://gqeysaqfholtxkkbvemy.supabase.co/functions/v1/process-viewing-notifications';
      if (name==='202611270026_viewing_email_scheduler.sql' && !sql.includes(old)) throw new Error('Viewing dispatcher migration changed; review staging safety before copying');
      sql=sql.replaceAll(old,unlinked
        ? 'https://unlinked-staging.invalid/functions/v1/process-viewing-notifications'
        : `https://${ref}.supabase.co/functions/v1/process-viewing-notifications`);
      sql=sql.replaceAll('admin@hilltopproperties.co.zm','admin@hilltop-staging.example.invalid');
      if (ciLocal && /https:\/\/[a-z0-9-]+\.supabase\.co/i.test(sql)) throw new Error(`Hosted Supabase URL remains in isolated migration ${name}`);
      await writeFile(output,sql);
    } else if (ciLocal) {
      const sql=(await readFile(input,'utf8'))
        .replaceAll('admin@hilltopproperties.co.zm','admin@hilltop-staging.example.invalid');
      await writeFile(output,sql);
    } else await copyFile(input,output);
  }
}
await copyFile(join(source,'config.toml'),join(root,'config.toml'));
if (ciLocal) await cp(join(source,'functions'),join(root,'functions'),{recursive:true});
if (ciLocal) {
  await rm(join(root,'seed.sql'),{force:true});
  const config=(await readFile(join(root,'config.toml'),'utf8'))
    .replace('project_id = "hilltop-properties"','project_id = "hilltop-ci-local"');
  await writeFile(join(root,'config.toml'),config);
}
console.log(`Prepared isolated CLI directory: ${resolve('.staging-cli',target)}`);
console.log(ciLocal
  ? 'Copied migrations and tests into a local-only CLI directory. Production-linked .temp state and seed were excluded. No database operation performed.'
  : 'Copied migrations and tests; production-linked .temp state and seed.sql were excluded. Production email recipient and inactive dispatcher URL were replaced with staging-only values. No database operation performed.');
