import {useCallback,useEffect,useRef,useState} from 'react';
import type {Socket} from 'socket.io-client';
import type {Call,StreamVideoClient,StreamVideoParticipant} from '@stream-io/video-react-sdk';
export type VoiceSession={client:StreamVideoClient;call:Call};
type Credentials={apiKey:string;callType:string;callId:string;token:string;user:{id:string;name:string}};
const stopSession=async(session:VoiceSession|null)=>{
 if(!session)return;
 session.call.microphone.state.mediaStream?.getTracks().forEach(track=>track.stop());
 await session.call.microphone.disable(true).catch(()=>{});
 await session.call.leave().catch(()=>{});
 await session.client.disconnectUser().catch(()=>{});
};
export default function usePartyVoice({socket,roomId,enabled,connected}:{socket:Socket|null;roomId?:string;enabled:boolean;connected:boolean}){
 const resource=useRef<VoiceSession|null>(null),epoch=useRef(0),busy=useRef(false),micBusy=useRef(false);
 const [session,setSession]=useState<VoiceSession|null>(null),[status,setStatus]=useState<'idle'|'joining'|'joined'|'leaving'>('idle');
 const [error,setError]=useState(''),[muted,setMuted]=useState(true),[deafened,setDeafened]=useState(false),[toggling,setToggling]=useState(false),[reconnecting,setReconnecting]=useState(false);
 const [participants,setParticipants]=useState<StreamVideoParticipant[]>([]);
 const request=useCallback(()=>new Promise<Credentials>((resolve,reject)=>{
  if(!socket?.connected){reject(Error('Reconnect to the watch party before joining voice.'));return}
  socket.timeout(20000).emit('party:voice-token',{},(timeout:Error|null,result:any)=>timeout?reject(Error('Voice connection timed out. Please try again.')):result?.ok?resolve(result):reject(Error(result?.message||'Could not join voice chat.')));
 }),[socket]);
 const leave=useCallback(async()=>{
  const current=++epoch.current,active=resource.current;resource.current=null;busy.current=true;setStatus('leaving');setSession(null);setParticipants([]);setMuted(true);
  const remote=socket?.connected?new Promise<void>(resolve=>socket.timeout(15000).emit('party:voice-leave',{},()=>resolve())):Promise.resolve();
  await Promise.all([stopSession(active),remote]);
  if(current===epoch.current){busy.current=false;setStatus('idle')}
 },[socket]);
 useEffect(()=>{
  // A lost watch-party socket must not leave an independent microphone connection running.
  if(!connected||!roomId){++epoch.current;const active=resource.current;resource.current=null;void stopSession(active);busy.current=false;setSession(null);setStatus('idle');setParticipants([])}
  return()=>{++epoch.current;const active=resource.current;resource.current=null;void stopSession(active);if(socket?.connected)socket.emit('party:voice-leave',{},()=>{})};
 },[socket,roomId,connected]);
 const join=useCallback(async()=>{
  if(busy.current||resource.current)return;
  if(!enabled||!connected||!roomId){setError('Voice chat is not available for this room yet.');return}
  busy.current=true;setStatus('joining');setError('');const current=++epoch.current;
  try{
   let credentials=await request(),renewAt=Date.now()+13*60*1000;
   if(current!==epoch.current)return;
   const {StreamVideoClient}=await import('@stream-io/video-react-sdk');
   if(current!==epoch.current)return;
   const client=new StreamVideoClient({apiKey:credentials.apiKey,user:credentials.user,token:credentials.token,tokenProvider:async()=>{
    if(Date.now()<renewAt)return credentials.token;
    const next=await request();if(next.callId!==credentials.callId)throw Error('The voice session ended. Leave and join voice again.');
    credentials=next;renewAt=Date.now()+13*60*1000;return next.token;
   },options:{maxConnectUserRetries:2}});
   const call=client.call(credentials.callType,credentials.callId),active={client,call};resource.current=active;
   await call.camera.disable();await call.microphone.disable();
   if(current!==epoch.current){await stopSession(active);return}
   await call.join({create:false});
   if(current!==epoch.current){await stopSession(active);return}
   call.speaker.setVolume(1);setDeafened(false);setMuted(true);setSession(active);setStatus('joined');
  }catch(caught){
   if(current!==epoch.current)return;
   const active=resource.current;resource.current=null;await stopSession(active);
   if(socket?.connected)socket.emit('party:voice-leave',{},()=>{});
   setSession(null);setStatus('idle');setError(caught instanceof Error?caught.message:'Could not connect voice chat.');
  }finally{if(current===epoch.current)busy.current=false}
 },[enabled,connected,roomId,request,socket]);
 useEffect(()=>{
  if(!session)return;
  const subs=[
   session.call.state.participants$.subscribe(setParticipants),
   session.call.microphone.state.status$.subscribe(value=>setMuted(value!=='enabled')),
   session.call.state.callingState$.subscribe(value=>{
    setReconnecting(['reconnecting','migrating','offline'].includes(value));
    if(['left','reconnecting-failed'].includes(value)){setError('The voice call ended. You can join voice again.');void leave()}
   }),
  ];return()=>subs.forEach(sub=>sub.unsubscribe());
 },[session,leave]);
 const toggleMic=useCallback(async()=>{
  if(!resource.current||micBusy.current)return;micBusy.current=true;setToggling(true);setError('');
  try{const microphone=resource.current.call.microphone;if(microphone.state.status==='enabled')await microphone.disable(true);else await microphone.enable()}
  catch{setError('Microphone access failed. Allow microphone permission in your browser and try again.')}
  finally{micBusy.current=false;setToggling(false)}
 },[]);
 const toggleAudio=()=>{const next=!deafened;resource.current?.call.speaker.setVolume(next?0:1);setDeafened(next)};
 return {enabled,connected,session,status,error,muted,deafened,toggling,reconnecting,participants,join,leave,toggleMic,toggleAudio};
}
export type PartyVoice=ReturnType<typeof usePartyVoice>;
