import { readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
const root=resolve(import.meta.dirname,'..');
async function check(directory){
  for(const entry of await readdir(directory,{withFileTypes:true})){
    const file=join(directory,entry.name);
    if(entry.isDirectory())await check(file);
    else if(/\.(?:js|mjs)$/.test(entry.name)){
      const result=spawnSync(process.execPath,['--check',file],{stdio:'inherit'});
      if(result.status!==0)process.exit(result.status??1);
    }
  }
}
await check(join(root,'src'));await check(join(root,'scripts'));
console.log('All Booking source and scripts passed syntax checks.');
