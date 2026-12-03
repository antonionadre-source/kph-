import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {assertConnectedTestRuntime,materializeConnectedTestRuntime} from '../scripts/chat-connected-test-runtime.mjs';

function fixture(){
  const root=mkdtempSync(path.join(tmpdir(),'kraken-connected-runtime-')),output=path.join(root,'.vercel/output'),directory=path.join(output,'functions/index.func');
  mkdirSync(path.join(directory,'dist'),{recursive:true});mkdirSync(path.join(root,'dist'));
  writeFileSync(path.join(output,'builds.json'),'{"target":"preview"}');writeFileSync(path.join(output,'config.json'),'{"version":3,"crons":[]}');
  writeFileSync(path.join(root,'dist/index.html'),'TEST');writeFileSync(path.join(directory,'dist/index.html'),'TEST');writeFileSync(path.join(directory,'server.js'),'export default {};');
  const config={framework:{slug:'express'},handler:'server.js',environment:{},filePathMap:{'dist/index.html':'dist/index.html',node_modules:'node_modules'}};
  const save=()=>writeFileSync(path.join(directory,'.vc-config.json'),JSON.stringify(config));save();
  return{root,output,directory,config,save,destroy:()=>rmSync(root,{recursive:true,force:true})};
}
test('TEST packaging guards reject Production and existing cron schedules before tracing',async()=>{
  const f=fixture();try{
    assert.ok(assertConnectedTestRuntime(f.root).directory);
    writeFileSync(path.join(f.output,'builds.json'),'{"target":"production"}');assert.throws(()=>assertConnectedTestRuntime(f.root),/PREVIEW_RUNTIME_REQUIRED/);
    writeFileSync(path.join(f.output,'builds.json'),'{"target":"preview"}');writeFileSync(path.join(f.output,'config.json'),'{"version":3,"crons":[{"path":"/existing","schedule":"0 8 * * *"}]}');assert.throws(()=>assertConnectedTestRuntime(f.root),/TEST_CRONS_MUST_BE_EMPTY/);
    await assert.rejects(materializeConnectedTestRuntime(f.root,{testProject:'production-project',trace:()=>{throw Error('Must not trace');}}),/EXPLICIT_APPROVED_TEST_PROJECT_REQUIRED/);
  }finally{f.destroy();}
});
test('TEST packaging guards refuse inline environment and mappings escaping the project',()=>{
  const f=fixture();try{
    f.config.environment={SYNTHETIC:'not a credential'};f.save();assert.throws(()=>assertConnectedTestRuntime(f.root),/NO_INLINE_RUNTIME_CREDENTIALS_ALLOWED/);
    f.config.environment={};f.config.filePathMap.escape='../outside';f.save();assert.throws(()=>assertConnectedTestRuntime(f.root),/RUNTIME_FILE_MAP_ESCAPES_PROJECT/);
    delete f.config.filePathMap.escape;f.save();assert.throws(()=>assertConnectedTestRuntime(f.root,{materialized:true}),/WORKSPACE_DEPENDENCY_MAP_FORBIDDEN/);
    delete f.config.filePathMap.node_modules;f.save();symlinkSync(tmpdir(),path.join(f.directory,'node_modules'),'dir');assert.throws(()=>assertConnectedTestRuntime(f.root,{materialized:true}),/PHYSICAL_RUNTIME_DEPENDENCIES_REQUIRED/);
    assert.equal(readFileSync(path.join(f.directory,'dist/index.html'),'utf8'),'TEST');
  }finally{f.destroy();}
});
