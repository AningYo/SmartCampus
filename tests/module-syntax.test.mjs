import test from 'node:test';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

test('all browser JavaScript modules parse before the application loads',()=>{
  const directory=new URL('../dist/',import.meta.url);
  for(const file of readdirSync(directory).filter(name=>name.endsWith('.js'))){
    try{execFileSync(process.execPath,['--check',fileURLToPath(new URL(file,directory))],{stdio:'pipe'});}
    catch(error){throw new Error(`${file} cannot load: ${error.stderr?.toString()||error.message}`);}
  }
});
