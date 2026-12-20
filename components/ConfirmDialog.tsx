import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {AlertTriangle} from 'lucide-react';
const Context=createContext<((message:string)=>Promise<boolean>)|null>(null);
export function ConfirmProvider({children}:{children:ReactNode}){
 const [message,setMessage]=useState('');const dialog=useRef<HTMLDialogElement>(null);const pending=useRef<((value:boolean)=>void)|null>(null);
 const confirm=useCallback((text:string)=>new Promise<boolean>(resolve=>{if(pending.current){resolve(false);return;}pending.current=resolve;setMessage(text);}),[]);
 const finish=useCallback((value:boolean)=>{dialog.current?.close();pending.current?.(value);pending.current=null;setMessage('');},[]);
 useEffect(()=>{if(message&&!dialog.current?.open)dialog.current?.showModal();},[message]);
 useEffect(()=>()=>{pending.current?.(false);},[]);
 return <Context.Provider value={confirm}>{children}<dialog ref={dialog} aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-message" onCancel={event=>{event.preventDefault();finish(false);}} onClose={()=>{if(pending.current)finish(false);}} className="admin-confirm-dialog"><div className="admin-confirm-icon"><AlertTriangle size={25}/></div><h2 id="confirm-dialog-title">Confirm this action</h2><p id="confirm-dialog-message">{message}</p><div className="admin-confirm-actions"><button type="button" autoFocus className="admin-secondary-action" onClick={()=>finish(false)}>Keep it</button><button type="button" className="admin-confirm-danger" onClick={()=>finish(true)}>Yes, continue</button></div></dialog></Context.Provider>;
}
export function useConfirm(){const value=useContext(Context);if(!value)throw Error('Confirmation provider is missing.');return value;}
