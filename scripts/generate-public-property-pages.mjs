import { loadEnv } from 'vite';
import { generatePublicPropertyPages } from './public-property-pages.mjs';

const env = {...loadEnv('production', process.cwd(), ''),...process.env};
try {
  const count = await generatePublicPropertyPages(env, 'dist');
  console.log(`Generated ${count} public property pages and the matching sitemap.`);
} catch (error) {
  console.error('Public property generation failed; release build aborted:', error instanceof Error ? error.message : 'Unknown error');
  process.exitCode = 1;
}
