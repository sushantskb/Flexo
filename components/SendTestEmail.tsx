import {useState} from 'react';
import {Mail,Loader2} from 'lucide-react';
import {useToast} from '@/components/Toast';
export default function SendTestEmail(){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');const toast=useToast();
 return <div><button type="button" disabled={busy} className="studio-dark-button" onClick={async()=>{
  setBusy(true);setMessage('');try{
   const response=await fetch('/api/admin/test-email',{method:'POST'});const data=await response.json();
   if(!response.ok)throw new Error(data.message || 'Could not send test email.');
   setMessage(data.message);toast.success(data.message);
  }catch(error){const text=(error as Error).message;setMessage(text);toast.error(text);}finally{setBusy(false)}
 }}>{busy?<Loader2 size={16} className="animate-spin"/>:<Mail size={16}/>} {busy?'Sending…':'Send test email'}</button>{message && <p role="status" className="mt-2 max-w-sm text-xs text-neutral-400">{message}</p>}</div>;
}
