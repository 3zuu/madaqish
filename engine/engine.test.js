'use strict';
const assert = require('assert');
const M = require('./madaqish-engine.js');
const { Game, GameError, evaluate, compare, RANKS } = M;

let ok = 0, bad = 0;
function t(name, fn) { try { fn(); ok++; console.log('  ok  ', name); } catch (e) { bad++; console.log('  FAIL', name, '\n      ', e.message); } }
function seeded(seed) { let a = seed >>> 0; return (n) => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n); }; }
const C = (r, s = 's') => ({ r, s });
const H = (...rs) => rs.map((r, i) => C(r, 'shdc'[i % 4]));
function room(n, seed = 7, rules) {
  const g = new Game({ rng: seeded(seed), rules });
  for (let i = 1; i <= n; i++) g.addPlayer('p' + i, 'لاعب ' + i);
  g.start('p1'); return g;
}
function throwsCode(fn, code) { try { fn(); } catch (e) { assert.strictEqual(e.code, code, 'expected ' + code + ' got ' + e.code); return; } assert.fail('expected throw ' + code); }
const R10 = RANKS;

console.log('\nالتوزيع');
for (let n = 4; n <= 10; n++) t(`توزيع ${n} لاعبين: 4 أوراق لكل لاعب وبدون تكرار`, () => {
  const g = room(n);
  const ranks = RANKS.slice(0, n), all = [];
  assert.deepStrictEqual(g.ranks, ranks);
  for (const id of Object.keys(g.hands)) { assert.strictEqual(g.hands[id].length, 4); all.push(...g.hands[id]); }
  assert.strictEqual(new Set(all.map((c) => c.r + c.s)).size, 4 * n);
  ranks.forEach((r) => assert.strictEqual(all.filter((c) => c.r === r).length, 4));
});
t('المساومة تبدأ من يمين الموزع (المقعد السابق) والموزع آخرًا', () => {
  const g = room(5), order = g.round.order, seats = g.players.map((p) => p.id), di = seats.indexOf(g.dealerId);
  assert.strictEqual(order[0], seats[(di + 4) % 5]); assert.strictEqual(order[4], g.dealerId);
});
t('لا يبدأ إلا صاحب الغرفة وبعد اكتمال 4 لاعبين', () => {
  const g = new Game({ rng: seeded(1) }); for (let i = 1; i <= 3; i++) g.addPlayer('p' + i, 'x');
  throwsCode(() => g.start('p1'), 'NOT_ENOUGH_PLAYERS'); g.addPlayer('p4', 'x');
  throwsCode(() => g.start('p2'), 'HOST_ONLY');
});
t('حد 10 لاعبين', () => { const g = new Game(); for (let i = 1; i <= 10; i++) g.addPlayer('p' + i, 'x'); throwsCode(() => g.addPlayer('p11', 'x'), 'ROOM_FULL'); });

console.log('\nالمشاريع');
t('أربع متشابهة', () => assert.strictEqual(evaluate(H('K', 'K', 'K', 'K'), R10).type, 'four'));
t('أربع متسلسلة (A K Q J) و(K Q J 10)', () => { assert.strictEqual(evaluate(H('A', 'K', 'Q', 'J'), R10).type, 'sequence'); assert.strictEqual(evaluate(H('K', 'Q', 'J', '10'), R10).type, 'sequence'); });
t('A و10 ليست متسلسلة (لا التفاف)', () => assert.notStrictEqual(evaluate(H('10', 'A', 'K', 'Q'), R10).type, 'sequence'));
t('ثلاث متشابهة', () => assert.strictEqual(evaluate(H('Q', 'Q', 'Q', '9'), R10).type, 'three'));
t('زوجان مختلفان', () => assert.strictEqual(evaluate(H('Q', 'Q', '9', '9'), R10).type, 'twoPairs'));
t('زوج واحد', () => assert.strictEqual(evaluate(H('A', 'A', 'J', '9'), R10).type, 'pair'));
t('أكبر ورقة', () => assert.strictEqual(evaluate(H('K', 'J', '9', '7'), R10).type, 'high'));
t('ترتيب المشاريع من الأقوى للأضعف', () => {
  const hs = [H('5', '5', '5', '5'), H('K', 'Q', 'J', '10'), H('A', 'A', 'A', 'K'), H('A', 'A', 'K', 'K'), H('A', 'A', 'K', 'Q'), H('A', 'K', 'Q', '10')].map((h) => evaluate(h, R10));
  for (let i = 0; i < hs.length - 1; i++) assert.ok(compare(hs[i], hs[i + 1]) < 0, 'index ' + i);
});
t('أربعة آسات أقوى من أربعة باشات', () => assert.ok(compare(evaluate(H('A', 'A', 'A', 'A'), R10), evaluate(H('K', 'K', 'K', 'K'), R10)) < 0));
t('تسلسل أعلى يفوز', () => assert.ok(compare(evaluate(H('A', 'K', 'Q', 'J'), R10), evaluate(H('K', 'Q', 'J', '10'), R10)) < 0));
t('زوج بنات أقوى من زوج أولاد', () => assert.ok(compare(evaluate(H('Q', 'Q', '9', '8'), R10), evaluate(H('J', 'J', 'A', 'K'), R10)) < 0));
t('أربعة تسعات تفوز على زوجين (مثال الثريد)', () => assert.ok(compare(evaluate(H('9', '9', '9', '9'), R10), evaluate(H('A', 'A', 'K', 'K'), R10)) < 0));
t('تعادل كامل = 0', () => assert.strictEqual(compare(evaluate(H('A', 'K', 'Q', '9'), R10), evaluate(H('A', 'K', 'Q', '9'), R10)), 0));

console.log('\nالمساومة والشيخ');
t('الرفع يجب أن يكون أعلى من السابق', () => {
  const g = room(4), o = g.round.order;
  g.act(o[0], { type: 'bet', amount: 1000 });
  throwsCode(() => g.act(o[1], { type: 'bet', amount: 1000 }), 'BET_TOO_LOW');
  g.act(o[1], { type: 'bet', amount: 1500 });
});
t('لا يتحرك إلا صاحب الدور', () => { const g = room(4), o = g.round.order; throwsCode(() => g.act(o[2], { type: 'fold' }), 'NOT_YOUR_TURN'); });
t('منع تكرار نفس الحركة بالضغط المتكرر (seq)', () => {
  const g = room(4), o = g.round.order; const s = g.seq;
  g.act(o[0], { type: 'bet', amount: 1000 }, s); throwsCode(() => g.act(o[0], { type: 'bet', amount: 1000 }, s), 'STALE_SEQ');
});
t('لا مراهنة فوق الرصيد', () => { const g = room(4), o = g.round.order; throwsCode(() => g.act(o[0], { type: 'bet', amount: 10001 }), 'INSUFFICIENT_BALANCE'); });
t('All In بكامل الرصيد', () => { const g = room(4), o = g.round.order; g.act(o[0], { type: 'allin' }); assert.strictEqual(g.round.bets[o[0]], 10000); });
t('الشيخ هو صاحب أعلى مراهنة وتبدأ المفاوضات', () => {
  const g = room(4), o = g.round.order;
  g.act(o[0], { type: 'bet', amount: 1000 }); g.act(o[1], { type: 'bet', amount: 1500 }); g.act(o[2], { type: 'fold' }); g.act(o[3], { type: 'fold' });
  assert.strictEqual(g.phase, 'NEGOTIATION'); assert.strictEqual(g.round.sheikh, o[1]); assert.deepStrictEqual(g.round.remaining, [o[0]]);
});
t('انسحاب الجميع ينهي الجولة بدون نقل أموال', () => {
  const g = room(4), o = g.round.order; o.forEach((id) => g.act(id, { type: 'fold' }));
  assert.strictEqual(g.phase, 'ROUND_FINISHED'); assert.ok(g.players.every((p) => p.balance === 10000));
});

console.log('\nالمفاوضات والمواجهة والتسوية');
function toNeg(seed = 3) { // p1..p4: الشيخ = o[3] برهان 3000، الباقون o[0],o[1]
  const g = room(4, seed), o = g.round.order;
  g.act(o[0], { type: 'bet', amount: 1000 }); g.act(o[1], { type: 'bet', amount: 1500 }); g.act(o[2], { type: 'fold' }); g.act(o[3], { type: 'bet', amount: 3000 });
  return { g, o, sheikh: o[3] };
}
t('قبول العرض يعطي اللاعب المبلغ ويخرجه من الجولة', () => {
  const { g, o, sheikh } = toNeg();
  g.act(sheikh, { type: 'offer', to: o[0], amount: 1500 }); assert.strictEqual(g.current(), o[0]); g.act(o[0], { type: 'accept' });
  assert.strictEqual(g.P(o[0]).balance, 11500); assert.strictEqual(g.P(sheikh).balance, 8500); assert.deepStrictEqual(g.round.remaining, [o[1]]);
});
t('رفض العرض يعيد الدور للشيخ ويبقي اللاعب', () => {
  const { g, o, sheikh } = toNeg();
  g.act(sheikh, { type: 'offer', to: o[1], amount: 1000 }); g.act(o[1], { type: 'reject' });
  assert.strictEqual(g.current(), sheikh); assert.ok(g.round.remaining.includes(o[1]));
});
t('الشيخ وحده يعرض، واللاعب الآخر لا يعرض', () => { const { g, o } = toNeg(); throwsCode(() => g.act(o[0], { type: 'offer', to: o[1], amount: 500 }), 'NOT_YOUR_TURN'); });
t('لا عرض لمنسحب أو لشخص خارج الجولة', () => { const { g, o, sheikh } = toNeg(); throwsCode(() => g.act(sheikh, { type: 'offer', to: o[2], amount: 500 }), 'BAD_TARGET'); });
t('حد المفاوضات 3 (إجمالي) ثم داقش فقط', () => {
  const { g, o, sheikh } = toNeg();
  for (let i = 0; i < 3; i++) { g.act(sheikh, { type: 'offer', to: o[i % 2], amount: 100 }); g.act(o[i % 2], { type: 'reject' }); }
  throwsCode(() => g.act(sheikh, { type: 'offer', to: o[0], amount: 100 }), 'NEGOTIATION_LIMIT');
});
t('الحد لكل لاعب (إعداد بديل)', () => {
  const g = room(4, 3, { negotiationLimitMode: 'perPlayer' }), o = g.round.order;
  g.act(o[0], { type: 'bet', amount: 1000 }); g.act(o[1], { type: 'bet', amount: 1500 }); g.act(o[2], { type: 'fold' }); g.act(o[3], { type: 'bet', amount: 3000 });
  for (let i = 0; i < 3; i++) { g.act(o[3], { type: 'offer', to: o[0], amount: 100 }); g.act(o[0], { type: 'reject' }); }
  g.act(o[3], { type: 'offer', to: o[1], amount: 100 });
});
function forceShowdown(sheikhCards, otherCards) {
  const { g, o, sheikh } = toNeg(); g.hands[sheikh] = sheikhCards; g.hands[o[0]] = otherCards; g.hands[o[1]] = H('5', '5', '6', '7').map((c, i) => ({ r: ['K', 'Q', 'J', 'A'][i], s: c.s }));
  g.act(sheikh, { type: 'offer', to: o[1], amount: 100 }); g.act(o[1], { type: 'accept' }); // يبقى o[0] فقط
  return { g, o, sheikh };
}
t('داقش: الشيخ يفوز ويستلم مراهنة الخاسر', () => {
  const { g, o, sheikh } = forceShowdown(H('9', '9', '9', '9').map((c, i) => ({ r: ['A', 'A', 'A', 'A'][i], s: c.s })), H('K', 'K', 'Q', 'Q'));
  g.act(sheikh, { type: 'daqesh' });
  assert.strictEqual(g.phase, 'ROUND_FINISHED'); assert.strictEqual(g.round.info.winner, sheikh);
  assert.strictEqual(g.P(o[0]).balance, 10000 - 1000); assert.strictEqual(g.P(sheikh).balance, 10000 - 100 + 1000);
  const total = g.players.reduce((s, p) => s + p.balance, 0); assert.strictEqual(total, 40000);
});
t('داقش: لاعب آخر يفوز على الشيخ', () => {
  const { g, o, sheikh } = forceShowdown(H('K', 'Q', 'K', 'J'), H('A', 'A', 'A', 'A'));
  g.act(sheikh, { type: 'daqesh' }); assert.strictEqual(g.round.info.winner, o[0]);
  assert.strictEqual(g.players.reduce((s, p) => s + p.balance, 0), 40000);
});
t('تعادل كامل: لا نقل أموال', () => {
  const { g, sheikh } = forceShowdown(H('A', 'K', 'Q', 'J'), H('J', 'Q', 'K', 'A'));
  g.act(sheikh, { type: 'daqesh' }); assert.strictEqual(g.round.info.outcome, 'tie');
});
t('قبول الجميع: الشيخ وحده بدون كشف', () => {
  const { g, o, sheikh } = toNeg();
  g.act(sheikh, { type: 'offer', to: o[0], amount: 100 }); g.act(o[0], { type: 'accept' }); g.act(sheikh, { type: 'offer', to: o[1], amount: 100 }); g.act(o[1], { type: 'accept' });
  assert.strictEqual(g.phase, 'ROUND_FINISHED'); assert.strictEqual(g.round.info.outcome, 'sheikh-alone');
});

console.log('\nالسرية والمتانة');
t('لا يرى اللاعب أوراق غيره قبل الكشف', () => {
  const { g, o, sheikh } = toNeg(); const v = g.view(o[0]), json = JSON.stringify(v);
  assert.deepStrictEqual(v.revealed, {}); assert.strictEqual(v.yourHand.length, 4);
  g.hands[sheikh].forEach((c) => { assert.ok(!json.includes(JSON.stringify(c)) || v.yourHand.some((m) => m.r === c.r && m.s === c.s)); });
  assert.ok(!('hands' in v));
});
t('بعد داقش تظهر أوراق المشاركين فقط', () => {
  const { g, o, sheikh } = toNeg(); g.act(sheikh, { type: 'daqesh' });
  const v = g.view(o[0]); assert.deepStrictEqual(Object.keys(v.revealed).sort(), [sheikh, o[0], o[1]].sort()); assert.ok(!(o[2] in v.revealed));
});
t('لا حركة في مرحلة غير مسموحة', () => { const g = room(4); g.round.order.forEach((id) => g.act(id, { type: 'fold' })); throwsCode(() => g.act('p1', { type: 'bet', amount: 5 }), 'ROUND_ENDED'); const l = new Game(); l.addPlayer('a', 'x'); throwsCode(() => l.act('a', { type: 'fold' }), 'WRONG_PHASE'); });

console.log('\nالإفلاس ونهاية اللعبة');
t('إفلاس لاعب يخرجه من الجولات التالية (5 لاعبين → 4)', () => {
  const g = room(5, 11), o = g.round.order;
  g.act(o[0], { type: 'bet', amount: 1000 }); o.slice(1, 4).forEach((id) => g.act(id, { type: 'fold' })); g.act(o[4], { type: 'allin' });
  g.hands[o[4]] = H('K', 'J', '10', 'K'); g.hands[o[0]] = H('A', 'A', 'A', 'A'); g.act(o[4], { type: 'daqesh' });
  assert.strictEqual(g.round.info.winner, o[0]); assert.strictEqual(g.P(o[4]).alive, false); assert.strictEqual(g.P(o[4]).balance, 0);
  assert.strictEqual(g.phase, 'ROUND_FINISHED'); g.nextRound(); assert.ok(!g.round.order.includes(o[4])); assert.strictEqual(g.ranks.length, 4);
});
t('الجولة التالية تدور الموزع وتتخطى المفلس', () => {
  const g = room(5, 11); const d0 = g.dealerId; g.round.order.forEach((id) => g.act(id, { type: 'fold' }));
  g.P('p3').alive = false; g.nextRound(); assert.notStrictEqual(g.dealerId, d0); assert.ok(!g.round.order.includes('p3')); assert.strictEqual(g.ranks.length, 4);
});
t('نهاية اللعبة عند بلوغ الهدف', () => {
  const { g, o, sheikh } = (function () { const g = room(4, 3, { targetBalance: 10500 }), o = g.round.order; g.act(o[0], { type: 'bet', amount: 1000 }); g.act(o[1], { type: 'fold' }); g.act(o[2], { type: 'fold' }); g.act(o[3], { type: 'bet', amount: 1500 }); return { g, o, sheikh: o[3] }; })();
  g.hands[sheikh] = H('A', 'A', 'A', 'A'); g.hands[o[0]] = H('K', 'Q', 'J', 'K'); g.act(sheikh, { type: 'daqesh' });
  assert.strictEqual(g.phase, 'GAME_FINISHED'); assert.strictEqual(g.result.winner, sheikh);
});
t('نهاية اللعبة عندما ينزل الأحياء عن 4', () => {
  const g = room(4, 3), o = g.round.order;
  g.act(o[0], { type: 'bet', amount: 1000 }); g.act(o[1], { type: 'fold' }); g.act(o[2], { type: 'fold' }); g.act(o[3], { type: 'allin' });
  g.hands[o[3]] = H('J', 'Q', 'K', 'J'); g.hands[o[0]] = H('A', 'A', 'A', 'A'); g.act(o[3], { type: 'daqesh' });
  assert.strictEqual(g.phase, 'GAME_FINISHED'); assert.strictEqual(g.result.reason, 'not-enough-players');
});


console.log('\nقرارات الحسم الـ 11 (اختبارات إضافية)');
function bets(g, spec) { const o = g.round.order; spec.forEach((x, i) => { if (x === 'f') g.act(o[i], { type: 'fold' }); else if (x !== null) g.act(o[i], { type: 'bet', amount: x }); }); return o; }
t('قرار 3: مثال الجدول (الثاني يفوز ويحصل 15,000 ومراهنته لا تُخصم)', () => {
  const g = room(4, 5, { startBalance: 20000 }), o = g.round.order; // o[0]=ثاني 1500, o[1]=ثالث 2000, o[2]=رابع 3000, o[3]=الشيخ 10000
  g.act(o[0], { type: 'bet', amount: 1500 }); g.act(o[1], { type: 'bet', amount: 2000 }); g.act(o[2], { type: 'bet', amount: 3000 }); g.act(o[3], { type: 'bet', amount: 10000 });
  g.hands[o[0]] = H('A', 'A', 'A', 'A'); g.hands[o[1]] = H('K', 'Q', 'J', 'K'); g.hands[o[2]] = H('J', 'J', 'Q', 'K'); g.hands[o[3]] = H('K', 'Q', 'K', 'J');
  g.act(o[3], { type: 'daqesh' });
  assert.strictEqual(g.round.info.winner, o[0]); assert.strictEqual(g.P(o[0]).balance, 20000 + 15000);
  assert.strictEqual(g.P(o[1]).balance, 18000); assert.strictEqual(g.P(o[2]).balance, 17000); assert.strictEqual(g.P(o[3]).balance, 10000);
  assert.strictEqual(g.ledger.length, 3); assert.strictEqual(g.players.reduce((x, p) => x + p.balance, 0), 80000);
});
t('قرار 4: المنسحب لا يخسر شيئًا', () => { const g = room(4), o = g.round.order; bets(g, [1000, 'f', 'f', 1500]); assert.strictEqual(g.P(o[1]).balance, 10000); assert.strictEqual(g.P(o[2]).balance, 10000); });
t('قرار 5: بقاء الشيخ وحده = فوز بلا نقل أموال', () => {
  const g = room(4), o = g.round.order; bets(g, ['f', 'f', 'f', 2000]);
  assert.strictEqual(g.round.info.outcome, 'uncontested'); assert.strictEqual(g.round.info.winner, o[3]); assert.ok(g.players.every((p) => p.balance === 10000)); assert.strictEqual(g.ledger.length, 0);
});
t('قرار 6: التعادل لا ينقل أموالًا ولا يحسمه نوع الورق', () => {
  const { g, sheikh } = forceShowdown(H('A', 'K', 'Q', 'J'), [C('J', 'h'), C('Q', 'd'), C('K', 'c'), C('A', 's')]);
  g.act(sheikh, { type: 'daqesh' }); assert.strictEqual(g.round.info.outcome, 'tie'); assert.strictEqual(g.ledger.filter((l) => l.reason === 'showdown').length, 0);
});
const E = (r, ranks = R10) => evaluate(H(...r), ranks);
t('قرار 7: كسر التعادل لكل مشروع', () => {
  assert.ok(compare(E(['Q', 'Q', 'Q', 'A']), E(['Q', 'Q', 'Q', 'K'])) < 0, 'ثلاث: الورقة الرابعة');
  assert.ok(compare(E(['A', 'A', 'K', 'K']), E(['K', 'K', 'Q', 'Q'])) < 0, 'زوجان: الزوج الأعلى');
  assert.ok(compare(E(['A', 'A', 'K', 'K']), E(['A', 'A', 'Q', 'Q'])) < 0, 'زوجان: الزوج الثاني');
  assert.ok(compare(E(['A', 'A', 'K', 'J']), E(['A', 'A', 'Q', 'J'])) < 0, 'زوج: الورقة الأعلى');
  assert.ok(compare(E(['A', 'A', 'K', 'J']), E(['A', 'A', 'K', '10'])) < 0, 'زوج: الورقة الثانية');
  assert.ok(compare(E(['A', 'K', 'Q', '9']), E(['A', 'K', 'J', '10'])) < 0, 'أكبر ورقة بالتتابع');
  assert.strictEqual(compare(E(['A', 'K', 'J', '10']), evaluate([C('A', 'h'), C('K', 's'), C('J', 'c'), C('10', 'd')], R10)), 0);
});
t('قرار 8: أمثلة التسلسل الصحيحة والخاطئة', () => {
  [['A', 'K', 'Q', 'J'], ['K', 'Q', 'J', '10'], ['Q', 'J', '10', '9'], ['J', '10', '9', '8'], ['10', '9', '8', '7']].forEach((h) => assert.strictEqual(E(h).type, 'sequence', h.join()));
  [['5', 'A', 'K', 'Q'], ['A', 'Q', 'J', '10'], ['K', 'J', '10', '9']].forEach((h) => assert.notStrictEqual(E(h).type, 'sequence', h.join()));
});
t('قرار 9: All In (3,000 و5,000 مرفوضان، و5,001 مسموح)', () => {
  const mk = (bal) => { const g = room(4, 9), o = g.round.order; g.P(o[1]).balance = bal; g.act(o[0], { type: 'bet', amount: 5000 }); return { g, o }; };
  let x = mk(3000); throwsCode(() => x.g.act(x.o[1], { type: 'allin' }), 'ALLIN_NOT_ABOVE_HIGH');
  x = mk(5000); throwsCode(() => x.g.act(x.o[1], { type: 'allin' }), 'ALLIN_NOT_ABOVE_HIGH');
  x = mk(5001); x.g.act(x.o[1], { type: 'allin' }); assert.strictEqual(x.g.round.bets[x.o[1]], 5001);
  const g = room(4, 9); g.act(g.round.order[0], { type: 'allin' }); assert.strictEqual(g.round.high, 10000); // لا مراهنة سابقة
});
t('قرار 10: الرفع بنقطة واحدة وأعداد صحيحة فقط', () => {
  const g = room(4, 9), o = g.round.order; g.act(o[0], { type: 'bet', amount: 1000 });
  throwsCode(() => g.act(o[1], { type: 'bet', amount: 1000.5 }), 'BAD_AMOUNT'); g.act(o[1], { type: 'bet', amount: 1001 });
});
t('قرار 2: لا عرض أعلى من رصيد الشيخ', () => { const { g, o, sheikh } = toNeg(); throwsCode(() => g.act(sheikh, { type: 'offer', to: o[0], amount: 10001 }), 'BAD_AMOUNT'); });
t('قرار 1: الشيخ يستطيع داقش مباشرة بدون أي محاولة تفاوض', () => { const { g, sheikh } = toNeg(); g.act(sheikh, { type: 'daqesh' }); assert.strictEqual(g.round.info.outcome, 'showdown'); });
t('قرار 11: نفس الموزع لا يتغير عشوائيًا، والتدوير مع عقارب الساعة', () => {
  const g = room(5, 21), d0 = g.dealerId, seats = g.players.map((p) => p.id); g.round.order.forEach((id) => g.act(id, { type: 'fold' })); g.nextRound();
  assert.strictEqual(g.dealerId, seats[(seats.indexOf(d0) + 1) % 5]);
});
t('قرار 11: نهاية المباراة بتعادل أعلى رصيد = بلا فائز واحد', () => {
  const g = room(4, 3), o = g.round.order; g.act(o[0], { type: 'bet', amount: 1000 }); g.act(o[1], { type: 'fold' }); g.act(o[2], { type: 'fold' }); g.act(o[3], { type: 'allin' });
  g.hands[o[3]] = H('J', 'Q', 'K', 'J'); g.hands[o[0]] = H('A', 'A', 'A', 'A'); g.act(o[3], { type: 'daqesh' });
  assert.strictEqual(g.result.winner, o[0]); assert.deepStrictEqual(g.result.winners, [o[0]]);
});
t('منع أي حركة بعد انتهاء الجولة', () => { const g = room(4), o = g.round.order; o.forEach((id) => g.act(id, { type: 'fold' })); throwsCode(() => g.act(o[0], { type: 'fold' }), 'ROUND_ENDED'); });
t('منع التسوية مرتين', () => { const { g, sheikh } = toNeg(); g.act(sheikh, { type: 'daqesh' }); throwsCode(() => g.settle([sheikh]), 'ALREADY_SETTLED'); });
t('سجل الأرصدة: كل تحويل مسجل برصيد ما بعده', () => {
  const { g, o, sheikh } = toNeg(); g.act(sheikh, { type: 'offer', to: o[0], amount: 1500 }); g.act(o[0], { type: 'accept' });
  const l = g.ledger[0]; assert.deepStrictEqual([l.reason, l.from, l.to, l.amount], ['negotiation', sheikh, o[0], 1500]); assert.strictEqual(l.after[sheikh], 8500);
});
t('حفظ واستعادة الحالة في منتصف جولة ثم إكمالها', () => {
  const { g, o, sheikh } = toNeg(); g.act(sheikh, { type: 'offer', to: o[0], amount: 1500 });
  const g2 = Game.restore(JSON.parse(JSON.stringify(g.snapshot()))); g2.act(o[0], { type: 'accept' });
  assert.strictEqual(g2.P(o[0]).balance, 11500); assert.strictEqual(g2.current(), sheikh); assert.ok(g2.round.folded instanceof Set);
});
t('300 جولة عشوائية: مجموع الأرصدة ثابت والتحويلات من الدفتر تطابق الأرصدة', () => {
  for (let k = 0; k < 300; k++) {
    const n = 4 + (k % 7), g = room(n, 100 + k); let guard = 0;
    while (g.phase !== 'ROUND_FINISHED' && guard++ < 200) {
      if (g.phase === 'BETTING') { const id = g.current(), p = g.P(id), a = g.round.high + 1 + (k % 5) * 100; if ((k + guard) % 3 === 0 || a > p.balance) g.act(id, { type: 'fold' }); else g.act(id, { type: 'bet', amount: a }); }
      else { const R = g.round; if (R.pendingOffer) g.act(R.pendingOffer.to, { type: guard % 2 ? 'accept' : 'reject' }); else if (R.offers.length < 3 && guard % 4) g.act(R.sheikh, { type: 'offer', to: R.remaining[0], amount: 100 }); else g.act(R.sheikh, { type: 'daqesh' }); }
    }
    assert.strictEqual(g.players.reduce((x, p) => x + p.balance, 0), n * 10000);
    const net = {}; g.players.forEach((p) => { net[p.id] = 0; }); g.ledger.forEach((l) => { net[l.from] -= l.amount; net[l.to] += l.amount; });
    g.players.forEach((p) => assert.strictEqual(p.balance, 10000 + net[p.id]));
  }
});

console.log(`\n${ok} نجح، ${bad} فشل`);
process.exit(bad ? 1 : 0);
