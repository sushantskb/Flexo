import { adminOrigin } from '@/lib/adminOrigin';
import { createEmailPublishLink } from '@/lib/emailPublishLink';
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
  if(!form.trailerId)return null;
  const episodes=(data.seasons || []).flatMap((season:any)=>season.episodes || []);
  if(!episodes.length || episodes.some((episode:any)=>!episode.title?.trim() || !episode.duration?.trim() || !episode.videoId))return null;
  ids.push(...episodes.map((episode:any)=>episode.videoId));
 }
 if(form.trailerId)ids.push(form.trailerId);
 return {title:form.title as string,ids:[...new Set(ids)].sort()};
}
export async function notifyPublishReady(ownerId?:string, scope?:string, origin?:string) {
 if(!process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL) return {sent:0,configured:false};
 const drafts=await prismadb.adminDraft.findMany({where:{publishedId:null,...(ownerId?{ownerId}:{}),...(scope?{scope}: {})},orderBy:{updatedAt:'desc'},take:100});
 const config=await getBunnyConfig();let sent=0;
 for(const draft of drafts){
  const kind=draft.scope.startsWith('movie:')?'movie':draft.scope.startsWith('series:')?'series':null;
  if(!kind || !/^\w+:new(?::[a-f\d-]{36})?$/.test(draft.scope))continue;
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
  await prismadb.publishNotification.upsert({where:{id},create:{id,sentAt:null,leaseUntil:new Date(0)},update:{}});
  const claimed=await prismadb.publishNotification.updateMany({where:{id,OR:[{sentAt:null},{sentAt:{isSet:false}}],leaseUntil:{lt:new Date()}},data:{leaseUntil:new Date(Date.now()+300000)}});
  if(!claimed.count)continue;
  try{
   const base=origin || adminOrigin();
   const publishLink = await createEmailPublishLink(draft, base);
   const escape = (value:string) => value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
   const draftId=draft.scope.split(':')[2];
   const link=`${base}/admin/add-${kind==='movie'?'movies':'series'}${draftId?`?draft=${encodeURIComponent(draftId)}`:''}`;
   const response=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':process.env.BREVO_API_KEY!,'Content-Type':'application/json',accept:'application/json'},body:JSON.stringify({sender:{email:process.env.BREVO_SENDER_EMAIL,name:process.env.BREVO_SENDER_NAME || 'Flixo Studio'},to:[{email:'sushantsrk2001@gmail.com'}],subject:`Ready to publish: ${ready.title}`,htmlContent:`<h1>${escape(ready.title)} is ready to publish</h1><p>Video processing is complete. This link publishes only this draft after you enter your existing admin password.</p><p><a href="${escape(publishLink)}" style="display:inline-block;padding:14px 24px;background:#a831bd;color:white;border-radius:8px;text-decoration:none">Publish this ${kind}</a></p><p>Link expires in 24 hours and works once. Changing the draft invalidates it.</p><p><a href="${escape(link)}">Review in admin</a></p>`,headers:{idempotencyKey:id.slice(0,32)}}),signal:AbortSignal.timeout(15000)});
   if(!response.ok) { const failure = await response.json().catch(() => ({})); throw new Error(`Email service returned HTTP ${response.status}: ${failure.code || "unknown"} ${failure.message || ""}`); }
   await prismadb.publishNotification.update({where:{id},data:{sentAt:new Date()}});sent++;
  }catch(error){await prismadb.publishNotification.update({where:{id},data:{leaseUntil:new Date(0)}});throw error;}
 }
 return {sent,configured:true};
}
