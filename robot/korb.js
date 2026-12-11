/* Korb-Konto (Demo, Kraken Prop Advanced 5k): 10 Coins gleichzeitig, alle in BTC-Richtung.
   Regel: BTC über 7 Tage gestiegen -> Long auf die 10 stärksten der 27 Coins (7-Tage-Rendite), sonst Short auf die 10 schwächsten.
   Je Coin 2.000 $ Volumen (zusammen 20.000 $ = 4-fach), Margin höchstens 95 % der Equity. Halten bis Ziel 5.450 $, Boden
   (statisch 4.850 $, Tagesgrenze 97 % der Balance um 00:00 UTC) oder 7 Tage. Danach sofort neuer Versuch.
   Rücktest 5 Jahre (27 Coins, Binance-Stundenkerzen): rund 26 % je Versuch, Median 0,2 Tage; gleich wie Zufallsrichtung. */
const fs = require("fs"), path = require("path");
const ROOT = process.env.REPO_DIR || ".", DRY = !!process.env.DRY, NTFY = process.env.NTFY || "", H = 3600e3;
const COINS = "BTC ETH AAVE ADA APT ARB ASTER AVAX BCH CRV DOGE DOT ETC FIL HBAR INJ LDO LINK LTC SUI TAO TRUMP TRX UNI BNB SOL XRP".split(" ");
const LEV = {BTC:10, BNB:2, SOL:2, XRP:2}, K = 10, NOTION = 2000, FEE = 0.0004, FUNDH = 0.00033/24, MIX = 0.5, LB = 168, MAXH = 168;
const FILE = path.join(ROOT, "demo/korb.json"), fmt = (x, d = 0) => x.toLocaleString("de-DE", {minimumFractionDigits:d, maximumFractionDigits:d});
const zeit = t => new Date(t).toLocaleString("de-DE", {timeZone:"Europe/Berlin", day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit"});

function load(now){
  const D = {}; for (const c of COINS){ const dir = path.join(ROOT, "data/1h", c); if (!fs.existsSync(dir)) continue; const m = new Map();
    for (const f of fs.readdirSync(dir).sort().slice(process.env.REPLAY ? 0 : -2)) for (const ln of fs.readFileSync(path.join(dir, f), "utf8").split("\n")){ const p = ln.split(","); if (p.length < 6 || !(+p[0] > 0)) continue; if (+p[0] + H > now) continue; m.set(+p[0], {h:+p[2], l:+p[3], c:+p[4]}); }
    D[c] = m; } return D; }

function step(S, D, t){
  const A = S.acc, bar = c => D[c] && D[c].get(t), d = Math.floor(t/86400e3);
  if (d !== A.day){ A.day = d; A.dayFloor = Math.max(4850, 0.97*A.bal); }
  if (S.pos.length){
    let wc = A.bal, wx = A.bal, gross = 0; for (const p of S.pos){ const b = bar(p.sym) || {h:p.last, l:p.last, c:p.last}; p.last = b.c; gross += Math.abs(p.q)*b.c;
      wc += p.q*(b.c - p.entry); wx += p.q*((p.q > 0 ? b.l : b.h) - p.entry); }
    A.bal -= FUNDH*gross; wc -= FUNDH*gross; wx -= FUNDH*gross; const worst = wc - MIX*(wc - wx), age = Math.round((t - S.openT)/H);
    let res = null, eq = 0;
    if (worst <= A.dayFloor){ res = "geplatzt"; eq = A.dayFloor; }
    else if (wc - FEE*gross >= 5450){ res = "bestanden"; eq = wc - FEE*gross; }
    else if (age >= MAXH){ res = "Zeitstopp"; eq = wc - FEE*gross; }
    if (res){ const pnl = eq - 5000, dur = (t + H - S.openT)/H;
      if (res === "bestanden") A.passes++; else A.fails++;
      S.log.push({n:A.attempt, res, eq:+eq.toFixed(2), start:new Date(S.openT).toISOString(), ende:new Date(t + H).toISOString(), seite:S.side, coins:S.pos.map(p => p.sym).join(" ")});
      S.queue.push({titel:"Korb: Versuch " + A.attempt + " " + (res === "bestanden" ? "BESTANDEN 🎉" : res) + " · " + (pnl >= 0 ? "+" : "−") + fmt(Math.abs(pnl)) + " $",
        text:"10 Coins " + S.side + " nach " + fmt(dur, 0) + " h. Bilanz Korb: " + A.passes + " bestanden, " + A.fails + " nicht. Nächster Versuch startet zur nächsten Stunde. Demo, kein Anlagerat."});
      A.attempt++; A.bal = 5000; A.dayFloor = 4850; S.pos = []; return; } return; }
  // flach: neuen Korb eröffnen
  const b0 = bar("BTC"), bp = D.BTC && D.BTC.get(t - LB*H); if (!b0 || !bp) return;
  const up = b0.c > bp.c, r = []; for (const c of COINS){ const x = bar(c), y = D[c] && D[c].get(t - LB*H); if (x && y) r.push([c, x.c/y.c - 1, x.c]); }
  if (r.length < K + 2) return; r.sort((a, b) => up ? b[1] - a[1] : a[1] - b[1]); const pick = r.slice(0, K);
  let margin = pick.reduce((s, [c]) => s + NOTION/(LEV[c] || 5), 0), scale = Math.min(1, 0.95*A.bal/margin);
  S.pos = pick.map(([c, , px]) => ({sym:c, q:(up ? 1 : -1)*NOTION*scale/px, entry:px, last:px})); S.side = up ? "Long" : "Short"; S.openT = t + H;
  const gross = pick.length*NOTION*scale; A.bal -= FEE*gross;
  S.queue.push({titel:"Korb: 10 Coins " + S.side + " eröffnet (Versuch " + A.attempt + ")",
    text:pick.map(([c, ret, px]) => c + " " + fmt(px, px < 1 ? 5 : px < 100 ? 3 : 1) + " (7T " + (ret >= 0 ? "+" : "") + fmt(100*ret, 1) + " %)").join(" · ") + "\nJe Coin " + fmt(NOTION*scale) + " $ Volumen, zusammen " + fmt(gross) + " $. Ziel 5.450 $ (+" + fmt(450/gross*100, 2) + " % im Korb), Grenze 4.850 $ (−" + fmt(150/gross*100, 2) + " %). BTC 7 Tage " + (up ? "hoch" : "runter") + ". Demo, kein Anlagerat."}); }

async function main(){
  const now = +(process.env.NOW || Date.now()), D = load(now); if (!D.BTC) return console.log("Korb: keine Daten");
  const ts = [...D.BTC.keys()].sort((a, b) => a - b), last = ts[ts.length - 1];
  let S = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : null;
  if (!S || process.env.REPLAY){ const st = process.env.REPLAY ? ts[0] + 400*H : last; S = {acc:{bal:5000, attempt:1, passes:0, fails:0, dayFloor:4850, day:Math.floor(st/86400e3)}, pos:[], log:[], queue:[], lastBar:st - H, side:"", openT:0, start:st}; }
  let n = 0; for (let t = S.lastBar + H; t <= last; t += H){ step(S, D, t); S.lastBar = t; n++; }
  if (process.env.REPLAY){ const L = S.log, p = L.filter(x => x.res === "bestanden").length, dur = L.map(x => (Date.parse(x.ende) - Date.parse(x.start))/86400e3).sort((a, b) => a - b);
    console.log("Replay " + n + " h: Versuche " + L.length + ", bestanden " + p + " = " + (100*p/L.length).toFixed(1) + " %, Zeitstopp " + L.filter(x => x.res === "Zeitstopp").length + ", Dauer Median " + dur[dur.length >> 1].toFixed(2) + " T, Meldungen " + S.queue.length); return; }
  // Meldungen senden (nur ntfy; höchstens 10 je Lauf, Rest bleibt in der Warteschlange)
  const rest = []; for (const m of S.queue.slice(-20)){ let ok = DRY || !NTFY;
    if (!ok) try { const r = await fetch("https://ntfy.sh", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({topic:NTFY, title:m.titel, message:m.text, priority:3, tags:["basket"]})}); ok = r.ok; } catch (e) {}
    if (!ok && (m.n = (m.n || 0) + 1) < 12) rest.push(m); } S.queue = rest; S.log = S.log.slice(-200);
  fs.mkdirSync(path.dirname(FILE), {recursive:true}); fs.writeFileSync(FILE, JSON.stringify(S, null, 1));
  // Abschnitt in STAND.md
  const A = S.acc; let eq = A.bal; for (const p of S.pos) eq += p.q*(p.last - p.entry);
  const sec = "## Korb-Konto: 10 Coins gleichzeitig\n\nSeit " + zeit(S.start) + " Uhr. Regel: BTC 7 Tage hoch -> Long auf die 10 stärksten Coins, sonst Short auf die 10 schwächsten, je 2.000 $ Volumen, halten bis Ziel oder Grenze.\n\n" +
    "Bestanden " + A.passes + " · nicht bestanden " + A.fails + " · Versuch " + A.attempt + " · Equity " + fmt(eq, 0) + " $" + (S.pos.length ? " · offen: " + S.side + " " + S.pos.map(p => p.sym).join(", ") + " seit " + zeit(S.openT) : " · flach") + "\n\n" +
    S.log.slice(-5).reverse().map(x => "- Versuch " + x.n + ": " + x.res + " (" + x.seite + ", " + zeit(Date.parse(x.ende)) + ", Equity " + fmt(x.eq, 0) + " $)").join("\n") + "\n";
  const sp = path.join(ROOT, "STAND.md"); let st = fs.existsSync(sp) ? fs.readFileSync(sp, "utf8") : ""; const i = st.indexOf("## Korb-Konto");
  st = (i >= 0 ? st.slice(0, i) : st.replace(/\s*$/, "\n\n")) + sec; fs.writeFileSync(sp, st);
  console.log("Korb: " + n + " Stunden, Versuch " + A.attempt + ", bestanden " + A.passes + ", nicht " + A.fails + ", offen " + S.pos.length + ", Meldungen offen " + S.queue.length);
}
main().catch(e => { console.error(e); process.exit(1); });
