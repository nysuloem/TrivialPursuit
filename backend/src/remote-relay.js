// Short-lived, capability-protected TV/phone relay. No question-bank or admin access.
const crypto = require('crypto');
const TTL = 12 * 60 * 60 * 1000;
const ONLINE = 12000;
function makeRelay(now = Date.now) {
  const rooms = new Map();
  const token = () => crypto.randomBytes(18).toString('base64url');
  const fail = (status, message) => ({status, body:{error:message}});
  const ok = body => ({status:200,body});
  const expire = () => { for (const [id,r] of rooms) if(now()-r.tvAt>TTL) rooms.delete(id); };
  function handle(action, body = {}) {
    expire();
    if (action==='create') {
      if(rooms.size>=500) return fail(503,'Too many remote sessions. Try again later.');
      const id=token(), stage=token(), remote=token();
      rooms.set(id,{stage,remote,tvAt:now(),phoneAt:null,view:null,pending:null,seq:0});
      return ok({id,stage,remote});
    }
    const r=rooms.get(body.id);
    if (!r) return fail(404,'Session ended. Scan a new TV code.');
    if (action==='sync') {
      if(body.key!==r.stage) return fail(403,'Invalid TV key.');
      const v=body.view;
      if(!v||typeof v.revision!=='string'||!Array.isArray(v.actions)||v.actions.length>80||JSON.stringify(v).length>18000) return fail(400,'Invalid TV state.');
      r.tvAt=now(); r.view=v;
      if(r.pending&&(body.ack===r.pending.id||r.pending.revision!==v.revision||now()-r.pending.at>ONLINE)) r.pending=null;
      return ok({connected:r.phoneAt!==null&&now()-r.phoneAt<ONLINE,command:r.pending});
    }
    if(body.key!==r.remote) return fail(403,'Invalid phone key.');
    if(now()-r.tvAt>ONLINE||!r.view) return fail(409,'Waiting for the TV to reconnect.');
    r.phoneAt=now();
    if(action==='state') return ok({view:r.view,pending:!!r.pending});
    if(action==='command'){
      if(r.pending||body.revision!==r.view.revision||!r.view.actions.some(a=>a.id===body.action)) return fail(409,'The game has changed. Wait for the next controls.');
      r.pending={id:++r.seq,action:body.action,revision:body.revision,at:now()};
      return ok({accepted:true});
    }
    return fail(404,'Not found.');
  }
  return {handle};
}
function createRouter(express){
  const router=express.Router(),relay=makeRelay();
  for(const action of ['create','sync','state','command']) router.post('/'+action,(req,res)=>{
    res.set('Cache-Control','no-store');
    const {status,body}=relay.handle(action,req.body);res.status(status).json(body);
  });
  return router;
}
module.exports={makeRelay,createRouter};
