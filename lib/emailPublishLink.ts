import { adminOrigin } from '@/lib/adminOrigin';
import {createHash,randomBytes} from 'crypto';
import prismadb from '@/lib/prismadb';
export const linkHash=(token:string)=>createHash('sha256').update(token).digest('hex');
export async function createEmailPublishLink(draft:{id:string;ownerId:string;generation:string;revision:number}, origin = adminOrigin()){
 const token=randomBytes(32).toString('hex');
 await prismadb.emailPublishLink.create({data:{id:linkHash(token),ownerId:draft.ownerId,draftId:draft.id,generation:draft.generation,revision:draft.revision,usedAt:null,expiresAt:new Date(Date.now()+86400000),leaseUntil:new Date(0)}});
 return `${origin}/publish-email#${token}`;
}
