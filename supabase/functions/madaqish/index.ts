import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import './engine.js';
const M = (globalThis as any).Madaqish;
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const TURN_SECONDS = 60;
const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Content-Type': 'application/json' };
const out = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: H });
class HttpError extends Error { constructor(public status: number, public code: string) { super(code); } }
const clean = (s: unknown, n: number) => String(s ?? '').trim().slice(0, n);
const CH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => CH[x % CH.length]).join('');

async function member(roomId: string, uid: string) {
  const { data } = await admin.from('room_players').select('*').eq('room_id', roomId).eq('user_id', uid).maybeSingle();
  if (!data) throw new HttpError(403, 'NOT_A_MEMBER'); return data;
}
async function loadGame(roomId: string) {
  const { data } = await admin.from('game_snapshots').select('*').eq('room_id', roomId).maybeSingle();
  if (!data) throw new HttpError(404, 'NO_GAME');
  return { g: M.Game.restore(data.snapshot), version: data.version as number };
}
async function save(roomId: string, g: any, version: number | null, prevLogLen: number) {
  const snap = g.snapshot(), now = new Date().toISOString();
  if (version === null) {
    const { error } = await admin.from('game_snapshots').insert({ room_id: roomId, snapshot: snap, version: 1 });
    if (error) throw new HttpError(409, 'CONFLICT_RETRY');
  } else {
    const { data } = await admin.from('game_snapshots').update({ snapshot: snap, version: version + 1, updated_at: now }).eq('room_id', roomId).eq('version', version).select('room_id');
    if (!data || !data.length) throw new HttpError(409, 'CONFLICT_RETRY');
  }
  const pub = g.view('__public__'); pub.turnAt = now;
  await admin.from('game_state').upsert({ room_id: roomId, public: pub, seq: g.seq, updated_at: now });
  const hands = Object.entries(g.hands).map(([user_id, hand]) => ({ room_id: roomId, user_id, hand }));
  if (hands.length) await admin.from('game_hands').upsert(hands);
  const fresh = g.log.slice(prevLogLen).map((entry: unknown) => ({ room_id: roomId, entry }));
  if (fresh.length) await admin.from('game_log').insert(fresh);
  if (g.phase === 'GAME_FINISHED') {
    const { data: r } = await admin.from('rooms').update({ status: 'finished' }).eq('id', roomId).neq('status', 'finished').select('id');
    if (r && r.length) {
      const w: string[] = g.result.winners || [];
      await admin.from('match_history').insert({ room_id: roomId, result: g.result, players: g.players.map((p: any) => p.id) });
      for (const p of g.players) await admin.rpc('bump_profile', { uid: p.id, won: w.includes(p.id) });
    }
  }
}
function defaultMove(g: any) {
  const R = g.round, cur = g.current();
  if (g.phase === 'BETTING') return { pid: cur, move: { type: 'fold' } };
  if (R.pendingOffer) return { pid: cur, move: { type: 'reject' } };
  return { pid: R.sheikh, move: { type: 'daqesh' } };
}

const BOT_NAMES = ['نايف', 'سلطان', 'مشعل', 'بدر', 'تركي', 'وليد', 'ماجد', 'سعد', 'فيصل'];
const rnd = (k: number) => Math.floor(Math.random() * k);
function botMove(g: any, id: string) {
  const R = g.round, p = g.P(id), ev = M.evaluate(g.hands[id], g.ranks), s = (7 - ev.id) / 6 + (10 - ev.tb[0]) / 100;
  try {
    if (g.phase === 'BETTING') {
      const w = s * 0.9 + Math.random() * 0.5 - 0.3;
      if (w < 0.3 && Math.random() > 0.1) return g.act(id, { type: 'fold' });
      const a = R.high + Math.max(1, Math.floor(p.balance * 0.04 * (1 + rnd(5)) * Math.max(0.3, w)));
      if (a > p.balance) { if (p.balance > R.high && s > 0.7) return g.act(id, { type: 'allin' }); return g.act(id, { type: 'fold' }); }
      return g.act(id, { type: 'bet', amount: a });
    }
    if (R.pendingOffer) { const need = R.bets[id] * (0.5 + s) * (0.7 + Math.random() * 0.6); return g.act(id, { type: R.pendingOffer.amount >= need ? 'accept' : 'reject' }); }
    if (R.offers.length < g.rules.negotiationLimit && (s < 0.65 || Math.random() < 0.35)) {
      const to = R.remaining[rnd(R.remaining.length)], amt = Math.max(1, Math.min(Math.floor(R.bets[to] * (0.7 + Math.random() * 0.8)), p.balance));
      return g.act(id, { type: 'offer', to, amount: amt });
    }
    return g.act(id, { type: 'daqesh' });
  } catch (_) {
    try { if (g.phase === 'BETTING') g.act(id, { type: 'fold' }); else if (R.pendingOffer) g.act(id, { type: 'reject' }); else g.act(id, { type: 'daqesh' }); } catch (__) { /* لا شيء */ }
  }
}
async function runBots(roomId: string, g: any) {
  const { data } = await admin.from('room_players').select('user_id').eq('room_id', roomId).eq('is_bot', true);
  const bots = new Set((data || []).map((x: any) => x.user_id));
  if (!bots.size) return;
  for (let i = 0; i < 80 && ['BETTING', 'NEGOTIATION'].includes(g.phase); i++) {
    const cur = g.current(); if (!bots.has(cur)) break;
    const before = g.seq; botMove(g, cur); if (g.seq === before) break;
  }
}
const hits = new Map<string, number[]>();
function limited(uid: string) { const now = Date.now(), a = (hits.get(uid) || []).filter((t) => now - t < 10000); a.push(now); hits.set(uid, a); return a.length > Number(Deno.env.get('RATE_LIMIT') || 40); }

const actions: Record<string, (uid: string, b: any) => Promise<unknown>> = {
  async create(uid, b) {
    const row = {
      host_id: uid, name: clean(b.name, 24) || null,
      max_players: Math.min(10, Math.max(4, parseInt(b.maxPlayers) || 6)),
      start_balance: Math.max(1000, parseInt(b.startBalance) || 10000),
      target_balance: b.targetBalance ? Math.max(1, parseInt(b.targetBalance)) : null,
    };
    for (let i = 0; i < 5; i++) {
      const { data, error } = await admin.from('rooms').insert({ ...row, code: newCode() }).select().single();
      if (error) { if (error.code === '23505') continue; throw error; }
      await admin.from('room_players').insert({ room_id: data.id, user_id: uid, nickname: clean(b.nickname, 20) || 'لاعب', avatar: clean(b.avatar, 32) || null, seat: 0 });
      return { room: data };
    }
    throw new HttpError(500, 'CODE_COLLISION');
  },
  async join(uid, b) {
    const { data: room } = await admin.from('rooms').select('*').eq('code', clean(b.code, 6).toUpperCase()).maybeSingle();
    if (!room) throw new HttpError(404, 'ROOM_NOT_FOUND');
    const { data: ps } = await admin.from('room_players').select('*').eq('room_id', room.id).order('seat');
    if ((ps || []).some((p: any) => p.user_id === uid)) {
      await admin.from('room_players').update({ connected: true, last_seen: new Date().toISOString() }).eq('room_id', room.id).eq('user_id', uid);
      return { room };
    }
    if (room.status !== 'lobby') throw new HttpError(409, 'GAME_ALREADY_STARTED');
    if ((ps || []).length >= room.max_players) throw new HttpError(409, 'ROOM_FULL');
    const taken = new Set((ps || []).map((p: any) => p.seat)); let seat = 0; while (taken.has(seat)) seat++;
    const { error } = await admin.from('room_players').insert({ room_id: room.id, user_id: uid, nickname: clean(b.nickname, 20) || 'لاعب', avatar: clean(b.avatar, 32) || null, seat });
    if (error) throw new HttpError(409, 'ROOM_BUSY_RETRY');
    return { room };
  },
  async leave(uid, b) {
    await member(b.roomId, uid);
    const { data: room } = await admin.from('rooms').select('*').eq('id', b.roomId).single();
    if (room.status !== 'lobby') { await admin.from('room_players').update({ connected: false }).eq('room_id', b.roomId).eq('user_id', uid); return { left: false, note: 'in-game: marked disconnected' }; }
    await admin.from('room_players').delete().eq('room_id', b.roomId).eq('user_id', uid);
    const { data: rest } = await admin.from('room_players').select('*').eq('room_id', b.roomId).order('seat');
    if (!rest || !rest.length) await admin.from('rooms').delete().eq('id', b.roomId);
    else if (room.host_id === uid) await admin.from('rooms').update({ host_id: rest[0].user_id }).eq('id', b.roomId);
    return { left: true };
  },
  async start(uid, b) {
    await member(b.roomId, uid);
    const { data: room } = await admin.from('rooms').select('*').eq('id', b.roomId).single();
    if (room.host_id !== uid) throw new HttpError(403, 'HOST_ONLY');
    const { data: ps } = await admin.from('room_players').select('*').eq('room_id', b.roomId).order('seat');
    const g = new M.Game({ rules: { startBalance: room.start_balance, targetBalance: room.target_balance } });
    ps!.forEach((p: any) => g.addPlayer(p.user_id, p.nickname));
    const { data: claimed } = await admin.from('rooms').update({ status: 'playing' }).eq('id', b.roomId).eq('status', 'lobby').select('id');
    if (!claimed || !claimed.length) throw new HttpError(409, 'ALREADY_STARTED');
    g.start(g.players[0].id);
    await runBots(b.roomId, g);
    await save(b.roomId, g, null, 0);
    return { started: true };
  },
  async addBot(uid, b) {
    await member(b.roomId, uid);
    const { data: room } = await admin.from('rooms').select('*').eq('id', b.roomId).single();
    if (room.host_id !== uid) throw new HttpError(403, 'HOST_ONLY');
    if (room.status !== 'lobby') throw new HttpError(409, 'GAME_ALREADY_STARTED');
    const { data: ps } = await admin.from('room_players').select('*').eq('room_id', b.roomId).order('seat');
    if ((ps || []).length >= room.max_players) throw new HttpError(409, 'ROOM_FULL');
    const used = new Set((ps || []).map((p: any) => p.nickname)), taken = new Set((ps || []).map((p: any) => p.seat));
    const name = (BOT_NAMES.find((n) => !used.has(n + ' (آلي)')) || 'لاعب') + ' (آلي)'; let seat = 0; while (taken.has(seat)) seat++;
    const { error } = await admin.from('room_players').insert({ room_id: b.roomId, user_id: crypto.randomUUID(), nickname: name, seat, is_bot: true });
    if (error) throw new HttpError(409, 'ROOM_BUSY_RETRY');
    return { ok: true };
  },
  async kickBot(uid, b) {
    await member(b.roomId, uid);
    const { data: room } = await admin.from('rooms').select('*').eq('id', b.roomId).single();
    if (room.host_id !== uid) throw new HttpError(403, 'HOST_ONLY');
    if (room.status !== 'lobby') throw new HttpError(409, 'GAME_ALREADY_STARTED');
    await admin.from('room_players').delete().eq('room_id', b.roomId).eq('user_id', b.botId).eq('is_bot', true);
    return { ok: true };
  },
  async rematch(uid, b) {
    await member(b.roomId, uid);
    const { data: room } = await admin.from('rooms').select('*').eq('id', b.roomId).single();
    if (room.host_id !== uid) throw new HttpError(403, 'HOST_ONLY');
    if (room.status !== 'finished') throw new HttpError(409, 'NOT_FINISHED');
    for (const t of ['game_log', 'game_hands', 'game_state', 'game_snapshots']) await admin.from(t).delete().eq('room_id', b.roomId);
    await admin.from('room_players').delete().eq('room_id', b.roomId).eq('connected', false).eq('is_bot', false);
    await admin.from('rooms').update({ status: 'lobby' }).eq('id', b.roomId);
    return { ok: true };
  },
  async act(uid, b) {
    await member(b.roomId, uid);
    const { g, version } = await loadGame(b.roomId); const prev = g.log.length;
    if (b.move && b.move.type === 'timeout') {
      const { data: st } = await admin.from('game_state').select('public').eq('room_id', b.roomId).single();
      const age = (Date.now() - Date.parse(st!.public.turnAt)) / 1000;
      if (!['BETTING', 'NEGOTIATION'].includes(g.phase)) throw new HttpError(409, 'NOTHING_TO_TIME_OUT');
      if (age < TURN_SECONDS) throw new HttpError(409, 'TURN_NOT_EXPIRED');
      const d = defaultMove(g); g.act(d.pid, d.move);
    } else g.act(uid, b.move, b.seq);
    await runBots(b.roomId, g);
    await save(b.roomId, g, version, prev);
    return { view: g.view(uid) };
  },
  async nextRound(uid, b) {
    await member(b.roomId, uid);
    const { g, version } = await loadGame(b.roomId); const prev = g.log.length;
    g.nextRound(); await runBots(b.roomId, g); await save(b.roomId, g, version, prev);
    return { view: g.view(uid) };
  },
  async sync(uid, b) {
    await member(b.roomId, uid);
    await admin.from('room_players').update({ connected: true, last_seen: new Date().toISOString() }).eq('room_id', b.roomId).eq('user_id', uid);
    const { data: room } = await admin.from('rooms').select('*').eq('id', b.roomId).single();
    const { data: players } = await admin.from('room_players').select('user_id,nickname,avatar,seat,connected').eq('room_id', b.roomId).order('seat');
    if (room.status === 'lobby') return { room, players, view: null };
    const { g } = await loadGame(b.roomId);
    return { room, players, view: g.view(uid) };
  },
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: H });
  try {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s*/i, '');
    const { data: { user }, error } = await admin.auth.getUser(jwt);
    if (error || !user) throw new HttpError(401, 'UNAUTHENTICATED');
    if (limited(user.id)) throw new HttpError(429, 'RATE_LIMIT');
    const b = await req.json(); const fn = actions[b.action];
    if (!fn) throw new HttpError(400, 'BAD_ACTION');
    return out(await fn(user.id, b));
  } catch (e) {
    if (e instanceof HttpError) return out({ error: e.code }, e.status);
    if (M && e instanceof M.GameError) return out({ error: e.code }, 422);
    console.error(e); return out({ error: 'SERVER_ERROR' }, 500);
  }
});
