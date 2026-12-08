# Stundenkerzen aller 74 Maerkte von Hyperliquid holen (unveraendert aus der ersten Roboter-Datei)
import csv, glob, json, os, time, urllib.request
API = "https://api.hyperliquid.xyz/info"; H = 3600000
COINS = ("AAVE ADA AIXBT ALGO APT ARB ASTER ATOM AVAX BCH BNB kBONK BTC CRV DOGE DOT ENA ETC ETH ETHFI "
         "FARTCOIN FIL kFLOKI GRASS HBAR HYPE ICP INJ JTO JUP KAITO LDO LIT LINK LTC MON MOODENG NEAR ONDO OP "
         "PENDLE PENGU kPEPE PNUT POL POPCAT PUMP RENDER S kSHIB SOL STX SUI TAO TIA TRUMP TRX UNI VIRTUAL WIF "
         "WLD XLM XPL XRP ZEC ZRO xyz:XYZ100 xyz:SP500 xyz:GOLD xyz:SILVER xyz:COPPER xyz:NATGAS xyz:BRENTOIL xyz:CL").split()
def post(body):
    err = None
    for k in range(5):
        try:
            rq = urllib.request.Request(API, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(rq, timeout=40) as r:
                return json.loads(r.read())
        except Exception as e:
            err = e; time.sleep(15 * (k + 1))
    raise err
now = int(time.time() * 1000); ok = {}; bad = {}
for coin in COINS:
    d = "data/1h/" + coin.replace(":", "_"); rows = {}
    for f in sorted(glob.glob(d + "/*.csv")):
        for r in csv.reader(open(f)):
            if r and r[0] != "t": rows[int(r[0])] = r
    start = max(rows) - 3 * H if rows else now - 5000 * H
    try:
        got = post({"type": "candleSnapshot", "req": {"coin": coin, "interval": "1h", "startTime": start, "endTime": now}})
        for c in got:
            if int(c["t"]) + H <= now: rows[int(c["t"])] = [c["t"], c["o"], c["h"], c["l"], c["c"], c["v"], c["n"]]
        os.makedirs(d, exist_ok=True); months = {}
        for t in sorted(rows): months.setdefault(time.strftime("%Y-%m", time.gmtime(t / 1000)), []).append(rows[t])
        for m, rs in months.items():
            with open(d + "/" + m + ".csv", "w", newline="") as f:
                w = csv.writer(f); w.writerow(["t", "o", "h", "l", "c", "v", "n"]); w.writerows(rs)
        ok[coin] = len(rows); time.sleep(7 if len(got) > 600 else 1.5)
    except Exception as e:
        bad[coin] = str(e)[:200]; time.sleep(5)
json.dump({"lauf": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "ok": ok, "fehler": bad}, open("status.json", "w"), indent=1)
print(len(ok), "Maerkte ok,", len(bad), "Fehler", bad)
