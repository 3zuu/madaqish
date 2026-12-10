/* محرك لعبة مداقش — مستقل عن الواجهة والشبكة. يعمل في Node وفي المتصفح بدون أي اعتماديات.
 * كل قاعدة في DEFAULT_RULES لها status:
 *   'thread'  = مذكورة في ثريد فهد جاكمان
 *   'pending' = الثريد ساكت عنها؛ القيمة الحالية مؤقتة، وكل استخدام لها يُسجَّل في game.pending
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Madaqish = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const RANKS = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5']; // من الأقوى للأضعف
  const SUITS = ['s', 'h', 'd', 'c'];
  const RANK_AR = { A: 'الآس', K: 'الباش', Q: 'البنت', J: 'الولد', '10': 'العشرة', '9': 'التسعة', '8': 'الثمانية', '7': 'السبعة', '6': 'الستة', '5': 'الخمسة' };
  const TYPE = {
    four: { id: 1, ar: 'أربع متشابهة' }, sequence: { id: 2, ar: 'أربع متسلسلة' }, three: { id: 3, ar: 'ثلاث متشابهة' },
    twoPairs: { id: 4, ar: 'زوجان مختلفان' }, pair: { id: 5, ar: 'زوج واحد' }, high: { id: 6, ar: 'أكبر ورقة' },
  };

  // القواعد النهائية (وثيقة حسم القوانين). الإعدادات القابلة للتغيير تُمرَّر عبر new Game({rules:{...}}).
  const DEFAULT_RULES = {
    minPlayers: { v: 4 }, maxPlayers: { v: 10 }, startBalance: { v: 10000 }, targetBalance: { v: null },
    negotiationLimit: { v: 3 }, negotiationLimitMode: { v: 'total' }, negotiationPayer: { v: 'sheikh', fixed: true },
    negotiationPaymentLimit: { v: 'sheikh_balance', fixed: true }, foldPenalty: { v: 0, fixed: true },
    uncontestedWinTransfers: { v: false, fixed: true }, tieTransfers: { v: false, fixed: true },
    tieBreaker: { v: 'rank_then_kickers', fixed: true }, sequenceSameSuitRequired: { v: false, fixed: true },
    sequenceWrapAround: { v: false, fixed: true }, allInRequiresHigherThanCurrentBet: { v: true, fixed: true },
    sidePotsEnabled: { v: false, fixed: true }, minimumRaiseIncrement: { v: 1 }, dealerSelection: { v: 'random_first', fixed: true },
    dealerRotation: { v: 'clockwise', fixed: true }, minimumPlayersToContinue: { v: 4 }, eliminationBalance: { v: 0 },
  };
  // حالات لم تغطها القرارات؛ إن حدثت يسجلها المحرك في game.pending ليراجعها صاحب المشروع
  const EDGE_CASES = {
    settlementCap: 'خسر لاعب مواجهة وكان رصيده أقل من مراهنته (بعد دفع عروض انسحاب)؛ خُصم ما يملك فقط.',
  };

  class GameError extends Error { constructor(code, msg) { super(msg || code); this.code = code; } }

  function secureInt(n) {
    const g = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (g && g.getRandomValues) {
      const a = new Uint32Array(1), lim = Math.floor(4294967296 / n) * n; let x;
      do { g.getRandomValues(a); x = a[0]; } while (x >= lim);
      return x % n;
    }
    return Math.floor(Math.random() * n);
  }
  function shuffle(arr, rng) { for (let i = arr.length - 1; i > 0; i--) { const j = rng(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }

  /* ---------- تقييم الأيدي ---------- */
  function evaluate(cards, ranks) {
    if (!Array.isArray(cards) || cards.length !== 4) throw new GameError('BAD_HAND');
    const ix = cards.map((c) => ranks.indexOf(c.r));
    if (ix.some((i) => i < 0)) throw new GameError('BAD_HAND');
    const cnt = {}; ix.forEach((i) => { cnt[i] = (cnt[i] || 0) + 1; });
    const g = Object.entries(cnt).map(([i, c]) => ({ i: +i, c })).sort((a, b) => b.c - a.c || a.i - b.i);
    const sorted = [...ix].sort((a, b) => a - b);
    let type, tb;
    if (g[0].c === 4) { type = 'four'; tb = [g[0].i]; }
    else if (g.length === 4 && sorted[3] - sorted[0] === 3) { type = 'sequence'; tb = [sorted[0]]; }
    else if (g[0].c === 3) { type = 'three'; tb = [g[0].i, g[1].i]; }
    else if (g[0].c === 2 && g[1].c === 2) { type = 'twoPairs'; tb = [g[0].i, g[1].i, g[2] ? g[2].i : 99]; }
    else if (g[0].c === 2) { type = 'pair'; tb = [g[0].i, g[1].i, g[2].i]; }
    else { type = 'high'; tb = sorted; }
    return { type, id: TYPE[type].id, ar: TYPE[type].ar, tb };
  }
  // cmp < 0 يعني a أقوى. pk = اسم القاعدة المعلقة التي حسمت المقارنة (إن وجدت)
  function compareDetailed(a, b) {
    if (a.id !== b.id) return { cmp: a.id - b.id, pk: null };
    for (let k = 0; k < Math.max(a.tb.length, b.tb.length); k++) {
      const d = (a.tb[k] ?? 99) - (b.tb[k] ?? 99);
      if (d !== 0) return { cmp: d, pk: null };
    }
    return { cmp: 0, pk: null };
  }
  const compare = (a, b) => compareDetailed(a, b).cmp;

  /* ---------- اللعبة ---------- */
  // players مرتبة بترتيب المقاعد باتجاه عقارب الساعة (يُحفظ طوال المباراة).
  // يمين الموزع = المقعد السابق في هذا الترتيب، والمساومة تمشي بعكس عقارب الساعة وتنتهي عند الموزع.
  const LOCKED = ['GAME_FINISHED'];
  class Game {
    constructor(o = {}) {
      this.rules = {}; for (const k in DEFAULT_RULES) this.rules[k] = DEFAULT_RULES[k].v;
      Object.assign(this.rules, o.rules || {});
      this.rng = o.rng || secureInt;
      this.phase = 'WAITING_PLAYERS'; this.players = []; this.hands = {}; // hands: خادم فقط، لا تُرسل للمتصفح
      this.round = null; this.roundNo = 0; this.seq = 0; this.dealerId = null;
      this.pending = new Set(); this.log = []; this.ledger = []; this.result = null; this.ranks = [];
    }
    edge(k) { this.pending.add(k); }
    emit(t, d) { this.log.push(Object.assign({ n: this.log.length + 1, t, round: this.roundNo }, d)); }
    P(id) { const p = this.players.find((x) => x.id === id); if (!p) throw new GameError('NO_SUCH_PLAYER'); return p; }
    // تحويل ذري: يتحقق أولًا ثم ينفذ الطرفين معًا ويسجل في الدفتر
    transfer(from, to, amount, reason) {
      const A = this.P(from), B = this.P(to);
      if (!Number.isInteger(amount) || amount <= 0) throw new GameError('BAD_AMOUNT');
      if (A.balance < amount) throw new GameError('INSUFFICIENT_BALANCE');
      A.balance -= amount; B.balance += amount;
      this.ledger.push({ id: this.ledger.length + 1, round: this.roundNo, reason, from, to, amount, after: { [from]: A.balance, [to]: B.balance } });
    }

    /* غرفة الانتظار */
    addPlayer(id, name) {
      if (!['WAITING_PLAYERS', 'LOBBY_READY'].includes(this.phase)) throw new GameError('WRONG_PHASE');
      if (this.players.some((p) => p.id === id)) throw new GameError('DUPLICATE_PLAYER');
      if (this.players.length >= this.rules.maxPlayers) throw new GameError('ROOM_FULL');
      this.players.push({ id, name, balance: this.rules.startBalance, alive: true });
      if (this.players.length >= this.rules.minPlayers) this.phase = 'LOBBY_READY';
    }
    removePlayer(id) {
      if (!['WAITING_PLAYERS', 'LOBBY_READY'].includes(this.phase)) throw new GameError('WRONG_PHASE');
      this.players = this.players.filter((p) => p.id !== id);
      if (this.players.length < this.rules.minPlayers) this.phase = 'WAITING_PLAYERS';
    }
    start(byId) {
      if (this.phase !== 'LOBBY_READY') throw new GameError('NOT_ENOUGH_PLAYERS');
      if (byId !== this.players[0].id) throw new GameError('HOST_ONLY');
      this.phase = 'GAME_STARTED';
      this.dealerId = this.players[this.rng(this.players.length)].id; // موزع أول عشوائي
      this.startRound();
    }

    /* الجولة: توزيع ثم مساومة */
    startRound() {
      const seats = this.players.filter((p) => p.alive), n = seats.length;
      this.roundNo++; this.phase = 'DEALING'; this.ranks = RANKS.slice(0, n);
      const deck = []; for (const s of SUITS) for (const r of this.ranks) deck.push({ r, s });
      shuffle(deck, this.rng);
      const di = seats.findIndex((p) => p.id === this.dealerId);
      const order = []; for (let k = 1; k <= n; k++) order.push(seats[(((di - k) % n) + n) % n].id); // يمين الموزع أولًا، والموزع آخرًا
      this.hands = {}; order.forEach((id) => { this.hands[id] = []; });
      for (let pass = 0; pass < 2; pass++) for (const id of order) this.hands[id].push(deck.pop(), deck.pop()); // ورقتان ثم ورقتان
      this.round = { order, bets: {}, folded: new Set(), high: 0, idx: 0, sheikh: null, remaining: [], offers: [], pendingOffer: null, reveal: false, info: null, results: null };
      this.phase = 'BETTING'; this.emit('deal', { dealer: this.dealerId, order });
    }
    current() {
      const R = this.round; if (!R) return null;
      if (this.phase === 'BETTING') return R.order[R.idx];
      if (this.phase === 'NEGOTIATION') return R.pendingOffer ? R.pendingOffer.to : R.sheikh;
      return null;
    }
    act(pid, a, seq) {
      if (this.phase === 'ROUND_FINISHED' || LOCKED.includes(this.phase)) throw new GameError('ROUND_ENDED');
      if (seq !== undefined && seq !== this.seq) throw new GameError('STALE_SEQ'); // يمنع تكرار نفس الحركة
      if (this.phase === 'BETTING') this.actBet(pid, a);
      else if (this.phase === 'NEGOTIATION') this.actNeg(pid, a);
      else throw new GameError('WRONG_PHASE');
      this.seq++; return this.view(pid);
    }
    actBet(pid, a) {
      const R = this.round, p = this.P(pid);
      if (R.order[R.idx] !== pid) throw new GameError('NOT_YOUR_TURN');
      if (a.type === 'fold') { R.folded.add(pid); this.emit('fold', { pid }); }
      else if (a.type === 'bet' || a.type === 'allin') {
        const amt = a.type === 'allin' ? p.balance : a.amount;
        if (!Number.isInteger(amt) || amt <= 0) throw new GameError('BAD_AMOUNT');
        if (amt > p.balance) throw new GameError('INSUFFICIENT_BALANCE');
        if (a.type === 'allin' && amt <= R.high) throw new GameError('ALLIN_NOT_ABOVE_HIGH');
        if (amt < R.high + this.rules.minimumRaiseIncrement) throw new GameError('BET_TOO_LOW');
        R.bets[pid] = amt; R.high = amt; R.sheikh = pid; this.emit(a.type, { pid, amount: amt });
      } else throw new GameError('BAD_ACTION');
      if (++R.idx >= R.order.length) this.finishBetting();
    }
    finishBetting() {
      const R = this.round, active = R.order.filter((id) => !R.folded.has(id));
      if (!active.length) return this.endRound({ outcome: 'all-folded' });
      this.phase = 'SHEIKH_SELECTION'; this.emit('sheikh', { pid: R.sheikh, bet: R.high });
      R.remaining = active.filter((id) => id !== R.sheikh);
      if (!R.remaining.length) return this.endRound({ outcome: 'uncontested', winner: R.sheikh }); // لا نقل أموال
      this.phase = 'NEGOTIATION';
    }
    actNeg(pid, a) {
      const R = this.round;
      if (R.pendingOffer) {
        const { to, amount } = R.pendingOffer;
        if (pid !== to) throw new GameError('NOT_YOUR_TURN');
        if (a.type === 'accept') {
          if (this.P(R.sheikh).balance < amount) throw new GameError('SHEIKH_CANNOT_PAY');
          this.transfer(R.sheikh, to, amount, 'negotiation');
          R.remaining = R.remaining.filter((id) => id !== to); this.emit('accept', { pid: to, amount });
        } else if (a.type === 'reject') this.emit('reject', { pid: to, amount });
        else throw new GameError('BAD_ACTION');
        R.pendingOffer = null;
        if (!R.remaining.length) this.endRound({ outcome: 'sheikh-alone', winner: R.sheikh });
        return;
      }
      if (pid !== R.sheikh) throw new GameError('NOT_YOUR_TURN');
      if (a.type === 'daqesh') { this.emit('daqesh', { pid }); return this.showdown(); }
      if (a.type !== 'offer') throw new GameError('BAD_ACTION');
      const mode = this.rules.negotiationLimitMode, lim = this.rules.negotiationLimit;
      if (mode === 'total' && R.offers.length >= lim) throw new GameError('NEGOTIATION_LIMIT');
      if (mode === 'perPlayer' && R.offers.filter((o) => o.to === a.to).length >= lim) throw new GameError('NEGOTIATION_LIMIT');
      if (!R.remaining.includes(a.to)) throw new GameError('BAD_TARGET');
      if (!Number.isInteger(a.amount) || a.amount <= 0 || a.amount > this.P(R.sheikh).balance) throw new GameError('BAD_AMOUNT');
      R.offers.push({ to: a.to, amount: a.amount }); R.pendingOffer = { to: a.to, amount: a.amount };
      this.emit('offer', { to: a.to, amount: a.amount });
    }
    showdown() {
      const R = this.round; this.phase = 'SHOWDOWN'; R.reveal = true;
      const part = [R.sheikh, ...R.remaining]; this.phase = 'HAND_EVALUATION';
      const ev = part.map((id) => ({ id, h: evaluate(this.hands[id], this.ranks) }));
      let best = [ev[0]];
      for (const e of ev.slice(1)) { const c = compareDetailed(e.h, best[0].h).cmp; if (c < 0) best = [e]; else if (c === 0) best.push(e); }
      R.results = ev.map((e) => ({ id: e.id, type: e.h.type, ar: e.h.ar }));
      this.settle(best.map((e) => e.id));
    }
    settle(winners) {
      const R = this.round; if (R.settled) throw new GameError('ALREADY_SETTLED'); R.settled = true;
      this.phase = 'SETTLEMENT';
      if (winners.length !== 1) return this.endRound({ outcome: 'tie', winners }); // تعادل: لا أموال
      const w = winners[0], transfers = [];
      for (const id of [R.sheikh, ...R.remaining].filter((x) => x !== w)) { // كل خاسر يدفع مراهنته الخاصة للفائز
        const L = this.P(id), amt = Math.min(R.bets[id], L.balance);
        if (amt < R.bets[id]) { this.edge('settlementCap'); this.emit('settlement-capped', { pid: id, owed: R.bets[id], paid: amt }); }
        if (amt > 0) { this.transfer(id, w, amt, 'showdown'); transfers.push({ from: id, to: w, amount: amt }); }
      }
      this.endRound({ outcome: 'showdown', winner: w, transfers });
    }
    endRound(info) {
      this.round.info = info; this.phase = 'ROUND_FINISHED'; this.emit('end', info);
      this.players.forEach((p) => { if (p.alive && p.balance <= this.rules.eliminationBalance) { p.alive = false; this.emit('bankrupt', { pid: p.id }); } });
      const alive = this.players.filter((p) => p.alive), t = this.rules.targetBalance;
      const top = (arr) => { const m = Math.max(...arr.map((p) => p.balance)); const w = arr.filter((p) => p.balance === m).map((p) => p.id); return w; };
      if (t) { const hit = alive.filter((p) => p.balance >= t); if (hit.length) { const w = top(hit); return this.finish('target-reached', w); } }
      if (alive.length < this.rules.minimumPlayersToContinue) return this.finish('not-enough-players', alive.length ? top(alive) : []);
    }
    finish(reason, winners) { this.phase = 'GAME_FINISHED'; this.result = { reason, winner: winners.length === 1 ? winners[0] : null, winners }; this.emit('game-over', this.result); }
    nextRound() {
      if (this.phase !== 'ROUND_FINISHED') throw new GameError('WRONG_PHASE');
      const all = this.players; let i = all.findIndex((p) => p.id === this.dealerId);
      do { i = (i + 1) % all.length; } while (!all[i].alive); // الموزع التالي باتجاه عقارب الساعة، مع تجاوز المفلس
      this.dealerId = all[i].id; this.startRound();
    }

    /* ما يراه لاعب معين فقط */
    view(pid) {
      const R = this.round, shown = this.phase !== 'BETTING' && this.phase !== 'DEALING';
      const reveal = {}; if (R && R.reveal) for (const id of [R.sheikh, ...R.remaining]) reveal[id] = this.hands[id];
      return {
        phase: this.phase, seq: this.seq, roundNo: this.roundNo, ranks: this.ranks, dealer: this.dealerId, current: this.current(),
        high: R ? R.high : 0, sheikh: R && shown ? R.sheikh : null, offer: R ? R.pendingOffer : null, negotiations: R ? R.offers.length : 0,
        players: this.players.map((p) => ({ id: p.id, name: p.name, balance: p.balance, alive: p.alive, bet: R ? R.bets[p.id] || 0 : 0, folded: R ? R.folded.has(p.id) : false })),
        yourHand: this.hands[pid] || null, revealed: reveal, roundResult: R && R.info ? R.info : null, gameResult: this.result, pending: [...this.pending],
      };
    }

    /* حفظ واستعادة الحالة الكاملة (للخادم: كل حركة تُحمَّل وتُنفَّذ وتُحفظ) */
    snapshot() {
      const R = this.round && Object.assign({}, this.round, { folded: [...this.round.folded] });
      return JSON.parse(JSON.stringify({ rules: this.rules, phase: this.phase, players: this.players, hands: this.hands, round: R, roundNo: this.roundNo, seq: this.seq, dealerId: this.dealerId, pending: [...this.pending], log: this.log, ledger: this.ledger, result: this.result, ranks: this.ranks }));
    }
    static restore(s, o = {}) {
      const g = new Game({ rng: o.rng }); Object.assign(g, JSON.parse(JSON.stringify(s)));
      g.pending = new Set(s.pending || []); if (g.round) g.round.folded = new Set(g.round.folded || []); return g;
    }
  }

  return { Game, GameError, evaluate, compare, compareDetailed, RANKS, SUITS, RANK_AR, TYPE, DEFAULT_RULES, EDGE_CASES };
});
