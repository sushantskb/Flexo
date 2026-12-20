import type {NextApiRequest,NextApiResponse} from 'next';
import {randomUUID,createHash} from 'crypto';
import serverAuth from '@/lib/serverAuth';
import prismadb from '@/lib/prismadb';
import {DraftError,draftId} from '@/lib/adminDrafts';
export default async function handler(req:NextApiRequest,res:NextApiResponse){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).end();
 try{
  const {currentUser}=await serverAuth(req);const scope=req.body?.scope;draftId(currentUser.id,scope);
  const apiKey=process.env.CLOUDINARY_API_KEY,secret=process.env.CLOUDINARY_API_SECRET,cloud=process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  if(!apiKey||!secret||!cloud)return res.status(503).json({message:'Configure Cloudinary API credentials on the admin server.'});
  const publicId=`flixo-drafts/${randomUUID()}`,timestamp=Math.floor(Date.now()/1000);
  // Works during hot reload even when the running Prisma client predates this model.
  await prismadb.$runCommandRaw({insert:'AdminImageUpload',documents:[{_id:randomUUID(),ownerId:{$oid:currentUser.id},scope,publicId,createdAt:{$date:new Date().toISOString()}}]});
  const signature=createHash('sha1').update(`public_id=${publicId}&timestamp=${timestamp}${secret}`).digest('hex');
  return res.json({cloud,apiKey,publicId,timestamp,signature});
 }catch(error){
  const message=error instanceof Error?error.message:'';
  if(message==='Not signed in'||message==='Not authorized')return res.status(message==='Not signed in'?401:403).json({message:'Sign in as an admin before uploading images.'});
  if(error instanceof DraftError)return res.status(error.status).json({message:error.message});
  return res.status(503).json({message:'Could not register the draft image. Check the database connection and retry.'});
 }
}
