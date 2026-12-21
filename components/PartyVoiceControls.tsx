import {Headphones,Mic,MicOff,PhoneOff,Volume2,VolumeX,Loader2,X} from 'lucide-react';
import {useMediaState} from '@vidstack/react';
import type {PartyVoice} from '@/hooks/usePartyVoice';
export default function PartyVoiceControls({voice,compact=false,sidebar=false}:{voice:PartyVoice;compact?:boolean;sidebar?:boolean}){
 const joining=voice.status==='joining',leaving=voice.status==='leaving',joined=voice.status==='joined';
 return <div className={'party-voice-controls '+(compact?'is-compact':'')+(sidebar?' is-sidebar':'')+(joined?' is-joined':'')}>
  {!compact&&<div className="party-voice-heading"><span><Headphones size={20}/></span><div><strong>{joined?'Voice connected':'Room voice'}</strong><p>{voice.enabled?'Watch together. Talk together.':'Voice chat is not available in this room yet.'}</p></div></div>}
  <div className="party-voice-actions">
   {!joined&&!joining&&!leaving&&<button type="button" className="party-voice-join" disabled={!voice.enabled||!voice.connected} onClick={()=>void voice.join()}><Headphones size={16}/> Join voice</button>}
   {(joining||leaving)&&<span className="party-voice-progress"><Loader2 size={15} className="animate-spin"/>{joining?'Joining voice…':'Leaving voice…'}</span>}
   {joining&&<button type="button" aria-label="Cancel voice connection" onClick={()=>void voice.leave()}><X size={15}/></button>}
   {joined&&<><span className="party-voice-count"><i/>{voice.reconnecting?'Reconnecting…':voice.participants.length+' in voice'}</span><button type="button" title={voice.muted?'Unmute microphone':'Mute microphone'} aria-label={voice.muted?'Unmute microphone':'Mute microphone'} aria-pressed={!voice.muted} disabled={voice.toggling} onClick={()=>void voice.toggleMic()}>{voice.muted?<MicOff size={16}/>:<Mic size={16}/>}<span>{voice.muted?'Unmute':'Mute'}</span></button><button type="button" title={voice.deafened?'Enable voice audio':'Mute voice audio'} aria-label={voice.deafened?'Enable voice audio':'Mute voice audio'} aria-pressed={voice.deafened} onClick={voice.toggleAudio}>{voice.deafened?<VolumeX size={16}/>:<Volume2 size={16}/>}<span className="party-voice-audio-label">{voice.deafened?'Hear voice':'Mute voice'}</span></button><button type="button" className="party-voice-leave" title="Leave voice chat" aria-label="Leave voice chat" onClick={()=>void voice.leave()}><PhoneOff size={16}/></button></>}
  </div>
  {!compact&&joined&&voice.participants.length>0&&<div className="party-voice-members">{voice.participants.map(person=><span key={person.sessionId} className={person.isSpeaking?'is-speaking':''}><i/>{person.isLocalParticipant?'You':person.name||'Friend'}</span>)}</div>}
  {voice.error&&<p className="party-voice-error" role="status">{voice.error}</p>}
  {!compact&&joined&&<small className="party-voice-tip">Headphones keep the movie out of your microphone.</small>}
 </div>;
}
export function FullscreenPartyVoice({voice}:{voice:PartyVoice}){
 const fullscreen=useMediaState('fullscreen');if(!fullscreen)return null;
 return <div className="party-fullscreen-voice" onClick={event=>event.stopPropagation()} onPointerDown={event=>event.stopPropagation()} onKeyDown={event=>event.stopPropagation()}><PartyVoiceControls voice={voice} compact/></div>;
}
