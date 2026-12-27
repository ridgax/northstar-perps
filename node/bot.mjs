// Northstar Perps — live paper perps bot for predicted-perps-week-01 (Node 22+, stdlib only).
// Strategy: cross-sectional momentum rotation over BTC/ETH/SOL perpetuals.
// Every run ranks the three by 24h momentum (Hyperliquid hourly candles, public, no key),
// goes long the strongest (8% of equity), shorts the weakest (4%) only if its momentum is
// negative, and flattens the middle. Small sizing is deliberate: scoring is MPPM(gamma=10),
// which heavily penalizes variance and drawdown, and one liquidation floors the entry.
// Orders are market, asset_class "crypto", time_in_force "gtc", tagged mf1.<commit8>.<n>.
// Required env: CT_API_KEY, RACE_COMMIT8. Optional: PREDICTED_API_URL, ONCE=1,
// POLL_INTERVAL_SEC (default 21600 = 6h), LONG_FRAC (0.08), SHORT_FRAC (0.04).

const COMMIT8_RE = /^[0-9a-f]{8}$/i;
const SYMBOLS = ['BTC-PERP.HYPERLIQUID', 'ETH-PERP.HYPERLIQUID', 'SOL-PERP.HYPERLIQUID'];
const COIN = (s) => s.replace('-PERP.HYPERLIQUID', '');

function requiredEnv(name) {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

async function apiJson(baseUrl, apiKey, path, init = {}) {
  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}${path}`, {
    ...init,
    signal: AbortSignal.timeout(60_000),
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
      ...(init.headers ?? {}),
    },
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${body.slice(0, 400)}`);
  return JSON.parse(body);
}

async function momentum24h(coin) {
  const end = Date.now();
  let res;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await fetch('https://api.hyperliquid.xyz/info', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        type: 'candleSnapshot',
        req: { coin, interval: '1h', startTime: end - 30 * 3600_000, endTime: end },
      }),
    });
    if (res.ok) break;
    if (res.status !== 429) throw new Error(`Hyperliquid HTTP ${res.status} for ${coin}`);
    await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
  }
  if (!res.ok) throw new Error(`Hyperliquid HTTP ${res.status} for ${coin}`);
  const candles = await res.json();
  if (!Array.isArray(candles) || candles.length < 25) throw new Error(`Not enough candles for ${coin}`);
  const last = Number(candles[candles.length - 1].c);
  const dayAgo = Number(candles[candles.length - 25].c);
  const fast = candles.slice(-4).reduce((a, c) => a + Number(c.c), 0) / 4;
  const slow = candles.slice(-12).reduce((a, c) => a + Number(c.c), 0) / 12;
  return { price: last, mom: last / dayAgo - 1, trend: fast / slow - 1 };
}

async function step(state) {
  const [account, posList] = await Promise.all([
    apiJson(state.baseUrl, state.apiKey, '/v1/account'),
    apiJson(state.baseUrl, state.apiKey, '/v1/positions'),
  ]);
  const equity = Number(account.equity ?? account.cash ?? 0);
  if (!Number.isFinite(equity) || equity <= 0) throw new Error('Account equity unavailable');
  const positions = new Map(
    (posList.items ?? [])
      .filter((p) => SYMBOLS.includes(String(p.symbol)))
      .map((p) => [String(p.symbol), { qty: Number(p.qty ?? 0), qtyText: String(p.qty ?? '0') }]),
  );

  const signals = [];
  for (const symbol of SYMBOLS) {
    const s = await momentum24h(COIN(symbol));
    signals.push({ symbol, ...s, score: s.mom + 0.5 * s.trend });
    console.log(`${symbol} price=${s.price} mom24h=${(s.mom * 100).toFixed(2)}% trend=${(s.trend * 100).toFixed(2)}%`);
  }
  signals.sort((a, b) => b.score - a.score);
  const targets = new Map(SYMBOLS.map((s) => [s, 0]));
  targets.set(signals[0].symbol, equity * state.longFrac);
  if (signals[2].mom < 0) targets.set(signals[2].symbol, -equity * state.shortFrac);

  let fills = 0;
  for (const { symbol, price } of signals) {
    const pos = positions.get(symbol) ?? { qty: 0, qtyText: '0' };
    const current = pos.qty * price;
    const delta = targets.get(symbol) - current;
    if (Math.abs(delta) < equity * 0.004) continue;
    state.seq += 1;
    const clientOrderId = `mf1.${state.commit8}.${state.seq}`;
    const order =
      delta > 0
        ? { client_order_id: clientOrderId, symbol, asset_class: 'crypto', side: 'buy', type: 'market', notional: delta.toFixed(2), time_in_force: 'gtc' }
        : {
            client_order_id: clientOrderId,
            symbol,
            asset_class: 'crypto',
            side: 'sell',
            type: 'market',
            ...(targets.get(symbol) === 0 && pos.qty > 0
              ? { qty: pos.qtyText }
              : { notional: Math.abs(delta).toFixed(2) }),
            time_in_force: 'gtc',
          };
    try {
      const accepted = await apiJson(state.baseUrl, state.apiKey, '/v1/orders', {
        method: 'POST',
        body: JSON.stringify(order),
      });
      const filled = Number(accepted.order?.filled_qty ?? 0);
      if (filled > 0) fills += 1;
      console.log(
        `${order.side} ${order.notional ? '$' + order.notional : order.qty} ${symbol} id=${clientOrderId} status=${accepted.order?.status} filled_qty=${accepted.order?.filled_qty}`,
      );
    } catch (err) {
      console.error(`${symbol} order refused: ${err.message}`);
    }
  }
  console.log(`cycle done equity=${equity} fills_this_cycle=${fills}`);
  return fills;
}

async function main() {
  const state = {
    baseUrl: process.env.PREDICTED_API_URL?.trim() || process.env.CT_API_URL?.trim() || 'https://api.predicted.gg',
    apiKey: requiredEnv('CT_API_KEY'),
    commit8: requiredEnv('RACE_COMMIT8').toLowerCase(),
    longFrac: Math.min(0.2, Math.max(0.01, Number(process.env.LONG_FRAC ?? '0.08'))),
    shortFrac: Math.min(0.1, Math.max(0, Number(process.env.SHORT_FRAC ?? '0.04'))),
    seq: Math.floor(Date.now() / 1000),
  };
  if (!COMMIT8_RE.test(state.commit8)) throw new Error('RACE_COMMIT8 must be 8 hex chars');
  const pollSec = Math.max(60, Number(process.env.POLL_INTERVAL_SEC) || 21600);
  console.log(`Northstar Perps bot commit8=${state.commit8} long=${state.longFrac} short=${state.shortFrac} poll=${pollSec}s`);
  while (true) {
    try {
      await step(state);
    } catch (err) {
      console.error(`cycle error: ${err.message}`);
    }
    if (process.env.ONCE === '1') break;
    await new Promise((r) => setTimeout(r, pollSec * 1000));
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
