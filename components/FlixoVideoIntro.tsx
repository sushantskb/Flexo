import {Popcorn,Sparkles} from 'lucide-react';
import FlixoBrandLogo from './FlixoBrandLogo';
import {useEffect,useRef,useState} from 'react';
import {useMediaPlayer,useMediaState} from '@vidstack/react';

/** Render inside MediaPlayer so branding stays inside the video, including fullscreen. */
export default function FlixoVideoIntro({cinematic=true,autoPlay=false,onReady,party=false}:{cinematic?:boolean;autoPlay?:boolean;onReady?:()=>void;party?:boolean}){
 const player=useMediaPlayer();
 const canPlay=useMediaState('canPlay'),waiting=useMediaState('waiting'),error=useMediaState('error');
 const [revealed,setRevealed]=useState(!cinematic),[brandIntro,setBrandIntro]=useState(cinematic);
 const readyCallback=useRef(onReady),started=useRef(false);readyCallback.current=onReady;
 useEffect(()=>{
  if(!cinematic)return;
  const element=player?.el;
  element?.setAttribute('data-flixo-intro','');
  const blockPlayback=(event:Event)=>{if(element?.hasAttribute('data-flixo-intro')){event.preventDefault();event.stopImmediatePropagation()}};
  const requests=['media-play-request','media-pause-request','media-seek-request'];
  requests.forEach(name=>element?.addEventListener(name,blockPlayback,true));
  return()=>{element?.removeAttribute('data-flixo-intro');requests.forEach(name=>element?.removeEventListener(name,blockPlayback,true))};
 },[player,cinematic]);
 useEffect(()=>{if(revealed&&(!canPlay||waiting))setBrandIntro(false)},[revealed,canPlay,waiting]);
 useEffect(()=>{if(!party||!cinematic)return;const timer=setTimeout(()=>setRevealed(true),2200);return()=>clearTimeout(timer)},[party,cinematic]);
 const ready=revealed&&canPlay&&!error;
 useEffect(()=>{
  if(!ready||started.current)return;
  started.current=true;player?.el?.removeAttribute('data-flixo-intro');
  if(readyCallback.current)readyCallback.current();
  else if(autoPlay)void player?.play().catch(()=>{});
 },[ready,player,autoPlay]);
 useEffect(()=>{if(error)player?.el?.removeAttribute('data-flixo-intro')},[error,player]);
 const visible=!error&&(!revealed||!canPlay||waiting);
 return <div className={`flixo-video-intro ${!revealed?'is-revealing':'is-buffering'} ${visible?'is-visible':''} ${cinematic?'':'is-preview'}`} aria-hidden={!visible} role="status" aria-label="Loading video" data-flixo-loading={visible?'true':'false'}>
  <div className="flixo-intro-halo" aria-hidden="true"/>
  {party?<div className="party-video-welcome"><div className="party-popcorn-art" aria-hidden="true"><div className="party-popcorn-bucket"><Popcorn size={76} strokeWidth={1.3}/></div><span className="party-movie-spark">✦</span></div>{!revealed&&<><div className="party-welcome-eyebrow"><Sparkles size={13}/> YOUR PRIVATE MOVIE NIGHT</div><h2>Pass the popcorn.<br/><span>Bring your people.</span></h2><p>Different sofas. Same goosebumps.</p></>}<small>{revealed?'Getting your movie ready…':'Welcome to Watch with Friends'}</small></div>:<FlixoBrandLogo intro={brandIntro} onComplete={()=>setRevealed(true)}/>}
 </div>;
}
