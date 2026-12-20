import useSWR from 'swr';
import {useEffect} from 'react';
import {useRouter} from 'next/router';
import useCurrentUser from './useCurrentUser';
export type PartyRoom={id:string;title:string;movieId?:string;episodeId?:string;seriesId?:string;thumbnailUrl?:string;position:number;expiresAt:number;watching:number;isHost:boolean};
export type PartyHistory=Omit<PartyRoom,'id'|'expiresAt'|'watching'|'isHost'>&{roomId:string;updatedAt:number};
export async function partyRequest(event:string,data:object={}){
 const {io}=await import('socket.io-client');
 return new Promise<any>((resolve,reject)=>{
  const socket=io({reconnection:false,transports:['websocket','polling']});
  const timer=setTimeout(()=>{socket.disconnect();reject(Error('The room server took too long. Please try again.'))},10000);
  const finish=(error:Error|null,result?:any)=>{clearTimeout(timer);socket.disconnect();if(error)reject(error);else resolve(result)};
  socket.once('connect_error',error=>finish(error));
  socket.once('connect',()=>socket.emit(event,data,(result:any)=>result.ok?finish(null,result):finish(Error(result.message))));
 });
}
export function notifyWatchPartiesChanged(){
 if(typeof window==='undefined')return;
 window.dispatchEvent(new Event('watch-parties-changed'));
 try{window.localStorage.setItem('watch-parties-changed',String(Date.now()))}catch{}
}
export default function useWatchParties(){
 const {data:account,isLoading:accountLoading,error:accountError}=useCurrentUser();const router=useRouter();
 const result=useSWR<{activeRooms:PartyRoom[];history:PartyHistory[]}>(account?.id?['watch-parties',account.id]:null,()=>partyRequest('party:list'),{refreshInterval:30000,dedupingInterval:3000,revalidateOnMount:true,revalidateOnFocus:true,shouldRetryOnError:true,errorRetryCount:2,errorRetryInterval:5000});
 const {mutate}=result;
 useEffect(()=>{if(!account?.id)return;const refresh=()=>{void mutate().catch(()=>{})};const storage=(event:StorageEvent)=>{if(event.key==='watch-parties-changed')refresh()};window.addEventListener('watch-parties-changed',refresh);window.addEventListener('storage',storage);window.addEventListener('pageshow',refresh);router.events.on('routeChangeComplete',refresh);return()=>{window.removeEventListener('watch-parties-changed',refresh);window.removeEventListener('storage',storage);window.removeEventListener('pageshow',refresh);router.events.off('routeChangeComplete',refresh)}},[account?.id,mutate,router.events]);
 return {...result,isLoading:accountLoading||result.isLoading,error:accountError||result.error};
}
export const partyTime=(seconds:number)=>`${Math.floor(seconds/3600)?`${Math.floor(seconds/3600)}:`:''}${String(Math.floor(seconds/60)%60).padStart(2,'0')}:${String(Math.floor(seconds)%60).padStart(2,'0')}`;
