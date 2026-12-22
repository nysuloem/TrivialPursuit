import React,{useEffect,useRef,useState} from 'react';
import createQR from './qr-core';
import './RemoteControl.css';

const BASE=process.env.REACT_APP_API_URL||'';
const SLOT='tp-tv-remote-v1';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function relay(route,body){
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),5000);
  try{
    const res=await fetch(BASE+'/api/remote/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:abort.signal,cache:'no-store'});
    const json=await res.json();
    if(!res.ok)throw Object.assign(new Error(json.error||'Connection lost'),{status:res.status});
    return json;
  }finally{clearTimeout(timer);}
}
function savedRoom(){try{return JSON.parse(sessionStorage.getItem(SLOT));}catch{return null;}}
function saveRoom(r){try{if(r)sessionStorage.setItem(SLOT,JSON.stringify(r));else sessionStorage.removeItem(SLOT);}catch{}}

// Only the TV executes actions, reads questions and plays audio.
export function useRemoteStage(actions,snapshot){
  const [room,setRoom]=useState(savedRoom),[connected,setConnected]=useState(false),[error,setError]=useState('');
  const current=useRef(null),counter=useRef(0),ack=useRef(null);
  const nonce=useRef(Math.random().toString(36).slice(2));
  const publicActions=actions.map(({id,label,color,confirm})=>({id,label,color,confirm}));
  const signature=JSON.stringify([snapshot,publicActions]);
  if(!current.current||current.current.signature!==signature)counter.current++;
  current.current={signature,view:{...snapshot,actions:publicActions,revision:nonce.current+'-'+counter.current},actions};
  useEffect(()=>{
    let active=true,session=savedRoom();
    async function connect(){
      while(active){
        try{
          if(!session){session=await relay('create',{});if(!active)return;ack.current=null;saveRoom(session);setRoom(session);}
          const view=current.current.view;
          const result=await relay('sync',{id:session.id,key:session.stage,view,ack:ack.current});
          if(!active)return;
          setConnected(result.connected);setError('');
          const command=result.command;
          if(command&&command.id!==ack.current){
            ack.current=command.id;
            if(command.revision===current.current.view.revision){
              const action=current.current.actions.find(a=>a.id===command.action);
              if(action)Promise.resolve().then(action.run).catch(console.error);
            }
          }
        }catch(e){
          if(!active)return;
          setConnected(false);setError('Remote connection unavailable. Retrying…');
          if(e.status===404||e.status===403){session=null;saveRoom(null);setRoom(null);ack.current=null;}
        }
        await wait(650);
      }
    }
    connect();return()=>{active=false;};
  },[]);
  const url=room?window.location.origin+'/remote#'+room.id+'.'+room.remote:'';
  return {url,connected,error};
}

export function PairCode({remote,onClose}){
  let code=null;
  if(remote.url){
    const qr=createQR(remote.url,{errorCorrectionLevel:'M'}),size=qr.modules.size;
    let path='';
    for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(qr.modules.get(y,x))path+='M'+x+' '+y+'h1v1h-1z';
    code=<a href={remote.url} aria-label="Open phone remote" target="_blank" rel="noreferrer"><svg viewBox={`-4 -4 ${size+8} ${size+8}`} role="img" aria-label="Scan to connect your phone" shapeRendering="crispEdges"><rect x="-4" y="-4" width={size+8} height={size+8} fill="#fff"/><path d={path} fill="#000"/></svg></a>;
  }
  return <div className="phone-pair">{onClose&&<button className="pair-close" onClick={onClose} aria-label="Close pairing">×</button>}{code||<div className="pair-placeholder">Connecting…</div>}<strong>{remote.connected?'Phone connected ✓':'Scan for phone remote'}</strong>{remote.error&&<small>{remote.error}</small>}</div>;
}
function phoneCredentials(){
  const [id,key]=window.location.hash.slice(1).split('.');
  if(/^[\w-]{24}$/.test(id||'')&&/^[\w-]{24}$/.test(key||''))return {id,key};
  return null;
}
export default function RemoteControl(){
  const [creds]=useState(phoneCredentials),[view,setView]=useState(null),[error,setError]=useState(''),[pending,setPending]=useState(false),[connected,setConnected]=useState(false);
  const sending=useRef(false),requested=useRef(null);
  useEffect(()=>{
    if(!creds)return;
    let active=true;
    async function poll(){
      while(active){
        try{
          const r=await relay('state',creds);if(!active)return;
          setView(r.view);setConnected(true);setError('');
          if(requested.current&&(r.pending||r.view.revision!==requested.current.revision||Date.now()-requested.current.at>2200))requested.current=null;
          setPending(r.pending||!!requested.current||sending.current);
        }catch(e){if(!active)return;setConnected(false);setError(e.message);setPending(false);if(e.status===404||e.status===403)break;}
        await wait(550);
      }
    }
    poll();return()=>{active=false;};
  },[creds]);
  async function send(action){
    if(!connected||pending||sending.current||requested.current||!view)return;
    if(action.confirm&&!window.confirm(action.confirm))return;
    sending.current=true;setPending(true);
    try{await relay('command',{...creds,revision:view.revision,action:action.id});requested.current={at:Date.now(),revision:view.revision};}
    catch(e){setError(e.message);setPending(false);}
    finally{sending.current=false;}
  }
  return <main className="phone-remote"><header><h1>Game night remote</h1><div className={'remote-status '+(connected?'online':'')}>{connected?'● Connected to TV':'○ Not connected'}</div></header>
    {!creds?<p>Scan the QR code on your TV to connect.</p>:null}
    {error&&<p role="status" className="remote-error">{error}</p>}
    {view&&<>{view.soundReady===false&&<p role="status" className="remote-error">TV sound is not unlocked. Tap Enable TV sound on the TV once, then continue here.</p>}<div className="remote-score">{view.scores.map((s,i)=><span key={i} className={view.active===i?'current':''}><b>{i===0?'Boys':'Girls'}</b><small>{s} correct · {view.wedges[i]} / 6 wedges</small></span>)}</div>
      <section className="remote-play"><h2>{view.heading}</h2>{view.question&&<p>{view.question}</p>}{view.answer&&<div className="remote-answer">{view.answer}</div>}
       <div className="remote-actions">{view.actions.filter(a=>a.id!=='reset').map(a=><button key={a.id} style={a.color?{borderLeftColor:a.color}:undefined} disabled={!connected||pending} onClick={()=>send(a)}>{a.label}</button>)}</div>
       {!view.actions.some(a=>a.id!=='reset')&&<p className="remote-wait">Waiting for the TV…</p>}
       {pending&&<p className="remote-wait" role="status">Sending…</p>}
      </section>
      {view.actions.filter(a=>a.id==='reset').map(a=><button key={a.id} className="remote-reset" disabled={!connected||pending} onClick={()=>send(a)}>{a.label}</button>)}
    </>}
  </main>;
}
