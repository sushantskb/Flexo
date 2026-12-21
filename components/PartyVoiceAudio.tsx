import {StreamVideo,StreamCall,ParticipantsAudio,type StreamVideoParticipant} from '@stream-io/video-react-sdk';
import type {VoiceSession} from '@/hooks/usePartyVoice';
export default function PartyVoiceAudio({session,participants}:{session:VoiceSession;participants:StreamVideoParticipant[]}){
 return <StreamVideo client={session.client}><StreamCall call={session.call}><ParticipantsAudio participants={participants.filter(person=>!person.isLocalParticipant)}/></StreamCall></StreamVideo>;
}
