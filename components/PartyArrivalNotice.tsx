import {useEffect,useRef,useState} from 'react';
import {Popcorn,LogOut} from 'lucide-react';
type Member={id:string;name:string};
export default function PartyArrivalNotice({roomId,members,connected}:{roomId:string;members:Member[];connected:boolean}){
 const previous=useRef<{roomId:string;members:Map<string,Member>}|null>(null);
 const [arrivals,setArrivals]=useState<(Member&{kind:'joined'|'left'})[]>([]);
 useEffect(()=>{
  if(!connected){previous.current=null;setArrivals([]);return}
  const current=new Map(members.map(member=>[member.id,member]));
  const before=previous.current;
  previous.current={roomId,members:current};
  if(!before||before.roomId!==roomId){setArrivals([]);return}
  const joined=[...current.values()].filter(member=>!before.members.has(member.id)).map(member=>({...member,kind:'joined' as const}));
  const left=[...before.members.values()].filter(member=>!current.has(member.id)).map(member=>({...member,kind:'left' as const}));
  const notices=[...joined,...left];
  if(notices.length)setArrivals(notices.slice(-3));
 },[roomId,members,connected]);
 useEffect(()=>{if(!arrivals.length)return;const timer=setTimeout(()=>setArrivals([]),4200);return()=>clearTimeout(timer)},[arrivals]);
 return <div className="party-arrival-notices" role="status" aria-live="polite" aria-atomic="true">{arrivals.map(member=><div className={'party-arrival-card '+(member.kind==='left'?'is-departure':'')} key={member.id+member.kind}><span className="party-arrival-popcorn" aria-hidden="true">{member.kind==='left'?<LogOut size={23}/>:<Popcorn size={23}/>}</span><div><strong>{member.name} {member.kind==='left'?'left':'joined'} the room</strong><span>{member.kind==='left'?'Catch you at the next movie night.':'One more friend. A better movie night.'}</span></div><span className="party-arrival-spark" aria-hidden="true">✦</span></div>)}</div>;
}
