const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),http=require('http');
const {Server}=require('socket.io'),{io}=require('socket.io-client');
test('party authorization, lightweight heartbeats, private continuation history and tab-based expiry',async()=>{
 let server,realtime,reads=0,writes=0,cleanup,clockOffset=0;const clockNow=()=>Date.now()+clockOffset;const rows=new Map(),history=new Map(),clients=[];
 const db={user:{findUnique:async({where})=>where.email?{id:where.email,name:where.email}:null},movie:{findUnique:async()=>{reads++;return {title:'Test movie',videoUrl:'https://example.com/playlist.m3u8'}}},episode:{findUnique:async()=>({title:'The arrival',number:4,videoUrl:'https://example.com/episode.m3u8',season:{number:2,seriesId:'3'.repeat(24),series:{title:'Test series',thumbnailUrl:'https://example.com/series.jpg'}}})},$runCommandRaw:async command=>{if(command.count)return {n:[...rows.values()].filter(row=>row.hostId===command.query.hostId&&row.expiresAt>clockNow()).length};if(command.update){writes++;const item=command.updates[0];if(!item.q._id)return {n:0};const collection=command.update==='WatchPartyHistory'?history:rows;collection.set(item.q._id,{_id:item.q._id,...item.u.$set});return {n:1}}if(command.find){const collection=command.find==='WatchPartyHistory'?history:rows;let items=[...collection.values()];if(command.filter._id)items=items.filter(row=>row._id===command.filter._id);if(command.filter.userId)items=items.filter(row=>row.userId===command.filter.userId);if(command.filter.hostId)items=items.filter(row=>row.hostId===command.filter.hostId);if(command.filter.expiresAt)items=items.filter(row=>row.expiresAt>clockNow());if(command.filter.$or)items=items.filter(row=>command.filter.$or.some(clause=>clause.hostId?row.hostId===clause.hostId:clause.memberIds?(row.memberIds||[]).includes(clause.memberIds):clause._id.$in.includes(row._id)));return {cursor:{firstBatch:items.slice(0,command.limit||20)}}};if(command.delete){for(const [id,row]of rows)if(row.expiresAt<clockNow())rows.delete(id);}return {n:0}}};
 const loading=new Promise(resolve=>{vm.runInNewContext(fs.readFileSync('server.cjs','utf8'),{require:name=>{
  if(name==='./lib/partyVoice.cjs')return require('../lib/partyVoice.cjs');
  if(name==='http')return {createServer:handler=>{server=http.createServer(handler);server.once('listening',resolve);return server}};
  if(name==='next')return ()=>({prepare:async()=>{},getRequestHandler:()=>((_req,res)=>res.end('ok'))});
  if(name==='socket.io')return {Server:class{constructor(...args){realtime=new Server(...args);return realtime}}};
  if(name==='@prisma/client')return {PrismaClient:class{constructor(){return db}}};
  if(name==='next-auth/jwt')return {getToken:async({req})=>req.headers['x-test-user']?{email:req.headers['x-test-user']}:null};return require(name);
 },process:{env:{NODE_ENV:'production',PORT:'0',HOSTNAME:'127.0.0.1'}},setInterval:fn=>{cleanup=fn;return {unref(){}}},Date:class extends Date{static now(){return clockNow()}},Map,Set,URL,Error,Number,JSON,AbortSignal,console:{log(){},error(){}}});});
 await loading;const url=`http://127.0.0.1:${server.address().port}`;
 const connect=async user=>{const s=io(url,{reconnection:false,extraHeaders:{'x-test-user':user}});clients.push(s);await new Promise((resolve,reject)=>{s.once('connect',resolve);s.once('connect_error',reject)});return s};
 const event=(s,name,data)=>new Promise((resolve,reject)=>{s.timeout(2000).emit(name,data,(error,result)=>error?reject(error):resolve(result))});const wait=()=>new Promise(resolve=>setTimeout(resolve,170));
 try{
  const host=await connect('host'),guest=await connect('guest');const created=await event(host,'party:create',{movieId:'1'.repeat(24)});assert.equal(created.ok,true);assert.ok(rows.get(created.roomId).expiresAt-Date.now()<=30*60*1000);await wait();await event(host,'party:join',{roomId:created.roomId});await event(guest,'party:join',{roomId:created.roomId});await wait();assert.equal((await event(guest,'party:control',{position:42,paused:true})).ok,false);assert.equal((await event(host,'party:control',{position:42,paused:true})).ok,true);
  const before={reads,writes};for(let i=0;i<3;i++){await wait();assert.equal((await event(host,'party:control',{position:42,paused:true})).ok,true)}assert.equal(writes,before.writes);assert.equal(reads,before.reads);
  const chatMessage=()=>new Promise(resolve=>host.once('party:chat',resolve));
  await wait();const originalEvent=chatMessage();assert.equal((await event(guest,'party:chat',{text:'Ready for movie night?'})).ok,true);const original=await originalEvent;assert.match(original.id,/^[a-f0-9]{24}$/);
  await wait();const replyEvent=chatMessage();assert.equal((await event(host,'party:chat',{text:'Absolutely!',replyToId:original.id,replyTo:{name:'Forged name',text:'Forged quote'}})).ok,true);const reply=await replyEvent;assert.equal(reply.replyTo.id,original.id);assert.equal(reply.replyTo.name,'guest');assert.equal(reply.replyTo.userId,'guest');assert.equal(reply.replyTo.text,'Ready for movie night?');
  await wait();assert.equal((await event(guest,'party:chat',{text:'Invalid reference',replyToId:'not-a-message'})).ok,false);
  const unjoined=await connect('unjoined');assert.equal((await event(unjoined,'party:voice-token',{})).ok,false);const disabled=await event(guest,'party:voice-token',{});assert.equal(disabled.ok,false);assert.match(disabled.message,/not configured/);assert.equal((await event(guest,'party:voice-leave',{})).ok,true);
  const manager=await connect('host');await event(manager,'party:create',{movieId:'1'.repeat(24)});await wait();await event(manager,'party:create',{movieId:'1'.repeat(24)});await wait();
  const blocked=await event(manager,'party:create',{movieId:'1'.repeat(24)});assert.equal(blocked.ok,false);assert.equal(blocked.activeRooms.length,3);assert.equal(blocked.activeRooms[0].title,'Test movie');
  const guestView=await connect('guest');const activeView=await event(guestView,'party:list',{});assert.equal(activeView.activeRooms.length,1);assert.equal(activeView.activeRooms[0].id,created.roomId);assert.equal(activeView.activeRooms[0].isHost,false);const guestHistory=history.get('guest:'+ '1'.repeat(24));history.delete('guest:'+ '1'.repeat(24));await wait();const membershipView=await event(guestView,'party:list',{});assert.equal(membershipView.activeRooms[0].id,created.roomId,'membership is discoverable without latest-title history');history.set(guestHistory._id,guestHistory);
  let ended=false;guest.once('party:ended',()=>{ended=true});await wait();assert.equal((await event(guest,'party:end',{roomId:created.roomId})).ok,false);assert.equal(rows.get(created.roomId).expiresAt>0,true);
  assert.equal((await event(manager,'party:end',{roomId:created.roomId})).ok,true);assert.equal(rows.get(created.roomId).expiresAt,0);await wait();assert.equal(ended,true);assert.equal((await event(manager,'party:create',{movieId:'1'.repeat(24)})).ok,true);
  const guestManager=await connect('guest');const listed=await event(guestManager,'party:list',{});assert.equal(listed.history.length,1);assert.equal(listed.history[0].position,42);assert.equal(listed.activeRooms.length,0);await wait();
  const fresh=await event(guestManager,'party:create',{movieId:'1'.repeat(24),historyId:created.roomId});assert.equal(fresh.ok,true);assert.equal(rows.get(fresh.roomId).position,42);
  const outsider=await connect('outsider');const privateList=await event(outsider,'party:list',{});assert.equal(privateList.history.length,0);assert.equal(privateList.activeRooms.length,0);await wait();assert.equal((await event(outsider,'party:create',{movieId:'1'.repeat(24),historyId:created.roomId})).ok,false);
  await wait();const episodeRoom=await event(outsider,'party:create',{episodeId:'2'.repeat(24)});assert.equal(episodeRoom.ok,true);await wait();const episodeList=await event(outsider,'party:list',{});assert.equal(episodeList.activeRooms[0].seriesId,'3'.repeat(24));assert.match(episodeList.activeRooms[0].title,/Test series · S2:E4 — The arrival/);
  await wait();await event(outsider,'party:join',{roomId:episodeRoom.roomId});await wait();assert.equal((await event(outsider,'party:chat',{text:'Cross-room reply',replyToId:original.id})).ok,false);
  await event(guestManager,'party:join',{roomId:fresh.roomId});clockOffset=31*60*1000;await cleanup();assert.ok(rows.get(fresh.roomId).expiresAt>clockNow(),'open party tab keeps the room alive');
  guestManager.disconnect();await wait();const leftExpiry=rows.get(fresh.roomId).expiresAt;assert.ok(leftExpiry-clockNow()<=30*60*1000);clockOffset+=29*60*1000;await cleanup();assert.ok(rows.has(fresh.roomId));clockOffset+=2*60*1000;await cleanup();assert.equal(rows.has(fresh.roomId),false,'room expires after 30 minutes without party tabs');assert.ok(history.has('guest:'+ '1'.repeat(24)),'saved continuity survives expiry');


  const remover=await connect('guest');const movieId='1'.repeat(24),episodeId='2'.repeat(24);
  assert.equal((await event(remover,'party:history-remove',{movieId,userId:'host'})).ok,true);
  assert.equal(history.get('guest:'+movieId).position,0);assert.equal(history.get('guest:'+movieId).hidden,true);
  assert.equal(history.get('host:'+movieId).position,42,'another account retains its progress');
  await wait();assert.equal((await event(remover,'party:list',{})).history.length,0);
  await wait();assert.equal((await event(remover,'party:create',{movieId,historyId:created.roomId})).ok,false,'hidden history cannot resume stale progress');
  await wait();assert.equal((await event(remover,'party:history-remove',{movieId,episodeId})).ok,false);
  const beforeRemove=rows.get(episodeRoom.roomId).position;
  assert.equal((await event(outsider,'party:history-remove',{episodeId})).ok,true);
  await cleanup();assert.equal(history.get('outsider:'+episodeId).hidden,true,'live room maintenance does not recreate removed history');assert.equal(rows.get(episodeRoom.roomId).position,beforeRemove,'removing personal history does not seek the shared room');
  await wait();const resetRoom=await event(remover,'party:create',{movieId});assert.equal(resetRoom.ok,true);assert.equal(rows.get(resetRoom.roomId).position,0);
  await wait();await event(remover,'party:join',{roomId:resetRoom.roomId});assert.equal(history.get('guest:'+movieId).hidden,false);assert.equal(history.get('guest:'+movieId).position,0);

 }finally{clients.forEach(s=>s.disconnect());await new Promise(resolve=>realtime.close(resolve));}
});
