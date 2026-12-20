import {createHash} from 'crypto';
import prismadb from '@/lib/prismadb';
import {getBunnyConfig} from '@/lib/bunnyConfig';
import {DraftError} from '@/lib/adminDrafts';
export async function discardDraftMedia(ownerId:string,scope:string){
 if(!/^(movie|series):new(?::[a-f\d-]{36})?$/.test(scope))throw new DraftError('Cloud cleanup is available only for unpublished new-title drafts.',400);
 const inScope=(value:string)=>value===scope || value.startsWith(`${scope}:`) && !(scope.endsWith(':new') && /^[a-f\d-]{36}(?::|$)/i.test(value.slice(scope.length+1)));
 const drafts=await prismadb.adminDraft.findMany();
 const outside=drafts.filter(draft=>!inScope(draft.scope)||draft.ownerId!==ownerId);
 const [movies,series,episodes]=await Promise.all([prismadb.movie.findMany(),prismadb.series.findMany(),prismadb.episode.findMany()]);
 const references=JSON.stringify([...outside.map(draft=>draft.data),...movies,...series,...episodes]);
 const uploads=(await prismadb.adminUpload.findMany({where:{ownerId}})).filter(item=>inScope(item.scope));
 const images=(await prismadb.adminImageUpload.findMany({where:{ownerId}})).filter(item=>inScope(item.scope));
 const active=uploads.length?await getBunnyConfig():null;
 for(const upload of uploads){
  const shared=await prismadb.adminUpload.findFirst({where:{id:upload.id,ownerId:{not:ownerId}}});
  if(shared || references.includes(upload.id))continue;
  if(active!.libraryId!==upload.libraryId)throw new DraftError('This draft uses a different video library. Restore its hosting configuration before discarding.',409);
  const response=await fetch(`https://video.bunnycdn.com/library/${active!.libraryId}/videos/${upload.id}`,{method:'DELETE',headers:{AccessKey:active!.apiKey},signal:AbortSignal.timeout(15000)});
  if(response.status !== 404) {
   const result = await response.json().catch(() => null);
   if(!response.ok || result?.success === false) throw new DraftError(`Video server rejected deletion (HTTP ${response.status}). Draft kept; retry cleanup.`,502);
   const check = await fetch(`https://video.bunnycdn.com/library/${active!.libraryId}/videos/${upload.id}`, { headers: { AccessKey: active!.apiKey }, cache: "no-store", signal: AbortSignal.timeout(10000) });
   if(check.status !== 404) throw new DraftError("Could not confirm video deletion. Draft kept; retry cleanup shortly.",502);
  }
 }
 for(const image of images){
  if(references.includes(image.publicId))continue;
  const key=process.env.CLOUDINARY_API_KEY,secret=process.env.CLOUDINARY_API_SECRET,cloud=process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  if(!key||!secret||!cloud)throw new DraftError('Cloudinary credentials are required to delete draft images.',503);
  const timestamp=Math.floor(Date.now()/1000),signature=createHash('sha1').update(`invalidate=true&public_id=${image.publicId}&timestamp=${timestamp}${secret}`).digest('hex');
  const body=new URLSearchParams({public_id:image.publicId,timestamp:String(timestamp),signature,api_key:key,invalidate:'true'});
  const response=await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/destroy`,{method:'POST',body,signal:AbortSignal.timeout(15000)});
  const result=await response.json();
  if(!response.ok||!['ok','not found'].includes(result.result))throw new DraftError('Image cleanup failed. Draft kept; retry to finish deleting its media.',502);
 }
 await prismadb.adminImageUpload.deleteMany({where:{id:{in:images.map(image=>image.id)}}});
}
