const fs = require("fs");
const ROOT = process.env.REPO_DIR || ".", DRY = !!process.env.DRY, NTFY = process.env.NTFY || "", MAIL = (process.env.MAIL || "ja") === "ja", TOKEN = process.env.GITHUB_TOKEN || "", REPO = process.env.GITHUB_REPOSITORY || "", EVENT = process.env.GITHUB_EVENT_NAME || "";
const COCKPIT = "https://claude.ai/artifact/V8CU7R8bp45YC12gzNGVTk", START = +(process.env.START_MS || 1796691600000);   /* Start der Demo: 08.12.2026, 01:00 UTC, wie im Cockpit */
/* ======== Regeln und Buchung: wortgleich aus dem Cockpit ======== */
/* ---------- Regeln und Demo-Konto: derselbe Rechenweg wie im Test an der Historie ---------- */
/* Regelwerk 7 (Vollgas): wie Regelwerk 6, dazu die häufigen Füller G (Long am 7-Tage-Hoch mit doppeltem Volumen) und E (Short nach großer roter Kerze).
   Sie sind kaum besser als Zufall, aber fast täglich da: mit höchstens 3 Versuchen binnen 3 Tagen bestanden 36 % statt 23 % (5 Jahre, 10 Coins).
   Regelwerk 6 (schnell, mit Shorts): eine Position, die ganze Luft als Risiko, Stop fest, Ziel ist das Kontoziel, Zeitstopp nach 7 Tagen.
   Gebucht werden A15, C und B. B hebt die Quote je Versuch nicht, kommt aber oft: mit höchstens 3 Versuchen binnen 7 Tagen bestanden 46 % statt 29 % der Starts (5 Jahre, 10 Coins).
   Der ruhige Weg (Regelwerk 4) bleibt als zweite Einstellung: fester Einsatz je Trade (risk in $), Ziel je Setup (tp in R), Stop auf Einstand (be in R, 0 = nie). */
const H = 3600e3, FUND_H = 0.00033/24;
const MODES = {sprint:{v:7, mode:"sprint", m:1, minS:0.006, maxS:0.12, maxHold:168, minR:15, zombie:15, risk:{}, tp:{}, be:{A15:0, C:0}},
               ruhig:{v:4, mode:"ruhig", m:1, minS:0.006, maxS:0.12, maxHold:336, minR:8, zombie:10, risk:{A15:50, C:50}, tp:{A15:2, C:6}, be:{A15:0, C:1.5}}};
const ENG = MODES.sprint;
/* Strategie-Labor: 10 Demo-Konten, jedes mit eigener Regel. bt = bestanden im Rücktest (Kette von Versuchen über 5 Jahre, 10 große Coins). */
const LAB = [
  {id:"k1", name:"Vollgas", info:"A15, C, G, E und B: fast immer ein Trade, eine Position mit vollem Risiko", mode:"sprint", set:["A15","C","G","E","B"], bt:29},
  {id:"k2", name:"Schnell auf allen Coins", info:"A15 und C auf allen 66 Coins statt 27", mode:"sprint", set:["A15","C"], all:true, bt:25},
  {id:"k3", name:"Nur Bounce", info:"nur A15, volles Risiko", mode:"sprint", set:["A15"], bt:40},
  {id:"k4", name:"Nur Schwung", info:"nur C, volles Risiko", mode:"sprint", set:["C"], bt:35},
  {id:"k5", name:"Schwung nur bei starkem BTC", info:"A15, dazu C nur, wenn BTC in 24 h über +2 % liegt", mode:"sprint", set:["A15","C"], cbtc:0.02, bt:37},
  {id:"k6", name:"Drei Positionen", info:"A15 und C, bis zu 3 Positionen, Stop ab +1,5R auf Einstand", mode:"sprint", set:["A15","C"], over:{m:3, maxHold:336, be:{A15:1.5, C:1.5}}, bt:36},
  {id:"k7", name:"Ohne Shorts", info:"nur A15 und C: mehr Treffer je Versuch, aber lange Wartezeit", mode:"sprint", set:["A15","C"], over:{v:5}, bt:36},
  {id:"k8", name:"Schnell ohne Füller", info:"A15, C und B (Regelwerk 6): etwas mehr Treffer je Versuch, aber längeres Warten", mode:"sprint", set:["A15","C","B"], over:{v:6}, bt:32},
  {id:"k9", name:"Ruhig 50 $", info:"50 $ je Trade, Ziel 2R bei A15 und 6R bei C", mode:"ruhig", set:["A15","C"], bt:51},
  {id:"k10", name:"Meme-Ausbruch", info:"nur G auf den 12 Memecoins (Schluss über 7-Tage-Hoch mit doppeltem Volumen), volles Risiko", mode:"sprint", set:["G"], all:true, syms:["DOGE","SHIB","PEPE","TRUMP","BONK","FLOKI","WIF","PNUT","PENGU","FARTCOIN","MOODENG","POPCAT"], bt:27}
];
const cfgOf = a => Object.assign({}, MODES[a.mode], a.over || {}, {id:a.id, set:a.set, all:!!a.all, cbtc:a.cbtc || 0, syms:a.syms || null});
/* Welche Signale einer Stunde ein Konto nimmt. raw: alle Signale der Stunde (top = Markt der 27er-Liste), btc24: 24-h-Rendite von BTC zur selben Kerze. */
function pickSigs(cfg, raw, btc24){ const out = []; for (const x of raw){ if (!cfg.set.includes(x.setup)) continue; if (cfg.syms && !cfg.syms.includes(x.sym)) continue; if (!cfg.all && !x.top) continue; if (cfg.cbtc && x.setup === "C" && !(btc24 != null && btc24 >= cfg.cbtc)) continue; out.push(x); } return out; }
const TESTED = new Set(["BTC","ETH","BNB","SOL","XRP","ADA","DOGE","AVAX","LINK","DOT"]), NO_B = new Set(["BTC","ETH","LINK","ADA"]);
const feeSide = i => i.trad ? 0.0002 : 0.0004;
const bookable = i => !i.trad && (i.lev >= 5 || TESTED.has(i.k));   /* gebucht wird auf 10x- und 5x-Coins und den getesteten Coins */
const BOOK = new Set(["A15","C","G","E","B"]);   /* diese Setups bucht das Hauptkonto. B senkt die Quote je Versuch (31 statt 36 %), verkürzt aber das Warten von 5 Tagen auf 1 Tag */
function prep(cd){
  if (cd.P) return cd.P; const n = cd.c.length, c = cd.c, h = cd.h, l = cd.l, v = cd.v, t = cd.t;
  const A = new Array(n), r24 = new Array(n).fill(null), vm = new Array(n).fill(null), s50 = new Array(n).fill(null), s200 = new Array(n).fill(null), r4 = new Array(n).fill(null);
  let a = h[0]-l[0]; A[0] = a; for (let k=1;k<n;k++){ const tr = Math.max(h[k]-l[k], Math.abs(h[k]-c[k-1]), Math.abs(l[k]-c[k-1])); a += (tr-a)/14; A[k] = a; }
  let sv = 0, s5 = 0, s2 = 0;
  for (let k=0;k<n;k++){ if (k >= 24) r24[k] = c[k]/c[k-24]-1; if (k >= 168) vm[k] = sv/168; sv += v[k]; if (k >= 168) sv -= v[k-168]; s5 += c[k]; if (k >= 50) s5 -= c[k-50]; if (k >= 49) s50[k] = s5/50; s2 += c[k]; if (k >= 200) s2 -= c[k-200]; if (k >= 199) s200[k] = s2/200; }
  let up = null, dn = null, pc = null, cur = null, cnt = 0;
  for (let k=0;k<n;k++){
    const g = Math.floor(t[k]/(4*H)), last = Math.floor(t[k]/H) % 4 === 3 || (k+1 < n && Math.floor(t[k+1]/(4*H)) !== g);
    if (last){ const x = c[k]; if (pc != null){ const d = x-pc, u = Math.max(d,0), w = Math.max(-d,0); if (up == null){ up = u; dn = w; } else { up += (u-up)/14; dn += (w-dn)/14; } cur = dn === 0 ? 100 : 100-100/(1+up/dn); cnt++; } pc = x; }
    r4[k] = cnt >= 30 ? cur : null;
  }
  const r1 = new Array(n).fill(null); { let u = null, w = null; for (let k=1;k<n;k++){ const d = c[k]-c[k-1], g = Math.max(d,0), ls = Math.max(-d,0); if (u == null){ u = g; w = ls; } else { u += (g-u)/14; w += (ls-w)/14; } r1[k] = w === 0 ? null : 100-100/(1+u/w); } }   /* 1-h-RSI nach Wilder */
  return cd.P = {A, r24, vm, s50, s200, r4, r1};
}
/* Signale auf der geschlossenen Stundenkerze i. Preise in den Einheiten der Kerzen. */
function sigAt(inst, cd, i){
  if (inst.trad || i < 31) return null; const P = prep(cd), c = cd.c, o = cd.o, h = cd.h, l = cd.l, v = cd.v, e = c[i], a = P.A[i], out = [];
  let minR = Infinity; for (let k=i-5;k<=i;k++){ if (P.r24[k] == null){ minR = Infinity; break; } if (P.r24[k] < minR) minR = P.r24[k]; }
  if (minR <= -0.12 && c[i] > o[i] && c[i] > h[i-1]){ let vs = 0; for (let k=i-5;k<=i;k++) if (P.vm[k]) vs = Math.max(vs, v[k]/P.vm[k]); out.push({setup: minR <= -0.15 ? "A15" : "A12", side:1, stop:e-a, score:-10+minR, minR, vol:vs}); }
  if (i >= 169 && P.vm[i] && P.r4[i] != null){ let hi = -Infinity; for (let k=i-48;k<i;k++) if (h[k] > hi) hi = h[k]; if (P.r4[i] > 75 && e > hi && v[i] > 1.5*P.vm[i]) out.push({setup:"C", side:1, stop:e-1.5*a, score:1, vol:v[i]/P.vm[i]}); }
  if (i >= 200 && P.vm[i] && !NO_B.has(inst.k)){ let lo = Infinity; for (let k=i-48;k<i;k++) if (l[k] < lo) lo = l[k]; let d72 = Infinity; for (let k=i-71;k<=i;k++) if (P.r24[k] != null && P.r24[k] < d72) d72 = P.r24[k];
    if (e < lo && v[i] > 1.5*P.vm[i] && e < P.s200[i] && P.s50[i] < P.s200[i] && !(d72 <= -0.12)) out.push({setup:"B", side:-1, stop:e+1.5*a, score:2, vol:v[i]/P.vm[i]}); }
  if (P.r4[i] != null && P.r4[i] > 70 && P.r1[i] != null && P.r1[i-1] != null && P.r1[i] > 50 && P.r1[i-1] <= 50) out.push({setup:"D", side:1, stop:e-1.5*a, score:0.5, vol:P.vm[i] ? v[i]/P.vm[i] : 0});   /* D: Rücksetzer im Schwung */
  if (i >= 200 && a > 0){ const rg = h[i]-l[i]; if (rg > 2*a && (e-l[i])/rg < 0.2) out.push({setup:"E", side:-1, stop:e+1.5*a, score:1.8, vol:P.vm[i] ? v[i]/P.vm[i] : 0});   /* E: Abriss, Short nach großer roter Kerze */
    if (P.vm[i] && v[i] > 2*P.vm[i]){ let hi = -Infinity, hp = -Infinity; for (let k=i-168;k<i;k++) if (h[k] > hi) hi = h[k]; for (let k=i-169;k<i-1;k++) if (h[k] > hp) hp = h[k]; if (e > hi && !(c[i-1] > hp)) out.push({setup:"G", side:1, stop:e-1.5*a, score:1.5, vol:v[i]/P.vm[i]}); } }   /* G: Wochenhoch, Long am 7-Tage-Hoch mit doppeltem Volumen */
  return out.length ? out : null;
}
const dayId = t => Math.floor((t/H - 1)/24);   /* wechselt mit der Kerze 01:00 UTC: der Reset um 00:30 UTC liegt in der Kerze davor */
function newAcc(t, n, passes, fails){ return {proto:2, start:5000, balance:5000, dayFloor:4850, dayId:dayId(t), staticFloor:4850, target:5450, attempt:n, passes, fails, trades:0, syms:[], attemptStart:new Date(t).toISOString(), lastBar:t-H}; }
/* Ein Schritt = eine geschlossene Stundenkerze t (Öffnungszeit, UTC). Reihenfolge in der Kerze: Stops, Gewinnziele, Limit-Prüfung, Ziel-Prüfung, Funding, Stop nachziehen, neue Einstiege zum Schluss. Trifft eine Kerze Stop und Ziel, zählt der Stop. */
function engStep(st, t, bar, sigs, K){
  K = K || ENG;   /* K = Regeln des Kontos */
  let acc = st.acc, pos = st.pos; const out = st.out;
  if (dayId(t) > acc.dayId){ acc.dayFloor = 0.97*acc.balance; acc.dayId = dayId(t); }
  let floor = Math.max(4850, acc.dayFloor);
  const closeP = (p, px, status) => { const fee = p.qty*px*p.feeSide; acc.balance += p.qty*(px-p.entry)*p.side - fee; p.exitPx = px; p.exitTs = new Date(t+H).toISOString(); p.pnlUsd = p.qty*(px-p.entry)*p.side - fee - p.feeOpen - p.fund; p.r = p.pnlUsd/p.riskUsd; p.status = status || (p.pnlUsd > 0.5 ? "gewinn" : p.be ? "null" : "verlust"); out.push(p); };
  const endAttempt = (pass, eq) => { out.push({kind:"attempt", n:acc.attempt, result: pass ? "bestanden" : "geplatzt", startTs:acc.attemptStart, endTs:new Date(t+H).toISOString(), equity:eq, trades:acc.trades, syms:acc.syms.join(", ")}); st.acc = newAcc(t+H, acc.attempt+1, acc.passes+(pass?1:0), acc.fails+(pass?0:1)); st.acc.lastBar = t; st.pos = []; };
  if (!pos.length && acc.balance - 4850 < K.zombie){ endAttempt(false, acc.balance); return; }
  if (pos.length){
    let keep = [];
    for (const p of pos){ const b = bar(p.sym, t); if (!b){ keep.push(p); continue; }
      if (p.side === 1 ? b.l <= p.stop : b.h >= p.stop){ closeP(p, p.side === 1 ? Math.min(p.stop, b.o) : Math.max(p.stop, b.o)); continue; }
      if (p.tp != null && (p.side === 1 ? b.h >= p.tp : b.l <= p.tp)){ closeP(p, p.tp, "gewinn"); continue; }
      keep.push(p); }
    pos = keep;
    let Ew = acc.balance, Eb = acc.balance, not = 0;
    for (const p of pos){ const b = bar(p.sym, t) || {h:p.lastc, l:p.lastc, c:p.lastc}; p._adv = p.side === 1 ? b.l : b.h; p._fav = p.side === 1 ? b.h : b.l; Ew += p.qty*(p._adv-p.entry)*p.side; Eb += p.qty*(p._fav-p.entry)*p.side; p.lastc = b.c; not += p.qty*b.c; }
    if (Ew <= floor){ for (const p of pos) closeP(p, p._adv, "verlust"); endAttempt(false, Ew); return; }
    if (Eb >= 5450){ if (pos.length === 1){ const p = pos[0]; closeP(p, p.entry + p.side*(5450-acc.balance)/p.qty, "gewinn"); } else for (const p of pos) closeP(p, p._fav, "gewinn"); endAttempt(true, 5450); return; }
    acc.balance -= not*FUND_H;
    keep = [];
    for (const p of pos){ p.fund += p.qty*p.lastc*FUND_H; const b = bar(p.sym, t); if (b){ const best = p.side === 1 ? b.h : b.l; if ((best-p.hh)*p.side > 0) p.hh = best; }
      const ba = p.beAt === undefined ? 1.5 : +p.beAt; if (ba > 0 && (p.hh-p.entry)*p.side/(p.entry*p.s) >= ba){ const ns = p.entry*(1+p.side*2*p.feeSide); if ((ns-p.stop)*p.side > 0){ p.stop = ns; p.be = true; } }
      p.age++; if (p.age >= (p.maxHold || K.maxHold)){ closeP(p, p.lastc, "zeit"); continue; }
      keep.push(p); }
    pos = keep;
  }
  const sg = sigs(t);
  if (sg.length && pos.length < K.m){
    if (dayId(t+H) > acc.dayId){ acc.dayFloor = 0.97*acc.balance; acc.dayId = dayId(t+H); }
    floor = Math.max(4850, acc.dayFloor);
    sg.sort((x,y) => x.score - y.score || x.ord - y.ord);
    const okS = x => { const s = (x.entry-x.stop)/x.entry*x.side; return s >= K.minS && s <= K.maxS; };
    for (const x of sg){
      if (pos.length >= K.m) break;
      if (pos.some(p => p.sym === x.sym) || !okS(x)) continue;
      let E = acc.balance, El = acc.balance, marg = 0;
      for (const p of pos){ E += p.qty*(p.lastc-p.entry)*p.side; El += p.qty*(p.stop-p.entry)*p.side - p.qty*p.stop*p.feeSide; marg += p.qty*p.lastc/p.lev; }
      const room = Math.min(E, El) - floor; if (room < 5) continue;
      const full = K.mode === "sprint"; let r;
      if (full){ let kEl = 0; for (const y of sg) if (!pos.some(p => p.sym === y.sym) && okS(y)) kEl++; r = room/Math.max(1, Math.min(kEl, K.m-pos.length)); } else r = Math.min(K.risk[x.setup], room);
      if (!(r >= K.minR)) continue;
      const e = x.entry, per = (e-x.stop)*x.side + e*x.feeSide + (full ? 0 : x.stop*x.feeSide); let Q = r/per; const cap = x.lev*(0.98*E - marg);   /* per = Verlust je Stück am Stop; schnell: am Stop endet der Versuch ohnehin, darum ohne Schließgebühr */
      if (Q*e > cap){ if (cap <= 0) continue; Q = cap/e; }
      if (Q*per < K.minR*0.5) continue;
      const s0 = (e-x.stop)/e*x.side;
      acc.balance -= Q*e*x.feeSide; acc.trades++; if (!acc.syms.includes(x.sym)) acc.syms.push(x.sym);
      pos.push({id:(K.id && K.id !== "k1" ? K.id + "-" : "") + acc.attempt+"-"+x.sym+"-"+t, attempt:acc.attempt, sym:x.sym, side:x.side, setup:x.setup, tested:x.tested, entry:e, stop:x.stop, stop0:x.stop, s:s0, qty:Q, notional:Q*e, feeSide:x.feeSide, lev:x.lev, riskUsd:Q*per, tp:full ? null : e*(1+x.side*K.tp[x.setup]*s0), tpR:full ? null : K.tp[x.setup], beAt:K.be[x.setup] || 0, rules:K.v, maxHold:K.maxHold, feeOpen:Q*e*x.feeSide, fund:0, hh:e, age:0, lastc:e, be:false, ts:new Date(t+H).toISOString(), status:"offen",
        note:(x.setup[0] === "A" ? "Dump " + (x.minR*100).toFixed(1).replace(".",",").replace("-","−") + " % und Umkehrkerze" + (x.vol >= 3 ? ", Volumenspitze" : "") : x.setup === "C" ? "4-h-RSI über 75, Schluss über 48-h-Hoch" : x.setup === "G" ? "Schluss über 7-Tage-Hoch mit doppeltem Volumen" : x.setup === "E" ? "Große rote Kerze, Schluss am Tief" : x.setup === "D" ? "4-h-RSI über 70, 1-h-RSI kreuzt 50" : "Schluss unter 48-h-Tief im Abwärtstrend") + (x.tested ? "." : ". Coin ungetestet.")});
    }
  }
  acc.lastBar = t; st.pos = pos;
}
/* Ergebnis des Tests auf Indizes und Rohstoffen (Stundenkerzen 2010 bis 2020, 12 Setups mit je 5 Ausstiegen) */
const TRADNOTE = {
  "S&P500":["Kein Setup mit Vorteil.","Im Schnitt −0,11R je Trade. Die Stundenspanne ist mit 0,2 % so klein, dass die Gebühr bei engem Stop 13 % vom Risiko frisst."],
  "XYZ100":["Nur der tiefe Rücksetzer hatte einen Vorteil.","Fall um 2,5 Tages-ATR in 24 h mit Umkehrkerze, dann Long: +0,4R je Trade, aber nur 3-mal im Jahr. Alles andere lag bei null."],
  "GOLD":["Long-Setups waren negativ.","Im Schnitt −0,1R. Leicht positiv war nur der Short beim Bruch des 10-Tage-Tiefs unter der 200-Tage-Linie (+0,2 bis +0,4R)."],
  "CL":["Bester Kandidat: Short im Abwärtstrend.","Schluss unter dem 10-Tage-Tief, Kurs unter der 200-Tage-Linie, Volumen über 1,5-fach: +0,3R je Trade bei 66 % Treffern (163 Trades). Dips kaufen verlor."],
  "BRENTOIL":["Keine eigene Historie.","Für WTI-Öl war der Short beim Bruch des 10-Tage-Tiefs im Abwärtstrend gut (+0,3R je Trade). Brent läuft meist gleich, belegt ist es hier nicht."],
  "NATGAS":["Dem Trend folgen war leicht positiv.","Ausbruch über das 10-Tage-Hoch im Aufwärtstrend und Bruch des 10-Tage-Tiefs im Abwärtstrend: je +0,2 bis +0,35R, aber unsicher."],
  "SILVER":["Keine Historie.","Für Silber habe ich keine langen Stundendaten."],
  "COPPER":["Keine Historie.","Für Kupfer habe ich keine langen Stundendaten."]
};
/* ======== Märkte: die 66 Krypto-Märkte von Kraken Prop, Reihenfolge wie im Cockpit [Name, Hyperliquid-Symbol, Hebel, Teiler] ======== */
const INST = [["BTC","BTC",10,1],["ETH","ETH",5,1],["AAVE","AAVE",5,1],["ADA","ADA",5,1],["APT","APT",5,1],["ARB","ARB",5,1],["ASTER","ASTER",5,1],["AVAX","AVAX",5,1],["BCH","BCH",5,1],["CRV","CRV",5,1],["DOGE","DOGE",5,1],["DOT","DOT",5,1],["ETC","ETC",5,1],["FIL","FIL",5,1],["HBAR","HBAR",5,1],["INJ","INJ",5,1],["LDO","LDO",5,1],["LINK","LINK",5,1],["LTC","LTC",5,1],["SUI","SUI",5,1],["TAO","TAO",5,1],["TRUMP","TRUMP",5,1],["TRX","TRX",5,1],["UNI","UNI",5,1],["ENA","ENA",3,1],["HYPE","HYPE",3,1],["JTO","JTO",3,1],["NEAR","NEAR",3,1],["ONDO","ONDO",3,1],["PENGU","PENGU",3,1],["PEPE","kPEPE",3,1000],["PUMP","PUMP",3,1],["SHIB","kSHIB",3,1000],["WLD","WLD",3,1],["XPL","XPL",3,1],["ZEC","ZEC",3,1],["AIXBT","AIXBT",2,1],["ALGO","ALGO",2,1],["ATOM","ATOM",2,1],["BNB","BNB",2,1],["BONK","kBONK",2,1000],["ETHFI","ETHFI",2,1],["FARTCOIN","FARTCOIN",2,1],["FLOKI","kFLOKI",2,1000],["GRASS","GRASS",2,1],["ICP","ICP",2,1],["JUP","JUP",2,1],["KAITO","KAITO",2,1],["LIGHTER","LIT",2,1],["MON","MON",2,1],["MOODENG","MOODENG",2,1],["OP","OP",2,1],["PENDLE","PENDLE",2,1],["PNUT","PNUT",2,1],["POL","POL",2,1],["POPCAT","POPCAT",2,1],["RENDER","RENDER",2,1],["S","S",2,1],["SOL","SOL",2,1],["STX","STX",2,1],["TIA","TIA",2,1],["VIRTUAL","VIRTUAL",2,1],["WIF","WIF",2,1],["XLM","XLM",2,1],["XRP","XRP",2,1],["ZRO","ZRO",2,1]].map(r => ({k:r[0], h:r[1], lev:r[2], div:r[3], trad:false})), BYK = {}; for (const i of INST) BYK[i.k] = i;
const NAME = {A15:"Bounce (A15)", A12:"Bounce (A12)", C:"Schwung (C)", G:"Wochenhoch (G)", E:"Abriss (E)", B:"Bruch (B)", D:"Rücksetzer (D)"};
/* ---- Daten ---- */
const RAWS = {};
function rawRows(dir, all){
  if (RAWS[dir]) return RAWS[dir]; const p = ROOT + "/data/1h/" + dir, rows = []; if (!fs.existsSync(p)) return RAWS[dir] = rows;
  let files = fs.readdirSync(p).filter(f => f.endsWith(".csv")).sort(); if (!all) files = files.slice(-2);
  for (const f of files) for (const ln of fs.readFileSync(p + "/" + f, "utf8").split("\n")){ const q = ln.split(","); if (q.length < 6 || !(+q[0] > 0)) continue; rows.push(q.slice(0, 6).map(Number)); }
  rows.sort((a, b) => a[0] - b[0]); return RAWS[dir] = rows;
}
function view(dir, now, all){   /* die letzten 600 geschlossenen Stundenkerzen ohne Lücke */
  const rows = rawRows(dir, all); let e = rows.length; while (e > 0 && rows[e-1][0] + H > now) e--;
  let s = Math.max(0, e - 600); for (let k = e - 1; k > s; k--) if (rows[k][0] - rows[k-1][0] !== H){ s = k; break; }
  const cd = {t:[], o:[], h:[], l:[], c:[], v:[]}; for (let k = s; k < e; k++){ const x = rows[k]; cd.t.push(x[0]); cd.o.push(x[1]); cd.h.push(x[2]); cd.l.push(x[3]); cd.c.push(x[4]); cd.v.push(x[5]); } return cd;
}
/* ---- Zahlen und Text ---- */
const de = (x, d) => { const p = Math.abs(x).toFixed(d).split("."); return (x < 0 ? "−" : "") + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (p[1] ? "," + p[1] : ""); };
const fpx = p => de(p, p >= 10000 ? 0 : p >= 1000 ? 1 : p >= 100 ? 2 : p >= 10 ? 3 : p >= 1 ? 4 : p >= 0.1 ? 5 : 6);
const fq = q => de(q, q >= 1000 ? 0 : q >= 100 ? 1 : q >= 1 ? 2 : 4);
const uhr = ms => { try { return new Intl.DateTimeFormat("de-DE", {timeZone:"Europe/Berlin", day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit"}).format(new Date(ms)).replace(",", ""); } catch (e) { return new Date(ms).toISOString().slice(5, 16) + " UTC"; } };
const dauer = (a, b) => { const h = Math.round((Date.parse(b) - Date.parse(a))/H); return h < 48 ? h + " h" : de(h/24, 1) + " Tage"; };
const usd = x => (x >= 0 ? "+" : "−") + de(Math.abs(x), 0) + " $", seite = p => p.side === 1 ? "Long" : "Short";
function melde(ev, acc){   /* Meldungen des Hauptkontos, in der Reihenfolge der Ereignisse */
  const out = [];
  for (let j = 0; j < ev.length; j++){ const e = ev[j], x = e.x;
    if (e.art === "auf") out.push({titel:"Demo: " + x.sym + " " + seite(x) + " eröffnet · " + (NAME[x.setup] || x.setup), text:"Einstieg " + fpx(x.entry) + " · Stop " + fpx(x.stop) + " (" + (x.side === 1 ? "−" : "+") + de(x.s*100, 1) + " %) · Ziel " + fpx(x.entry + x.side*(acc.target - acc.balance)/x.qty) + "\n" + fq(x.qty) + " Stück = " + de(x.notional, 0) + " $ · Risiko " + de(x.riskUsd, 0) + " $ · Versuch " + x.attempt + " · seit " + uhr(Date.parse(x.ts)) + " Uhr\n" + x.note + " So handelt die Regel ein 5k-Konto. Kein Anlagerat."});
    else if (e.art === "zu"){ const n = ev[j+1], att = n && n.art === "versuch" && n.x.endTs === x.exitTs ? n.x : null, zu = x.sym + " " + seite(x) + " " + usd(x.pnlUsd), t1 = "Ausstieg " + fpx(x.exitPx) + " · " + (x.r >= 0 ? "+" : "−") + de(Math.abs(x.r), 2) + " R · Dauer " + dauer(x.ts, x.exitTs) + " · " + (NAME[x.setup] || x.setup);
      if (att){ j++; out.push({titel:"Demo: Versuch " + att.n + (att.result === "bestanden" ? " BESTANDEN · " : " geplatzt · ") + zu, text:t1 + "\nKonto " + de(att.equity, 0) + " $ nach " + att.trades + (att.trades === 1 ? " Trade" : " Trades") + " in " + dauer(att.startTs, att.endTs) + ". Bilanz: " + acc.passes + " bestanden, " + acc.fails + " geplatzt. Der nächste Versuch läuft."}); }
      else out.push({titel:"Demo: " + zu + " geschlossen", text:t1}); }
    else out.push({titel:"Demo: Versuch " + x.n + (x.result === "bestanden" ? " BESTANDEN" : " geplatzt"), text:"Konto " + de(x.equity, 0) + " $ nach " + x.trades + (x.trades === 1 ? " Trade" : " Trades") + " in " + dauer(x.startTs, x.endTs) + ". Bilanz: " + acc.passes + " bestanden, " + acc.fails + " geplatzt."});
  } return out;
}
/* ---- Senden ---- */
const SENT = [];
async function post(url, headers, body){
  for (let k = 0; k < 3; k++){
    try { const r = await fetch(url, {method:"POST", headers, body:JSON.stringify(body)}); if (r.ok) return true; console.log("HTTP " + r.status + " von " + url.split("/")[2]); }
    catch (e) { console.log("Fehler bei " + url.split("/")[2] + ": " + String(e).slice(0, 120)); }
    await new Promise(r => setTimeout(r, 8000));
  } return false;
}
const ntfy = (titel, txt) => DRY ? (SENT.push([titel, txt]), true) : post("https://ntfy.sh", {"Content-Type":"application/json"}, {topic:NTFY, title:titel, message:txt, priority:4, tags:[/BESTANDEN/.test(titel) ? "tada" : / Short /.test(titel) ? "chart_with_downwards_trend" : "chart_with_upwards_trend"], click:COCKPIT});
const issue = (titel, txt) => DRY ? true : post("https://api.github.com/repos/" + REPO + "/issues", {"Authorization":"Bearer " + TOKEN, "Accept":"application/vnd.github+json", "User-Agent":"prop-roboter", "Content-Type":"application/json"}, {title:titel, body:txt + "\n\nCockpit: " + COCKPIT});
/* ---- ein Lauf: alle Demo-Konten bis zur letzten geschlossenen Kerze weiterrechnen ---- */
async function run(S, now, all){
  const cand = {}, idx = {}; let Tsafe = Infinity;
  for (const i of INST){ const cd = view(i.h, now, all); if (cd.t.length < 250) continue; cand[i.k] = cd; const m = idx[i.k] = new Map(); for (let k = 0; k < cd.t.length; k++) m.set(cd.t[k], k); if (bookable(i)) Tsafe = Math.min(Tsafe, cd.t[cd.t.length - 1]); }
  if (!cand.BTC || !isFinite(Tsafe)) throw new Error("keine Kerzen");
  const bar = (sym, t) => { const cd = cand[sym]; if (!cd) return null; const k = idx[sym].get(t); if (k == null) return null; const dv = BYK[sym].div; return {o:cd.o[k]/dv, h:cd.h[k]/dv, l:cd.l[k]/dv, c:cd.c[k]/dv, k}; };
  const rawC = new Map(), rawAt = t => { let r = rawC.get(t); if (!r){ r = []; INST.forEach((i, ord) => { const b = bar(i.k, t); if (!b) return; const sg = sigAt(i, cand[i.k], b.k); if (sg) for (const x of sg) r.push({sym:i.k, setup:x.setup, side:x.side, entry:b.c, stop:x.stop/i.div, score:x.score, ord, feeSide:feeSide(i), lev:i.lev, tested:TESTED.has(i.k), top:bookable(i), vol:x.vol || 0, minR:x.minR || 0}); }); rawC.set(t, r); } return r; };
  const pB = prep(cand.BTC), btc24 = t => { const b = bar("BTC", t); return b ? pB.r24[b.k] : null; };
  const res = {ev:[], zu:[], schritte:0};
  for (const a of LAB){ const id = a.id, cfg = cfgOf(a); const K = S.konten[id] || (S.konten[id] = {acc:newAcc(START, 1, 0, 0), pos:[]});
    const st = {acc:K.acc, pos:K.pos, out:[]}, vor = new Set(st.pos.map(p => p.id)), sigs = t => pickSigs(cfg, rawAt(t), btc24(t)); let n = 0;
    for (let t = st.acc.lastBar + H; t <= Tsafe && n < 3000; t += H){ engStep(st, t, bar, sigs, cfg); n++; }
    K.acc = st.acc; K.pos = st.pos; if (id === "k1") res.schritte = n;
    for (const x of st.out){ if (!x.kind) res.zu.push([id, x]); if (id === "k1") res.ev.push({art:x.kind ? "versuch" : "zu", x}); }
    if (id === "k1") for (const p of st.pos) if (!vor.has(p.id)) res.ev.push({art:"auf", x:p});
  }
  /* Tagebuch aller Signale der letzten 3 Kerzen */
  for (let t = Tsafe - 2*H; t <= Tsafe; t += H) for (const x of rawAt(t)){ const key = t + "-" + x.sym + "-" + x.setup; if (!S.log.some(y => y.k === key)) S.log.push({k:key, zeit:new Date(t + H).toISOString(), coin:x.sym, setup:x.setup, kurs:x.entry, stop:x.stop, top:x.top}); }
  S.log = S.log.slice(-800); S.lauf = new Date(now).toISOString(); S.letzteKerze = new Date(Tsafe).toISOString(); res.Tsafe = Tsafe; res.maerkte = Object.keys(cand).length; return res;
}
function stand(S){   /* lesbare Übersicht fürs Projekt */
  const L = ["# Demo-Konten", "", "Stand " + uhr(Date.parse(S.lauf)) + " Uhr, letzte Kerze bis " + uhr(Date.parse(S.letzteKerze) + H) + " Uhr. Start aller Konten: 08.12.2026, 02:00 Uhr. Jedes Konto: 5.000 $, Ziel 5.450 $, Grenze 4.850 $.", "", "| Konto | Regel | Bestanden | Geplatzt | Versuch | Stand | Offen |", "|---|---|---|---|---|---|---|"];
  for (const a of LAB){ const K = S.konten[a.id]; if (!K) continue; L.push("| " + a.name + (a.id === "k1" ? " (Hauptkonto)" : "") + " | " + a.set.join(", ") + (a.syms ? ", nur " + a.syms.length + " Memecoins" : a.all ? ", alle Coins" : "") + " | " + K.acc.passes + " | " + K.acc.fails + " | " + K.acc.attempt + " | " + de(K.acc.balance, 0) + " $ | " + (K.pos.map(p => p.sym + " " + seite(p) + " seit " + uhr(Date.parse(p.ts))).join(", ") || "–") + " |"); }
  L.push("", "## Letzte Meldungen des Hauptkontos", ""); for (const m of (S.meldungen || []).slice(-12).reverse()) L.push("- " + m.zeit + ": **" + m.titel + "** " + m.text.split("\n")[0]); if (!(S.meldungen || []).length) L.push("- noch keine");
  return L.join("\n") + "\n";
}
const fresh = () => ({v:1, lauf:null, letzteKerze:null, konten:{}, queue:[], meldungen:[], log:[]});
if (!process.env.LIB) (async () => {
  const now = +(process.env.NOW || Date.now()), F = ROOT + "/demo/konten.json"; let S = fresh();
  try { if (fs.existsSync(F)) S = Object.assign(S, JSON.parse(fs.readFileSync(F, "utf8"))); } catch (e) { console.log("konten.json unlesbar, beginne neu"); }
  const r = await run(S, now, false), k1 = S.konten.k1, neu = melde(r.ev, k1.acc);
  for (const m of neu){ m.zeit = uhr(now); S.queue.push(m); S.meldungen.push(m); } S.meldungen = S.meldungen.slice(-60);
  if (EVENT && EVENT !== "schedule") S.queue.push({titel:"Roboter läuft", text:"Test. Der Roboter handelt die Demo-Konten ab jetzt jede Stunde selbst und meldet hier jeden Trade des Hauptkontos. Stand: Versuch " + k1.acc.attempt + ", " + de(k1.acc.balance, 0) + " $, " + (k1.pos.length ? "offen " + k1.pos.map(p => p.sym + " " + seite(p)).join(", ") : "keine Position") + ".", zeit:uhr(now)});
  const rest = []; for (const m of S.queue.slice(-30)){ let ok = false; if (NTFY) ok = await ntfy(m.titel, m.text); if (MAIL && TOKEN && REPO && !m.mail){ m.mail = await issue(m.titel, m.text); if (!NTFY) ok = m.mail; } if (!NTFY && !(MAIL && TOKEN && REPO)) ok = true; if (!ok && (m.n = (m.n || 0) + 1) < 12) rest.push(m); } S.queue = rest;
  if (!DRY){ fs.mkdirSync(ROOT + "/demo", {recursive:true}); fs.writeFileSync(F, JSON.stringify(S, null, 1)); fs.writeFileSync(ROOT + "/STAND.md", stand(S));
    const T = ROOT + "/demo/trades.csv"; if (!fs.existsSync(T)) fs.writeFileSync(T, "ende,konto,versuch,coin,setup,seite,einstieg,ausstieg,stueck,pnl_usd,r,status,beginn\n");
    if (r.zu.length) fs.appendFileSync(T, r.zu.map(([id, x]) => [x.exitTs, id, x.attempt, x.sym, x.setup, seite(x), x.entry, x.exitPx, x.qty.toFixed(6), x.pnlUsd.toFixed(2), x.r.toFixed(3), x.status, x.ts].join(",")).join("\n") + "\n"); }
  console.log("Lauf " + S.lauf + ", Kerze bis " + S.letzteKerze + ", Märkte " + r.maerkte + ", Schritte " + r.schritte + ", Hauptkonto: Versuch " + k1.acc.attempt + ", Stand " + k1.acc.balance.toFixed(2) + ", offen " + k1.pos.length + ", neue Meldungen " + neu.length + ", abgeschlossene Trades aller Konten " + r.zu.length);
  for (const m of SENT) console.log("PUSH " + m[0] + "\n" + m[1]);
})().catch(e => { console.log("Roboter-Fehler: " + (e && e.stack || e)); process.exit(1); });
else module.exports = {run, melde, stand, fresh, view, rawRows, SENT, LAB, cfgOf, newAcc, engStep, pickSigs, sigAt, prep, bookable, feeSide, TESTED, INST, BYK, H};
