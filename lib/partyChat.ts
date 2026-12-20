export type PartyChatReply={id?:string;userId?:string;name:string;text:string};
export type PartyChatMessage={id?:string;name:string;text:string;userId?:string;at?:number;replyTo?:PartyChatReply};
const legacyReplyPrefix=(reply:PartyChatReply|null)=>!reply||reply.id?'':'↪ @'+reply.name.replace(/\s+/g,' ').slice(0,40)+':\n“'+reply.text.replace(/\s+/g,' ').slice(0,120)+'”\n\n';
export const partyMessageLimit=(reply:PartyChatReply|null)=>500-legacyReplyPrefix(reply).length;
export const partyChatPayload=(text:string,reply:PartyChatReply|null)=>({text:legacyReplyPrefix(reply)+text,...(reply?.id?{replyToId:reply.id}:{})});
/** Older socket servers accept text only. Keep their tagged quotes readable on updated clients. */
export function normalizePartyChatMessage(message:PartyChatMessage,members:{id:string;name:string}[]=[]):PartyChatMessage{
 if(message.replyTo)return message;
 const match=message.text.match(/^↪ @([^\n]{1,40}):\n“([^\n]{0,120})”\n\n([\s\S]*)$/u);
 if(!match)return message;
 const recipients=members.filter(member=>member.name.replace(/\s+/g,' ').slice(0,40)===match[1]);
 return {...message,text:match[3],replyTo:{name:match[1],text:match[2],...(recipients.length===1?{userId:recipients[0].id}:{})}};
}
