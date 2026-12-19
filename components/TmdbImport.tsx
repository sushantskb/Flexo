import { useToast } from "@/components/Toast";
import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { CatalogueMetadata, CastEntry } from '@/lib/catalogueMetadata';
export default function TmdbImport({kind,update,onTextImport}:{onTextImport?:(text:Record<string,string>)=>void;kind:'movie'|'series';update:(fn:(previous:CatalogueMetadata)=>CatalogueMetadata)=>void}) {
 const toast=useToast();
 const [target,setTarget]=useState<HTMLElement|null>(null);
 useEffect(()=>{setTarget(document.getElementById('tmdb-import-top'));},[]);
 const [query,setQuery]=useState(''),[results,setResults]=useState<{id:number;title:string;year:string;overview:string}[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 async function request(params:Record<string,string>) {
  const response=await fetch(`/api/admin/tmdb?${new URLSearchParams({kind,...params})}`);const data=await response.json();
  if(!response.ok)throw new Error(data.message || 'Import failed. Try again.');return data;
 }
 async function search(){setBusy(true);setMessage('');try{const data=await request({q:query});setResults(data.results);if(!data.results.length)setMessage('No matches. Try a different title.');}catch(error){setMessage((error as Error).message);toast.error((error as Error).message)}finally{setBusy(false)}}
 async function importPeople(id:number){setBusy(true);setMessage('');try{const data=await request({id:String(id)});const people:CastEntry[]=[...data.cast,...data.crew];onTextImport?.(data.text || {});update(previous=>{
  const cast=previous.cast.map(person=>({...person}));
  for(const person of people){const existing=cast.find(entry=>entry.name.trim().toLowerCase()===person.name.trim().toLowerCase());if(existing){if(!existing.imageUrl)existing.imageUrl=person.imageUrl;if(!existing.character)existing.character=person.character;}else cast.push(person);}
  const directors: string[]=data.crew.filter((person:CastEntry)=>person.character.split(' / ').includes('Director')).map((person:CastEntry)=>person.name);
  const writers:string[]=data.crew.filter((person:CastEntry)=>/Writer|Screenplay|Story/.test(person.character)).map((person:CastEntry)=>person.name);
  const metadata = Object.fromEntries(Object.entries(data.metadata || {}).filter(([key,value])=>value && !previous[key as keyof CatalogueMetadata]));
  return {...previous,...metadata,cast,director:previous.director || [...new Set(directors)].join(', '),writers:previous.writers || [...new Set(writers)].join(', ')};
 });toast.success('Title details imported into your draft.');setResults([]);setMessage('Title details and credits imported into the draft. Existing values were preserved.');}catch(error){setMessage((error as Error).message);toast.error((error as Error).message)}finally{setBusy(false)}}
 const content = <div className="rounded-xl border border-fuchsia-400/20 bg-fuchsia-400/5 p-4 space-y-3"><div><h3 className="text-sm font-semibold">Import title details</h3><p className="mt-1 text-xs text-neutral-400">Search TMDB and select the correct title and year. Text details and credits fill empty fields. Artwork and video uploads stay manual.</p></div><div className="flex gap-2"><input aria-label="TMDB title search" value={query} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();if(!busy)void search();}}} placeholder={kind==='movie'?'Search movie title…':'Search series title…'} className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/20 px-3 py-2 text-sm"/><button type="button" disabled={busy || query.trim().length<2} onClick={()=>void search()} className="admin-secondary-action px-4 py-2 disabled:opacity-40">{busy?'Working…':'Search'}</button></div>{results.map(item=><button key={item.id} type="button" disabled={busy} onClick={()=>void importPeople(item.id)} className="block w-full rounded-lg border border-white/10 p-3 text-left hover:bg-white/5"><strong className="text-sm">{item.title} {item.year && `(${item.year})`}</strong><p className="text-xs text-neutral-400 line-clamp-2">{item.overview}</p><span className="text-xs text-fuchsia-300">Import title details →</span></button>)}{message && <p role="status" className="text-xs text-neutral-300">{message}</p>}<p className="text-[10px] text-neutral-500">Data and images supplied by TMDB. People without portraits keep a placeholder.</p></div>;
 return target ? createPortal(content,target) : content;
}
