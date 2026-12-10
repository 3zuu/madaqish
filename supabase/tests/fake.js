// عميل Supabase وهمي في الذاكرة لاختبار منطق الدالة
const PK={rooms:['id'],room_players:['room_id','user_id'],game_state:['room_id'],game_hands:['room_id','user_id'],game_snapshots:['room_id']};
const UNIQ={rooms:[['code']],room_players:[['room_id','seat']]};
export const db={t:{},rpcs:[],seq:1};
const T=n=>db.t[n]??=[];
class Q{
 constructor(t){this.t=t;this.op='select';this.f=[];this.ret=false;this.mode=null}
 select(){if(this.op!=='select')this.ret=true;return this}
 insert(r){this.op='insert';this.p=r;return this} update(r){this.op='update';this.p=r;return this}
 upsert(r){this.op='upsert';this.p=r;return this} delete(){this.op='delete';return this}
 eq(k,v){this.f.push(r=>r[k]===v);return this} neq(k,v){this.f.push(r=>r[k]!==v);return this}
 order(k){this.ord=k;return this} maybeSingle(){this.mode='maybe';return this} single(){this.mode='one';return this}
 then(a,b){return Promise.resolve().then(()=>this.run()).then(a,b)}
 pack(rows){if(this.mode==='maybe')return{data:rows[0]??null,error:null};if(this.mode==='one')return rows.length?{data:rows[0],error:null}:{data:null,error:{message:'no rows'}};return{data:rows,error:null}}
 run(){
  const rows=T(this.t),match=r=>this.f.every(f=>f(r));
  if(this.op==='select'){let r=rows.filter(match).map(x=>structuredClone(x));if(this.ord)r.sort((a,b)=>a[this.ord]-b[this.ord]);return this.pack(r)}
  if(this.op==='insert'||this.op==='upsert'){
   const out=[];for(const raw of [].concat(this.p)){const row=structuredClone(raw);
    if(this.t==='rooms'){row.id??=crypto.randomUUID();row.status??='lobby'}
    if(this.t==='game_log'){row.id=db.seq++}
    const same=(a,b,ks)=>ks.every(k=>a[k]===b[k]);
    const ex=rows.find(r=>same(r,row,PK[this.t]||['id']));
    if(ex&&this.op==='upsert'){Object.assign(ex,row);out.push(ex);continue}
    if(ex&&PK[this.t])return{data:null,error:{code:'23505'}};
    for(const u of UNIQ[this.t]||[])if(rows.some(r=>same(r,row,u)))return{data:null,error:{code:'23505'}};
    rows.push(row);out.push(row)}
   return this.ret||this.mode?this.pack(out.map(x=>structuredClone(x))):{data:null,error:null}}
  if(this.op==='update'){const hit=rows.filter(match);hit.forEach(r=>Object.assign(r,structuredClone(this.p)));return this.ret?this.pack(hit.map(x=>structuredClone(x))):{data:null,error:null}}
  if(this.op==='delete'){db.t[this.t]=rows.filter(r=>!match(r));return{data:null,error:null}}
 }
}
export const createClient=()=>({from:t=>new Q(t),rpc:async(n,a)=>{db.rpcs.push([n,a]);return{data:null,error:null}},auth:{getUser:async j=>j?{data:{user:{id:j}},error:null}:{data:{user:null},error:{message:'no'}}}});
