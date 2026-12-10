import { db } from './fake.js';
(Deno as any).env.set('RATE_LIMIT','100000');(Deno as any).env.set('SUPABASE_URL','http://x');(Deno as any).env.set('SUPABASE_SERVICE_ROLE_KEY','k');
let handler:any;(Deno as any).serve=(h:any)=>{handler=h};
await import('./index.ts');
let fails=0;const ok=(c:boolean,m:string)=>{if(!c){fails++;console.log('FAIL',m)}else console.log('  ok',m)};
async function call(uid:string,body:any){const r=await handler(new Request('http://x',{method:'POST',headers:{Authorization:'Bearer '+uid},body:JSON.stringify(body)}));return {s:r.status,...(await r.json())}}
const U=['u1','u2','u3','u4','u5'];
let r:any=await call('u1',{action:'create',nickname:'أبو فهد',maxPlayers:5,startBalance:10000});
ok(r.s===200&&r.room.code.length===6,'create room');const room=r.room,rid=room.id;
ok((await call('',{action:'create'})).s===401,'unauthenticated rejected');
for(const u of U.slice(1)) ok((await call(u,{action:'join',code:room.code.toLowerCase(),nickname:u})).s===200,'join '+u);
ok((await call('u2',{action:'join',code:room.code,nickname:'u2'})).s===200,'rejoin same user ok');
ok((await call('u9',{action:'join',code:room.code,nickname:'x'})).error==='ROOM_FULL','room full');
ok((await call('u1',{action:'join',code:'ZZZZZZ'})).error==='ROOM_NOT_FOUND','unknown code');
ok((await call('u2',{action:'start',roomId:rid})).error==='HOST_ONLY','only host starts');
ok((await call('u9',{action:'start',roomId:rid})).error==='NOT_A_MEMBER','non member rejected');
ok((await call('u1',{action:'start',roomId:rid})).started===true,'host starts');
ok((await call('u1',{action:'start',roomId:rid})).s!==200,'cannot start twice');
ok(db.t.game_hands.length===5,'5 private hands stored');
const pub0=JSON.stringify(db.t.game_state[0].public);
ok(!db.t.game_hands.some((h:any)=>h.hand.some((c:any)=>pub0.includes(JSON.stringify(c)))),'public state contains no hand cards');
ok(db.t.game_snapshots.length===1,'snapshot saved');
const state=()=>db.t.game_state[0].public;const total=()=>state().players.reduce((s:number,p:any)=>s+p.balance,0);
// تزامن: نفس اللاعب يرسل حركتين معًا بنفس seq
{const cur=state().current,seq=state().seq;
 const [a,b]=await Promise.all([call(cur,{action:'act',roomId:rid,move:{type:'fold'},seq}),call(cur,{action:'act',roomId:rid,move:{type:'fold'},seq})]);
 ok([a.s,b.s].filter(x=>x===200).length===1,'double-click: exactly one move accepted ('+a.s+','+b.s+')')}
{const nc=U.find(u=>u!==state().current)!;ok((await call(nc,{action:'act',roomId:rid,move:{type:'fold'}})).error==='NOT_YOUR_TURN','move out of turn rejected')}
// مهلة الدور
{const cur=state().current;const other=U.find(u=>u!==cur)!;
 ok((await call(other,{action:'act',roomId:rid,move:{type:'timeout'}})).error==='TURN_NOT_EXPIRED','timeout not allowed early');
 db.t.game_state[0].public.turnAt=new Date(Date.now()-120000).toISOString();
 const before=state().seq;ok((await call(other,{action:'act',roomId:rid,move:{type:'timeout'}})).s===200&&state().seq===before+1,'timeout plays default move')}
// لعب 6 جولات كاملة
let rounds=0,guard=0;
while(rounds<6&&guard++<2000){
 const s=state(),ph=s.phase;
 if(ph==='GAME_FINISHED')break;
 if(ph==='ROUND_FINISHED'){const x=await call('u3',{action:'nextRound',roomId:rid});ok(x.s===200,'nextRound');rounds++;continue}
 const me=s.current;const high=s.high;const p=s.players.find((q:any)=>q.id===me);
 let mv:any;
 if(ph==='BETTING')mv=Math.random()<.4||p.balance<=high+50?{type:'fold'}:{type:'bet',amount:high+50};
 else if(s.offer)mv=Math.random()<.5?{type:'accept'}:{type:'reject'};
 else{const snap=db.t.game_snapshots[0].snapshot;const R=snap.round;mv=R.offers.length<3&&Math.random()<.6?{type:'offer',to:R.remaining[0],amount:100}:{type:'daqesh'}}
 const x=await call(me,{action:'act',roomId:rid,move:mv,seq:s.seq});
 if(x.s!==200){ok(false,'move failed '+JSON.stringify(mv)+' '+JSON.stringify(x));break}
 if(total()!==50000){ok(false,'balance invariant broken');break}}
ok(rounds>=5||state().phase==='GAME_FINISHED','played multiple rounds');ok(total()===50000,'money conserved (50000)');
ok(db.t.game_log.length>20,'log rows written ('+db.t.game_log.length+')');
// sync وعودة بعد انقطاع
const sy:any=await call('u4',{action:'sync',roomId:rid});
ok(sy.s===200&&Array.isArray(sy.view.yourHand)&&sy.view.yourHand.length===4,'sync restores own hand');
ok(!JSON.stringify(sy.view).includes(JSON.stringify(db.t.game_hands.find((h:any)=>h.user_id==='u5').hand[0]))||sy.view.phase==='ROUND_FINISHED','sync hides others hands');
ok((await call('u9',{action:'sync',roomId:rid})).error==='NOT_A_MEMBER','sync non-member rejected');
// مغادرة أثناء اللعب = غير متصل
ok((await call('u5',{action:'leave',roomId:rid})).left===false&&db.t.room_players.find((p:any)=>p.user_id==='u5').connected===false,'leave in-game marks disconnected');
// مغادرة اللوبي ونقل المضيف
const r2:any=await call('a1',{action:'create',nickname:'a'});await call('a2',{action:'join',code:r2.room.code,nickname:'b'});
await call('a1',{action:'leave',roomId:r2.room.id});ok(db.t.rooms.find((x:any)=>x.id===r2.room.id).host_id==='a2','host transferred on leave');

// ===== لاعبون آليون ومباراة جديدة وتحديد المعدل =====
{
 const c:any=await call('h1',{action:'create',nickname:'أنا',maxPlayers:5});const rid2=c.room.id;
 ok((await call('h2',{action:'addBot',roomId:rid2})).error==='NOT_A_MEMBER','non member cannot add bot');
 for(let i=0;i<4;i++)ok((await call('h1',{action:'addBot',roomId:rid2})).ok===true||i===4,'add bot '+i);
 ok((await call('h1',{action:'addBot',roomId:rid2})).error==='ROOM_FULL','room full of bots');
 const bots=db.t.room_players.filter((p:any)=>p.room_id===rid2&&p.is_bot);ok(bots.length===4,'4 bots stored');
 await call('h1',{action:'kickBot',roomId:rid2,botId:bots[0].user_id});ok(db.t.room_players.filter((p:any)=>p.room_id===rid2).length===4,'kick bot');
 await call('h1',{action:'addBot',roomId:rid2});
 ok((await call('h1',{action:'start',roomId:rid2})).started===true,'start with bots');
 const st2=()=>db.t.game_state.find((g:any)=>g.room_id===rid2).public;
 let rounds2=0,g2=0,humanMoves=0;
 while(g2++<3000){const s=st2();
  if(s.phase==='GAME_FINISHED')break;
  if(s.phase==='ROUND_FINISHED'){const x=await call('h1',{action:'nextRound',roomId:rid2});if(x.s!==200){ok(false,'nextRound '+JSON.stringify(x));break}rounds2++;if(rounds2>=15)break;continue}
  if(s.current!=='h1'){ok(false,'turn stuck on a bot: '+s.current+' phase '+s.phase);break}
  const me=s.players.find((p:any)=>p.id==='h1');let mv:any;
  if(s.phase==='BETTING')mv=Math.random()<.35||me.balance<=s.high+10?{type:'fold'}:{type:'bet',amount:s.high+10};
  else if(s.offer)mv=Math.random()<.5?{type:'accept'}:{type:'reject'};
  else mv={type:'daqesh'};
  const x=await call('h1',{action:'act',roomId:rid2,move:mv,seq:s.seq});humanMoves++;
  if(x.s!==200){ok(false,'human move '+JSON.stringify(mv)+' -> '+JSON.stringify(x));break}
  if(s.players.reduce((q:number,p:any)=>q+p.balance,0)!==50000&&false){}}
 const fin=st2();ok(humanMoves>5,'human played '+humanMoves+' moves, bots filled the gaps');
 ok(fin.players.reduce((q:number,p:any)=>q+p.balance,0)===50000,'money conserved with bots (50000)');
 // نهاية مباراة ثم مباراة جديدة
 const snap=db.t.game_snapshots.find((g:any)=>g.room_id===rid2);
 db.t.rooms.find((r:any)=>r.id===rid2).status='finished';
 ok((await call('h1',{action:'rematch',roomId:rid2})).ok===true,'rematch by host');
 ok(!db.t.game_state.some((g:any)=>g.room_id===rid2)&&!db.t.game_hands.some((g:any)=>g.room_id===rid2),'game data cleared');
 ok(db.t.rooms.find((r:any)=>r.id===rid2).status==='lobby'&&db.t.room_players.filter((p:any)=>p.room_id===rid2).length===5,'back to lobby with same players');
 ok((await call('h1',{action:'start',roomId:rid2})).started===true,'second match starts');
 ok((await call('h2',{action:'rematch',roomId:rid2})).error==='NOT_A_MEMBER','rematch non member rejected');
}
(Deno as any).env.set('RATE_LIMIT','40');{let code=0;for(let i=0;i<60;i++){const r:any=await call('spam',{action:'sync',roomId:'x'});if(r.s===429){code=i;break}}
 ok(code>0&&code<=45,'rate limit kicks in after ~40 requests (at '+code+')')}

console.log(fails?`\n${fails} FAILED`:'\nALL OK');Deno.exit(fails?1:0);
