import {notifyWatchPartiesChanged} from '@/hooks/useWatchParties';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useRouter} from 'next/router';
import {Users,ArrowUpRight,Sparkles,Loader2,Popcorn,X} from 'lucide-react';
export default function CreateWatchParty({movieId,episodeId,historyId,label}:{movieId?:string;episodeId?:string;historyId?:string;label?:string}){
 const router=useRouter(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [activeRooms,setActiveRooms]=useState<{id:string;title:string}[]>([]);
 const cancel=useRef<(()=>void)|null>(null);
 useEffect(()=>()=>{cancel.current?.()},[]);
 const create=async(endRoomId?:string)=>{
  if(busy)return;setBusy(true);setError('');
  try{
   // Load the realtime client only when it is needed, not on every movie page.
   const {io}=await import('socket.io-client');const socket=io({reconnection:false,transports:['websocket','polling']});let finished=false;
   const finish=()=>{finished=true;clearTimeout(timeout);socket.disconnect();cancel.current=null;};
   const fail=(message:string)=>{if(finished)return;finish();setBusy(false);setError(message);};
   const timeout=setTimeout(()=>fail('The room is taking too long to respond. Please try again.'),15000);
   cancel.current=()=>{finish();setBusy(false)};
   const start=()=>socket.emit('party:create',{movieId,episodeId,historyId},async(result:any)=>{
    if(finished)return;
    if(!result.ok){setActiveRooms(result.activeRooms||[]);fail(result.message);return;}
    finish();notifyWatchPartiesChanged();try{await router.push(`/party/${result.roomId}`);}catch{setError('Room created, but navigation failed. Please try again.');setBusy(false)}
   });
   socket.on('connect',()=>{if(!endRoomId){start();return;}socket.emit('party:end',{roomId:endRoomId},(result:any)=>{if(finished)return;if(!result.ok){fail(result.message);return;}setActiveRooms(rooms=>rooms.filter(room=>room.id!==endRoomId));setTimeout(()=>{if(!finished)start()},170);});});socket.on('connect_error',error=>fail(error.message));
  }catch{setBusy(false);setError('Could not connect to the room. Please try again.');}
 };
 return <><div className="party-launch-action"><button type="button" disabled={busy||(!movieId&&!episodeId)} className="party-launch-button" onClick={()=>void create()}><span className="party-launch-icon"><Users size={19}/></span><span>{label||'Watch with friends'}<small>Your people. Your private cinema.</small></span>{busy?<Loader2 size={16} className="animate-spin"/>:<ArrowUpRight size={17}/>}</button>{error&&<p role="alert" className="party-launch-error">{error}</p>}{activeRooms.length>0&&<div className="party-existing-rooms"><p>Ending a room disconnects everyone in it.</p>{activeRooms.map(room=><div key={room.id}><span>{room.title}<small>Room {room.id.slice(-6)}</small></span><button type="button" disabled={busy} onClick={()=>void create(room.id)}>End &amp; start new</button></div>)}</div>}</div>{busy&&createPortal(<div className="party-welcome-overlay" role="status" aria-live="polite"><div className="party-welcome-card"><div className="party-welcome-stars" aria-hidden="true"><span>✦</span><span>✧</span><span>✦</span></div><div className="party-popcorn-art" aria-hidden="true"><span className="party-popcorn-kernel k1">●</span><span className="party-popcorn-kernel k2">●</span><span className="party-popcorn-kernel k3">●</span><div className="party-popcorn-ticket">ADMIT<br/><strong>YOUR CREW</strong></div><div className="party-popcorn-bucket"><Popcorn size={82} strokeWidth={1.3}/></div><span className="party-movie-spark">✦</span></div><div className="party-welcome-eyebrow"><Sparkles size={13}/> MOVIE NIGHT, REIMAGINED</div><h2>Pass the popcorn.<br/><span>Bring your people.</span></h2><p>Different sofas. Same goosebumps.<br/>Your private cinema is coming together.</p><div className="party-welcome-loading"><Loader2 size={14} className="animate-spin"/> Setting the scene…</div><button type="button" className="party-welcome-cancel" onClick={()=>{cancel.current?.();setBusy(false)}}><X size={12}/> Cancel</button></div></div>,document.body)}</>;
}
