import {useEffect,useState} from 'react';
import {Reply,X} from 'lucide-react';
import type {PartyChatMessage} from '@/lib/partyChat';
export default function FloatingPartyMessage({message,bubbleKey,userId,onReply,onDismiss}:{message:PartyChatMessage;userId:string;bubbleKey:string;onReply:()=>void;onDismiss:(key:string)=>void}){
 const [hovered,setHovered]=useState(false),[focused,setFocused]=useState(false);
 useEffect(()=>{if(hovered||focused)return;const timer=setTimeout(()=>onDismiss(bubbleKey),12000);return()=>clearTimeout(timer)},[hovered,focused,onDismiss,bubbleKey]);
 return <article className={'party-floating-bubble '+(message.replyTo?.userId===userId?'is-tagged':'')} onMouseEnter={()=>setHovered(true)} onMouseLeave={()=>setHovered(false)} onFocusCapture={()=>setFocused(true)} onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setFocused(false)}}>
  <header><span className="party-floating-avatar">{message.name.charAt(0).toUpperCase()}</span><strong>{message.name}</strong><button type="button" aria-label={'Dismiss message from '+message.name} onClick={()=>onDismiss(bubbleKey)}><X size={13}/></button></header>
  {message.replyTo&&<blockquote className="party-chat-quote"><strong>@{message.replyTo.name}</strong><span>{message.replyTo.text}</span></blockquote>}
  {message.replyTo?.userId===userId&&<small className="party-reply-tag">Replied to you</small>}<p>{message.text}</p><button type="button" className="party-floating-reply" onClick={onReply}><Reply size={13}/> Reply</button>
 </article>;
}
