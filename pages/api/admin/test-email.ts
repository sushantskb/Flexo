import type { NextApiRequest, NextApiResponse } from 'next';
import serverAuth from '@/lib/serverAuth';
import prismadb from '@/lib/prismadb';
export default async function handler(req:NextApiRequest,res:NextApiResponse){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).end();
 try{
  const {currentUser}=await serverAuth(req);
  if(currentUser.role!=='admin')return res.status(403).end();
  const key=process.env.BREVO_API_KEY,email=process.env.BREVO_SENDER_EMAIL;
  if(!key || !email)return res.status(503).json({message:'Configure BREVO_API_KEY and BREVO_SENDER_EMAIL on this admin server.'});
  const id=`test-email:${currentUser.id}`;
  // Raw Mongo command also works in a running dev server with an older generated client.
  let claim;
  try {
    claim = await prismadb.$runCommandRaw({findAndModify:'PublishNotification',query:{_id:id,$or:[{leaseUntil:{$lt:{$date:new Date().toISOString()}}},{leaseUntil:{$exists:false}}]},update:{$set:{leaseUntil:{$date:new Date(Date.now()+60000).toISOString()}}},upsert:true,new:true});
  } catch (error) {
    if (/11000|duplicate key/i.test(String((error as Error).message))) return res.status(429).json({message:'Wait one minute before sending another test email.'});
    throw error;
  }
  if(!claim.value)return res.status(429).json({message:'Wait one minute before sending another test email.'});
  const response=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':key,'Content-Type':'application/json',accept:'application/json'},body:JSON.stringify({sender:{email,name:process.env.BREVO_SENDER_NAME || 'Flixo Studio'},to:[{email:'sushantsrk2001@gmail.com'}],subject:'Flixo Studio — test email',textContent:`This test email was sent from your Flixo admin server.\n\nServer: ${process.env.NEXTAUTH_URL || 'Local development'}\nTime: ${new Date().toISOString()}\n\nThe email connection is working.`}),signal:AbortSignal.timeout(15000)});
  if(!response.ok){
   const data=await response.json().catch(()=>({}));
   const ipDenied=/ip|unauthori[sz]ed/i.test(String(data.message || ''));
   return res.status(502).json({message:ipDenied || response.status===401 ? 'Brevo rejected this server. Check Security → Authorized IPs in Brevo, allow the server IP shown there, then retry after one minute.' : `Brevo rejected the test email (HTTP ${response.status}). Check the sender verification and email quota.`});
  }
  return res.json({message:'Test email accepted by Brevo for sushantsrk2001@gmail.com. Check your inbox and spam folder.'});
 }catch(error){
  const message=error instanceof Error?error.message:'';
  if(message==='Not signed in' || message==='Not authorized')return res.status(message==='Not signed in'?401:403).json({message:'Sign in as an admin to send a test email.'});
  console.error('Test email failed', { name: (error as Error)?.name, code: (error as {code?:string})?.code });
  return res.status(503).json({message: /timeout|abort|fetch/i.test(message) ? 'The connection to Brevo timed out or failed. Retry shortly.' : 'The email request could not be prepared. Restart the admin server after the Prisma update, then retry.'});
 }
}
