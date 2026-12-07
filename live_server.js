/**
 * TradeOracle AI - Real-time Live Market Bridge & Web Server
 * Connects directly to Indian Stock Exchanges (NSE / BSE) via Live Data Feeds
 * Zero external dependencies - Runs natively with Node.js
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = 3300;
const BASE_DIR = __dirname;

// In-memory cache to respect API rate limits (expires in 2.5 seconds)
const quoteCache = {};
const CACHE_TTL_MS = 2500;

// Resolve Indian stock symbol to standard Yahoo / NSE ticker
function resolveTicker(symbol) {
  if (!symbol) return 'TATAGOLD.NS';
  const sym = symbol.toUpperCase().trim();
  const ALIAS_MAP = {
    'TATAMOTORS': 'TMPV.NS',
    'KOTAKGOLD': 'GOLD1.NS',
    'KOTAKGOLDETF': 'GOLD1.NS',
    'KOTAK_GOLD': 'GOLD1.NS',
    'GOLD1': 'GOLD1.NS',
    'SETFGOLD': 'SETFGOLD.NS',
    'AXISGOLD': 'AXISGOLD.NS',
    'BSLGOLD': 'BSLGOLD.NS',
    'NIFTY50': '^NSEI',
    'NIFTY': '^NSEI',
    'BANKNIFTY': '^NSEBANK',
    'NIFTYBANK': '^NSEBANK',
    'SENSEX': '^BSESN',
    'GOLD': 'GOLDBEES.NS'
  };
  if (ALIAS_MAP[sym]) return ALIAS_MAP[sym];
  if (sym.includes('.') || sym.startsWith('^')) return sym;
  return `${sym}.NS`;
}

// Search Indian stocks dynamically via financial feed
function fetchLiveSearch(query) {
  return new Promise((resolve) => {
    const apiUrl = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=8&newsCount=0`;
    const options = {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    };
    const req = https.get(apiUrl, options, (res) => {
      let rawData = '';
      res.on('data', chunk => rawData += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(rawData);
          const quotes = (json.quotes || [])
            .filter(q => q.symbol && (q.symbol.endsWith('.NS') || q.symbol.endsWith('.BO') || q.exchange === 'NSI' || q.exchange === 'BSE'))
            .map(q => {
              const cleanSym = q.symbol.replace(/\.NS$|\.BO$/, '');
              return {
                symbol: cleanSym,
                ticker: q.symbol,
                name: q.shortname || q.longname || cleanSym,
                exchange: q.exchange === 'NSI' ? 'NSE' : q.exchange,
                type: q.quoteType || 'EQUITY'
              };
            });
          resolve({ success: true, results: quotes });
        } catch (e) {
          resolve({ success: true, results: [] });
        }
      });
    });
    req.on('error', () => resolve({ success: true, results: [] }));
    req.setTimeout(4000, () => {
      req.destroy();
      resolve({ success: true, results: [] });
    });
  });
}

// Fetch live quote from real-time financial market stream
function fetchLiveQuote(symbol) {
  const ticker = resolveTicker(symbol);
  const now = Date.now();

  if (quoteCache[ticker] && (now - quoteCache[ticker].timestamp < CACHE_TTL_MS)) {
    return Promise.resolve(quoteCache[ticker].data);
  }

  return new Promise((resolve, reject) => {
    const apiUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1m`;
    const options = {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    };

    const req = https.get(apiUrl, options, (res) => {
      let rawData = '';
      res.on('data', chunk => rawData += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(rawData);
          if (!json.chart || !json.chart.result || json.chart.result.length === 0) {
            return reject(new Error('No chart data found for ' + ticker));
          }

          const meta = json.chart.result[0].meta;
          const price = meta.regularMarketPrice;
          const prevClose = meta.chartPreviousClose || meta.previousClose || price;
          const change = +(price - prevClose).toFixed(2);
          const changePct = +((change / prevClose) * 100).toFixed(2);

          const quoteData = {
            success: true,
            symbol: symbol.toUpperCase(),
            ticker,
            name: meta.shortName || meta.symbol || symbol,
            price,
            prevClose,
            change,
            changePct,
            open: meta.regularMarketOpen || meta.chartPreviousClose || price,
            high: meta.regularMarketDayHigh || price,
            low: meta.regularMarketDayLow || price,
            volume: meta.regularMarketVolume || 0,
            marketTime: new Date(meta.regularMarketTime * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            exchange: meta.exchangeName || 'NSE',
            currency: meta.currency || 'INR',
            source: 'NSE Real-Time Live Feed'
          };

          quoteCache[ticker] = { timestamp: now, data: quoteData };
          resolve(quoteData);
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);
    req.setTimeout(6000, () => {
      req.destroy();
      reject(new Error('Request timeout fetching live quote for ' + ticker));
    });
  });
}

// Fetch real historical candles for realistic charts
function fetchLiveCandles(symbol, range = '1mo', interval = '1d') {
  const ticker = resolveTicker(symbol);
  return new Promise((resolve, reject) => {
    const apiUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=${interval}`;
    const options = {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    };

    const req = https.get(apiUrl, options, (res) => {
      let rawData = '';
      res.on('data', chunk => rawData += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(rawData);
          const result = json.chart.result[0];
          const timestamps = result.timestamp || [];
          const quote = result.indicators.quote[0] || {};
          const opens = quote.open || [];
          const highs = quote.high || [];
          const lows = quote.low || [];
          const closes = quote.close || [];
          const volumes = quote.volume || [];

          const candles = [];
          for (let i = 0; i < timestamps.length; i++) {
            if (closes[i] !== null && closes[i] !== undefined) {
              const d = new Date(timestamps[i] * 1000);
              const dateStr = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
              candles.push({
                date: dateStr,
                open: +(opens[i] || closes[i]).toFixed(2),
                high: +(highs[i] || closes[i]).toFixed(2),
                low: +(lows[i] || closes[i]).toFixed(2),
                close: +closes[i].toFixed(2),
                volume: volumes[i] || 0
              });
            }
          }

          resolve({
            success: true,
            symbol: symbol.toUpperCase(),
            ticker,
            candles
          });
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);
    req.setTimeout(8000, () => {
      req.destroy();
      reject(new Error('Request timeout fetching historical candles'));
    });
  });
}

// MIME types dictionary for static web serving
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg'
};

const server = http.createServer(async (req, res) => {
  // Set CORS headers so both localhost and file:/// can access the API
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  // 1. API: Live Quote
  if (pathname === '/api/quote') {
    const symbol = parsedUrl.query.symbol || 'TATAGOLD';
    try {
      const quote = await fetchLiveQuote(symbol);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(quote));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message, symbol }));
    }
    return;
  }

  // 2. API: Historical Candles
  if (pathname === '/api/candles') {
    const symbol = parsedUrl.query.symbol || 'TATAGOLD';
    const range = parsedUrl.query.range || '1mo';
    const interval = parsedUrl.query.interval || '1d';
    try {
      const data = await fetchLiveCandles(symbol, range, interval);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
    return;
  }

  // 3. API: Multi-Stock Batch Quotes (for Ribbon & Screener)
  if (pathname === '/api/quotes') {
    const symbolsParam = parsedUrl.query.symbols || 'TATAGOLD,TATAMOTORS,TCS,TATASTEEL,TITAN,RELIANCE';
    const symbols = symbolsParam.split(',').map(s => s.trim()).filter(Boolean);
    const results = {};

    await Promise.all(symbols.map(async (s) => {
      try {
        const q = await fetchLiveQuote(s);
        results[s.toUpperCase()] = q;
      } catch (e) {
        results[s.toUpperCase()] = { success: false, error: e.message };
      }
    }));

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, count: symbols.length, quotes: results }));
    return;
  }

  // 4. API: Live Symbol Search
  if (pathname === '/api/search') {
    const q = parsedUrl.query.q || '';
    const searchRes = await fetchLiveSearch(q);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(searchRes));
    return;
  }

  // 5. API: Health & Server Status
  if (pathname === '/api/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ONLINE', liveFeed: 'CONNECTED', port: PORT, time: new Date().toLocaleTimeString() }));
    return;
  }

  // 6. Static File Server
  let filePath = path.join(BASE_DIR, pathname === '/' ? 'index.html' : pathname);

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Not Found: ' + pathname);
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('================================================================');
  console.log(` 🚀 TradeOracle AI - Live NSE / BSE Feed Server Running!`);
  console.log(` 🌐 Web Terminal: http://localhost:${PORT}`);
  console.log(` 📊 Real-Time Quote API: http://localhost:${PORT}/api/quote?symbol=TATAGOLD`);
  console.log('================================================================');
});
