import {useEffect,useRef,useState} from 'react';
/** Split the original logo into its wordmark and play symbol; wait for artwork before animating. */
export default function FlixoBrandLogo({intro=false,wordmark=false,onComplete}:{intro?:boolean;wordmark?:boolean;onComplete?:()=>void}){
 const image=useRef<HTMLImageElement>(null),finished=useRef(false),callback=useRef(onComplete);
 const [artworkReady,setArtworkReady]=useState(false);callback.current=onComplete;
 useEffect(()=>{if(image.current?.complete)setArtworkReady(true)},[]);
 const complete=()=>{if(!intro||finished.current)return;finished.current=true;callback.current?.()};
 useEffect(()=>{
  if(!intro){finished.current=false;return}
  if(!artworkReady)return;
  const timer=setTimeout(()=>{if(!finished.current){finished.current=true;callback.current?.()}},window.matchMedia('(prefers-reduced-motion: reduce)').matches?250:3600);
  return()=>clearTimeout(timer);
 },[intro,artworkReady]);
 return <div className={'flixo-brand-sequence '+(intro?'is-cinematic':'is-logo-loader')+(wordmark?' has-wordmark':'')+(artworkReady?' is-art-ready':'')} aria-hidden="true">
  <span className="flixo-brand-wordmark"><img ref={image} src="/logo_transparent.png" alt="" draggable={false} loading="eager" decoding="async" onLoad={()=>setArtworkReady(true)} onError={()=>setArtworkReady(true)}/></span>
  <span className="flixo-brand-symbol" onAnimationEnd={event=>{if(event.target===event.currentTarget&&event.animationName==='flixo-symbol-zoom')complete()}}><img src="/logo_transparent.png" alt="" draggable={false} loading="eager" decoding="async" onLoad={()=>setArtworkReady(true)} onError={()=>setArtworkReady(true)}/></span>
 </div>;
}
