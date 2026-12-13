import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const suite = process.argv[2];
if (suite !== 'public' && suite !== 'integration') throw new Error('Expected public or integration browser suite');
const integration = suite === 'integration';
const port = integration ? 4176 : Number(process.env.PLAYWRIGHT_PORT || 4173);
const base = `http://127.0.0.1:${port}`;
const browserEnv = integration ? {
  VITE_SUPABASE_URL: 'https://hilltop-test.invalid',
  VITE_SUPABASE_ANON_KEY: 'synthetic-public-test-key-only',
  VITE_SITE_URL: base,
  VITE_WHATSAPP_NUMBER: '260000000002',
  VITE_GA_MEASUREMENT_ID: '',
  VITE_STAFF_PREVIEW: 'true',
} : {
  VITE_SUPABASE_URL: 'not-configured',
  VITE_SUPABASE_ANON_KEY: 'not-configured',
  VITE_SITE_URL: base,
  VITE_GA_MEASUREMENT_ID: '',
  VITE_WHATSAPP_NUMBER: '',
};
Object.assign(process.env, browserEnv);
const server = await createServer({server:{host:'127.0.0.1',port,strictPort:true}});
let exitCode = 1;
try {
  await server.listen();
  const args = [resolve('node_modules/@playwright/test/cli.js'),'test','--config',integration ? 'playwright.integration.config.ts' : 'playwright.config.ts',...process.argv.slice(3)];
  const child = spawn(process.execPath,args,{stdio:'inherit',env:{...process.env,PLAYWRIGHT_REUSE_EXISTING_SERVER:'true'}});
  exitCode = await new Promise((resolveExit,reject) => {
    child.once('error',reject);
    child.once('exit',(code,signal) => resolveExit(code ?? (signal ? 1 : 0)));
  });
} finally {
  await server.close();
}
process.exitCode = exitCode;
