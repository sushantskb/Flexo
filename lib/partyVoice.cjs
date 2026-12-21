const {randomBytes}=require('crypto');
const CALL_TYPE='flixo_watch_party';
const CONFIG={
 name:CALL_TYPE,
 grants:{user:[],guest:[],anonymous:[],call_member:['join-call','read-call','send-audio']},
 settings:{
  audio:{default_device:'speaker',mic_default_on:false,speaker_default_on:true,opus_dtx_enabled:true,redundant_coding_enabled:true},
  video:{enabled:false,target_resolution:{width:640,height:360}},screensharing:{enabled:false},backstage:{enabled:false},
  recording:{mode:'disabled'},transcription:{mode:'disabled'},
  limits:{max_participants:8,max_duration_seconds:14400},session:{inactivity_timeout_seconds:30},
  lifecycle:{mode:'single_use'},
 },
};
function createPartyVoice({env=process.env,clientFactory}={}){
 const configured=!!(env.STREAM_API_KEY&&env.STREAM_API_SECRET);
 let client,setup;const locks=new Map(),cleanupJobs=new Map();
 const provider=()=>client||(client=clientFactory?clientFactory():new (require('@stream-io/node-sdk').StreamClient)(env.STREAM_API_KEY,env.STREAM_API_SECRET,{timeout:10000}));
 const queue=(room,operation)=>{
  const result=(locks.get(room.id)||Promise.resolve()).then(operation),tail=result.catch(()=>{});
  locks.set(room.id,tail);void tail.then(()=>{if(locks.get(room.id)===tail)locks.delete(room.id)});
  return result;
 };
 const ensureType=()=>{
  if(!setup)setup=(async()=>{const api=provider().video;
   try{await api.getCallType({name:CALL_TYPE});await api.updateCallType(CONFIG)}
   catch(error){if(error.metadata?.responseCode!==404&&!(error.metadata?.responseCode===400&&String(error.message).includes('call type '+CALL_TYPE+' does not exist')))throw error;await api.createCallType(CONFIG)}
  })().catch(error=>{setup=undefined;throw error});
  return setup;
 };
 const call=id=>provider().video.call(CALL_TYPE,id);
 const cleanup=async job=>{
  if(job.userId){await call(job.callId).updateCallMembers({remove_members:[job.userId]});await call(job.callId).kickUser({user_id:job.userId})}
  else await call(job.callId).end();
 };
 const scheduleCleanup=async job=>{
  const key=job.callId+':'+(job.userId||'end');cleanupJobs.set(key,job);
  try{await cleanup(job);cleanupJobs.delete(key)}
  catch(error){if(error.metadata?.responseCode===404)cleanupJobs.delete(key)}
 };
 const stopCall=async room=>{
  const id=room.voiceCallId;room.voiceCallId=null;room.voiceSockets?.clear();
  if(id&&configured)await scheduleCleanup({room,callId:id});
 };
 return {
  configured,
  async join(room,user,socketId,isActive){
   if(!configured)throw Error('Voice chat is not configured yet.');
   return queue(room,async()=>{
    if(!isActive())throw Error('Join the watch party before joining voice.');
    await ensureType();const streamUser={id:'flixo_'+user.id,name:user.name,role:'user'};
    await provider().upsertUsers([streamUser,{id:'flixo_system',name:'Flixo',role:'user'}]);
    room.voiceSockets ||= new Map();
    room.voiceCallId ||= room.id+'-'+randomBytes(8).toString('hex');
    const callId=room.voiceCallId,voice=call(callId);
    try{
     await voice.getOrCreate({data:{created_by_id:'flixo_system',members:[{user_id:streamUser.id,role:'call_member'}],settings_override:CONFIG.settings,custom:{watch_party_id:room.id}}});
     await voice.updateCallMembers({update_members:[{user_id:streamUser.id,role:'call_member'}]});
     cleanupJobs.delete(callId+':'+streamUser.id);
     if(!isActive())throw Error('The watch party connection closed. Join the party again.');
     room.voiceSockets.set(socketId,streamUser.id);
     return {apiKey:env.STREAM_API_KEY,callType:CALL_TYPE,callId,user:{id:streamUser.id,name:user.name},token:provider().generateUserToken({user_id:streamUser.id,validity_in_seconds:900})};
    }catch(error){
     if(!room.voiceSockets.size)await stopCall(room);
     else if(![...room.voiceSockets.values()].includes(streamUser.id))await scheduleCleanup({room,callId,userId:streamUser.id});
     throw error;
    }
   });
  },
  leave(room,socketId){return queue(room,async()=>{
   const userId=room.voiceSockets?.get(socketId);if(!userId)return;
   room.voiceSockets.delete(socketId);if(!room.voiceSockets.size){await stopCall(room);return}
   if(![...room.voiceSockets.values()].includes(userId))await scheduleCleanup({room,callId:room.voiceCallId,userId});
  })},
  close(room){return queue(room,()=>stopCall(room))},
  async flush(){
   for(const [key,job]of [...cleanupJobs].slice(0,10))await queue(job.room,async()=>{
    if(cleanupJobs.get(key)!==job)return;
    if(job.userId&&[...(job.room.voiceSockets?.values()||[])].includes(job.userId)){cleanupJobs.delete(key);return}
    await scheduleCleanup(job);
   });
  },
 };
}
module.exports={createPartyVoice,CALL_TYPE,CONFIG};
