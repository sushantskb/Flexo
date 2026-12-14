const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),crypto=require('node:crypto');
const owner='111111111111111111111111';
const commandNames=['CompleteMultipartUploadCommand','CreateMultipartUploadCommand','GetObjectCommand','HeadObjectCommand','UploadPartCommand'];
function setup(){
 const state={jobs:[],quota:0,parts:[],head:null,removed:0,imports:0,videos:[],uploads:[],providerStatus:4};
 function matches(row,where={}){return Object.entries(where).every(([key,value])=>{
   if(value&&typeof value==='object'&&!(value instanceof Date)){if(value.notIn)return !value.notIn.includes(row[key]);if(value.in)return value.in.includes(row[key]);if(value.lt)return row[key]<value.lt;if(value.lte!==undefined)return row[key]<=value.lte;}
   return row[key]===value;
 });}
 function update(row,data){for(const [key,value]of Object.entries(data)){if(value&&typeof value==='object'&&'increment'in value)row[key]+=value.increment;else if(value&&typeof value==='object'&&'decrement'in value)row[key]-=value.decrement;else row[key]=value;}return {...row};}
 const db={stagedUpload:{
   findFirst:async({where})=>state.jobs.filter(j=>matches(j,where)).at(-1)||null,
   findUniqueOrThrow:async({where})=>{const row=state.jobs.find(j=>j.id===where.id);if(!row)throw Error('missing');return {...row};},
   create:async({data})=>{const row={...data,attempt:0,state:'initializing',uploadId:null,videoId:null,submittedAt:null,objectVersion:null,released:false,lockUntil:new Date(0),createdAt:new Date(),updatedAt:new Date()};state.jobs.push(row);return {...row};},
   update:async({where,data})=>update(state.jobs.find(j=>j.id===where.id),data),
   updateMany:async({where,data})=>{const rows=state.jobs.filter(j=>matches(j,where));rows.forEach(r=>update(r,data));return {count:rows.length};},
 },stagingQuota:{
   upsert:async()=>({id:'b2',reservedBytes:state.quota}),
   updateMany:async({where,data})=>{if(state.quota>where.reservedBytes.lte)return {count:0};state.quota+=data.reservedBytes.increment;return {count:1};},
   update:async({data})=>{state.quota-=data.reservedBytes.decrement;},
 },adminUpload:{deleteMany:async({where})=>{state.uploads=state.uploads.filter(u=>u.id!==where.id);return {count:1};},findFirst:async()=>null,upsert:async({create})=>{if(!state.uploads.find(u=>u.id===create.id))state.uploads.push(create);},update:async({where,data})=>Object.assign(state.uploads.find(u=>u.id===where.id),data)}};
 db.$transaction=async fn=>fn(db);
 const commands=Object.fromEntries(commandNames.map(name=>[name,class{constructor(input){this.input=input;this.name=name;}}]));
 const client={send:async command=>{
   if(command.name==='CreateMultipartUploadCommand')return {UploadId:'multipart'};
   if(command.name==='HeadObjectCommand'){if(state.head)return state.head;const e=Error('missing');e.name='NotFound';throw e;}
   if(command.name==='CompleteMultipartUploadCommand'){state.head={ContentLength:state.jobs[0].size,VersionId:'version-1'};return {VersionId:'version-1'};}
   throw Error(command.name);
 }};
 const cache={};
 function load(name){if(cache[name])return cache[name];const exports={};cache[name]=exports;
   vm.runInNewContext(ts.transpileModule(fs.readFileSync(`lib/${name}.ts`,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{
    exports,require:id=>{
     if(id==='crypto')return {default:crypto};if(id==='@/lib/prismadb')return {default:db};
     if(id==='@aws-sdk/client-s3')return commands;
     if(id==='@aws-sdk/s3-request-presigner')return {getSignedUrl:async()=> 'https://storage.test/signed'};
     if(id==='@/lib/adminDrafts')return {draftId:()=> 'id'};
     if(id==='@/lib/bunnyConfig')return {getBunnyConfig:async()=>({libraryId:'1'}),sealConfig:()=> 'encrypted',openConfig:()=>({libraryId:'1',apiKey:'private'})};
     if(id==='@/lib/stagingStorage')return {stagingStorage:()=>({bucket:'private',client}),stagingParts:async()=>state.parts,removeStagedObject:async()=>{state.removed++;}};
     if(id.startsWith('@/lib/'))return load(id.slice(6));throw Error(id);
    },crypto,Date,Math,Number,Set,Error,Buffer,URL,AbortSignal,fetch:async(url,options)=>{
     if(url.includes('videos/fetch')){state.imports++;state.videos.push({guid:state.imports===1?'remote-id':`remote-id-${state.imports}`,title:JSON.parse(options.body).title});return {ok:true,json:async()=>({success:true})};}
     if(url.includes('videos?page='))return {ok:true,json:async()=>({items:state.videos})};
     return {ok:true,json:async()=>({status:state.providerStatus,encodeProgress:50})};
    }
   });return exports;
 }
 const api=load('stagedUploads');
 return {state,api,db,load};
}
const input=(size=100)=>({scope:'movie:new:11111111-1111-4111-8111-111111111111',slot:'feature',file:{name:'movie.mp4',size,lastModified:123,type:'video/mp4'}});
test('10 GB is staged, larger files bypass staging, and malformed sizes are rejected',()=>{
 const {load}=setup(),policy=load('uploadPolicy');
 assert.equal(policy.useTemporaryStorage(10_000_000_000),true);assert.equal(policy.useTemporaryStorage(10_000_000_001),false);
 for(const value of [0,-1,NaN,Infinity,1.5])assert.equal(policy.useTemporaryStorage(value),false);
});
test('capacity reservation prevents simultaneous drafts exceeding the shared allowance',async()=>{
 const {api,state}=setup();const a=input(6_000_000_000),b={...input(6_000_000_000),slot:'second'};
 const results=await Promise.all([api.startStaging(owner,a),api.startStaging(owner,b)]);
 assert.equal(results.filter(r=>r.state==='waiting').length,1);assert.equal(state.quota,6_000_000_000);assert.equal(state.jobs.length,1);
});
test('reselecting the same file reuses its temporary upload without another reservation',async()=>{
 const {api,state}=setup();const first=await api.startStaging(owner,input());const again=await api.startStaging(owner,input());
 assert.equal(first.id,again.id);assert.equal(state.quota,100);assert.equal(state.jobs.length,1);
});
test('an administrator cannot access another owners upload or sign out-of-range parts',async()=>{
 const {api}=setup();const job=await api.startStaging(owner,input());
 await assert.rejects(api.ownedStagingJob('222222222222222222222222',job.id),/not found/);
 const owned=await api.ownedStagingJob(owner,job.id);
 await assert.rejects(api.signedStagingPart(owned,0),/Invalid upload part/);await assert.rejects(api.signedStagingPart(owned,2),/Invalid upload part/);
});
test('multipart completion verifies actual part sizes before submitting the transfer',async()=>{
 const {api,state}=setup();const result=await api.startStaging(owner,input());const job=await api.ownedStagingJob(owner,result.id);
 state.parts=[{PartNumber:1,ETag:'part',Size:99}];await assert.rejects(api.finishStaging(job),/missing/);assert.equal(state.imports,0);
 state.parts=[{PartNumber:1,ETag:'part',Size:100}];const transfer=await api.finishStaging(job);
 assert.equal(transfer.state,'transferring');assert.equal(transfer.safeToClose,true);assert.equal(state.imports,1);
});
test('lost import responses are recovered by the unique marker without duplicate submissions',async()=>{
 const {api,state}=setup();const result=await api.startStaging(owner,input());state.parts=[{PartNumber:1,ETag:'part',Size:100}];
 await api.finishStaging(await api.ownedStagingJob(owner,result.id));
 const ready=await api.advanceStagedUpload(result.id);assert.equal(ready.state,'ready');assert.equal(ready.videoId,'remote-id');assert.equal(state.imports,1);
 assert.equal(state.quota,0);assert.equal(state.uploads[0].completed,true);
 await api.advanceStagedUpload(result.id);assert.equal(state.quota,0);assert.equal(state.imports,1);assert.equal(state.removed,1);
});
test('failed processing retains the source and capacity; explicit retry starts another server attempt',async()=>{
 const {api,state}=setup();const result=await api.startStaging(owner,input());state.parts=[{PartNumber:1,ETag:'part',Size:100}];
 await api.finishStaging(await api.ownedStagingJob(owner,result.id));state.providerStatus=5;
 const failed=await api.advanceStagedUpload(result.id);assert.equal(failed.state,'failed');assert.equal(state.quota,100);assert.equal(state.removed,0);assert.equal(failed.safeToClose,true);
});
test('cancelled partial uploads release reservations exactly once and permit a new session',async()=>{
 const {api,state}=setup();const first=await api.startStaging(owner,input());await api.cancelStagedUpload(await api.ownedStagingJob(owner,first.id));
 assert.equal(state.quota,0);const second=await api.startStaging(owner,input());assert.notEqual(first.id,second.id);assert.equal(state.quota,100);
});
test('draft UUIDs isolate new movie and series scopes while rejecting arbitrary links',()=>{
 const {load}=setup(),p=load('uploadPolicy');const id='11111111-1111-4111-8111-111111111111';
 assert.equal(p.newTitleScope('movie',id),`movie:new:${id}`);assert.equal(p.isNewTitleScope(`movie:new:${id}`,'movie'),true);
 assert.equal(p.isNewTitleScope(`movie:new:${id}:bulk`,'movie'),false);assert.equal(p.isNewTitleScope(`series:new:${id}`,'movie'),false);
 assert.throws(()=>p.newTitleScope('movie','../../evil'));
});

test('two different movie drafts can stage the same local file concurrently without sharing state',async()=>{
 const {api,state}=setup();const first=input(1_000_000_000);const second={...first,scope:'movie:new:22222222-2222-4222-8222-222222222222'};
 const a=await api.startStaging(owner,first),b=await api.startStaging(owner,second);
 assert.notEqual(a.id,b.id);assert.equal(a.state,'uploading_temp');assert.equal(b.state,'uploading_temp');assert.equal(state.quota,2_000_000_000);
});
test('server maintenance can recover a completed multipart object when its completion response was lost',async()=>{
 const {api,state}=setup();const started=await api.startStaging(owner,input());state.head={ContentLength:100,VersionId:'completed-version'};
 const result=await api.advanceStagedUpload(started.id);assert.equal(result.state,'transferring');assert.equal(state.jobs[0].objectVersion,'completed-version');assert.equal(state.imports,1);
});

test('existing direct upload checkpoints resume in place instead of starting another temporary copy',async()=>{
 const {api,state,db}=setup();db.adminUpload.findFirst=async()=>({uploadUrl:'saved-session',completed:false});
 const result=await api.startStaging(owner,input());assert.equal(result.mode,'direct');assert.equal(state.jobs.length,0);assert.equal(state.quota,0);
});
test('a stale cancel request cannot cancel a multipart upload that has already completed',async()=>{
 const {api,db,state}=setup();const started=await api.startStaging(owner,input());const old={...await api.ownedStagingJob(owner,started.id)};
 await db.stagedUpload.update({where:{id:started.id},data:{state:'stored',objectVersion:'version'}});
 await assert.rejects(api.cancelStagedUpload(old),/busy/);assert.equal(state.jobs[0].state,'stored');assert.equal(state.removed,0);
});

test('retrying a failed video creates a new import attempt instead of rediscovering the failed video forever',async()=>{
 const {api,state}=setup();const started=await api.startStaging(owner,input());state.parts=[{PartNumber:1,ETag:'part',Size:100}];
 await api.finishStaging(await api.ownedStagingJob(owner,started.id));state.providerStatus=5;
 await api.advanceStagedUpload(started.id);assert.equal(state.jobs[0].state,'failed');
 state.providerStatus=4;const retried=await api.retryStagedUpload(await api.ownedStagingJob(owner,started.id));
 assert.equal(retried.state,'transferring');assert.equal(state.imports,2);assert.equal(state.jobs[0].attempt,1);
 const ready=await api.advanceStagedUpload(started.id);assert.equal(ready.state,'ready');assert.equal(ready.videoId,'remote-id-2');assert.equal(state.quota,0);
});

for (const [status, expected] of [[0, 'transferring'], [1, 'queued'], [2, 'queued'], [3, 'encoding']]) {
  test(`video server status ${status} is displayed as ${expected} without creating another import`, async () => {
    const {api,state}=setup(); const started=await api.startStaging(owner,input()); state.parts=[{PartNumber:1,ETag:'part',Size:100}];
    await api.finishStaging(await api.ownedStagingJob(owner,started.id)); state.providerStatus=status;
    const result=await api.advanceStagedUpload(started.id); assert.equal(result.state,expected); assert.equal(result.safeToClose,true); assert.equal(state.imports,1); assert.equal(state.removed,0);
  });
}

test('switching to direct upload verifies the original file before changing the saved background job',async()=>{
 const {api,state}=setup();const started=await api.startStaging(owner,input());
 await assert.rejects(api.switchStagedToDirect(await api.ownedStagingJob(owner,started.id),{name:'different.mp4',size:100,lastModified:123}),/different file/);
 assert.equal(state.jobs[0].state,'uploading_temp');assert.equal(state.quota,100);assert.equal(state.removed,0);
});
test('switching a queued import to direct clears its stale checkpoint and releases temporary capacity once',async()=>{
 const {api,state}=setup();const started=await api.startStaging(owner,input());state.parts=[{PartNumber:1,ETag:'part',Size:100}];
 await api.finishStaging(await api.ownedStagingJob(owner,started.id));state.providerStatus=2;await api.advanceStagedUpload(started.id);
 assert.equal(state.jobs[0].state,'queued');assert.equal(state.uploads.length,1);
 await api.switchStagedToDirect(await api.ownedStagingJob(owner,started.id),input().file);
 assert.equal(state.jobs[0].state,'cancelled');assert.equal(state.quota,0);assert.equal(state.uploads.length,0);
 await api.switchStagedToDirect(await api.ownedStagingJob(owner,started.id),input().file);assert.equal(state.removed,1);
});
