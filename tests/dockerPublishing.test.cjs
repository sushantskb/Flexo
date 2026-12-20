const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),{pathToFileURL,fileURLToPath}=require('node:url');
function execute(script,args=[],dockerResult=()=>({status:0})){
 const calls=[],logs=[],scriptPath=path.resolve('scripts',script),scriptUrl=pathToFileURL(scriptPath).href;
 const source=fs.readFileSync(scriptPath,'utf8').replace(/^import .*;\r?\n/gm,'').replaceAll('import.meta.url','scriptUrl');
 const context={
  scriptUrl,URL,fileURLToPath,resolve:path.resolve,dirname:path.dirname,join:path.join,
  existsSync:()=>true,readFileSync:()=> 'NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=fixture-cloud\nNEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET=fixture-preset\nDATABASE_URL=private-sentinel\n',
  spawnSync:(command,commandArgs,options)=>{calls.push({command,args:commandArgs,options});return dockerResult(command,commandArgs,options)},
  console:{log:(...items)=>logs.push(items.join(' ')),error:(...items)=>logs.push(items.join(' '))},
  process:{argv:[process.execPath,scriptPath,...args],execPath:process.execPath,env:{},exit:code=>{throw {exitCode:code}}},
 };
 let error,status=0;try{vm.runInNewContext(source,context,{filename:scriptPath})}catch(caught){if('exitCode'in caught)status=caught.exitCode;else{error=caught;status=1}}
 return {calls,logs,error,status};
}
test('push always builds both current images before inspecting and publishing only latest',()=>{
 const result=execute('push-docker-images.mjs',['flixottt/flixo']);
 assert.equal(result.status,0);
 assert.equal(result.calls[0].command,process.execPath);
 assert.equal(result.calls[0].args[0],path.resolve('scripts/build-docker-images.mjs'));
 assert.deepEqual(Array.from(result.calls[0].args.slice(1)),['--repository','flixottt/flixo']);
 assert.deepEqual(result.calls.slice(1).map(call=>call.args[0]),['image','image','push','push']);
 assert.deepEqual(result.calls.filter(call=>call.args[0]==='push').map(call=>call.args[1]),['flixottt/flixo:admin-latest','flixottt/flixo:app-latest']);
});
test('a build failure publishes no images even when stale local tags might exist',()=>{
 const result=execute('push-docker-images.mjs',['flixottt/flixo'],()=>({status:1}));
 assert.equal(result.status,1);assert.equal(result.calls.length,1);
});
test('failed image verification stops before any push',()=>{
 const result=execute('push-docker-images.mjs',['flixottt/flixo'],(command,args)=>({status:command==='docker'&&args[0]==='image'?1:0}));
 assert.equal(result.status,1);assert.equal(result.calls.some(call=>call.args[0]==='push'),false);
});
test('dated-tag and invalid push commands are rejected before building or pushing',()=>{
 for(const args of [['flixottt/flixo','--tag','2026-12-21'],[],['invalid'],['flixottt/flixo:latest']]){
  const result=execute('push-docker-images.mjs',args);assert.equal(result.status,1);assert.equal(result.calls.length,0);
 }
});
test('build emits exactly two AMD64 latest images and only public build arguments',()=>{
 const result=execute('build-docker-images.mjs',['--repository','flixottt/flixo']);
 assert.equal(result.status,0);
 const builds=result.calls.filter(call=>call.args[0]==='buildx');
 assert.equal(builds.length,2);
 for(const [index,call]of builds.entries()){
  assert.equal(call.args[call.args.indexOf('--platform')+1],'linux/amd64');
  assert.equal(call.args.filter(arg=>arg==='--tag').length,1);
  assert.equal(call.args[call.args.indexOf('--tag')+1],'flixottt/flixo:'+(index===0?'admin':'app')+'-latest');
  assert.equal(call.options.cwd,path.resolve('..'));
  assert.equal(call.args.filter(arg=>arg==='--build-arg').length,2);
  assert.equal(call.args.join(' ').includes('private-sentinel'),false);
 }
 assert.equal(result.calls.some(call=>call.args[0]==='push'),false);
});
test('build rejects deprecated tags and unavailable Docker without running a build',()=>{
 const deprecated=execute('build-docker-images.mjs',['--tag','2026-12-21']);assert.equal(deprecated.status,1);assert.equal(deprecated.calls.length,0);
 const unavailable=execute('build-docker-images.mjs',[],()=>({status:1}));assert.equal(unavailable.status,1);assert.match(unavailable.error.message,/Start Docker Desktop/);assert.equal(unavailable.calls.length,1);
});
test('CLI help explains latest-only publishing without touching Docker',()=>{
 for(const script of ['build-docker-images.mjs','push-docker-images.mjs']){
  const result=execute(script,['--help']);assert.equal(result.status,0);assert.equal(result.calls.length,0);assert.ok(result.logs.join(' ').includes('admin-latest'));
 }
});
