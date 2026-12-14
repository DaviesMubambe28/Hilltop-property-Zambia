import { verifyRelease, verifyBrandRelease } from './verify-release.mjs';
try{console.log(JSON.stringify({...await verifyRelease('dist'),...await verifyBrandRelease('dist')}));}catch(error){console.error('Release validation failed:',error instanceof Error?error.message:'Unknown error');process.exitCode=1;}
