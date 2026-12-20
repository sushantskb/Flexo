import {createHash} from 'crypto';
import prismadb from '@/lib/prismadb';
import {getBunnyConfig} from '@/lib/bunnyConfig';
import {bunnyVideoId,deleteBunnyVideo} from '@/lib/bunnyVideoDeletion';
import {DraftError} from '@/lib/adminDrafts';
function strings(value:unknown):string[]{if(typeof value==='string')return [value];if(Array.isArray(value))return value.flatMap(strings);if(value&&typeof value==='object')return Object.values(value).flatMap(strings);return [];}
export async function deleteCatalogueMedia(kind:'movie'|'series',id:string){
 const movie=kind==='movie'?await prismadb.movie.findUnique({where:{id}}):null;
 const series=kind==='series'?await prismadb.series.findUnique({where:{id},include:{seasons:{include:{episodes:true}}}}):null;
 const target=movie||series;if(!target)throw new DraftError('Title not found.',404);
 const scope=`${kind}:${id}`;
 const [movies,shows,episodes,drafts]=await Promise.all([prismadb.movie.findMany(),prismadb.series.findMany(),prismadb.episode.findMany(),prismadb.adminDraft.findMany()]);
 const seasonIds=new Set(series?.seasons.map(season=>season.id)||[]);
 const refs=JSON.stringify([...movies.filter(row=>kind!=='movie'||row.id!==id),...shows.filter(row=>kind!=='series'||row.id!==id),...episodes.filter(row=>!seasonIds.has(row.seasonId)),...drafts.filter(row=>row.scope!==scope&&!row.scope.startsWith(`${scope}:`)&&row.publishedId!==id).map(row=>row.data)]);
 const config=await getBunnyConfig();const videoIds=new Set<string>(),imageIds=new Set<string>();
 const cloud=process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
 for(const value of strings(target)){
  if(!value.startsWith('https://'))continue;
  const url=new URL(value);
  const host=new URL(config.hostname.includes('://')?config.hostname:`https://${config.hostname}`).hostname;
  if(url.hostname===host&&url.pathname.endsWith('/playlist.m3u8')){const videoId=bunnyVideoId(value,config.hostname);if(!refs.includes(videoId))videoIds.add(videoId);}
  if(url.hostname==='res.cloudinary.com'&&cloud&&url.pathname.startsWith(`/${cloud}/image/upload/`)){
   const match=url.pathname.match(/\/image\/upload\/(?:.*\/)?v\d+\/(.+)\.[^/.]+$/);
   if(!match)throw new DraftError('Cannot safely identify a Cloudinary image. Title kept.',409);
   const publicId=decodeURIComponent(match[1]);if(!refs.includes(publicId))imageIds.add(publicId);
  }
 }
 if(imageIds.size&&(!process.env.CLOUDINARY_API_KEY||!process.env.CLOUDINARY_API_SECRET))throw new DraftError('Configure Cloudinary API credentials to remove title images.',503);
 for(const videoId of videoIds){
  await deleteBunnyVideo(videoId,config);
  const check=await fetch(`https://video.bunnycdn.com/library/${config.libraryId}/videos/${videoId}`,{headers:{AccessKey:config.apiKey},cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(check.status!==404)throw new DraftError('Could not confirm video removal. Title kept; retry deletion.',502);
 }
 for(const publicId of imageIds){
  const timestamp=Math.floor(Date.now()/1000),signature=createHash('sha1').update(`invalidate=true&public_id=${publicId}&timestamp=${timestamp}${process.env.CLOUDINARY_API_SECRET}`).digest('hex');
  const response=await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/destroy`,{method:'POST',body:new URLSearchParams({public_id:publicId,timestamp:String(timestamp),api_key:process.env.CLOUDINARY_API_KEY!,signature,invalidate:'true'}),signal:AbortSignal.timeout(15000)});
  const result=await response.json().catch(()=>null);if(!response.ok||!['ok','not found'].includes(result?.result))throw new DraftError('Cloudinary image removal failed. Title kept; retry deletion.',502);
 }
}
