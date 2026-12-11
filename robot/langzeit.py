# Langzeit-Daten fuer die Coin-Analyse (einmalig, per Hand oder bei Aenderung dieser Datei):
#  1) Tageskerzen seit 2017 fuer alle Kraken-Krypto-Maerkte -> hist/1d/<COIN>.csv.gz (t,o,h,l,c,v,q)
#  2) Stundenkerzen seit 2021 fuer die Memecoins -> hist/<COIN>.csv.gz (wie historie.py)
# Quelle: data.binance.vision (Spot, sonst USD-M-Futures). Umbenannte Coins werden mit dem alten Namen davor ergaenzt.
import gzip, io, json, os, time, urllib.request, urllib.error, zipfile
from concurrent.futures import ThreadPoolExecutor
DAILY = ("BTC ETH AAVE ADA APT ARB ASTER AVAX BCH CRV DOGE DOT ETC FIL HBAR INJ LDO LINK LTC SUI TAO TRUMP TRX UNI BNB SOL XRP "
         "ENA HYPE JTO NEAR ONDO PENGU PEPE PUMP SHIB WLD XPL ZEC AIXBT ALGO ATOM BONK ETHFI FARTCOIN FLOKI GRASS ICP JUP KAITO "
         "LIGHTER MON MOODENG OP PENDLE PNUT POL POPCAT RENDER S STX TIA VIRTUAL WIF XLM ZRO").split()
MEME = "PEPE SHIB BONK FLOKI WIF PNUT PENGU FARTCOIN MOODENG POPCAT".split()
ALT = {"POL": ["MATIC"], "RENDER": ["RNDR"], "S": ["FTM"]}          # alter Name -> Kurs davor (Tausch 1:1)
PRE = {"PEPE": "1000PEPE", "SHIB": "1000SHIB", "BONK": "1000BONK", "FLOKI": "1000FLOKI"}   # Futures-Namen
SPOT = "https://data.binance.vision/data/spot/monthly/klines/{s}/{iv}/{s}-{iv}-{y}-{m:02d}.zip"
FUT = "https://data.binance.vision/data/futures/um/monthly/klines/{s}/{iv}/{s}-{iv}-{y}-{m:02d}.zip"
g = time.gmtime(); last = (g.tm_year, g.tm_mon - 1) if g.tm_mon > 1 else (g.tm_year - 1, 12)
def months(y0): return [(y, m) for y in range(y0, last[0] + 1) for m in range(1, 13) if (y, m) <= last]
def hole(url):
    for k in range(4):
        try: return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "prop-roboter"}), timeout=40).read()
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
        except Exception: pass
        time.sleep(2 * (k + 1))
    return False
def rows_of(d, div=1.0):
    out = {}
    z = zipfile.ZipFile(io.BytesIO(d))
    for line in z.read(z.namelist()[0]).decode().splitlines():
        p = line.split(",")
        if len(p) < 8 or not p[0].isdigit(): continue
        t = int(p[0]); t = t // 1000 if t > 10**14 else t
        o, h, l, c = (float(x) / div for x in p[1:5])
        out[t] = "%d,%.10g,%.10g,%.10g,%.10g,%s,%s" % (t, o, h, l, c, p[5], p[7])
    return out
def series(coin, iv, y0):
    """Spot (auch alte Namen), fehlende Monate aus Futures. Rueckgabe {t: zeile}, Quelle."""
    rows, src, fehler = {}, [], 0
    names = ALT.get(coin, []) + [coin]
    for nm in names:
        jobs = [(SPOT.format(s=nm + "USDT", iv=iv, y=y, m=m), 1.0) for (y, m) in months(y0)]
        with ThreadPoolExecutor(12) as ex: res = list(ex.map(lambda j: (hole(j[0]), j[1]), jobs))
        n = 0
        for d, div in res:
            if d is False: fehler += 1
            elif d: rows.update(rows_of(d, div)); n += 1
        if n: src.append(nm + " Spot (%d Monate)" % n)
    if not rows or coin in MEME:   # Futures nur, wenn Spot fehlt (bei Memecoins auch fuer Luecken davor)
        fn = PRE.get(coin, coin); div = 1000.0 if fn.startswith("1000") else 1.0
        jobs = [(FUT.format(s=fn + "USDT", iv=iv, y=y, m=m), div) for (y, m) in months(max(y0, 2019))]
        with ThreadPoolExecutor(12) as ex: res = list(ex.map(lambda j: (hole(j[0]), j[1]), jobs))
        n = 0; first_spot = min(rows) if rows else 10**15
        for d, div in res:
            if d is False: fehler += 1
            elif d:
                for t, ln in rows_of(d, div).items():
                    if t < first_spot: rows[t] = ln
                n += 1
        if n: src.append(fn + " Futures (%d Monate)" % n)
    return rows, src, fehler
os.makedirs("hist/1d", exist_ok=True); info = {}; t0 = time.time()
for coin in DAILY:
    r, src, f = series(coin, "1d", 2017)
    if r:
        with gzip.open("hist/1d/%s.csv.gz" % coin, "wt") as fh: fh.write("t,o,h,l,c,v,q\n" + "\n".join(r[t] for t in sorted(r)) + "\n")
    info[coin] = {"tage": len(r), "ab": time.strftime("%Y-%m-%d", time.gmtime(min(r) / 1000)) if r else None, "quelle": src, "fehler": f}
    print("1d", coin, len(r), src, "Fehler", f, "%.0fs" % (time.time() - t0), flush=True)
json.dump(info, open("hist/1d/stand.json", "w"), indent=1)
mi = {}
for coin in MEME:
    r, src, f = series(coin, "1h", 2021)
    if r:
        with gzip.open("hist/%s.csv.gz" % coin, "wt") as fh: fh.write("t,o,h,l,c,v,q\n" + "\n".join(r[t] for t in sorted(r)) + "\n")
    mi[coin] = {"kerzen": len(r), "ab": time.strftime("%Y-%m-%d", time.gmtime(min(r) / 1000)) if r else None, "quelle": src, "fehler": f}
    print("1h", coin, len(r), src, "Fehler", f, "%.0fs" % (time.time() - t0), flush=True)
json.dump(mi, open("hist/meme_stand.json", "w"), indent=1)
print("fertig in %.0f s" % (time.time() - t0))
