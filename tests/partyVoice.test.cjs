const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPartyVoice,CONFIG,CALL_TYPE}=require('../lib/partyVoice.cjs');
function fixture(){
 const events=[];let failEnd=false;
 const call=id=>({getOrCreate:async data=>events.push(['create',id,data]),updateCallMembers:async data=>events.push(['members',id,data]),kickUser:async data=>events.push(['kick',id,data]),end:async()=>{events.push(['end',id]);if(failEnd)throw Error('offline')}});
 const client={video:{getCallType:async()=>{},updateCallType:async data=>events.push(['type',data]),call},upsertUsers:async()=>{},generateUserToken:data=>{events.push(['token',data]);return 'test-token'}};
 const voice=createPartyVoice({env:{STREAM_API_KEY:'public',STREAM_API_SECRET:'private'},clientFactory:()=>client});
 return {voice,events,room:{id:'room'},user:{id:'alice',name:'Alice'},fail(value){failEnd=value}};
}
test('disabled voice never constructs a provider client',async()=>{const voice=createPartyVoice({env:{},clientFactory:()=>{throw Error('must not connect')}});assert.equal(voice.configured,false);await assert.rejects(voice.join({}, {},'socket',()=>true),/not configured/)});
test('voice requires active watch membership and issues short-lived user tokens',async()=>{const {voice,room,user,events}=fixture();await assert.rejects(voice.join(room,user,'a',()=>false),/Join the watch party/);assert.equal(events.length,0);const result=await voice.join(room,user,'a',()=>true);assert.equal(result.callType,CALL_TYPE);assert.equal(result.user.id,'flixo_alice');assert.equal(JSON.stringify(result).includes('private'),false);assert.deepEqual(events.find(e=>e[0]==='token')[1],{user_id:'flixo_alice',validity_in_seconds:900});assert.deepEqual(CONFIG.grants.user,[]);assert.deepEqual(CONFIG.grants.call_member,['join-call','read-call','send-audio']);assert.equal(CONFIG.settings.video.enabled,false);assert.equal(CONFIG.settings.audio.mic_default_on,false)});
test('concurrent joins share one call; a user remains until their last tab leaves',async()=>{const {voice,room,user,events}=fixture();const results=await Promise.all([voice.join(room,user,'a',()=>true),voice.join(room,user,'b',()=>true),voice.join(room,{id:'bob',name:'Bob'},'c',()=>true)]);assert.equal(new Set(results.map(r=>r.callId)).size,1);await voice.leave(room,'a');assert.equal(events.filter(e=>e[0]==='kick').length,0);await voice.leave(room,'b');assert.equal(events.filter(e=>e[0]==='kick').length,1);await voice.leave(room,'c');assert.equal(room.voiceCallId,null);assert.equal(events.filter(e=>e[0]==='end').length,1);const next=await voice.join(room,user,'d',()=>true);assert.notEqual(next.callId,results[0].callId)});
test('leaving during authorization rolls back the call',async()=>{const {voice,room,user,events}=fixture();let checks=0;await assert.rejects(voice.join(room,user,'a',()=>++checks===1),/connection closed/);assert.equal(room.voiceCallId,null);assert.equal(events.filter(e=>e[0]==='end').length,1)});
test('failed provider cleanup retries and ending clears all voice members',async()=>{const f=fixture();await f.voice.join(f.room,f.user,'a',()=>true);f.fail(true);await f.voice.close(f.room);assert.equal(f.room.voiceSockets.size,0);assert.equal(f.room.voiceCallId,null);f.fail(false);await f.voice.flush();assert.equal(f.events.filter(e=>e[0]==='end').length,2)});
test('Stream missing call type HTTP 400 initializes an audio-only type with valid resolution defaults',async()=>{
 let created;const missing=Object.assign(Error('Stream error code 4: call type '+CALL_TYPE+' does not exist'),{metadata:{responseCode:400}});
 const client={video:{getCallType:async()=>{throw missing},createCallType:async config=>{created=config},call:()=>({getOrCreate:async()=>{},updateCallMembers:async()=>{}})},upsertUsers:async()=>{},generateUserToken:()=> 'test-token'};
 const voice=createPartyVoice({env:{STREAM_API_KEY:'key',STREAM_API_SECRET:'secret'},clientFactory:()=>client});
 await voice.join({id:'room'},{id:'alice',name:'Alice'},'socket',()=>true);
 assert.equal(created.settings.video.enabled,false);assert.ok(created.settings.video.target_resolution.width>=240);assert.ok(created.settings.video.target_resolution.height>=240);
 client.video.getCallType=async()=>{throw Object.assign(Error('Invalid API credentials'),{metadata:{responseCode:400}})};
 const invalid=createPartyVoice({env:{STREAM_API_KEY:'key',STREAM_API_SECRET:'secret'},clientFactory:()=>client});await assert.rejects(invalid.join({id:'other'},{id:'alice'},'socket',()=>true),/Invalid API credentials/);
});

test('each room member receives the explicit private-call role on create and refresh',async()=>{
 const {voice,room,user,events}=fixture();await voice.join(room,user,'a',()=>true);await voice.join(room,{id:'bob',name:'Bob'},'b',()=>true);await voice.join(room,user,'a',()=>true);
 for(const event of events.filter(e=>e[0]==='create'))assert.equal(event[2].data.members[0].role,'call_member');
 const grants=events.filter(e=>e[0]==='members'&&e[2].update_members).flatMap(e=>e[2].update_members);assert.deepEqual(grants.map(m=>[m.user_id,m.role]),[['flixo_alice','call_member'],['flixo_bob','call_member'],['flixo_alice','call_member']]);
 assert.deepEqual(CONFIG.grants.user,[]);
});
