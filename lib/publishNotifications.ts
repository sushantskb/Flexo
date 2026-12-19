import { createHash } from 'crypto';
import prismadb from '@/lib/prismadb';
import { getBunnyConfig } from '@/lib/bunnyConfig';
import { videoProcessingState } from '@/lib/videoProcessing';

export function publishReadiness(data: any, kind: 'movie'|'series') {
 const form = kind === 'series' ? data?.form : data;
 if (!form || !['title','description','genre','regionId','thumbnailUrl'].every(key=>typeof form[key]==='string' && form[key].trim())) return null;
 const ids:string[]=[];
 if(kind==='movie') { if(!form.duration?.trim() || !form.videoId) return null; ids.push(form.videoId); }
 else {
  const episodes=(data.seasons || []).flatMap((season:any)=>season.episodes || []);
  if(!episodes.length || episodes.some((episode:any)=>!episode.title?.trim() || !episode.duration?.trim() || !episode.videoId))return null;
  ids.push(...episodes.map((episode:any)=>episode.videoId));
 }
 if(form.trailerId)ids.push(form.trailerId);
 return {title:form.title as string,ids:[...new Set(ids)].sort()};
}
export async function notifyPublishReady(ownerId?:string, scope?:string) {
 if(!process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL) return {sent:0,configured:false};
 const drafts=await prismadb.adminDraft.findMany({where:{publishedId:null,...(ownerId?{ownerId}:{}),...(scope?{scope}: {})},orderBy:{updatedAt:'desc'},take:100});
 const config=await getBunnyConfig();let sent=0;
 for(const draft of drafts){
  const kind=draft.scope.startsWith('movie:')?'movie':draft.scope.startsWith('series:')?'series':null;
  if(!kind || draft.scope.endsWith(':bulk'))continue;
  const ready=publishReadiness(draft.data,kind);if(!ready)continue;
  const id=createHash('sha256').update(JSON.stringify([draft.ownerId,draft.scope,draft.generation,ready.ids])).digest('hex');
  const record=await prismadb.publishNotification.findUnique({where:{id}});if(record?.sentAt || (record && record.leaseUntil>new Date()))continue;
  let allReady=true;
  for(const videoId of ready.ids){
   if(!/^[a-f\d-]{36}$/i.test(videoId)){allReady=false;break;}
   const response=await fetch(`https://video.bunnycdn.com/library/${config.libraryId}/videos/${videoId}`,{headers:{AccessKey:config.apiKey},signal:AbortSignal.timeout(10000)});
   if(!response.ok || videoProcessingState(await response.json(),true).state!=='ready'){allReady=false;break;}
  }
  if(!allReady)continue;
  // Recheck the snapshot after remote work; never notify a changed/published draft.
  const latest=await prismadb.adminDraft.findUnique({where:{id:draft.id}});
  if(!latest || latest.publishedId || latest.revision!==draft.revision)continue;
  await prismadb.publishNotification.upsert({where:{id},create:{id,leaseUntil:new Date(0)},update:{}});
  const claimed=await prismadb.publishNotification.updateMany({where:{id,sentAt:null,leaseUntil:{lt:new Date()}},data:{leaseUntil:new Date(Date.now()+300000)}});
  if(!claimed.count)continue;
  try{
   const base=process.env.NEXTAUTH_URL || '';
   const draftId=draft.scope.split(':')[2];
   const link=`${base}/admin/add-${kind==='movie'?'movies':'series'}${draftId?`?draft=${encodeURIComponent(draftId)}`:''}`;
   const response=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':process.env.BREVO_API_KEY!,'Content-Type':'application/json',accept:'application/json'},body:JSON.stringify({sender:{email:process.env.BREVO_SENDER_EMAIL,name:process.env.BREVO_SENDER_NAME || 'Flixo Studio'},to:[{email:'sushantsrk2001@gmail.com'}],subject:`Ready to publish: ${ready.title}`,textContent:`${ready.title} has finished video processing and its required draft fields are filled.\n\nReview and publish: ${link}\n\nThe title remains private until you publish it.`,headers:{idempotencyKey:id}}),signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw new Error(`Email service returned HTTP ${response.status}`);
   await prismadb.publishNotification.update({where:{id},data:{sentAt:new Date()}});sent++;
  }catch(error){await prismadb.publishNotification.update({where:{id},data:{leaseUntil:new Date(0)}});throw error;}
 }
 return {sent,configured:true};
}
