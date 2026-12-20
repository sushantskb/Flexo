import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {useRouter} from 'next/router';
import {SWRConfig,type Middleware} from 'swr';
import {isCatalogueKey} from '@/lib/catalogueSWR';
import FlixoBrandLogo from './FlixoBrandLogo';

const LoadingContext=createContext<(token:symbol,pending:boolean)=>void>(()=>{});
export const catalogueLoadingMiddleware:Middleware=useSWRNext=>(key,fetcher,config)=>{
 const result=useSWRNext(key,fetcher,config),report=useContext(LoadingContext),token=useRef(Symbol('catalogue-request'));
 const tracked=isCatalogueKey(key)||(typeof key==='string'&&/^\/api\/(?:random|random-series|trending)(?:[/?]|$)/.test(key));
 const pending=tracked&&result.isLoading&&!result.error;
 useEffect(()=>{if(!tracked)return;const id=token.current;report(id,!!pending);return()=>report(id,false)},[tracked,pending,report]);
 return result;
};
const swrConfig={use:[catalogueLoadingMiddleware]};
type Phase='loading'|'intro'|'hidden';
export default function SiteCatalogueLoader({children}:{children:ReactNode}){
 const router=useRouter(),pending=useRef(new Set<symbol>()),settled=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const phaseRef=useRef<Phase>('loading'),startupPlayed=useRef(false),[phase,setPhase]=useState<Phase>('loading'),[intro,setIntro]=useState(false);
 const visible=phase!=='hidden';
 const changePhase=useCallback((next:Phase)=>{phaseRef.current=next;setPhase(next)},[]);
 const check=useCallback(()=>{if(!settled.current||pending.current.size||phaseRef.current!=='loading')return;if(!startupPlayed.current){startupPlayed.current=true;setIntro(true);changePhase('intro')}else changePhase('hidden')},[changePhase]);
 const finishIntro=useCallback(()=>{if(phaseRef.current==='intro')changePhase('hidden')},[changePhase]);
 const report=useCallback((token:symbol,loading:boolean)=>{if(loading)pending.current.add(token);else pending.current.delete(token);check()},[check]);
 useEffect(()=>{
  const settle=()=>{if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>{settled.current=true;check()},150)};
  const start=(_url:string,options:{shallow?:boolean})=>{if(options.shallow)return;settled.current=false;if(timer.current)clearTimeout(timer.current);setIntro(false);changePhase('loading')};
  const complete=(_url:string,options:{shallow?:boolean})=>{if(!options.shallow)settle()};
  settle();router.events.on('routeChangeStart',start);router.events.on('routeChangeComplete',complete);router.events.on('routeChangeError',settle);
  return()=>{if(timer.current)clearTimeout(timer.current);router.events.off('routeChangeStart',start);router.events.off('routeChangeComplete',complete);router.events.off('routeChangeError',settle)};
 },[router.events,check,changePhase]);
 useEffect(()=>{if(!visible)return;const previous=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previous}},[visible]);
 return <LoadingContext.Provider value={report}><SWRConfig value={swrConfig}><div aria-busy={visible}>{children}</div><div className={'flixo-site-loader '+(visible?'is-visible':'')} role="status" aria-label="Loading Flixo catalogue" aria-hidden={!visible} data-catalogue-loading={visible?'true':'false'} data-startup-phase={phase}><FlixoBrandLogo intro={intro} wordmark={!startupPlayed.current} onComplete={finishIntro}/></div></SWRConfig></LoadingContext.Provider>;
}
