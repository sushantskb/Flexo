import Link from 'next/link';
import PartyArrivalNotice from '@/components/PartyArrivalNotice';
import dynamic from 'next/dynamic';
import usePartyVoice from '@/hooks/usePartyVoice';
import PartyVoiceControls,{FullscreenPartyVoice} from '@/components/PartyVoiceControls';
import {normalizePartyChatMessage,partyChatPayload,partyMessageLimit} from '@/lib/partyChat';
import type {PartyChatMessage,PartyChatReply} from "@/lib/partyChat";
import FullscreenPartyChat from "@/components/FullscreenPartyChat";
import FlixoVideoIntro from "@/components/FlixoVideoIntro";
import {notifyWatchPartiesChanged} from '@/hooks/useWatchParties';
import Head from "next/head";
import { ArrowLeft, Check, Crown, Link2, LockKeyhole, LogOut, MessageCircle, Send, Users, Wifi, WifiOff, X } from "lucide-react";
import usePlaybackWatchTime from "@/hooks/usePlaybackWatchTime";
import { useSelectionStore } from "@/zustand/useSelectStore";
import {useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/router';
import {io,Socket} from 'socket.io-client';
import {MediaPlayer,MediaProvider,type MediaPlayerInstance} from '@vidstack/react';
import {PlyrLayout,plyrLayoutIcons} from '@vidstack/react/player/layouts/plyr';
import '@vidstack/react/player/styles/base.css';
import '@vidstack/react/player/styles/plyr/theme.css';
const PartyVoiceAudio=dynamic(()=>import('@/components/PartyVoiceAudio'),{ssr:false});
type State={voiceEnabled?:boolean;id:string;movieId?:string;episodeId?:string;hostId:string;position:number;paused:boolean;at:number;version:number;videoUrl:string;title:string;members:{id:string;name:string}[]};
export default function Party(){
 const watchTime=usePlaybackWatchTime();
 const {profile}=useSelectionStore();
 const router=useRouter(),player=useRef<MediaPlayerInstance>(null),socket=useRef<Socket|null>(null),snapshot=useRef<State|null>(null),applying=useRef(false);
 const identity=useRef('');
 const savedPlayback=useRef('');
 const [state,setState]=useState<State|null>(null),[userId,setUserId]=useState(''),[error,setError]=useState(''),[connected,setConnected]=useState(false),[messages,setMessages]=useState<PartyChatMessage[]>([]),[text,setText]=useState('');
 const voice=usePartyVoice({socket:socket.current,roomId:state?.id,enabled:!!state?.voiceEnabled,connected});
 const [replyTo,setReplyTo]=useState<PartyChatReply|null>(null);
 const beginReply=(message:PartyChatMessage)=>{setReplyTo({id:message.id,userId:message.userId,name:message.name,text:message.text})};
 const [copied,setCopied]=useState(false),[sending,setSending]=useState(false),[tab,setTab]=useState<'chat'|'friends'>('chat');
 const feed=useRef<HTMLDivElement>(null),follow=useRef(true);
 useEffect(()=>{if(follow.current&&feed.current)feed.current.scrollTop=feed.current.scrollHeight;},[messages,tab]);
 const synchronize=()=>{const value=snapshot.current,video=player.current;if(!value||!video||!video.duration||video.el?.hasAttribute('data-flixo-intro'))return;applying.current=true;const target=Math.min(video.duration,Math.max(0,value.position+(value.paused?0:(Date.now()-value.at)/1000)));if(Math.abs(video.currentTime-target)>1.5)video.currentTime=target;if(value.paused)video.pause();else void video.play().catch(()=>setError('Press play once to enable playback in this browser.'));setTimeout(()=>{applying.current=false},500)};
 useEffect(()=>{if(typeof router.query.roomId!=='string')return;const client=io({transports:['websocket','polling']});socket.current=client;
 client.on('connect',()=>{setConnected(true);client.emit('party:join',{roomId:router.query.roomId},(result:any)=>{if(!result.ok)setError(result.message);else{identity.current=result.userId;setUserId(result.userId);setError('');notifyWatchPartiesChanged()}})});client.on('disconnect',()=>setConnected(false));client.on('connect_error',error=>setError(error.message));client.on('party:state',(value:State)=>{if(snapshot.current && value.version<snapshot.current.version)return;snapshot.current=value;setState(value);synchronize()});client.on('party:chat',(message)=>setMessages(previous=>[...previous.slice(-99),{...normalizePartyChatMessage(message,snapshot.current?.members),at:message.at||Date.now()}]));client.on('party:ended',()=>{notifyWatchPartiesChanged();setError('This party has ended.');snapshot.current=null;player.current?.pause();setState(null);void router.push('/')});
 const timer=setInterval(()=>{if(snapshot.current?.hostId!==identity.current)synchronize();else if(player.current&&client.connected)client.emit('party:control',{position:player.current.currentTime,paused:player.current.paused},()=>{})},3000);return()=>{clearInterval(timer);client.disconnect();notifyWatchPartiesChanged()};
 },[router.query.roomId]);
 useEffect(()=>{
  const save=async()=>{const media=player.current,value=snapshot.current;if(!media||!value||media.currentTime<3||!Number.isFinite(media.duration)||media.duration<=0)return;const marker=JSON.stringify([profile?.id,value.movieId,value.episodeId,Math.floor(media.currentTime)]);if(marker===savedPlayback.current)return;const delta=watchTime.takePending();try{const response=await fetch('/api/watch-progress',{method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,body:JSON.stringify({playbackContext:'party',profileId:profile?.id||null,contentType:value.episodeId?'episode':'movie',movieId:value.episodeId?undefined:value.movieId,episodeId:value.episodeId||undefined,title:value.title,currentTime:media.currentTime,duration:media.duration,watchedSecondsDelta:Math.min(30,delta)})});if(!response.ok)watchTime.restorePending(delta);else savedPlayback.current=marker;}catch{watchTime.restorePending(delta)}};
  const timer=setInterval(()=>{void save()},5000);const hide=()=>{void save()};window.addEventListener('pagehide',hide);return()=>{clearInterval(timer);window.removeEventListener('pagehide',hide);void save()};
 },[profile?.id,watchTime.takePending,watchTime.restorePending]);
 useEffect(()=>{
  const media=player.current;if(!media||!state?.id||!userId)return;
  const guard=(event:Event)=>{const value=snapshot.current;if(!value||value.hostId===identity.current)return;
   // A guest may start local playback to satisfy browser autoplay rules when the host is playing.
   if(event.type==='media-play-request'&&!value.paused)return;
   event.preventDefault();event.stopImmediatePropagation();setError('Only the host/admin can play, pause or seek for the room.');
  };
  const events=['media-play-request','media-pause-request','media-seek-request','media-seeking-request'];
  events.forEach(name=>media.addEventListener(name,guard,true));return()=>events.forEach(name=>media.removeEventListener(name,guard,true));
 },[state?.id,userId]);
 const host=state?.hostId===userId;
 const control=()=>{if(applying.current||!socket.current?.connected||!player.current)return;if(snapshot.current?.hostId!==userId){setError('Only the host/admin can play, pause or seek for the room.');synchronize();return;}socket.current.emit('party:control',{position:player.current.currentTime,paused:player.current.paused},(result:any)=>{if(!result.ok)setError(result.message)})};
 const sendMessage=async(event:React.FormEvent)=>{
  event.preventDefault();if(!text.trim()||sending||!socket.current?.connected||!state)return;
  if(text.length>partyMessageLimit(replyTo)){setError('Shorten your reply to '+partyMessageLimit(replyTo)+' characters, or cancel the quoted reply.');return;}
  setSending(true);socket.current.timeout(8000).emit('party:chat',partyChatPayload(text,replyTo),(timeout:Error|null,result:any)=>{
   setSending(false);if(timeout)setError('Message could not be confirmed. Check the chat before retrying.');else if(result?.ok){setText('');setReplyTo(null)}else setError(result?.message||'Message could not be sent.');
  });
 };
 return <main className="party-page">
  <Head><title>{state?.title ? `${state.title} · Watch together` : 'Watch together'} · Flixo</title></Head>
  <div className="party-ambient" aria-hidden="true"/>
  <header className="party-header">
   <Link href="/" className="party-brand" aria-label="Flixo home"><span className="party-brand-mark">f</span>flixo<span className="party-brand-divider"/><span className="party-brand-label">WATCH TOGETHER</span></Link>
   <div className="party-header-actions"><span className={`party-connection ${connected?'is-connected':''}`}>{connected?<Wifi size={13}/>:<WifiOff size={13}/>}<span>{connected?'Room connected':'Reconnecting'}</span></span><button className="party-button party-invite" onClick={()=>void navigator.clipboard.writeText(window.location.href).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),2500)}).catch(()=>setError('Copy the URL from your browser.'))}>{copied?<Check size={15}/>:<Link2 size={15}/>} {copied?'Link copied':'Invite friends'}</button><button className="party-icon-button" aria-label="Leave party" title="Leave party" onClick={()=>{void voice.leave();player.current?.pause();void router.push('/')}}><LogOut size={17}/></button></div>
  </header>
  <div className="party-content">
   <div className="party-title-row"><div><Link className="party-back" href={state?.movieId?`/watch/${state.movieId}`:'/'}><ArrowLeft size={13}/> Back to title</Link><div className="party-eyebrow"><span/> YOUR PRIVATE SCREENING</div><h1>{state?.title||'Getting the room ready…'}</h1><p>Good stories. Better company.</p></div><div className="party-private"><LockKeyhole size={13}/> Invite-only room</div></div>
   {error&&<div className="party-notice" role="status">{error}<button aria-label="Dismiss message" onClick={()=>setError('')}><X size={15}/></button></div>}
   <div className="party-layout">
    <section className="party-cinema" aria-label="Shared screening">
     <div className="party-player-shell">{state?<MediaPlayer ref={player} src={state.videoUrl} title={state.title} className="party-player" onTimeUpdate={()=>{if(player.current)watchTime.onTimeUpdate(player.current.currentTime,!player.current.paused)}} onCanPlay={synchronize} onPlay={control} onPause={control} onSeeked={control}><MediaProvider/><FlixoVideoIntro party key={state.id} onReady={synchronize}/><PlyrLayout icons={plyrLayoutIcons}/><PartyArrivalNotice roomId={state.id} members={state.members} connected={connected}/>{voice.session&&<PartyVoiceAudio session={voice.session} participants={voice.participants}/>}<FullscreenPartyVoice voice={voice}/><FullscreenPartyChat messages={messages} replyTo={replyTo} onReply={beginReply} onCancelReply={()=>setReplyTo(null)} userId={userId} text={text} setText={setText} connected={connected} sending={sending} onSend={sendMessage} error={error} onDismissError={()=>setError('')}/></MediaPlayer>:<div className="party-player-placeholder"><Users size={32}/><p>Bringing everyone together…</p></div>}</div>
     <div className="party-screening-info"><div className="party-sync"><span className={state?.paused?'is-paused':''}/>{!state?'Connecting to screening':state.paused?'Paused together':'Watching in sync'}</div><span>{state?.members.length||0} watching · Up to 8 friends</span></div>
     <div className="party-host-card"><div className="party-host-symbol"><Crown size={19}/></div><div><strong>{host?"You’re directing movie night":'Sit back. You’re in good company.'}</strong><p>{host?'Your play, pause and seek controls keep everyone together.':'The host controls playback for everyone. Press play once if your browser asks.'}</p></div>{host&&<button className="party-end" onClick={()=>socket.current?.emit('party:end',{},(result:any)=>{if(!result.ok)setError(result.message)})}>End party</button>}</div>
     <div className="party-guests-strip"><div className="party-avatar-stack">{state?.members.slice(0,5).map((member,index)=><span key={`${member.id}-${index}`} title={member.name} style={{zIndex:5-index}}>{member.name.charAt(0).toUpperCase()}</span>)}</div><span>{state?.members.length===1?'A great night starts with an invite.':'Your people. Your movie night.'}</span><button onClick={()=>setTab('friends')}>View friends <Users size={13}/></button></div>
    </section>
    <aside className="party-social" aria-label="Party chat and friends">
     <div className="party-social-tabs" role="tablist" aria-label="Room panel"><button role="tab" id="party-chat-tab" aria-selected={tab==='chat'} aria-controls="party-chat-panel" className={tab==='chat'?'is-active':''} onClick={()=>setTab('chat')}><MessageCircle size={16}/> Group chat <span>{messages.length}</span></button><button role="tab" id="party-friends-tab" aria-selected={tab==='friends'} aria-controls="party-friends-panel" className={tab==='friends'?'is-active':''} onClick={()=>setTab('friends')}><Users size={16}/> Friends <span>{state?.members.length||0}</span></button></div>
     <PartyVoiceControls voice={voice} sidebar/>
     {tab==='chat'?<div className="party-chat-panel" id="party-chat-panel" role="tabpanel" aria-labelledby="party-chat-tab"><div className="party-chat-intro"><span className="party-live-dot"/> THE CONVERSATION STARTS HERE <LockKeyhole size={11}/></div><div className="party-messages" ref={feed} role="log" aria-live="polite" aria-relevant="additions" aria-label="Group messages" onScroll={()=>{if(feed.current)follow.current=feed.current.scrollHeight-feed.current.scrollTop-feed.current.clientHeight<90;}}>
      {!messages.length?<div className="party-empty-chat"><div className="party-empty-symbol"><MessageCircle size={27}/><span>✦</span></div><h2>Movie night has a chat.</h2><p>Say hello, share a theory, or react to that scene. Only friends in this room can see your messages.</p><div className="party-chat-suggestion">Try “Anyone ready? 🍿”</div></div>:messages.map((message,index)=>{const mine=message.userId===userId;return <article key={index} className={'party-message '+(mine?'is-mine ':'')+(message.replyTo?.userId===userId&&!mine?'is-tagged':'')}><span className="party-message-avatar" aria-hidden="true">{message.name.charAt(0).toUpperCase()}</span><div className="party-message-body"><div className="party-message-meta"><strong>{mine?'You':message.name}</strong><time dateTime={new Date(message.at||0).toISOString()}>{new Date(message.at||0).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time></div>{message.replyTo&&<blockquote className="party-chat-quote"><strong>@{message.replyTo.name}</strong><span>{message.replyTo.text}</span></blockquote>}{message.replyTo?.userId===userId&&!mine&&<small className="party-reply-tag">Replied to you</small>}<p>{message.text}</p><button type="button" className="party-message-reply" onClick={()=>{beginReply(message);document.getElementById('party-message-input')?.focus()}}>Reply</button></div></article>})}
     </div><form className="party-chat-form" onSubmit={sendMessage}>{replyTo&&<div className="party-reply-composer"><blockquote className="party-chat-quote"><strong>Replying to @{replyTo.name}</strong><span>{replyTo.text}</span></blockquote><button type="button" aria-label="Cancel reply" onClick={()=>setReplyTo(null)}><X size={14}/></button></div>}<label htmlFor="party-message-input">Message the room</label><div className="party-compose"><input id="party-message-input" autoComplete="off" placeholder="Say something to your friends…" maxLength={partyMessageLimit(replyTo)} disabled={!connected||!state} value={text} onChange={event=>setText(event.target.value)}/><button disabled={!connected||!state||!text.trim()||sending} aria-label="Send message"><Send size={17}/></button></div><div className="party-compose-hint"><span>{sending?'Sending…':'Enter to send · Be kind, no spoilers'}</span><span>{text.length}/{partyMessageLimit(replyTo)}</span></div></form></div>:<div className="party-friends-panel" id="party-friends-panel" role="tabpanel" aria-labelledby="party-friends-tab"><h2>Everyone in the room</h2><p>Different places. Same great scene.</p>{state?.members.map((member,index)=><div className="party-friend" key={`${member.id}-${index}`}><span className="party-friend-avatar">{member.name.charAt(0).toUpperCase()}<i/></span><div><strong>{member.id===userId?`${member.name} (you)`:member.name}</strong><small>{member.id===state.hostId?'Hosting tonight':'Here for movie night'}</small></div>{member.id===state.hostId&&<Crown size={15}/>}</div>)}<div className="party-friends-note"><Link2 size={17}/><p>Make room for your people.<br/>Use <strong>Invite friends</strong> to share this private room.</p></div></div>}
    </aside>
   </div><footer className="party-footer"><span>Made for moments worth sharing.</span><span><LockKeyhole size={11}/> Private room · Chat disappears when you leave</span></footer>
  </div>
 </main>;
}
