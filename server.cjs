const {createPartyVoice}=require('./lib/partyVoice.cjs');
const http=require('http');const next=require('next');const {Server}=require('socket.io');const {PrismaClient}=require('@prisma/client');const {getToken}=require('next-auth/jwt');const {randomBytes}=require('crypto');
const dev=process.env.NODE_ENV!=='production',port=Number(process.env.PORT||3000),hostname=process.env.HOSTNAME||'0.0.0.0';
const app=next({dev,hostname,port,...(dev?{turbopack:true}:{}),...(process.env.FLEXO_TEST_DIST_DIR?{conf:{distDir:process.env.FLEXO_TEST_DIST_DIR}}:{})}),db=new PrismaClient();
app.prepare().then(async()=>{
 const server=http.createServer(app.getRequestHandler());
 const io=new Server(server,{maxHttpBufferSize:8192,serveClient:false});
 const rooms=new Map(),idleTimeout=30*60*1000,voice=createPartyVoice({env:process.env});
 // Expiry maintenance must not delay opening the HTTP port on a slow MongoDB connection.
 void db.$runCommandRaw({update:'WatchParty',updates:[{q:{expiresAt:{$gt:Date.now()+idleTimeout}},u:{$set:{expiresAt:Date.now()+idleTimeout}},multi:true}]}).catch(error=>console.error('Party expiry migration:',error.message));
 const position=room=>Math.max(0,room.position+(room.paused?0:(Date.now()-room.at)/1000));
 async function remember(room,users=[...new Set([...room.members.values()].map(member=>member.id))]){const info=await asset(room);for(const userId of users){
  const id=`${userId}:${room.episodeId||room.movieId}`;
  const result=await db.$runCommandRaw({find:'WatchPartyHistory',filter:{_id:id},limit:1});const previous=result.cursor.firstBatch[0];
  if(previous?.hidden&&previous.roomId===room.id)continue;
  await db.$runCommandRaw({update:'WatchPartyHistory',updates:[{q:{_id:id,...(previous?{$or:[{hidden:{$ne:true}},{roomId:{$ne:room.id}}]}:{})},u:{$set:{userId,roomId:room.id,movieId:room.movieId,episodeId:room.episodeId||null,title:info.title,thumbnailUrl:info.thumbnailUrl||'',seriesId:info.seriesId||null,position:position(room),hidden:false,updatedAt:Date.now()}},upsert:!previous}]});
 }}

 io.use(async(socket,done)=>{try{
  const origin=socket.handshake.headers.origin;
  if(origin && new URL(origin).host!==socket.handshake.headers.host)throw Error('Origin rejected');
  const cookieRequest={headers:socket.request.headers,cookies:Object.fromEntries((socket.request.headers.cookie||'').split(';').map(part=>{const index=part.indexOf('=');return index<0?['','']:[part.slice(0,index).trim(),part.slice(index+1)]}))};
  const token=await getToken({req:cookieRequest,secret:process.env.NEXTAUTH_JWT_SECRET||process.env.NEXTAUTH_SECRET});
  if(!token?.email)throw Error('Session token missing or invalid');const user=await db.user.findUnique({where:{email:token.email}});if(!user)throw Error();socket.data.user={id:user.id,name:user.name||'Viewer'};done();
 }catch(error){console.error('Party authentication:',error.message);done(Error('Sign in to join a watch party.'))}});
 async function save(room){await db.$runCommandRaw({update:'WatchParty',updates:[{q:{_id:room.id},u:{$set:{movieId:room.movieId,episodeId:room.episodeId||null,hostId:room.hostId,memberIds:[...(room.memberIds||[])],voiceCallId:room.voiceCallId||null,position:room.position,paused:room.paused,at:room.at,version:room.version,expiresAt:room.expiresAt}},upsert:true}]});}
 async function find(id){if(!/^[a-f0-9]{32}$/.test(id))throw Error('Invalid room.');let room=rooms.get(id);if(!room){const result=await db.$runCommandRaw({find:'WatchParty',filter:{_id:id},limit:1});const row=result.cursor.firstBatch[0];if(!row)throw Error('Room not found.');room={...row,id:row._id,members:new Map()};rooms.set(id,room);if(room.voiceCallId){await voice.close(room);await save(room)};}if(room.expiresAt<Date.now())throw Error('Room expired.');return room;}
 async function asset(room){if(room.cachedAsset && Date.now()-room.assetAt<60000)return room.cachedAsset;const result=await resolveAsset(room);room.cachedAsset=result;room.assetAt=Date.now();return result;}
 async function resolveAsset(room){if(room.episodeId){const episode=await db.episode.findUnique({where:{id:room.episodeId},include:{season:{include:{series:true}}}});if(!episode)throw Error('Episode unavailable.');return {title:`${episode.season.series.title} · S${episode.season.number||1}:E${episode.number||1} — ${episode.title}`,videoUrl:episode.videoUrl,thumbnailUrl:episode.season.thumbnailUrl||episode.season.series.thumbnailUrl,seriesId:episode.season.seriesId};}const movie=await db.movie.findUnique({where:{id:room.movieId}});if(!movie)throw Error('Movie unavailable.');return {title:movie.title,videoUrl:movie.videoUrl,thumbnailUrl:movie.thumbnailUrl};}
 const state=room=>({id:room.id,voiceEnabled:voice.configured,hostId:room.hostId,position:room.position,paused:room.paused,at:room.at,version:room.version,movieId:room.movieId,episodeId:room.episodeId,members:[...room.members.values()].map(m=>({id:m.id,name:m.name}))});
 async function broadcast(room){io.to(room.id).emit('party:state',{...state(room),...await asset(room)});}
 io.on('connection',socket=>{
  const user=socket.data.user;let last=0,lastVoice=0;
  const action=(name,fn)=>socket.on(name,async(data,ack)=>{if(typeof ack!=='function')return;try{if(name==='party:voice-token'){if(Date.now()-lastVoice<1000)throw Error('Please wait before joining voice again.');lastVoice=Date.now()}else if(name!=='party:voice-leave'){if(Date.now()-last<150)throw Error('Please wait.');last=Date.now()}ack({ok:true,...await fn(data||{})});}catch(error){ack({ok:false,message:error.message||'Party request failed.'})}});
  action('party:list',async()=>{
   const historyResult=await db.$runCommandRaw({find:'WatchPartyHistory',filter:{userId:user.id,hidden:{$ne:true}},sort:{updatedAt:-1},limit:20});const history=historyResult.cursor.firstBatch.filter(item=>!item.hidden);
   const result=await db.$runCommandRaw({find:'WatchParty',filter:{expiresAt:{$gt:Date.now()},$or:[{hostId:user.id},{memberIds:user.id},{_id:{$in:[...history.map(item=>item.roomId),...[...rooms.values()].filter(room=>[...room.members.values()].some(member=>member.id===user.id)).map(room=>room.id)]}}]},limit:20});
   const activeRooms=[];for(const row of result.cursor.firstBatch){const room=rooms.get(row._id)||{...row,id:row._id,members:new Map()};try{const info=await asset(room);activeRooms.push({id:room.id,title:info.title,thumbnailUrl:info.thumbnailUrl,seriesId:info.seriesId,movieId:room.movieId,episodeId:room.episodeId,position:position(room),expiresAt:room.expiresAt,watching:room.members.size,isHost:room.hostId===user.id});}catch{}}
   return {activeRooms,history:history.map(({_id,userId,...item})=>item)};
  });
  action('party:history-remove',async data=>{
   const assetId=data.episodeId||data.movieId;
   if(!/^[a-f0-9]{24}$/.test(assetId||'')||(data.movieId&&data.episodeId))throw Error('Choose one movie or episode.');
   const id=`${user.id}:${assetId}`,result=await db.$runCommandRaw({find:'WatchPartyHistory',filter:{_id:id,userId:user.id},limit:1});
   const existing=result.cursor.firstBatch[0];if(!existing)return {};
   const {_id,...saved}=existing;
   await db.$runCommandRaw({update:'WatchPartyHistory',updates:[{q:{_id:id,userId:user.id},u:{$set:{...saved,position:0,hidden:true,updatedAt:Date.now()}},upsert:false}]});return {};
  });
  action('party:create',async data=>{
   if(socket.data.room)throw Error('Leave your current party first.');
   const quota=await db.$runCommandRaw({count:'WatchParty',query:{hostId:user.id,expiresAt:{$gt:Date.now()}}});if(quota.n>=3){const result=await db.$runCommandRaw({find:'WatchParty',filter:{hostId:user.id,expiresAt:{$gt:Date.now()}},limit:3});const activeRooms=await Promise.all(result.cursor.firstBatch.map(async row=>{let title='Previous watch party';try{title=(await asset({...row,id:row._id})).title}catch{}return {id:row._id,title}}));return {ok:false,message:'You have three active rooms. Choose one to end before starting this movie night.',activeRooms};}
   if(!/^[a-f0-9]{24}$/.test(data.movieId||data.episodeId||''))throw Error('Choose a movie or episode.');
   if(data.historyId){const result=await db.$runCommandRaw({find:'WatchPartyHistory',filter:{_id:`${user.id}:${data.episodeId||data.movieId}`},limit:1});const previous=result.cursor.firstBatch[0];if(!previous||previous.hidden||previous.roomId!==data.historyId)throw Error('Saved movie night not found.');data.startPosition=previous.position;}
   const room={id:randomBytes(16).toString('hex'),movieId:data.movieId||null,episodeId:data.episodeId||null,hostId:user.id,position:Number.isFinite(data.startPosition)?Math.max(0,Math.min(86400,data.startPosition)):0,paused:true,at:Date.now(),version:1,expiresAt:Date.now()+idleTimeout,members:new Map()};await asset(room);await save(room);rooms.set(room.id,room);return {roomId:room.id};
  });
  action('party:join',async data=>{
   if(socket.data.room&&socket.data.room!==data.roomId)throw Error('Already joined another party.');const room=await find(data.roomId);
   if(room.members.size>=8&&!room.members.has(socket.id))throw Error('This party is full (8 viewers).');
   if(!room.members.size)room.hostId=user.id;
   room.memberIds=[...new Set([...(room.memberIds||[]),user.id])];room.members.set(socket.id,{...user,socketId:socket.id});socket.data.room=room.id;room.expiresAt=Date.now()+idleTimeout;await socket.join(room.id);await save(room);await remember(room,[user.id]);await broadcast(room);return {userId:user.id};
  });
  action('party:control',async data=>{
   const room=await find(socket.data.room||'');if(!room.members.has(socket.id))throw Error('Join the room first.');if(room.hostId!==user.id)throw Error('Only the host can control playback.');
   if(!Number.isFinite(data.position)||data.position<0||data.position>86400||typeof data.paused!=='boolean')throw Error('Invalid playback state.');
   const now=Date.now(),expected=room.position+(room.paused?0:(now-room.at)/1000);
   const changed=room.paused!==data.paused || Math.abs(expected-data.position)>1.25;
   // Heartbeats need no catalogue query, broadcast or database write when in sync.
   if(!changed && now-(room.lastPersist||0)<15000)return {};
   room.position=data.position;room.paused=data.paused;room.at=now;room.version++;
   if(changed)await broadcast(room);
   await save(room);room.lastPersist=now;return {};
  });
  action('party:voice-token',async()=>{
   const room=await find(socket.data.room||'');if(!room.members.has(socket.id))throw Error('Join the watch party first.');
   try{const result=await voice.join(room,user,socket.id,()=>socket.connected&&room.expiresAt>Date.now()&&rooms.get(room.id)===room&&room.members.has(socket.id));await save(room);return result}
   catch(error){console.error('Voice connection:',error.name);throw Error(voice.configured?'Could not connect voice chat. Please try again.':'Voice chat is not configured yet.')}
  });
  action('party:voice-leave',async()=>{const room=rooms.get(socket.data.room);if(room){await voice.leave(room,socket.id);await save(room)}return {}});
  action('party:chat',async data=>{const room=await find(socket.data.room||'');if(!room.members.has(socket.id))throw Error('Join the room first.');if(typeof data.text!=='string'||!data.text.trim()||data.text.length>500)throw Error('Message must be 1–500 characters.');let replyTo;
   if(data.replyToId!==undefined){if(typeof data.replyToId!=='string')throw Error('Invalid reply.');const original=(room.chat||[]).find(message=>message.id===data.replyToId);if(!original)throw Error('That message is no longer available to reply to.');replyTo={id:original.id,userId:original.userId,name:original.name,text:original.text};}
   const message={id:randomBytes(12).toString('hex'),name:user.name,userId:user.id,at:Date.now(),text:data.text.trim(),...(replyTo?{replyTo}:{})};room.chat=[...(room.chat||[]),message].slice(-100);io.to(room.id).emit('party:chat',message);return {};});
  action('party:end',async data=>{const room=await find(data.roomId||socket.data.room||'');if(room.hostId!==user.id)throw Error('Only the host can end the party.');await remember(room);room.expiresAt=0;await save(room);io.to(room.id).emit('party:ended');await voice.close(room);io.in(room.id).socketsLeave(room.id);rooms.delete(room.id);return {};});
  socket.on('disconnect',async()=>{try{const room=rooms.get(socket.data.room);if(!room)return;await voice.leave(room,socket.id);await remember(room,[user.id]);room.members.delete(socket.id);if(!room.members.size){room.position=position(room);room.at=Date.now();room.paused=true;room.expiresAt=Date.now()+idleTimeout;await save(room);}if(![...room.members.values()].some(m=>m.id===room.hostId)&&room.members.size){room.hostId=[...room.members.values()][0].id;room.version++;await save(room);}if(room.members.size)await broadcast(room);else rooms.delete(room.id);}catch{}});
 });
 let cleaning=false;
 const cleanup=setInterval(async()=>{if(cleaning)return;cleaning=true;try{
  // An open party socket is tab presence, including background tabs. Navbar sockets never join.
  for(const room of rooms.values())if(room.members.size){room.expiresAt=Date.now()+idleTimeout;await save(room);await remember(room);}
  for(const [id,room]of rooms)if(room.expiresAt<Date.now()){await voice.close(room);io.to(id).emit('party:ended');io.in(id).socketsLeave(id);rooms.delete(id);}
  void voice.flush().catch(()=>{});
  await db.$runCommandRaw({delete:'WatchParty',deletes:[{q:{expiresAt:{$lt:Date.now()}},limit:0}]});
 }catch(error){console.error('Party presence:',error.message)}finally{cleaning=false}},60000);cleanup.unref();
 server.listen(port,hostname,()=>console.log(`Flixo listening on ${port} with watch parties`));
});
