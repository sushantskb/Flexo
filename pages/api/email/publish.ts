import type {NextApiRequest,NextApiResponse} from 'next';
import bcrypt from 'bcrypt';
import {encode} from 'next-auth/jwt';
import prismadb from '@/lib/prismadb';
import {linkHash} from '@/lib/emailPublishLink';
import {publishReadiness} from '@/lib/publishNotifications';
import {isNewTitleScope} from '@/lib/uploadPolicy';
import {getBunnyConfig} from '@/lib/bunnyConfig';
import {videoProcessingState} from '@/lib/videoProcessing';
import movieHandler from '@/pages/api/admin/movie';
import seriesHandler from '@/pages/api/admin/series';
export const config={api:{bodyParser:{sizeLimit:'8kb'}}};
export default async function handler(req:NextApiRequest,res:NextApiResponse){
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
 if(req.method!=='POST')return res.status(405).end();
 const token=req.body?.token;
 if(typeof token!=='string'||!/^[a-f\d]{64}$/.test(token))return res.status(400).json({message:'Invalid publish link.'});
 try{
  const id=linkHash(token),link=await prismadb.emailPublishLink.findUnique({where:{id}});
  if(!link||link.usedAt||link.expiresAt<new Date()||link.attempts>=5)return res.status(410).json({message:'This link is expired, used, or locked. Open the admin to publish.'});
  const draft=await prismadb.adminDraft.findUnique({where:{id:link.draftId}});
  if(!draft||draft.ownerId!==link.ownerId||draft.publishedId||draft.generation!==link.generation||draft.revision!==link.revision)return res.status(409).json({message:'The draft has changed or was published. Review it in the admin.'});
  const kind=draft.scope.startsWith('movie:')?'movie':'series';
  if(!isNewTitleScope(draft.scope,kind))return res.status(400).json({message:'This link cannot publish an existing title edit.'});
  const data=draft.data as any,form=kind==='movie'?data:data.form;
  if(req.body.action==='inspect')return res.json({title:form.title,kind,draftId:draft.id,expiresAt:link.expiresAt});
  const password=req.body.password;
  if(typeof password!=='string'||!password||password.length>1024)return res.status(400).json({message:'Enter your admin password.'});
  const claimed=await prismadb.emailPublishLink.updateMany({where:{id,OR:[{usedAt:null},{usedAt:{isSet:false}}],attempts:{lt:5},leaseUntil:{lt:new Date()}},data:{attempts:{increment:1},leaseUntil:new Date(Date.now()+120000)}});
  if(!claimed.count)return res.status(429).json({message:'Another request is running or this link is locked.'});
  try{
   const owner=await prismadb.user.findUnique({where:{id:link.ownerId}});
   if(!owner||owner.role!=='admin'||!owner.hashedPassword||!await bcrypt.compare(password,owner.hashedPassword))return res.status(403).json({message:'Incorrect admin password.'});
   const ready=publishReadiness(data,kind);if(!ready)return res.status(409).json({message:'Required draft fields are incomplete.'});
   const config=await getBunnyConfig();
   for(const videoId of ready.ids){
    if(!/^[a-f\d-]{36}$/i.test(videoId))return res.status(409).json({message:'Invalid draft video.'});
    const remote=await fetch(`https://video.bunnycdn.com/library/${config.libraryId}/videos/${videoId}`,{headers:{AccessKey:config.apiKey},signal:AbortSignal.timeout(10000)});
    if(!remote.ok||videoProcessingState(await remote.json(),true).state!=='ready')return res.status(409).json({message:'A draft video is not ready. Try later.'});
   }
   const secret=process.env.NEXTAUTH_JWT_SECRET||process.env.NEXTAUTH_SECRET;
   if(!secret)throw new Error('Auth secret missing');
   const session=await encode({token:{email:owner.email,role:'admin'},secret,maxAge:60});
   // Reuse the ordinary publish routes and their revision, metadata and migration checks.
   const internal={...req,method:'POST',headers:{...req.headers,cookie:`next-auth.session-token=${session}; __Secure-next-auth.session-token=${session}`},cookies:{'next-auth.session-token':session,'__Secure-next-auth.session-token':session},body:{...form,...(kind==='series'?{seasons:data.seasons}:{}),draft:{scope:draft.scope,revision:link.revision,generation:link.generation}}} as unknown as NextApiRequest;
   let status=200,result:any;
   const capture={status(code:number){status=code;return this},json(value:any){result=value;return this},end(){return this},setHeader(){return this}} as unknown as NextApiResponse;
   await (kind==='movie'?movieHandler:seriesHandler)(internal,capture);
   if(status<200||status>=300)return res.status(status).json({message:result?.message||'Could not publish. Review the draft in admin.'});
   await prismadb.emailPublishLink.update({where:{id},data:{usedAt:new Date()}});
   return res.json({message:`${form.title} published successfully.`,kind,id:result.id});
  }finally{await prismadb.emailPublishLink.update({where:{id},data:{leaseUntil:new Date(0)}});}
 }catch{return res.status(503).json({message:'Could not complete publishing. Retry or check the admin.'});}
}
