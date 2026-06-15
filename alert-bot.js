#!/usr/bin/env node
'use strict';

const fs = require('fs/promises');
const path = require('path');
const http = require('http');

const ROOT = __dirname;
const WEBHOOK_PATH = path.join(ROOT, 'URLBot.txt');
const STATE_PATH = path.join(ROOT, '.alert-bot-state.json');
const BINANCE = 'https://fapi.binance.com';

const CFG = {
  tf: process.env.ALERT_TF || '5m',
  minScore: Number(process.env.ALERT_MIN_SCORE || 14),
  scanMs: Number(process.env.ALERT_SCAN_MS || 60_000),
  dedupeMs: Number(process.env.ALERT_DEDUPE_MS || 10 * 60_000),
  port: Number(process.env.PORT || process.env.ALERT_PORT || 8787),
  dryRun: process.env.DRY_RUN === '1',
  once: process.argv.includes('--once')
};

const COINS = [
  { sym: 'BTCUSDT', label: 'BTC', cat: 'core' },
  { sym: 'ETHUSDT', label: 'ETH', cat: 'core' },
  { sym: 'SOLUSDT', label: 'SOL', cat: 'core' },
  { sym: 'BNBUSDT', label: 'BNB', cat: 'core' },
  { sym: 'XRPUSDT', label: 'XRP', cat: 'core' },
  { sym: 'ADAUSDT', label: 'ADA', cat: 'core' },
  { sym: 'AVAXUSDT', label: 'AVAX', cat: 'l1' },
  { sym: 'SUIUSDT', label: 'SUI', cat: 'l1' },
  { sym: 'APTUSDT', label: 'APT', cat: 'l1' },
  { sym: 'TONUSDT', label: 'TON', cat: 'l1' },
  { sym: 'NEARUSDT', label: 'NEAR', cat: 'l1' },
  { sym: 'INJUSDT', label: 'INJ', cat: 'l1' },
  { sym: 'SEIUSDT', label: 'SEI', cat: 'l1' },
  { sym: 'DOTUSDT', label: 'DOT', cat: 'l1' },
  { sym: 'ATOMUSDT', label: 'ATOM', cat: 'l1' },
  { sym: 'ICPUSDT', label: 'ICP', cat: 'l1' },
  { sym: 'ARBUSDT', label: 'ARB', cat: 'l2' },
  { sym: 'OPUSDT', label: 'OP', cat: 'l2' },
  { sym: 'STRKUSDT', label: 'STRK', cat: 'l2' },
  { sym: 'MANTAUSDT', label: 'MANTA', cat: 'l2' },
  { sym: 'POLUSDT', label: 'POL', cat: 'l2' },
  { sym: 'DOGEUSDT', label: 'DOGE', cat: 'meme' },
  { sym: '1000PEPEUSDT', label: 'PEPE', cat: 'meme' },
  { sym: 'WIFUSDT', label: 'WIF', cat: 'meme' },
  { sym: '1000BONKUSDT', label: 'BONK', cat: 'meme' },
  { sym: 'POPCATUSDT', label: 'POPCAT', cat: 'meme' },
  { sym: 'TRUMPUSDT', label: 'TRUMP', cat: 'meme' },
  { sym: '1000SHIBUSDT', label: 'SHIB', cat: 'meme' },
  { sym: '1000FLOKIUSDT', label: 'FLOKI', cat: 'meme' },
  { sym: 'BOMEUSDT', label: 'BOME', cat: 'meme' },
  { sym: 'NOTUSDT', label: 'NOT', cat: 'meme' },
  { sym: 'LINKUSDT', label: 'LINK', cat: 'defi' },
  { sym: 'UNIUSDT', label: 'UNI', cat: 'defi' },
  { sym: 'AAVEUSDT', label: 'AAVE', cat: 'defi' },
  { sym: 'ONDOUSDT', label: 'ONDO', cat: 'defi' },
  { sym: 'ENAUSDT', label: 'ENA', cat: 'defi' },
  { sym: 'PENDLEUSDT', label: 'PENDLE', cat: 'defi' },
  { sym: 'RUNEUSDT', label: 'RUNE', cat: 'defi' },
  { sym: 'FETUSDT', label: 'FET', cat: 'defi' },
  { sym: 'RENDERUSDT', label: 'RNDR', cat: 'defi' },
  { sym: 'JUPUSDT', label: 'JUP', cat: 'defi' },
  { sym: 'WLDUSDT', label: 'WLD', cat: 'ai' },
  { sym: 'TAOUSDT', label: 'TAO', cat: 'ai' },
  { sym: 'TIAUSDT', label: 'TIA', cat: 'modular' },
  { sym: 'PYTHUSDT', label: 'PYTH', cat: 'oracle' },
  { sym: 'LTCUSDT', label: 'LTC', cat: 'major' },
  { sym: 'BCHUSDT', label: 'BCH', cat: 'major' },
  { sym: 'ORDIUSDT', label: 'ORDI', cat: 'major' },
  { sym: 'ETCUSDT', label: 'ETC', cat: 'major' },
  { sym: 'FILUSDT', label: 'FIL', cat: 'major' },
  { sym: 'PAXGUSDT', label: 'PAXG', cat: 'gold' }
];

const bot = {
  running: false,
  scanning: false,
  startedAt: Date.now(),
  lastScanAt: 0,
  nextScanAt: 0,
  lastError: '',
  lastMessage: '',
  lastHits: [],
  lastSent: {},
  totalScans: 0,
  totalAlerts: 0,
  webhookLoaded: false
};

function fP(n, max = 6) {
  if (!Number.isFinite(n)) return '-';
  if (Math.abs(n) >= 1000) return n.toFixed(2);
  if (Math.abs(n) >= 1) return n.toFixed(4);
  return n.toFixed(max);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function readState() {
  try {
    const parsed = JSON.parse(await fs.readFile(STATE_PATH, 'utf8'));
    if (parsed && typeof parsed.lastSent === 'object') bot.lastSent = parsed.lastSent;
  } catch (_) {}
}

async function writeState() {
  const data = JSON.stringify({ lastSent: bot.lastSent, updatedAt: Date.now() }, null, 2);
  await fs.writeFile(STATE_PATH, data);
}

async function readWebhook() {
  const envUrl = (process.env.DISCORD_WEBHOOK || '').trim();
  if (/^https:\/\/discord\.com\/api\/webhooks\//.test(envUrl)) {
    bot.webhookLoaded = true;
    return envUrl;
  }
  const raw = await fs.readFile(WEBHOOK_PATH, 'utf8');
  const url = raw.trim().split(/\s+/).find(v => /^https:\/\/discord\.com\/api\/webhooks\//.test(v));
  if (!url) throw new Error('Set DISCORD_WEBHOOK or put a Discord webhook URL in URLBot.txt');
  bot.webhookLoaded = true;
  return url;
}

async function fetchJson(url, opts) {
  const res = await fetch(url, opts);
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 160)}`);
  return JSON.parse(text);
}

async function fetchCandles(sym) {
  const qs = new URLSearchParams({ symbol: sym, interval: CFG.tf, limit: '160' });
  const rows = await fetchJson(`${BINANCE}/fapi/v1/klines?${qs}`);
  return rows.map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
}

function calcEMA(d, p) {
  const k = 2 / (p + 1);
  let e = d[0];
  return d.map((v, i) => i === 0 ? e : (e = v * k + e * (1 - k)));
}

function calcRSI(c, p = 14) {
  if (c.length < p + 1) return 50;
  let ag = 0, al = 0;
  for (let i = 1; i <= p; i++) {
    const d = c[i] - c[i - 1];
    d > 0 ? ag += d : al += Math.abs(d);
  }
  ag /= p;
  al /= p;
  for (let i = p + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    ag = (ag * (p - 1) + (d > 0 ? d : 0)) / p;
    al = (al * (p - 1) + (d < 0 ? Math.abs(d) : 0)) / p;
  }
  return al === 0 ? 100 : 100 - (100 / (1 + ag / al));
}

function calcMACD(c, f = 12, sl = 26, sig = 9) {
  const ef = calcEMA(c, f), es = calcEMA(c, sl);
  const macd = ef.map((v, i) => v - es[i]);
  const signal = calcEMA(macd, sig);
  return { macd, signal, hist: macd.map((v, i) => v - signal[i]) };
}

function calcBB(c, p = 20, m = 2) {
  return c.map((_, i) => {
    if (i < p - 1) return null;
    const sl = c.slice(i - p + 1, i + 1);
    const mid = sl.reduce((a, b) => a + b, 0) / p;
    const std = Math.sqrt(sl.reduce((a, b) => a + (b - mid) ** 2, 0) / p);
    return { mid, upper: mid + m * std, lower: mid - m * std };
  });
}

function calcStoch(candles, kp = 14, dp = 3) {
  const k = candles.map((_, i) => {
    if (i < kp - 1) return 50;
    const sl = candles.slice(i - kp + 1, i + 1);
    const hi = Math.max(...sl.map(c => c.h)), lo = Math.min(...sl.map(c => c.l));
    return hi === lo ? 50 : ((candles[i].c - lo) / (hi - lo)) * 100;
  });
  return { k, d: calcEMA(k, dp) };
}

function calcATR(candles, p = 14) {
  if (candles.length < p + 1) return 0;
  const trs = candles.map((c, i) => i === 0 ? c.h - c.l : Math.max(c.h - c.l, Math.abs(c.h - candles[i - 1].c), Math.abs(c.l - candles[i - 1].c)));
  let atr = trs.slice(1, p + 1).reduce((a, b) => a + b, 0) / p;
  for (let i = p + 1; i < trs.length; i++) atr = (atr * (p - 1) + trs[i]) / p;
  return atr;
}

function calcVWAP(candles, p = 20) {
  const r = candles.slice(-p);
  let pv = 0, v = 0;
  r.forEach(c => {
    const tp = (c.h + c.l + c.c) / 3;
    pv += tp * c.v;
    v += c.v;
  });
  return v ? pv / v : candles[candles.length - 1]?.c || 0;
}

function calcADX(candles, p = 14) {
  if (candles.length < p + 2) return { adx: 0, plus: 0, minus: 0 };
  const trs = [], pdm = [], mdm = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i], pr = candles[i - 1];
    const up = c.h - pr.h, down = pr.l - c.l;
    trs.push(Math.max(c.h - c.l, Math.abs(c.h - pr.c), Math.abs(c.l - pr.c)));
    pdm.push(up > down && up > 0 ? up : 0);
    mdm.push(down > up && down > 0 ? down : 0);
  }
  let tr = trs.slice(0, p).reduce((a, b) => a + b, 0);
  let plus = pdm.slice(0, p).reduce((a, b) => a + b, 0);
  let minus = mdm.slice(0, p).reduce((a, b) => a + b, 0);
  const dx = [];
  for (let i = p; i < trs.length; i++) {
    tr = tr - tr / p + trs[i];
    plus = plus - plus / p + pdm[i];
    minus = minus - minus / p + mdm[i];
    const pdi = tr ? 100 * (plus / tr) : 0, mdi = tr ? 100 * (minus / tr) : 0;
    dx.push((pdi + mdi) ? 100 * Math.abs(pdi - mdi) / (pdi + mdi) : 0);
  }
  const adx = dx.length ? dx.slice(-p).reduce((a, b) => a + b, 0) / Math.min(p, dx.length) : 0;
  return { adx, plus: tr ? 100 * (plus / tr) : 0, minus: tr ? 100 * (minus / tr) : 0 };
}

function calcCCI(candles, p = 20) {
  if (candles.length < p) return 0;
  const tps = candles.slice(-p).map(c => (c.h + c.l + c.c) / 3);
  const ma = tps.reduce((a, b) => a + b, 0) / p;
  const md = tps.reduce((a, b) => a + Math.abs(b - ma), 0) / p;
  return md ? (tps[tps.length - 1] - ma) / (0.015 * md) : 0;
}

function calcMFI(candles, p = 14) {
  if (candles.length < p + 1) return 50;
  let pos = 0, neg = 0;
  for (let i = candles.length - p; i < candles.length; i++) {
    const tp = (candles[i].h + candles[i].l + candles[i].c) / 3;
    const pp = (candles[i - 1].h + candles[i - 1].l + candles[i - 1].c) / 3;
    const mf = tp * candles[i].v;
    if (tp > pp) pos += mf;
    else if (tp < pp) neg += mf;
  }
  return neg === 0 ? 100 : 100 - (100 / (1 + pos / neg));
}

function calcDonchian(candles, p = 20) {
  if (candles.length < p + 1) return { hi: 0, lo: 0, mid: 0 };
  const r = candles.slice(-p - 1, -1);
  const hi = Math.max(...r.map(c => c.h)), lo = Math.min(...r.map(c => c.l));
  return { hi, lo, mid: (hi + lo) / 2 };
}

function detectOB(candles) {
  if (candles.length < 8) return null;
  const r = candles.slice(-25);
  for (let i = r.length - 1; i >= 4; i--) {
    let run = 0, j = i;
    while (j >= 0 && r[j].c > r[j].o) { run++; j--; }
    if (run >= 3 && j >= 0 && r[j].c < r[j].o) return { type: 'bull', hi: r[j].h, lo: r[j].l };
    run = 0;
    j = i;
    while (j >= 0 && r[j].c < r[j].o) { run++; j--; }
    if (run >= 3 && j >= 0 && r[j].c > r[j].o) return { type: 'bear', hi: r[j].h, lo: r[j].l };
  }
  return null;
}

function detectPattern(candles) {
  if (candles.length < 2) return null;
  const c = candles[candles.length - 1], p = candles[candles.length - 2];
  const cB = Math.abs(c.c - c.o), pB = Math.abs(p.c - p.o);
  const cU = c.c > c.o, pU = p.c > p.o;
  const cLo = Math.min(c.o, c.c) - c.l, cHi = c.h - Math.max(c.o, c.c);
  if (cU && !pU && c.c >= p.o && c.o <= p.c && cB > pB * 0.8) return 'BULL_ENG';
  if (!cU && pU && c.c <= p.o && c.o >= p.c && cB > pB * 0.8) return 'BEAR_ENG';
  if (cLo > cB * 1.8 && cHi < cB * 0.6) return 'HAMMER';
  if (cHi > cB * 1.8 && cLo < cB * 0.6) return 'SHOOT';
  return null;
}

function trendStr(candles) {
  if (candles.length < 12) return 'NEUTRAL';
  const r = candles.slice(-12);
  const h1 = Math.max(...r.slice(0, 6).map(c => c.h)), h2 = Math.max(...r.slice(6).map(c => c.h));
  const l1 = Math.min(...r.slice(0, 6).map(c => c.l)), l2 = Math.min(...r.slice(6).map(c => c.l));
  if (h2 > h1 && l2 > l1) return 'UPTREND';
  if (h2 < h1 && l2 < l1) return 'DOWNTREND';
  return 'NEUTRAL';
}

function detectSignal(candles) {
  if (candles.length < 55) return { type: 'NEUTRAL', score: 0, total: 20, indicators: [] };
  const closes = candles.map(c => c.c);
  const e9 = calcEMA(closes, 9), e21 = calcEMA(closes, 21), e50 = calcEMA(closes, 50);
  const rsi = calcRSI(closes, 14);
  const { macd, signal: ms, hist } = calcMACD(closes);
  const bb = calcBB(closes, 20, 2);
  const { k: sk, d: sd } = calcStoch(candles, 14, 3);
  const pat = detectPattern(candles);
  const tr = trendStr(candles);
  const ob = detectOB(candles);
  const vwap = calcVWAP(candles, 20);
  const adx = calcADX(candles, 14);
  const cci = calcCCI(candles, 20);
  const mfi = calcMFI(candles, 14);
  const mfiPrev = calcMFI(candles.slice(0, -1), 14);
  const don = calcDonchian(candles, 20);
  const E9 = e9[e9.length - 1], E21 = e21[e21.length - 1], E50 = e50[e50.length - 1];
  const pr = closes[closes.length - 1], prP = closes[closes.length - 2];
  const bbL = bb[bb.length - 1];
  const K = sk[sk.length - 1], D = sd[sd.length - 1], Kp = sk[sk.length - 2], Dp = sd[sd.length - 2];
  const mN = macd[macd.length - 1], sN = ms[ms.length - 1], hN = hist[hist.length - 1], hP = hist[hist.length - 2];
  const obIn = ob && pr >= ob.lo && pr <= ob.hi;

  const I = [];
  const eBull = E9 > E21 && E21 > E50, eBear = E9 < E21 && E21 < E50;
  I.push({ name: 'EMA', bull: eBull ? 2 : 0, bear: eBear ? 2 : 0, pts: 2 });
  const rBull = rsi > 55 && rsi < 80, rBear = rsi < 45 && rsi > 20;
  I.push({ name: 'RSI', bull: rBull ? 2 : 0, bear: rBear ? 2 : 0, pts: 2 });
  const pAb = pr > E9 && pr > E21 && pr > E50, pBl = pr < E9 && pr < E21 && pr < E50;
  I.push({ name: 'Price', bull: pAb ? 1 : 0, bear: pBl ? 1 : 0, pts: 1 });
  const mBull = mN > sN && hN > hP, mBear = mN < sN && hN < hP;
  I.push({ name: 'MACD', bull: mBull ? 2 : 0, bear: mBear ? 2 : 0, pts: 2 });
  const vols = candles.map(c => c.v), avgV = vols.slice(-21, -1).reduce((a, b) => a + b, 0) / 20;
  const vAb = vols[vols.length - 1] > avgV;
  I.push({ name: 'Volume', bull: vAb && pr >= prP ? 1 : 0, bear: vAb && pr < prP ? 1 : 0, pts: 1 });
  I.push({ name: 'BB', bull: bbL && pr > bbL.mid ? 1 : 0, bear: bbL && pr < bbL.mid ? 1 : 0, pts: 1 });
  I.push({ name: 'Stoch', bull: K > D && Kp <= Dp && K < 80 ? 1 : 0, bear: K < D && Kp >= Dp && K > 20 ? 1 : 0, pts: 1 });
  I.push({ name: 'Pattern', bull: pat === 'BULL_ENG' || pat === 'HAMMER' ? 1 : 0, bear: pat === 'BEAR_ENG' || pat === 'SHOOT' ? 1 : 0, pts: 1 });
  I.push({ name: 'Trend', bull: tr === 'UPTREND' ? 1 : 0, bear: tr === 'DOWNTREND' ? 1 : 0, pts: 1 });
  I.push({ name: 'OB Zone', bull: ob && ob.type === 'bull' && obIn ? 2 : 0, bear: ob && ob.type === 'bear' && obIn ? 2 : 0, pts: 2 });
  I.push({ name: 'VWAP', bull: pr > vwap && vwap > E21 ? 1 : 0, bear: pr < vwap && vwap < E21 ? 1 : 0, pts: 1 });
  I.push({ name: 'ADX', bull: adx.adx > 20 && adx.plus > adx.minus ? 2 : 0, bear: adx.adx > 20 && adx.minus > adx.plus ? 2 : 0, pts: 2 });
  I.push({ name: 'CCI', bull: cci > 100 ? 1 : 0, bear: cci < -100 ? 1 : 0, pts: 1 });
  I.push({ name: 'MFI', bull: mfi > 50 && mfi < 85 && mfi > mfiPrev ? 1 : 0, bear: mfi < 50 && mfi > 15 && mfi < mfiPrev ? 1 : 0, pts: 1 });
  I.push({ name: 'Donch', bull: pr > don.hi ? 1 : 0, bear: pr < don.lo ? 1 : 0, pts: 1 });

  const bullTotal = I.reduce((s, i) => s + i.bull, 0);
  const bearTotal = I.reduce((s, i) => s + i.bear, 0);
  let type = 'NEUTRAL', score = 0;
  if (bullTotal >= 6 && bullTotal > bearTotal) {
    type = 'LONG';
    score = bullTotal;
  } else if (bearTotal >= 6 && bearTotal > bullTotal) {
    type = 'SHORT';
    score = bearTotal;
  }
  const strength = score >= 17 ? 'Very Strong' : score >= 13 ? 'Strong' : score >= 9 ? 'Moderate' : score >= 6 ? 'Weak' : 'None';
  return { type, score, total: 20, bullTotal, bearTotal, strength, indicators: I, rsi, atr: calcATR(candles, 14) };
}

function hitLine(hit) {
  return `${hit.type.padEnd(5)} ${hit.sym.padEnd(14)} ${fP(hit.price).padStart(12)} ${String(hit.score + '/20').padEnd(6)} ${hit.strength.padEnd(11)} [${hit.cat}]`;
}

function buildDiscordMessage(hits, sendable) {
  const lines = sendable.slice(0, 20).map(hitLine);
  return [
    'DISCORD QUERY ALERT - ALL COINS / ALL CHAINS',
    `TF: ${CFG.tf} | Min score: ${CFG.minScore}/20 | Found: ${hits.length} | Sent: ${sendable.length}`,
    `Time: ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Bangkok' })} Asia/Bangkok`,
    '',
    ...lines
  ].join('\n');
}

async function sendDiscord(msg) {
  if (CFG.dryRun) {
    console.log('\n[DRY_RUN] Discord message:\n' + msg + '\n');
    return;
  }
  const webhook = await readWebhook();
  const content = '```text\n' + msg.slice(0, 1800) + '\n```';
  await fetchJson(webhook, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'Binance Futures Alert', content })
  });
}

async function scanOnce(manual = false) {
  if (bot.scanning) return bot.lastHits;
  bot.scanning = true;
  bot.lastError = '';
  bot.lastScanAt = Date.now();
  bot.nextScanAt = bot.lastScanAt + CFG.scanMs;
  bot.totalScans++;
  const hits = [];
  try {
    for (const coin of COINS) {
      try {
        const candles = await fetchCandles(coin.sym);
        const sig = detectSignal(candles);
        const score = sig.type === 'LONG' ? sig.bullTotal : sig.type === 'SHORT' ? sig.bearTotal : 0;
        const price = candles[candles.length - 1]?.c || 0;
        if (sig.type !== 'NEUTRAL' && score >= CFG.minScore) {
          hits.push({ sym: coin.sym, label: coin.label, cat: coin.cat, type: sig.type, score, strength: sig.strength, price, time: Date.now() });
        }
        await sleep(80);
      } catch (err) {
        console.warn(`[scan] ${coin.sym}: ${err.message}`);
      }
    }
    hits.sort((a, b) => b.score - a.score);
    const now = Date.now();
    const sendable = manual ? hits : hits.filter(hit => {
      const key = `${hit.sym}:${hit.type}`;
      if (now - (bot.lastSent[key] || 0) < CFG.dedupeMs) return false;
      bot.lastSent[key] = now;
      return true;
    });
    bot.lastHits = hits;
    if (sendable.length) {
      const msg = buildDiscordMessage(hits, sendable);
      await sendDiscord(msg);
      bot.lastMessage = msg;
      bot.totalAlerts += sendable.length;
      await writeState();
    } else {
      bot.lastMessage = hits.length ? `Found ${hits.length}, but all are inside dedupe window.` : `No match >= ${CFG.minScore}/20 on ${CFG.tf}.`;
    }
    return hits;
  } catch (err) {
    bot.lastError = err.message;
    throw err;
  } finally {
    bot.scanning = false;
  }
}

function json(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

function page() {
  const rows = bot.lastHits.slice(0, 30).map(h => `
    <tr class="${h.type.toLowerCase()}">
      <td>${h.type}</td><td>${h.sym}</td><td>${h.cat}</td><td>${fP(h.price)}</td><td>${h.score}/20</td><td>${h.strength}</td>
    </tr>`).join('');
  const scanText = bot.lastScanAt ? new Date(bot.lastScanAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }) : '-';
  const nextText = bot.nextScanAt ? new Date(bot.nextScanAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }) : '-';
  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="20">
<title>Binance Alert Bot</title>
<style>
:root{color-scheme:dark;--bg:#0f141d;--panel:#171d28;--line:#283244;--text:#eef3ff;--muted:#8f9bb0;--green:#26a69a;--red:#ef5350;--yellow:#f0b90b}
*{box-sizing:border-box}body{margin:0;font-family:Arial,Helvetica,sans-serif;background:var(--bg);color:var(--text)}
main{width:min(1060px,100%);margin:0 auto;padding:20px}.top{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;flex-wrap:wrap}
h1{margin:0 0 8px;font-size:26px}.muted{color:var(--muted)}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:18px 0}
.box{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:14px}.k{color:var(--muted);font-size:12px}.v{font-size:20px;font-weight:700;margin-top:4px}
.ok{color:var(--green)}.bad{color:var(--red)}button{background:var(--yellow);border:0;border-radius:6px;padding:10px 14px;font-weight:700;color:#121212;cursor:pointer}
table{width:100%;border-collapse:collapse;background:var(--panel);border:1px solid var(--line);border-radius:8px;overflow:hidden}th,td{text-align:left;padding:10px;border-bottom:1px solid var(--line);font-size:14px}th{color:var(--muted);font-size:12px;text-transform:uppercase}.long td:first-child{color:var(--green);font-weight:700}.short td:first-child{color:var(--red);font-weight:700}
pre{white-space:pre-wrap;background:#0b1018;border:1px solid var(--line);border-radius:8px;padding:12px;overflow:auto}
@media(max-width:720px){main{padding:14px}.grid{grid-template-columns:repeat(2,minmax(0,1fr))}th:nth-child(3),td:nth-child(3){display:none}}
</style>
</head>
<body>
<main>
  <div class="top">
    <div>
      <h1>Binance Discord Alert Bot</h1>
      <div class="muted">สแกนทุกเหรียญทุก chain จาก watchlist เดิม และแจ้งเข้า Discord จาก URLBot.txt</div>
    </div>
    <button onclick="fetch('/scan',{method:'POST'}).then(()=>location.reload())">Scan Now</button>
  </div>
  <section class="grid">
    <div class="box"><div class="k">Status</div><div class="v ${bot.lastError ? 'bad' : 'ok'}">${bot.scanning ? 'Scanning' : bot.running ? 'Running' : 'Stopped'}</div></div>
    <div class="box"><div class="k">Timeframe</div><div class="v">${CFG.tf}</div></div>
    <div class="box"><div class="k">Min Score</div><div class="v">${CFG.minScore}/20</div></div>
    <div class="box"><div class="k">Matches</div><div class="v">${bot.lastHits.length}</div></div>
    <div class="box"><div class="k">Last Scan</div><div class="v">${scanText}</div></div>
    <div class="box"><div class="k">Next Scan</div><div class="v">${nextText}</div></div>
    <div class="box"><div class="k">Total Scans</div><div class="v">${bot.totalScans}</div></div>
    <div class="box"><div class="k">Total Alerts</div><div class="v">${bot.totalAlerts}</div></div>
  </section>
  ${bot.lastError ? `<div class="box bad">Error: ${bot.lastError}</div>` : ''}
  <h2>Latest Matches</h2>
  <table><thead><tr><th>Side</th><th>Symbol</th><th>Category</th><th>Price</th><th>Score</th><th>Strength</th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="muted">ยังไม่มีสัญญาณที่ผ่านเกณฑ์</td></tr>'}</tbody></table>
  <h2>Last Message</h2>
  <pre>${bot.lastMessage || '-'}</pre>
</main>
</body>
</html>`;
}

function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      if (req.url === '/health') return json(res, 200, { ok: !bot.lastError, scanning: bot.scanning, lastError: bot.lastError });
      if (req.url === '/status') return json(res, 200, { cfg: CFG, bot: { ...bot, lastSent: undefined } });
      if (req.url === '/scan' && req.method === 'POST') {
        scanOnce(true).catch(err => console.error('[manual scan]', err));
        return json(res, 202, { ok: true, scanning: true });
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(page());
    } catch (err) {
      json(res, 500, { ok: false, error: err.message });
    }
  });
  server.listen(CFG.port, '0.0.0.0', () => {
    console.log(`Alert status server: http://localhost:${CFG.port}`);
  });
}

async function main() {
  await readState();
  try {
    if (!CFG.dryRun) await readWebhook();
  } catch (err) {
    bot.lastError = err.message;
    console.error(err.message);
  }
  if (CFG.once) {
    await scanOnce(true);
    return;
  }
  bot.running = true;
  startServer();
  scanOnce(false).catch(err => console.error('[scan]', err));
  setInterval(() => scanOnce(false).catch(err => console.error('[scan]', err)), CFG.scanMs);
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
