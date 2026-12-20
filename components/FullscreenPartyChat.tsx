import {partyMessageLimit} from '@/lib/partyChat';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useMediaState} from '@vidstack/react';
import {MessageCircle,Send,X} from 'lucide-react';

import type {PartyChatMessage as Message,PartyChatReply} from '@/lib/partyChat';
import FloatingPartyMessage from './FloatingPartyMessage';
type Props={messages:Message[];replyTo:PartyChatReply|null;onReply:(message:Message)=>void;onCancelReply:()=>void;userId:string;text:string;setText:(value:string)=>void;connected:boolean;sending:boolean;onSend:(event:React.FormEvent)=>void;error:string;onDismissError:()=>void};
export default function FullscreenPartyChat({messages,replyTo,onReply,onCancelReply,userId,text,setText,connected,sending,onSend,error,onDismissError}:Props){
 const fullscreen=useMediaState('fullscreen');
 const [open,setOpen]=useState(false),[unread,setUnread]=useState(0);
 const [floating,setFloating]=useState<{key:string;message:Message}[]>([]);const sequence=useRef(0);
 const dismissBubble=useCallback((key:string)=>setFloating(items=>items.filter(item=>item.key!==key)),[]);
 const toggle=useRef<HTMLButtonElement>(null),input=useRef<HTMLInputElement>(null),feed=useRef<HTMLDivElement>(null),follow=useRef(true),lastMessage=useRef(messages[messages.length-1]);
 useEffect(()=>{if(!fullscreen){setOpen(false);setUnread(0);setFloating([])}},[fullscreen]);
 useEffect(()=>{const latest=messages[messages.length-1];if(latest!==lastMessage.current&&fullscreen&&!open){const previous=lastMessage.current?messages.indexOf(lastMessage.current):-1;const incoming=messages.slice(previous+1).filter(message=>message.userId!==userId);if(incoming.length){setUnread(value=>value+incoming.length);setFloating(items=>[...items,...incoming.map(message=>({key:message.id||'bubble-'+(++sequence.current),message}))].slice(-3))}}lastMessage.current=latest;if(open){setUnread(0);setFloating([])}if(open&&follow.current&&feed.current)feed.current.scrollTop=feed.current.scrollHeight},[messages,open,fullscreen,userId]);
 useEffect(()=>{if(open){follow.current=true;if(feed.current)feed.current.scrollTop=feed.current.scrollHeight;input.current?.focus()}},[open]);
 if(!fullscreen)return null;
 const reply=(message:Message)=>{onReply(message);setOpen(true);requestAnimationFrame(()=>input.current?.focus())};
 const close=()=>{setOpen(false);toggle.current?.focus()};
 return <div className="party-fullscreen-ui" onPointerDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()} onDoubleClick={event=>event.stopPropagation()} onKeyDown={event=>{event.stopPropagation();if(event.key==='Escape'&&open){event.preventDefault();close()}}} onKeyUp={event=>event.stopPropagation()} onWheel={event=>event.stopPropagation()}>
  <button ref={toggle} type="button" className="party-fullscreen-chat-toggle" aria-label={open?'Hide fullscreen chat':'Show fullscreen chat'} aria-expanded={open} aria-controls="party-fullscreen-chat" onClick={()=>open?close():setOpen(true)}><MessageCircle size={17}/><span>Room chat</span>{unread>0&&<b aria-label={`${unread} unread messages`}>{unread>99?'99+':unread}</b>}</button>
  {!open&&floating.length>0&&<div className="party-floating-messages" role="log" aria-live="polite" aria-label="Floating room messages">{floating.map(item=><FloatingPartyMessage key={item.key} bubbleKey={item.key} userId={userId} message={item.message} onReply={()=>reply(item.message)} onDismiss={dismissBubble}/>)}</div>}
  {open&&<section id="party-fullscreen-chat" className="party-fullscreen-chat" aria-label="Fullscreen room chat">
   <header><div><strong>Movie night chat</strong><small><i className={connected?'is-connected':''}/>{connected?'Connected to your friends':'Reconnecting…'}</small></div><button type="button" aria-label="Close fullscreen chat" onClick={close}><X size={17}/></button></header>
   <div ref={feed} className="party-fullscreen-messages" role="log" aria-label="Fullscreen group messages" aria-live="polite" aria-relevant="additions" onScroll={()=>{if(feed.current)follow.current=feed.current.scrollHeight-feed.current.scrollTop-feed.current.clientHeight<64}}>
    {!messages.length?<p className="party-fullscreen-empty">🍿 Same movie. Same conversation.<br/>Say hello without leaving the screen.</p>:messages.map((message,index)=><article key={index} className={(message.userId===userId?'is-mine ':'')+(message.replyTo?.userId===userId&&message.userId!==userId?'is-tagged':'')}><div><strong>{message.userId===userId?'You':message.name}</strong><time dateTime={new Date(message.at||0).toISOString()}>{new Date(message.at||0).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time></div>{message.replyTo&&<blockquote className="party-chat-quote"><strong>@{message.replyTo.name}</strong><span>{message.replyTo.text}</span></blockquote>}{message.replyTo?.userId===userId&&message.userId!==userId&&<small className="party-reply-tag">Replied to you</small>}<p>{message.text}</p><button type="button" className="party-message-reply" onClick={()=>reply(message)}>Reply</button></article>)}
   </div>
   {replyTo&&<div className="party-reply-composer"><blockquote className="party-chat-quote"><strong>Replying to @{replyTo.name}</strong><span>{replyTo.text}</span></blockquote><button type="button" aria-label="Cancel fullscreen reply" onClick={onCancelReply}><X size={14}/></button></div>}
   <form onSubmit={onSend}><label className="sr-only" htmlFor="party-fullscreen-message">Message your friends</label><input ref={input} id="party-fullscreen-message" autoComplete="off" placeholder="Message your friends…" maxLength={partyMessageLimit(replyTo)} value={text} onChange={event=>setText(event.target.value)} disabled={!connected}/><button type="submit" disabled={!connected||!text.trim()||sending} aria-label="Send fullscreen message"><Send size={16}/></button></form><small className="party-fullscreen-hint">{sending?'Sending…':'Enter to send · Hide chat for a clear view'}</small>
  </section>}
  {error&&<div className="party-fullscreen-notice" role="status"><span>{error}</span><button type="button" aria-label="Dismiss fullscreen message" onClick={onDismissError}><X size={15}/></button></div>}
 </div>;
}
