window.onerror = (m, s, l) => {
  const e = document.getElementById('msg');
  if (e) e.textContent = 'Error: ' + m + ' (line ' + l + ')';
};
const $ = id => document.getElementById(id);
const PREFIX = 'tongits-meco-';
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RK = ['','A','2','3','4','5','6','7','8','9','10','J','Q','K'];
const SU = ['♠','♥','♦','♣'];

let peer = null, hostConn = null, guests = [];
let state = { code:'', isHost:false, players:[] };
let G = null;          // game state (host lang ang may hawak)
let V = null, sel = []; // view at napiling cards
let auto = false;      // auto-ayos ng baraha
let order = [], dragging = false, justDragged = false;   // sariling ayos ng kamay at pag-drag

// Tong-its! button (ginawa ng script)
const tb = document.createElement('button');
tb.id = 'btnTongits'; tb.className = 'btn small'; tb.textContent = 'Tong-its!';
$('actions').insertBefore(tb, $('actions').firstChild);

$('name').value = localStorage.getItem('tj_name') || '';

const show = id => document.querySelectorAll('.screen')
  .forEach(s => s.classList.toggle('active', s.id === id));
const say = t => $('msg').textContent = t || '';
const toast = t => { $('toast').textContent = t || ''; };
const getName = () => {
  const n = $('name').value.trim() || 'Player';
  localStorage.setItem('tj_name', n);
  return n;
};
const randCode = () => Array.from({length:4},
  () => CHARS[Math.floor(Math.random()*CHARS.length)]).join('');
const safeSend = (c, d) => { try { c.send(d); } catch(e){} };

/* ================= LOBBY ================= */
$('btnSolo').onclick = () => hostStart([getName(),'CPU 1','CPU 2'], [false,true,true]);
$('btnCreate').onclick = () => createRoom();

const PEER_OPTS = { config:{ iceServers:[
  { urls:'stun:stun.l.google.com:19302' },
  { urls:'stun:stun1.l.google.com:19302' }
]}};

function createRoom(){
  if (typeof Peer === 'undefined')
    return say('Hindi na-load ang PeerJS. Check ang internet, tapos refresh.');
  say('Gumagawa ng kwarto...');
  const code = randCode();
  if (peer) { try { peer.destroy(); } catch(e){} }
  peer = new Peer(PREFIX + code, PEER_OPTS);

  const wait = setTimeout(() => {
    if (peer && !peer.open) say('Hindi maka-connect sa server. Check ang internet, tapos subukan ulit.');
  }, 10000);

  peer.on('open', () => {
    clearTimeout(wait);
    state = { code, isHost:true, players:[getName()] };
    guests = [];
    say('');
    renderRoom();
  });

  peer.on('error', e => {
    clearTimeout(wait);
    if (e.type === 'unavailable-id') { peer.destroy(); createRoom(); }
    else say('Error: ' + e.type);
  });

  peer.on('connection', conn => {
    conn.on('data', d => {
      if (d.type === 'join') {
        if (G || state.players.length >= 3) return safeSend(conn, {type:'full'});
        guests.push(conn);
        conn._name = d.name;
        state.players.push(d.name);
        broadcast();
        renderRoom();
      }
      if (d.type === 'act' && G) {
        const idx = guests.indexOf(conn) + 1;
        const err = act(idx, d.a);
        if (err) safeSend(conn, {type:'err', m:err});
        else sync();
      }
    });
    conn.on('close', () => {
      const idx = guests.indexOf(conn) + 1;
      if (G) {                       // nasa laro na: CPU na ang papalit
        G.bots[idx] = true;
        G.names[idx] += ' (CPU)';
        sync();
      } else {
        guests = guests.filter(g => g !== conn);
        state.players = state.players.filter(p => p !== conn._name);
        broadcast(); renderRoom();
      }
    });
  });
}

function broadcast(){
  guests.forEach(g => safeSend(g, {type:'lobby', players:state.players}));
}

$('btnJoin').onclick = () => {
  const code = $('code').value.trim().toUpperCase();
  if (code.length !== 4) return say('Ilagay ang 4-letter code.');
  if (typeof Peer === 'undefined')
    return say('Hindi na-load ang PeerJS. Check ang internet, tapos refresh.');
  say('Sumasali...');
  if (peer) { try { peer.destroy(); } catch(e){} }
  peer = new Peer(undefined, PEER_OPTS);
  peer.on('open', () => {
    hostConn = peer.connect(PREFIX + code);
    const timeout = setTimeout(() => say('Walang nahanap na kwarto.'), 8000);

    hostConn.on('open', () => {
      clearTimeout(timeout);
      hostConn.send({ type:'join', name:getName() });
      state = { code, isHost:false, players:[] };
      say('');
    });
    hostConn.on('data', d => {
      if (d.type === 'lobby') { state.players = d.players; renderRoom(); }
      if (d.type === 'start') { sel = []; order = []; toast(''); show('game'); }
      if (d.type === 'state') { show('game'); render(d.v); }
      if (d.type === 'err') toast(d.m);
      if (d.type === 'full')  { say('Puno na o nagsimula na ang kwarto.'); leave(); }
    });
    hostConn.on('close', () => { say('Nag-close ang kwarto.'); leave(); });
  });
  peer.on('error', e => say('Error: ' + e.type));
};

function renderRoom(){
  show('room');
  $('roomCode').textContent = state.code;
  $('players').innerHTML = state.players
    .map((p,i) => `<li>${i===0?'👑 ':''}${p}</li>`).join('');
  const n = state.players.length;
  const w = $('wait');
  if (w) w.textContent = n < 3
    ? `${n}/3 players. CPU ang papalit sa mga wala pa.`
    : 'Kumpleto na! (3/3)';
  $('btnStart').hidden = !state.isHost;
  $('btnStart').disabled = false;
}

$('btnStart').onclick = () => {
  const names = state.players.slice();
  const bots = names.map(() => false);
  let k = 1;
  while (names.length < 3) { names.push('CPU ' + k++); bots.push(true); }
  guests.forEach(g => safeSend(g, { type:'start' }));
  hostStart(names, bots);
};
$('btnLeave').onclick = leave;
$('btnBack').onclick = leave;
$('btnAgain').onclick = () => {
  if (!G) return;
  order = [];
  newGame(G.names, G.bots, G.lv);
  guests.forEach(g => safeSend(g, { type:'start' }));
  sync();
};

function leave(){
  if (peer) peer.destroy();
  peer = hostConn = null; guests = []; G = null; V = null; sel = []; order = [];
  auto = false;
  closeDisc();
  hideModal();
  const ba = $('btnArrange');
  if (ba) ba.textContent = 'Ayusin';
  state = { code:'', isHost:false, players:[] };
  show('lobby');
}

/* ================= RULES ================= */
const card = id => ({ id, r:id%13+1, s:Math.floor(id/13) });
const idOf = (r, s) => s*13 + r - 1;
const pts  = id => Math.min(10, card(id).r);
const cmp = (a,b) => card(a).r - card(b).r || card(a).s - card(b).s;

// valid na baba: 3-4 same rank (iba-ibang suit) o 3+ sunod-sunod na same suit
function isMeld(ids){
  if (ids.length < 3) return false;
  const c = ids.map(card);
  if (c.every(x => x.r === c[0].r))
    return ids.length <= 4 && new Set(c.map(x => x.s)).size === c.length;
  if (!c.every(x => x.s === c[0].s)) return false;
  const r = c.map(x => x.r).sort((a,b) => a-b);
  return r.every((v,i) => i === 0 || v === r[i-1] + 1);
}

// lahat ng pwedeng baba sa kamay
function allMelds(h){
  const out = [], byR = {};
  h.forEach(i => (byR[card(i).r] = byR[card(i).r] || []).push(i));
  for (const r in byR) {
    const a = byR[r];
    for (let x = 0; x < a.length; x++)
      for (let y = x+1; y < a.length; y++)
        for (let z = y+1; z < a.length; z++) {
          out.push([a[x], a[y], a[z]]);
          for (let w = z+1; w < a.length; w++) out.push([a[x], a[y], a[z], a[w]]);
        }
  }
  for (let s = 0; s < 4; s++) {
    const cs = h.filter(i => card(i).s === s).sort(cmp);
    for (let i = 0; i < cs.length; i++) {
      const run = [cs[i]];
      for (let j = i+1; j < cs.length; j++) {
        if (card(cs[j]).r === card(run[run.length-1]).r + 1) {
          run.push(cs[j]);
          if (run.length >= 3) out.push(run.slice());
        } else break;
      }
    }
  }
  return out;
}

// pinakamagandang ayos: pinakamababang puntos ang matitira
function arrange(hand){
  const cands = allMelds(hand);
  const sumOf = a => a.reduce((x,i) => x + pts(i), 0);
  let best = { gs:[], rest:hand.slice(), sum:sumOf(hand) };
  (function go(rem, gs, from){
    const sum = sumOf(rem);
    if (sum < best.sum) best = { gs:gs.slice(), rest:rem.slice(), sum };
    if (best.sum === 0) return;
    for (let k = from; k < cands.length; k++) {
      const m = cands[k];
      if (m.every(i => rem.includes(i))) {
        gs.push(m);
        go(rem.filter(i => !m.includes(i)), gs, k+1);
        gs.pop();
        if (best.sum === 0) return;
      }
    }
  })(hand.slice(), [], 0);
  return best;
}

function groups(hand){
  const b = arrange(hand);
  return { gs:b.gs, rest:b.rest.sort(cmp) };
}

const canOut = h => h.length > 0 && arrange(h).rest.length === 0;

// ilapag lahat at manalo
function goOut(p){
  arrange(G.hands[p]).gs.forEach(g => G.melds.push({ o:p, c:g }));
  G.hands[p] = [];
  G.over = { w:p, why:'Tong-its!' };
}

function newGame(names, bots, lv){
  const deck = [...Array(52).keys()];
  for (let i = 51; i > 0; i--) {
    const j = Math.floor(Math.random()*(i+1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const n = names.length;
  const dealer = Math.floor(Math.random()*n);
  const hands = names.map((_,i) => deck.splice(0, i === dealer ? 13 : 12));
  G = { names, bots, lv: lv || names.map(() => 'hard'), deck, pile:[], hands, melds:[], turn:dealer, phase:'play', over:null,
        chal:null, note:null, dcan:{}, tn:0, disc:[],                       // lahat ng tapon: { p, id }
        decl:names.map(() => []) };    // mga tapon na hindi kinuha ng bawat player
}

// house rule: ang baba na kayang mabuo sa kamay ay hindi na binibilang
function finish(why){
  const sums = G.hands.map(h => arrange(h).sum);
  let cand = G.names.map((_, i) => i).filter(i => G.melds.some(m => m.o === i));  // may baba lang ang pwedeng manalo
  if (!cand.length) cand = G.names.map((_, i) => i);
  let w = cand[0];
  cand.forEach(i => { if (sums[i] < sums[w]) w = i; });
  G.over = { w, why, sums };
}

function act(p, a){
  if (G.over) return 'Tapos na ang laro.';
  if (a.t === 'resp') return respond(p, a.v);
  if (G.chal) return 'Hintayin muna ang sagot sa Draw.';
  if (p !== G.turn) return 'Hindi mo pa turn.';
  const h = G.hands[p];
  const has = ids => ids.length && new Set(ids).size === ids.length && ids.every(i => h.includes(i));
  const out = ids => G.hands[p] = G.hands[p].filter(i => !ids.includes(i));

  if (a.t === 'tongits') {
    if (!canOut(h)) return 'Hindi pa buo ang lahat ng cards mo sa baba.';
    goOut(p); return null;

  } else if (a.t === 'callDraw') {
    if (G.phase !== 'draw') return 'Draw lang sa umpisa ng turn mo, bago ka bumunot, kumuha ng tapon o magbaba.';
    if (!canCall(G.melds, p, G.tn, G.names.length)) return 'Kailangan may baba ka na hindi natapalan.';
    startDraw(p); return null;

  } else if (a.t === 'draw') {
    if (G.phase !== 'draw') return 'Nakabunot ka na.';
    if (!G.deck.length) {
      const top = G.pile[G.pile.length-1];
      if (top != null) {
        for (let i = 0; i < h.length; i++)
          for (let j = i+1; j < h.length; j++)
            if (isMeld([h[i], h[j], top]))
              return 'Ubos na ang deck, pero may baba ka sa tapon! Piliin ang cards mo, tapos Kunin tapon.';
      }
      finish('Naubos ang deck'); return null;
    }
    if (G.pile.length) G.decl[p].push(G.pile[G.pile.length-1]);   // hindi niya kinuha ang tapon
    h.push(G.deck.pop()); G.phase = 'play';
    if (canOut(h)) { goOut(p); return null; }

  } else if (a.t === 'take') {
    if (G.phase !== 'draw') return 'Nakabunot ka na.';
    if (!G.pile.length) return 'Walang tapon.';
    const top = G.pile[G.pile.length-1];
    if (!has(a.ids) || !isMeld([...a.ids, top]))
      return 'Pumili ng cards sa kamay na makakabuo ng baba kasama ang tapon.';
    G.pile.pop(); G.melds.push({ o:p, c:[...a.ids, top] });
    out(a.ids); G.phase = 'play';
    if (canOut(G.hands[p])) { goOut(p); return null; }

  } else if (a.t === 'meld') {
    if (G.phase !== 'play') return 'Bumunot muna.';
    if (!has(a.ids) || !isMeld(a.ids)) return 'Hindi valid na baba.';
    G.melds.push({ o:p, c:a.ids.slice() }); out(a.ids);

  } else if (a.t === 'sapaw') {
    if (G.phase !== 'play') return 'Bumunot muna.';
    const m = G.melds[a.m];
    if (!m || !h.includes(a.id) || !isMeld([...m.c, a.id])) return 'Hindi pwedeng isapaw diyan.';
    m.c.push(a.id); out([a.id]);
    if (m.o !== p) m.cov = true;          // natapalan ang baba ng may-ari

  } else if (a.t === 'discard') {
    if (G.phase !== 'play') return 'Bumunot muna.';
    if (!h.includes(a.id)) return 'Wala sa kamay mo.';
    G.note = null;
    out([a.id]); G.pile.push(a.id); G.disc.push({ p, id:a.id }); G.tn++;
    if (G.hands[p].length === 0) { G.over = { w:p, why:'Tong-its!' }; return null; }
    G.turn = (G.turn + 1) % G.names.length; G.phase = 'draw';
    return null;
  }

  if (G.hands[p].length === 0) G.over = { w:p, why:'Tong-its!' };
  return null;
}

/* ================= SYNC / SEND ================= */
function viewFor(i){
  return { n:G.names, me:i, hand:G.hands[i], counts:G.hands.map(h => h.length),
    deck:G.deck.length, pile:G.pile, melds:G.melds, turn:G.turn, phase:G.phase, over:G.over,
    bots:G.bots, disc:G.disc, chal:G.chal, note:G.note, tn:G.tn, lv:G.lv };
}

function hostStart(names, bots, lv){
  state.isHost = true;
  newGame(names, bots, lv);
  order = [];
  sel = []; toast('');
  show('game');
  sync();
}

function sync(){
  guests.forEach((c,k) => safeSend(c, { type:'state', v:viewFor(k+1) }));
  render(viewFor(0));
  if (!G.over && G.chal) { if (botsPending()) setTimeout(botRespond, 1200); }
  else if (!G.over && G.bots[G.turn]) setTimeout(botTurn, 1200);
}

function send(a){
  if (G) {                         // ako ang host
    const err = act(0, a);
    if (err) toast(err); else { toast(''); sync(); }
  } else if (hostConn) {
    hostConn.send({ type:'act', a });
  }
}

/* ================= CPU (HARD) ================= */
/*
  Ano ang ginagawa ng hard CPU:
  - Binibilang ang lahat ng nakikita na (kamay niya, tapon, baba sa mesa),
    kaya alam niya kung ilan pa ang natitirang "outs" para sa bawat card.
  - Kinukuha lang ang tapon kapag talagang bumababa ang puntos niya.
  - Hindi niya inilalapag ang baba niya hangga't hindi pa siya mananalo
    (hindi binibilang ang baba na kayang mabuo sa kamay, kaya walang
    nawawala sa paghawak, at hindi masasapawan ng kalaban).
  - Isinasapaw ang sobrang cards sa baba ng kahit sino.
  - Kapag isa na lang ang matitira, ilalapag lahat at itatapon ang huli = panalo.
  - Pinipili ang itatapon base sa puntos, potensyal ng card, at kung
    gagamitin ito ng kalaban (batay sa mga tinapon at hindi nila kinuha).
*/
const seenSet = p => {
  const s = new Set(G.hands[p]);
  G.pile.forEach(i => s.add(i));
  G.melds.forEach(m => m.c.forEach(i => s.add(i)));
  return s;
};

// mga card na makakabuo ng baba kapag idinagdag sa a + b (hindi pa nakikita)
function outsFor(a, b, seen){
  const A = card(a), B = card(b), res = [];
  if (A.r === B.r) {
    for (let s = 0; s < 4; s++) if (s !== A.s && s !== B.s) res.push(idOf(A.r, s));
  } else if (A.s === B.s) {
    const lo = Math.min(A.r, B.r), hi = Math.max(A.r, B.r);
    if (hi - lo === 1) {
      if (lo > 1)  res.push(idOf(lo-1, A.s));
      if (hi < 13) res.push(idOf(hi+1, A.s));
    } else if (hi - lo === 2) res.push(idOf(lo+1, A.s));
  }
  return res.filter(i => !seen.has(i));
}

// gaano kaposibleng magamit ng player q ang card c
function risk(q, c){
  const C = card(c);
  const known = G.disc.filter(d => d.p === q).map(d => d.id).concat(G.decl[q]);
  const setSafe = known.some(i => card(i).r === C.r);
  const runSafe = known.some(i => card(i).s === C.s && Math.abs(card(i).r - C.r) <= 2);
  return ((setSafe ? 0.2 : 0.6) + (runSafe ? 0.2 : 0.5)) / 2;
}

function botPickTake(p, force){
  const top = G.pile[G.pile.length-1];
  if (top == null) return null;
  const h = G.hands[p];
  const cur = arrange(h).sum;
  let best = null;
  for (const m of allMelds([...h, top])) {
    if (!m.includes(top)) continue;
    const ids = m.filter(i => i !== top);
    const s = arrange(h.filter(i => !ids.includes(i))).sum;
    if (!best || s < best.s) best = { ids, s };
  }
  if (!best) return null;
  return (force || !G.deck.length || best.s < cur) ? best.ids : null;
}

const lvl = p => (G.lv && G.lv[p]) || 'hard';

// HARD: puntos + kung kailangan pa ng ibang card + panganib na magamit ng kalaban
function botDiscardHard(p){
  const h = G.hands[p];
  const seen = seenSet(p);
  const nxt = (p + 1) % G.names.length;
  let best = null;
  for (const c of h) {
    const rest = h.filter(i => i !== c);
    const sum = arrange(rest).sum;
    let keep = 0;
    rest.forEach(o => { keep += outsFor(c, o, seen).length; });
    let danger = 0;
    G.names.forEach((_, q) => {
      if (q !== p) danger += (q === nxt ? 1 : 0.5) * risk(q, c);
    });
    const score = sum + 1.5*keep + 4*danger;
    if (!best || score < best.score) best = { c, score };
  }
  return best.c;
}
const botDiscard = p => lvl(p) === 'super' ? botDiscardSuper(p) : botDiscardHard(p);

// SUPER HARD: tinatantya ang inaasahang pagbaba ng puntos sa susunod na bunot
function botDiscardSuper(p){
  const h = G.hands[p];
  const seen = seenSet(p);
  const nxt = (p + 1) % G.names.length;
  let best = null;
  for (const c of h) {
    const rest = h.filter(i => i !== c);
    const arr = arrange(rest), sum = arr.sum;
    // inaasahang pagbaba ng puntos sa susunod na bunot (pares/magkatabi na may buhay pang outs)
    const unseen = Math.max(1, 52 - seen.size);
    let exp = 0;
    for (let i = 0; i < arr.rest.length; i++)
      for (let j = i+1; j < arr.rest.length; j++)
        exp += outsFor(arr.rest[i], arr.rest[j], seen).length / unseen * (pts(arr.rest[i]) + pts(arr.rest[j]));
    let danger = 0;
    G.names.forEach((_, q) => {
      if (q !== p) danger += (q === nxt ? 1 : 0.5) * risk(q, c);
    });
    const score = sum - 2.5*exp + 4*danger;
    if (!best || score < best.score) best = { c, score };
  }
  return best.c;
}

function botPlay(p){
  // 1) isapaw ang sobrang cards sa kahit anong baba sa mesa
  let moved = true;
  while (moved && !G.over) {
    moved = false;
    const dead = arrange(G.hands[p]).rest.sort((a,b) => pts(b) - pts(a));
    for (const id of dead) {
      const mi = G.melds.findIndex(m => isMeld([...m.c, id]));
      if (mi >= 0 && !act(p, { t:'sapaw', id, m:mi })) { moved = true; break; }
    }
  }
  if (G.over) return;

  // 2) isa na lang ang sobra: ilapag lahat, itapon ang huli = panalo
  const arr = arrange(G.hands[p]);
  if (arr.rest.length <= 1) {
    arr.gs.forEach(g => { if (!G.over) act(p, { t:'meld', ids:g }); });
    if (!G.over && G.hands[p].length === 1) act(p, { t:'discard', id:G.hands[p][0] });
    return;
  }

  // 2.5) bago pa pwedeng mag-Draw ang kalaban, ilapag ang isang baba (pinakamababa ang puntos) para hindi masunog
  if (!hasMeld(p) && G.tn + 1 >= G.names.length) {      // hanggang bago pa pwedeng mag-Draw ang kalaban, nakatago muna
    const gs = arr.gs.slice().sort((a, b) => a.reduce((x, i) => x + pts(i), 0) - b.reduce((x, i) => x + pts(i), 0));
    if (gs.length) act(p, { t:'meld', ids:gs[0] });
  }

  // 3) kung hindi pa, itapon ang pinakamagandang itapon
  act(p, { t:'discard', id:botDiscard(p) });
}

// NORMAL: simpleng CPU. Inilalapag agad ang baba, isinasapaw ang kaya, itinatapon ang pinakamataas
function normalTake(p){
  const top = G.pile[G.pile.length-1];
  if (top == null) return null;
  const h = G.hands[p];
  for (let i = 0; i < h.length; i++)
    for (let j = i+1; j < h.length; j++)
      if (isMeld([h[i], h[j], top])) return [h[i], h[j]];
  return null;
}

function botPlayNormal(p){
  arrange(G.hands[p]).gs.forEach(g => { if (!G.over) act(p, { t:'meld', ids:g }); });
  let again = true;
  while (again && !G.over) {
    again = false;
    for (const id of G.hands[p]) {
      const mi = G.melds.findIndex(m => isMeld([...m.c, id]));
      if (mi >= 0 && !act(p, { t:'sapaw', id, m:mi })) { again = true; break; }
    }
  }
  if (!G.over && G.phase === 'play' && G.hands[p].length) {
    const d = G.hands[p].slice().sort((a, b) => pts(b) - pts(a))[0];
    act(p, { t:'discard', id:d });
  }
}

function botTurn(){
  if (!G || G.over || G.chal || !G.bots[G.turn]) return;
  const p = G.turn;
  if (G.phase === 'draw') {
    if (canOut(G.hands[p])) { act(p, { t:'tongits' }); return sync(); }
    if (botWantsDraw(p)) { act(p, { t:'callDraw' }); return sync(); }
    const ids = lvl(p) === 'normal' ? normalTake(p) : botPickTake(p);
    if (ids) act(p, { t:'take', ids }); else act(p, { t:'draw' });
    if (!G.over && G.phase === 'draw') {      // pang-iwas sa stuck
      const f = botPickTake(p, true);
      if (f) act(p, { t:'take', ids:f });
      if (!G.over && G.phase === 'draw') finish('Naubos ang deck');
    }
  }
  if (!G.over && G.phase === 'play') { if (lvl(p) === 'normal') botPlayNormal(p); else botPlay(p); }
  sync();
}

/* ================= UI ================= */
const cardHtml = (id, extra='') => {
  const c = card(id);
  return `<span class="card ${c.s===1||c.s===2?'red':''} ${extra}" data-id="${id}">${RK[c.r]}${SU[c.s]}</span>`;
};

function handHtml(v){
  const one = g => g.slice().sort(cmp)
    .map(id => cardHtml(id, sel.includes(id) ? 'sel' : '')).join('');
  if (!auto) return order.map(id => cardHtml(id, sel.includes(id) ? 'sel' : '')).join('');
  const { gs, rest } = groups(v.hand);
  return gs.map(g => `<div class="grp ok">${one(g)}</div>`).join('') +
    (rest.length ? `<div class="grp">${one(rest)}</div>` : '');
}

// baba ng isang player lang
function meldsOf(v, p){
  return v.melds.map((m,i) => ({m,i})).filter(x => x.m.o === p)
    .map(x => `<div class="meld" data-m="${x.i}">` +
      x.m.c.slice().sort(cmp).map(id => cardHtml(id,'mini')).join('') +
      `</div>`).join('');
}

function render(v){
  V = v;
  sel = sel.filter(i => v.hand.includes(i));
  // sariling ayos: nananatili ang pwesto, ang bagong baraha ay nasa dulo
  order = order.filter(i => v.hand.includes(i));
  v.hand.filter(i => !order.includes(i)).sort(cmp).forEach(i => order.push(i));
  const mine = v.turn === v.me && !v.over && !v.chal;
  const out = mine && canOut(v.hand);

  $('opps').innerHTML = v.n.map((n,i) => {
    if (i === v.me) return '';
    const bot = !!(v.bots && v.bots[i]);
    const on = v.turn === i && !v.over;
    return `<div class="oppcol">
       <div class="opp${on?' on':''}${bot?' bot':''}${bot&&on?' thinking':''}">${n}${bot?`<span class="tag ${(v.lv&&v.lv[i])||'hard'}">${LV_NAME[(v.lv&&v.lv[i])||'hard']}</span>`:''}<br>${v.counts[i]} cards</div>
       <div class="oppmelds">${meldsOf(v,i)}</div>
     </div>`;
  }).join('');

  $('status').textContent = v.over
    ? `🏆 ${v.n[v.over.w]} ang panalo! (${v.over.why})` +
      (v.over.sums ? ' • Puntos: ' + v.n.map((n,i) => `${n} ${v.over.sums[i]}`).join(', ') : '')
    : out
      ? 'Buo na ang cards mo! Pindutin ang Tong-its!'
    : mine
      ? (v.phase === 'draw' ? 'Turn mo! Bumunot o kumuha ng tapon.'
                            : 'Baba / sapaw kung meron, tapos itapon ang 1 card.')
      : `Turn ni ${v.n[v.turn]}...`;

  if (mine && !out) $('status').textContent += ' • Puntos mo: ' + arrange(v.hand).sum;
  if (v.note && !v.over && !v.chal) $('status').textContent = v.note + ' ' + $('status').textContent;
  if (v.chal && !v.over) {
    const r = v.chal.r[v.me];
    const burnMe = v.chal.burn && v.chal.burn[v.me];
    $('status').textContent = burnMe ? 'Sunog ka (walang baba): talo ka sa Draw.' : v.chal.c === v.me
      ? 'Nag-Draw ka! Hinihintay ang sagot ng kalaban...'
      : r === undefined
        ? `${v.n[v.chal.c]} ay nag-Draw! Puntos mo: ${arrange(v.hand).sum}. Sasama ka ba? Panalo ka lang kung mas mababa ang puntos mo sa kanya; tabla = kansela.`
        : 'Hinihintay ang iba...';
  }
  $('melds').innerHTML = meldsOf(v, v.me);

  $('deck').innerHTML = `<span class="card back">${v.deck}</span>`;
  $('pile').innerHTML = v.pile.length
    ? cardHtml(v.pile[v.pile.length-1]).replace('class="card','class="card pilecard')
    : '<span class="card empty"></span>';

  if (!dragging) $('hand').innerHTML = handHtml(v);

  $('btnTongits').disabled = !out;
  $('btnDraw').disabled    = !(mine && v.phase === 'draw');
  $('btnTake').disabled    = !(mine && v.phase === 'draw' && v.pile.length && sel.length >= 2);
  $('btnMeld').disabled    = !(mine && v.phase === 'play' && sel.length >= 3);
  $('btnDiscard').disabled = !(mine && v.phase === 'play' && sel.length === 1);
  $('btnAgain').hidden     = !(v.over && G);
  const canResp = !!v.chal && !v.over && v.chal.c !== v.me && v.chal.r[v.me] === undefined;
  bAgree.hidden = bFold.hidden = true;           // nasa gitnang kahon na ang Laban/Bawi
  // laging pwedeng pindutin habang tumatakbo ang laro: kapag hindi pa pwede, sasabihin kung bakit
  bCall.disabled = !!v.over || !!v.chal;
  bCall.classList.toggle('dim', !(mine && v.phase === 'draw' && canCall(v.melds, v.me, v.tn, v.n.length)));
  renderDisc(v);
  renderModal(v);
}

$('hand').onclick = e => {
  if (justDragged || !auto) return;     // kapag hindi "Ayusin", ang pointer na ang humahawak ng pagpindot
  const c = e.target.closest('.card'); if (!c) return;
  const id = +c.dataset.id;
  sel = sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id];
  render(V);
};
// sapaw: pumili ng 1 card, tapos tap ang baba (kahit kanino)
$('game').addEventListener('click', e => {
  const m = e.target.closest('.meld');
  if (!m) return;
  if (sel.length !== 1) return toast('Pumili ng 1 card sa kamay para isapaw.');
  send({ t:'sapaw', id:sel[0], m:+m.dataset.m }); sel = [];
});
$('btnTongits').onclick = () => send({ t:'tongits' });
$('btnDraw').onclick    = () => send({ t:'draw' });
$('btnTake').onclick    = () => { send({ t:'take', ids:sel.slice() }); sel = []; };
$('btnMeld').onclick    = () => { send({ t:'meld', ids:sel.slice() }); sel = []; };
$('btnDiscard').onclick = () => { send({ t:'discard', id:sel[0] }); sel = []; };
$('btnArrange').onclick = () => {
  auto = !auto;
  $('btnArrange').textContent = auto ? 'Ibalik' : 'Ayusin';
  $('hand').classList.remove('shuf');
  void $('hand').offsetWidth;
  $('hand').classList.add('shuf');
  if (V) render(V);
};

/* ================= MUSIC ================= */
// Musikang gawa sa code (Web Audio), walang audio file. Nagsisimula sa unang tap/click.
(() => {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null, master = null, timer = null, nextT = 0, step = 0, melody = 2;
  let on = true;
  try { on = localStorage.getItem('tj_music') !== '0'; } catch (e) {}

  const btn = document.createElement('button');
  btn.id = 'btnMusic';
  btn.setAttribute('aria-label', 'Music');
  document.body.appendChild(btn);
  const paint = () => { btn.textContent = on ? '🔊' : '🔇'; btn.classList.toggle('off', !on); };
  paint();

  const STEP = 60 / 84 / 2;                         // 84 bpm, eighth notes
  const CHORDS = [                                  // C – Am – F – G
    { root:48, tri:[60,64,67] }, { root:45, tri:[57,60,64] },
    { root:41, tri:[57,60,65] }, { root:43, tri:[59,62,67] }
  ];
  const PENTA = [60,62,64,67,69,72,74,76];          // C major pentatonic
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);

  function tone(type, midi, t, dur, vol, atk, dest){
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = hz(midi);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
  }

  function schedule(t){
    const bar = Math.floor(step / 8) % CHORDS.length, pos = step % 8;
    const ch = CHORDS[bar];
    if (pos === 0) ch.tri.forEach(n => tone('triangle', n, t, STEP * 8, 0.05, 0.25, master));
    if (pos === 0 || pos === 4) tone('sine', ch.root, t, STEP * 3.5, 0.16, 0.02, master);
    if (Math.random() < 0.65) {
      melody = Math.max(0, Math.min(PENTA.length - 1, melody + Math.floor(Math.random() * 5) - 2));
      tone('triangle', PENTA[melody], t, STEP * 3, 0.07, 0.01, master);
    }
    step++;
  }

  function tick(){
    while (nextT < ctx.currentTime + 0.3) { schedule(nextT); nextT += STEP; }
  }

  function start(){
    if (!AC || !on) return;
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.5;
      const dl = ctx.createDelay(); dl.delayTime.value = STEP * 3;
      const fb = ctx.createGain(); fb.gain.value = 0.3;
      dl.connect(fb); fb.connect(dl); master.connect(dl);
      dl.connect(ctx.destination); master.connect(ctx.destination);
    }
    ctx.resume();
    if (!timer) { nextT = ctx.currentTime + 0.1; timer = setInterval(tick, 100); }
  }

  function stop(){
    if (timer) { clearInterval(timer); timer = null; }
    if (ctx) ctx.suspend();
  }

  btn.onclick = e => {
    e.stopPropagation();
    on = !on;
    try { localStorage.setItem('tj_music', on ? '1' : '0'); } catch (err) {}
    paint();
    on ? start() : stop();
  };

  // ang browser ay nagpapatugtog lang pagkatapos ng unang tap
  const first = () => { start(); };
  document.addEventListener('pointerdown', first, { once:true });
  document.addEventListener('keydown', first, { once:true });

  // patahimikin kapag nasa ibang tab
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop(); else if (on && ctx) start();
  });
})();

/* ================= MGA TAPON (history) ================= */
// mga button ng Draw
const mkBtn = (id, t) => {
  const b = document.createElement('button');
  b.id = id; b.className = 'btn small'; b.textContent = t;
  $('actions').appendChild(b); return b;
};
const bCall = mkBtn('btnCall', 'Draw!');
const bAgree = mkBtn('btnAgree', 'Laban');
const bFold = mkBtn('btnFold', 'Bawi');
bAgree.hidden = bFold.hidden = true;
bCall.onclick  = () => send({ t:'callDraw' });
bAgree.onclick = () => send({ t:'resp', v:'agree' });
bFold.onclick  = () => send({ t:'resp', v:'fold' });
const dBox = document.createElement('div');
dBox.id = 'discBox'; dBox.hidden = true;
document.body.appendChild(dBox);
let discOpen = false;

function renderDisc(v){
  if (!discOpen) return;
  const cols = v.n.map((n, p) => {
    const mine = v.disc.filter(d => d.p === p);
    return `<div class="dcol"><b>${n}${p === v.me ? ' (ikaw)' : ''}</b> · ${mine.length}` +
      `<div class="dcards">` +
      (mine.length
        ? mine.map(d => cardHtml(d.id, 'mini' + (v.pile.includes(d.id) ? '' : ' taken'))).join('')
        : '<i>wala pa</i>') +
      `</div></div>`;
  }).join('');
  dBox.innerHTML = `<div class="dpanel"><div class="dhead"><span>Mga tapon</span>` +
    `<button id="dClose" class="btn small ghost">Isara</button></div>${cols}` +
    `<p class="dnote">Malabo na may guhit = kinuha na ng kalaban. Ayon sa pagkakasunod ng tapon.</p></div>`;
}
function openDisc(){ if (!V) return; discOpen = true; dBox.hidden = false; renderDisc(V); }
function closeDisc(){ discOpen = false; dBox.hidden = true; }

$('pile').onclick = openDisc;
dBox.onclick = e => { if (e.target === dBox || e.target.id === 'dClose') closeDisc(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDisc(); });

/* ================= DRAW (labanan ng puntos) ================= */
const hasMeld = p => G.melds.some(m => m.o === p);

// pwede mag-Draw sa umpisa ng turn mo (bago gumalaw ng baraha), basta may baba ka sa mesa
// at walang nagsapaw sa kahit alin sa mga ito
function canCall(melds, p, tn, n){
  const mine = melds.filter(m => m.o === p);
  return mine.length > 0 && mine.every(m => !m.cov);
}

function startDraw(p){
  G.note = null;
  G.chal = { c:p, r:{}, burn:{} };
  G.names.forEach((_, i) => {          // walang baba = sunog = talo na agad (automatic)
    if (i !== p && !hasMeld(i)) { G.chal.r[i] = false; G.chal.burn[i] = true; }
  });
  settle();
}

function settle(){
  const c = G.chal;
  const opp = G.names.map((_, i) => i).filter(i => i !== c.c);
  if (opp.some(i => c.r[i] === undefined)) return;           // may hinihintay pa
  const agreed = opp.filter(i => c.r[i]);
  const sums = G.hands.map(h => arrange(h).sum);
  const burned = opp.some(i => c.burn[i]);
  G.chal = null;
  if (!agreed.length) {
    G.over = { w:c.c, why: burned ? 'Draw: sunog o bumawi ang kalaban' : 'Draw: bumawi ang kalaban', sums };
    return;
  }
  let w = agreed[0];
  agreed.forEach(i => { if (sums[i] < sums[w]) w = i; });
  if (sums[w] < sums[c.c]) {                                 // mas mababa ang nag-challenge
    G.over = { w, why:'Draw: mas mababa ang puntos ng nag-challenge', sums };
  } else if (sums[w] > sums[c.c]) {                          // mas mababa ang nag-Draw
    G.over = { w:c.c, why:'Draw: mas mababa ang puntos ng nag-Draw', sums };
  } else {                                                   // tabla: kansela, tuloy ang laro
    G.dcan[c.c] = true;
    G.note = `Kinansela ang Draw ni ${G.names[c.c]}: tabla ang puntos (${sums[c.c]}).`;
  }
}

// sagot ng kalaban: 'agree' = laban, iba = sukuan
function respond(p, v){
  const c = G.chal;
  if (!c) return 'Walang Draw ngayon.';
  if (p === c.c) return 'Ikaw ang nag-Draw.';
  if (c.r[p] !== undefined) return 'Nasagot mo na.';
  c.r[p] = (v === 'agree');
  settle();
  return null;
}

const botsPending = () => G.names.some((_, q) =>
  G.bots[q] && q !== G.chal.c && G.chal.r[q] === undefined);

// pagsagot ng CPU sa Draw ayon sa lebel:
//  normal = laban lang kung 5 pababa ang sariling puntos; hard = 9 pababa (hindi sumisilip);
//  super = sumisilip sa puntos ng nag-Draw, lalaban kung mas mababa o tabla
function botRespond(){
  if (!G || G.over || !G.chal) return;
  for (let q = 0; q < G.names.length && G.chal; q++) {
    if (G.bots[q] && q !== G.chal.c && G.chal.r[q] === undefined) {
      const mine = arrange(G.hands[q]).sum, L = lvl(q);
      const agree = L === 'super' ? mine <= arrange(G.hands[G.chal.c]).sum
                  : L === 'hard'  ? mine <= 9
                  :                 mine <= 5;
      respond(q, agree ? 'agree' : 'fold');
    }
  }
  sync();
}

// pag-Draw ng CPU ayon sa lebel:
//  normal = hindi nag-Draw; hard = kapag 8 pababa ang puntos o sunog lahat ng kalaban;
//  super = kapag sigurado siyang mananalo (mas mababa sa lahat ng kalabang may baba, o sunog lahat)
function botWantsDraw(p){
  const L = lvl(p);
  if (L === 'normal') return false;
  if (G.dcan[p] || !canCall(G.melds, p, G.tn, G.names.length)) return false;
  const rivals = G.names.map((_, i) => i).filter(i => i !== p && hasMeld(i));   // ang sunog ay awtomatikong talo
  if (!rivals.length) return true;
  const mine = arrange(G.hands[p]).sum;
  if (L === 'super') return rivals.every(i => mine < arrange(G.hands[i]).sum);
  return mine <= 8;
}

/* ================= MENU NG LEBEL (Solo) ================= */
const LV_NAME = { normal:'normal', hard:'hard', super:'super hard' };
const LEVELS = [
  { id:'normal', t:'Normal',     d:'Madali. Inilalapag agad ang baba, hindi nag-Draw, at hindi sumisilip sa baraha mo.' },
  { id:'hard',   t:'Hard',       d:'Matalino maglaro. Nagtatago ng baba, nag-Draw kapag mababa ang puntos niya. Hindi sumisilip.' },
  { id:'super',  t:'Super Hard', d:'Sumisilip sa puntos mo. Nag-Draw lang kapag sigurado siyang panalo, at lalaban sa Draw mo kung kaya niyang manalo o tumabla.' }
];
const lvBox = document.createElement('div');
lvBox.id = 'lvBox'; lvBox.hidden = true;
document.body.appendChild(lvBox);
function openLevels(){
  let last = 'hard';
  try { last = localStorage.getItem('tj_level') || 'hard'; } catch (e) {}
  lvBox.innerHTML = `<div class="dpanel"><div class="dhead"><span>Pumili ng kalaban</span>` +
    `<button id="lvClose" class="btn small ghost">Isara</button></div>` +
    LEVELS.map(l => `<button class="lvbtn${l.id === last ? ' last' : ''}" data-lv="${l.id}">` +
      `<b>${l.t}</b><span>${l.d}</span></button>`).join('') + `</div>`;
  lvBox.hidden = false;
}
lvBox.onclick = e => {
  if (e.target === lvBox || e.target.id === 'lvClose') { lvBox.hidden = true; return; }
  const b = e.target.closest('.lvbtn'); if (!b) return;
  const id = b.dataset.lv;
  try { localStorage.setItem('tj_level', id); } catch (err) {}
  lvBox.hidden = true;
  hostStart([getName(), 'CPU 1', 'CPU 2'], [false, true, true], [null, id, id]);
};
$('btnSolo').onclick = openLevels;


/* ================= LANDSCAPE / BUONG SCREEN ================= */
const bFull = document.createElement('button');
bFull.id = 'btnFull'; bFull.className = 'btn small ghost'; bFull.textContent = 'Landscape';
$('actions2').appendChild(bFull);
bFull.onclick = async () => {
  let ok = false;
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen();
    if (screen.orientation && screen.orientation.lock) { await screen.orientation.lock('landscape'); ok = true; }
  } catch (e) {}
  if (!ok) toast('I-rotate mo na lang ang phone sa landscape.');
};


/* ================= GITNANG KAHON (resulta / Draw) ================= */
const mBox = document.createElement('div');
mBox.id = 'modal'; mBox.hidden = true;
document.body.appendChild(mBox);
let mSig = '', dismissedNote = null;
function hideModal(){ mBox.hidden = true; mSig = ''; dismissedNote = null; }

function renderModal(v){
  if (!v.note) dismissedNote = null;
  let html = '';
  const name = i => i === v.me ? 'Ikaw' : v.n[i];

  if (v.over) {
    const won = v.over.w === v.me;
    const sums = v.over.sums
      ? `<div class="mlist">` + v.n.map((n, i) =>
          `<div class="${i === v.over.w ? 'win' : ''}"><span>${i === v.over.w ? '🏆 ' : ''}${name(i)}</span><b>${v.over.sums[i]} puntos</b></div>`).join('') + `</div>`
      : '';
    html = `<div class="mpanel"><div class="mtitle">${won ? '🏆 Panalo ka!' : `🏆 ${v.n[v.over.w]} ang panalo!`}</div>` +
      `<div class="mtext">${v.over.why}</div>${sums}` +
      (G
        ? `<div class="mbtns"><button class="btn" data-m="again">Laro ulit</button><button class="btn ghost" data-m="lobby">Balik sa lobby</button></div>`
        : `<div class="mtext small">Hintayin ang host para sa susunod na laro.</div><div class="mbtns"><button class="btn ghost" data-m="lobby">Balik sa lobby</button></div>`) +
      `</div>`;

  } else if (v.chal) {
    const c = v.chal, r = c.r[v.me], burnMe = c.burn && c.burn[v.me];
    const rows = v.n.map((n, i) => {
      if (i === c.c) return '';
      const st = c.burn && c.burn[i] ? 'Sunog (walang baba)' : c.r[i] === undefined ? 'nag-iisip...' : c.r[i] ? 'Laban' : 'Bawi';
      return `<div><span>${name(i)}</span><b>${st}</b></div>`;
    }).join('');
    const list = `<div class="mlist">${rows}</div>`;
    if (c.c === v.me) {
      html = `<div class="mpanel"><div class="mtitle">Nag-Draw ka:div><div class="mtext">Hinihintay ang sagot ng mga kalaban...</div>${list}</div>`;
    } else if (burnMe) {
      html = `<div class="mpanel"><div class="mtitle">${v.n[c.c]} ay nag-Draw!</div><div class="mtext">Sunog ka (walang baba): talo ka sa Draw.</div>${list}</div>`;
    } else if (r === undefined) {
      html = `<div class="mpanel"><div class="mtitle">${v.n[c.c]} ay nag-Draw!</div>` +
        `<div class="mtext">Puntos mo: <b>${arrange(v.hand).sum}</b><br>Pinakamababang puntos ang panalo. Tabla = kansela.</div>${list}` +
        `<div class="mbtns"><button class="btn" data-m="agree">Laban</button><button class="btn ghost" data-m="fold">Bawi</button></div></div>`;
    } else {
      html = `<div class="mpanel"><div class="mtitle">${v.n[c.c]} ay nag-Draw!</div><div class="mtext">Hinihintay ang iba...</div>${list}</div>`;
    }

  } else if (v.note && v.note !== dismissedNote) {
    html = `<div class="mpanel"><div class="mtitle">Kinansela ang Draw</div><div class="mtext">${v.note}</div>` +
      `<div class="mbtns"><button class="btn" data-m="ok">Tuloy ang laro</button></div></div>`;
  }

  if (!html) { if (!mBox.hidden) hideModal(); return; }
  if (html !== mSig) { mBox.innerHTML = html; mSig = html; }
  mBox.hidden = false;
}

mBox.onclick = e => {
  const b = e.target.closest('[data-m]'); if (!b) return;
  const m = b.dataset.m;
  if (m === 'again') { if (G) $('btnAgain').onclick(); }
  else if (m === 'lobby') leave();
  else if (m === 'agree') send({ t:'resp', v:'agree' });
  else if (m === 'fold') send({ t:'resp', v:'fold' });
  else if (m === 'ok') { dismissedNote = V && V.note; if (V) renderModal(V); }
};


/* ================= DRAG NG BARAHA (ayusin ang kamay ayon sa gusto mo) ================= */
(() => {
  const hand = $('hand');
  let st = null;

  hand.addEventListener('pointerdown', e => {
    if (auto || e.button > 0) return;               // sa "Ayusin" na may kahon, hindi pwedeng i-drag
    const el = e.target.closest('.card'); if (!el || !hand.contains(el)) return;
    const r = el.getBoundingClientRect();
    st = { el, pid:e.pointerId, sx:e.clientX, sy:e.clientY, ox:e.clientX - r.left, oy:e.clientY - r.top, w:r.width, h:r.height, clone:null };
  });

  document.addEventListener('pointermove', e => {
    if (!st) return;
    if (!st.clone) {
      if (Math.hypot(e.clientX - st.sx, e.clientY - st.sy) < 8) return;   // maliit na galaw = pindot lang
      dragging = true;
      const cs = getComputedStyle(st.el);
      const c = st.el.cloneNode(true);
      c.classList.remove('sel');
      c.classList.add('drag-clone');
      c.style.width = st.w + 'px'; c.style.height = st.h + 'px';
      c.style.fontSize = cs.fontSize; c.style.borderRadius = cs.borderRadius;
      document.body.appendChild(c);
      st.clone = c; st.el.classList.add('dragging');
      try { hand.setPointerCapture(st.pid); } catch (err) {}   // tuloy ang pag-drag kahit gumalaw ang baraha sa DOM
    }
    e.preventDefault();
    st.clone.style.left = (e.clientX - st.ox) + 'px';
    st.clone.style.top  = (e.clientY - st.oy) + 'px';

    // hanapin ang pinakamalapit na baraha at ilagay bago o pagkatapos nito
    const others = [...hand.querySelectorAll('.card')].filter(c => c !== st.el);
    if (!others.length) return;
    let best = null, bd = Infinity;
    for (const c of others) {
      const r = c.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const d = (e.clientX - cx) ** 2 + 4 * (e.clientY - cy) ** 2;
      if (d < bd) { bd = d; best = { c, cx }; }
    }
    const before = e.clientX < best.cx;
    const same = before ? st.el.nextSibling === best.c : st.el.previousSibling === best.c;
    if (!same) hand.insertBefore(st.el, before ? best.c : best.c.nextSibling);
  }, { passive:false });

  const end = (e) => {
    if (!st) return;
    const s = st; st = null;
    if (!s.clone) {                                   // hindi na-drag = pindot lang: pumili / alisin ang pili
      if (e && e.type === 'pointerup' && V) {
        const id = +s.el.dataset.id;
        sel = sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id];
        render(V);
      }
      return;
    }
    s.clone.remove();
    try { hand.releasePointerCapture(s.pid); } catch (err) {}
    order = [...hand.querySelectorAll('.card')].map(c => +c.dataset.id);
    dragging = false;
    justDragged = true; setTimeout(() => { justDragged = false; }, 50);
    if (V) render(V);
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
})();
