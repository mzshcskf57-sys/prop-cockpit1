import gzip, io, json, os, time, urllib.request, urllib.error, zipfile
COINS = "BTC ETH AAVE ADA APT ARB ASTER AVAX BCH CRV DOGE DOT ETC FIL HBAR INJ LDO LINK LTC SUI TAO TRUMP TRX UNI BNB SOL XRP".split()
URL = "https://data.binance.vision/data/spot/monthly/klines/{s}/1h/{s}-1h-{y}-{m:02d}.zip"
os.makedirs("hist", exist_ok=True); t0 = time.time(); g = time.gmtime()
last = (g.tm_year, g.tm_mon - 1) if g.tm_mon > 1 else (g.tm_year - 1, 12)   # letzter voller Monat
bis = "%d-%02d" % last
months = [(y, m) for y in range(2022, last[0] + 1) for m in range(1, 13) if (y, m) <= last]
info = json.load(open("hist/stand.json")) if os.path.exists("hist/stand.json") else {}
if info.get("_abbruch", 0) >= 5: print("Historie: Quelle 5-mal nicht erreichbar, kein weiterer Versuch"); raise SystemExit(0)
def hole(url):   # Inhalt, None bei 404, False bei Fehler
    for k in range(3):
        try: return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "prop-roboter"}), timeout=40).read()
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
        except Exception: pass
        time.sleep(2 * (k + 1))
    return False
neu = 0
for c in COINS:
    st = info.get(c) or {}
    if st.get("bis") == bis: continue
    if time.time() - t0 > 600: print("Historie: Zeit um, Rest im naechsten Lauf"); break
    rows = {}; path = "hist/%s.csv.gz" % c
    if st.get("bis") and os.path.exists(path):
        for line in gzip.open(path, "rt").read().splitlines()[1:]: rows[int(line.split(",", 1)[0])] = line
    fehler = 0; ohne = 0
    for (y, m) in months:
        if st.get("bis") and "%d-%02d" % (y, m) <= st["bis"]: continue
        d = hole(URL.format(s=c + "USDT", y=y, m=m))
        if d is None: ohne += 1; continue
        if d is False:
            fehler += 1
            if fehler >= 3: break
            continue
        z = zipfile.ZipFile(io.BytesIO(d))
        for line in z.read(z.namelist()[0]).decode().splitlines():
            p = line.split(",")
            if len(p) < 8 or not p[0].isdigit(): continue
            t = int(p[0]); t = t // 1000 if t > 10**14 else t
            rows[t] = "%d,%s,%s,%s,%s,%s,%s" % (t, p[1], p[2], p[3], p[4], p[5], p[7])
    if fehler:
        info["_abbruch"] = info.get("_abbruch", 0) + 1; json.dump(info, open("hist/stand.json", "w"), indent=1)
        print("Historie: Fehler bei", c, "- Abbruch Nr.", info["_abbruch"]); break
    if rows:
        with gzip.open(path, "wt") as f: f.write("t,o,h,l,c,v,q\n" + "\n".join(rows[t] for t in sorted(rows)) + "\n")
    info[c] = {"bis": bis, "kerzen": len(rows), "monate_ohne_datei": ohne + (st.get("monate_ohne_datei", 0) if rows and st.get("bis") else 0)}; neu += 1
    json.dump(info, open("hist/stand.json", "w"), indent=1)
print("Historie:", neu, "Coins neu geholt, Stand", bis, "| fertig:", sum(1 for c in COINS if (info.get(c) or {}).get("bis") == bis), "von", len(COINS))
