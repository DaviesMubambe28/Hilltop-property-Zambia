import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

export async function releaseArtifactDigest(dist) {
  const hash=createHash('sha256');
  async function visit(directory) {
    const entries=(await readdir(directory,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name));
    for(const entry of entries){
      const path=join(directory,entry.name);
      if(entry.isDirectory()) await visit(path);
      else if(entry.isFile() && entry.name!=='inventory-manifest.json'){
        hash.update(relative(dist,path).replaceAll('\\','/')).update('\0');
        hash.update(await readFile(path));
      }
    }
  }
  await visit(dist);
  return hash.digest('hex');
}
