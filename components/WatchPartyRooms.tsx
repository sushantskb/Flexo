import {useState} from 'react';
import Link from 'next/link';
import {Users,ChevronDown,Popcorn,Trash2,Loader2} from 'lucide-react';
import useWatchParties,{partyRequest,partyTime,notifyWatchPartiesChanged} from '@/hooks/useWatchParties';
import CreateWatchParty from './CreateWatchParty';
export function WatchPartyNav(){
 const {data,mutate,isLoading,isValidating,error:loadError}=useWatchParties();const [open,setOpen]=useState(false),[error,setError]=useState(''),[ending,setEnding]=useState('');
 const rooms=data?.activeRooms||[];
 return <div className="party-nav"><button className="party-nav-toggle" onClick={()=>{setOpen(!open);if(!open)void mutate().catch(()=>{})}} aria-expanded={open}><Users size={17}/><span>Re-enter room</span><b>{!data&&(isLoading||isValidating)?"…":!data&&loadError?"!":rooms.length}</b><ChevronDown size={12}/></button>{open&&<div className="party-nav-menu"><h2>Your movie nights</h2><p>Rooms close 30 minutes after the last party tab disconnects.</p>{!data&&(isLoading||isValidating)&&<p role="status">Checking your active rooms…</p>}{loadError&&<p role="alert">Could not refresh your rooms. {loadError.message} <button onClick={()=>void mutate().catch(()=>{})}>Retry</button></p>}{data&&!rooms.length&&!loadError&&<p>No active rooms. Start one from a movie or series.</p>}{rooms.map(room=><div className="party-room-item" key={room.id}><strong>{room.title}</strong><small>{room.watching?`${room.watching} connected`:'Waiting for friends'} · Resume at {partyTime(room.position)}</small><div><Link href={`/party/${room.id}`}>Re-enter room →</Link>{room.isHost&&<button disabled={!!ending} onClick={async()=>{setEnding(room.id);setError('');try{await partyRequest('party:end',{roomId:room.id});notifyWatchPartiesChanged();await mutate()}catch(e){setError((e as Error).message)}finally{setEnding('')}}}>{ending===room.id?'Ending…':'End room for everyone'}</button>}</div></div>)}{error&&<p role="alert">{error}</p>}</div>}</div>;
}
export function WatchPartyTitleRooms({movieId,seriesId}:{movieId?:string;seriesId?:string}){
 const {data}=useWatchParties();const rooms=(data?.activeRooms||[]).filter(room=>movieId?room.movieId===movieId:room.seriesId===seriesId);
 if(!rooms.length)return null;
 return <div className="party-title-rooms"><Users size={20}/><div><strong>{rooms.length} active {rooms.length===1?'room':'rooms'} for this title</strong>{rooms.map(room=><p key={room.id}>{room.title} · {partyTime(room.position)} · {room.watching} connected</p>)}<small>Use Re-enter room in the navbar to return or end a room.</small></div></div>;
}
export function WatchPartyContinue(){
 const {data,mutate}=useWatchParties();const history=data?.history||[];
 const [removing,setRemoving]=useState(''),[removeError,setRemoveError]=useState('');
 const remove=async(item:typeof history[number])=>{
  if(removing)return;const id=item.episodeId||item.movieId||'';setRemoving(id);setRemoveError('');
  try{await partyRequest('party:history-remove',item.episodeId?{episodeId:item.episodeId}:{movieId:item.movieId});await mutate(previous=>previous?{...previous,history:previous.history.filter(saved=>(saved.episodeId||saved.movieId)!==id)}:previous,false);notifyWatchPartiesChanged()}
  catch(error){setRemoveError(error instanceof Error?error.message:'Could not remove saved progress. Please try again.')}finally{setRemoving('')}
 };

 if(!history.length)return null;
 return <section className="party-continue"><h2><Popcorn size={24}/> Continue with friends</h2><p>Pick up the story. Bring the gang back.</p>{removeError&&<p role="alert" className="party-history-error">{removeError}</p>}<div className="party-continue-row">{history.map(item=>{const active=data?.activeRooms.find(room=>room.id===item.roomId);return <article className="party-history-card" key={item.episodeId||item.movieId}><div className="party-history-art">{item.thumbnailUrl&&<img loading="lazy" decoding="async" src={item.thumbnailUrl} alt=""/>}<span>🍿 WATCH WITH FRIENDS</span><b>{partyTime(item.position)}</b></div><div className="party-history-info"><div className="party-history-heading"><h3>{item.title}</h3><button type="button" className="party-history-remove" disabled={!!removing} title="Remove from Continue with friends and reset your saved party position" aria-label={`Remove ${item.title} from Continue with friends`} onClick={()=>void remove(item)}>{removing===(item.episodeId||item.movieId)?<Loader2 size={14} className="animate-spin"/>:<Trash2 size={14}/>}<span>{removing===(item.episodeId||item.movieId)?'Removing…':'Remove'}</span></button></div><p>{active?'Your room is still open':'Previous room ended or expired'} · Saved at {partyTime(item.position)}</p><CreateWatchParty movieId={item.movieId} episodeId={item.episodeId} historyId={item.roomId} label="New room · continue watching"/><small>A fresh invite and chat, starting from your saved position.</small></div></article>})}</div></section>;
}
