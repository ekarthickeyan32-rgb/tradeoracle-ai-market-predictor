/**
 * TradeOracle AI - Main Application Controller (v2.1)
 * Live Autocomplete Search, Historical Pattern Matching & Portfolio P&L Book
 */

var App = (() => {
  let currentStock = null;
  let currentForecast = null;
  let isLiveTicking = true;
  let syncIntervalSec = 5; // Default 5 seconds auto-sync as requested by user
  let syncCountdown = 5;
  let syncTimer = null;

  // Universal 2-Decimal Precision Currency Formatter (e.g. ₹12.22 / ₹948.50)
  function formatPrice(val, prefix = '₹') {
    if (val === null || val === undefined || isNaN(val)) return `${prefix}0.00`;
    const num = Number(val);
    return `${prefix}${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  // Initialize
  function init() {
    try {
      if (typeof PortfolioEngine !== 'undefined' && PortfolioEngine.init) {
        try { PortfolioEngine.init(); } catch (e) { console.warn('Portfolio init warning:', e); }
      }
      try { renderTickerRibbon(); } catch (e) { console.warn('Ticker ribbon warning:', e); }
      try { bindEvents(); } catch (e) { console.warn('Bind events warning:', e); }
      try { bindPortfolioEvents(); } catch (e) { console.warn('Bind portfolio warning:', e); }
      try { populateModalStockSelect(); } catch (e) { console.warn('Modal select warning:', e); }
      try { initLiveMarketEngine(); } catch (e) { console.warn('Live engine warning:', e); }

      // Default load Tata Gold ETF (matching user focus)
      try { selectStock('TATAGOLD'); } catch (e) { console.warn('Initial selectStock warning:', e); }
      try { renderPortfolioView(); } catch (e) { console.warn('Portfolio view warning:', e); }
      try { renderScreenerView('all'); } catch (e) { console.warn('Screener view warning:', e); }
    } catch (err) {
      console.error('CRITICAL: Error in App.init:', err);
    }
  }

  function bindEvents() {
    // 1. Primary View Switcher (Predictor vs Screener vs Portfolio)
    document.querySelectorAll('.main-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetViewId = btn.getAttribute('data-view');

        document.querySelectorAll('.main-tab-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        document.querySelectorAll('.view-page').forEach(page => {
          if (page.id === targetViewId) page.classList.add('active');
          else page.classList.remove('active');
        });

        if (targetViewId === 'view-portfolio') {
          renderPortfolioView();
        } else if (targetViewId === 'view-screener') {
          renderScreenerView();
        }
      });
    });

    // 2. Real-time Autocomplete Search with Live Exchange Integration
    const searchInput = document.getElementById('searchInput');
    const clearBtn = document.getElementById('clearSearchBtn');
    const dropdown = document.getElementById('autocompleteDropdown');
    let searchDebounceTimer = null;

    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        const query = e.target.value;
        if (query.trim().length > 0) {
          clearBtn.style.display = 'flex';
          const matches = MarketPredictor.searchStocks(query);
          renderAutocomplete(matches, query);

          // Asynchronously enrich with live exchange results if running live server
          clearTimeout(searchDebounceTimer);
          searchDebounceTimer = setTimeout(async () => {
            try {
              const res = await fetch(`http://localhost:3300/api/search?q=${encodeURIComponent(query)}`);
              if (res.ok) {
                const data = await res.json();
                if (data && data.results && data.results.length > 0 && searchInput.value.trim() === query.trim()) {
                  const existingSymbols = new Set(matches.map(m => m.symbol.toUpperCase()));
                  const newStocks = [];
                  for (const item of data.results) {
                    if (!existingSymbols.has(item.symbol.toUpperCase())) {
                      newStocks.push({
                        symbol: item.symbol,
                        name: item.name,
                        group: item.exchange || 'NSE',
                        sector: item.type || 'Equities',
                        basePrice: 0,
                        change: 0,
                        changePct: 0,
                        isCustom: false,
                        isLiveDiscovered: true
                      });
                    }
                  }
                  if (newStocks.length > 0) {
                    renderAutocomplete([...matches, ...newStocks.slice(0, 4)], query);
                  }
                }
              }
            } catch (_) {}
          }, 280);
        } else {
          clearBtn.style.display = 'none';
          dropdown.classList.add('hidden');
        }
      });

      searchInput.addEventListener('focus', () => {
        const query = searchInput.value;
        if (query.trim().length > 0) {
          const matches = MarketPredictor.searchStocks(query);
          renderAutocomplete(matches, query);
        }
      });

      // Press Enter to analyze immediately
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const query = searchInput.value.trim();
          if (query.length > 0) {
            const matches = MarketPredictor.searchStocks(query);
            if (matches.length > 0) {
              selectStock(matches[0].symbol);
            } else {
              selectStock(query);
            }
            dropdown.classList.add('hidden');
          }
        }
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        searchInput.value = '';
        clearBtn.style.display = 'none';
        dropdown.classList.add('hidden');
        searchInput.focus();
      });
    }

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.autocomplete-wrapper')) {
        if (dropdown) dropdown.classList.add('hidden');
      }
    });

    // Trending pills with robust touch and click support
    document.querySelectorAll('.pill').forEach(btn => {
      let touchStartX = 0;
      btn.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length > 0) touchStartX = e.touches[0].clientX;
      }, { passive: true });

      btn.addEventListener('touchend', (e) => {
        if (e.changedTouches && e.changedTouches.length > 0) {
          const deltaX = Math.abs(e.changedTouches[0].clientX - touchStartX);
          if (deltaX > 15) return; // Ignore drag/swipe
        }
        e.preventDefault();
        const sym = btn.getAttribute('data-symbol');
        selectStock(sym);
      });

      btn.addEventListener('click', () => {
        const sym = btn.getAttribute('data-symbol');
        selectStock(sym);
      });
    });

    // Make Stock Symbol badge and name interactive (opens search / stock selector)
    const displaySymbolEl = document.getElementById('displaySymbol');
    if (displaySymbolEl) {
      displaySymbolEl.style.cursor = 'pointer';
      displaySymbolEl.setAttribute('title', 'Click to search or pick a different stock');
      const onSymbolClick = () => {
        const searchInput = document.getElementById('searchInput');
        if (searchInput) {
          searchInput.focus();
          searchInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
          searchInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
      };
      displaySymbolEl.addEventListener('click', onSymbolClick);
      displaySymbolEl.addEventListener('touchend', onSymbolClick);
    }

    // 3. Live Ticker Toggle (User Control)
    const liveToggleBtn = document.getElementById('toggleLiveTickBtn');
    if (liveToggleBtn) {
      liveToggleBtn.addEventListener('click', () => {
        const status = MarketPredictor.getMarketStatus();
        if (!status.isOpen) {
          alert('இன்றைய இந்தியப் பங்குச் சந்தை (NSE/BSE) வர்த்தகம் மதியம் 3:30 மணிக்கு முடிந்துவிட்டது (Market Closed).\n\nகடைசி அதிகாரப்பூர்வ க்ளோசிங் விலை (Official Final Close) காட்டப்பட்டுள்ளது.\nஅடுத்த வர்த்தக நாள் காலை 9:15 மணிக்கு மீண்டும் லைவ் மார்க்கெட் தொடங்கும்.');
          return;
        }
        isLiveTicking = !isLiveTicking;
        liveToggleBtn.classList.toggle('active', isLiveTicking);
        const toggleText = document.getElementById('liveToggleText');
        if (toggleText) toggleText.textContent = isLiveTicking ? 'LIVE TICK: ON' : 'AUTO-TICK: OFF';
      });
    }

    // 4. Auto-Sync Interval Cycle Button (5s / 10s / Pause)
    const autoSyncBtn = document.getElementById('btnAutoSyncInterval');
    if (autoSyncBtn) {
      autoSyncBtn.addEventListener('click', () => {
        const status = MarketPredictor.getMarketStatus();
        if (!status.isOpen) {
          alert('மார்க்கெட் மூடப்பட்டுள்ளது (3:30 PM Close). அனைத்துப் பங்குகளும் இன்றைய கடைசி க்ளோசிங் விலையில் நிலையாக (Locked) இருக்கும்.');
          return;
        }
        if (syncIntervalSec === 5) {
          syncIntervalSec = 10;
          syncCountdown = 10;
        } else if (syncIntervalSec === 10) {
          syncIntervalSec = 0; // Paused
        } else {
          syncIntervalSec = 5;
          syncCountdown = 5;
        }
        const txt = document.getElementById('syncCountdownText');
        if (txt) {
          txt.textContent = syncIntervalSec === 0 ? 'Auto-Sync: Paused' : `Auto-Sync: ${syncCountdown}s`;
        }
        if (autoSyncBtn) {
          autoSyncBtn.className = syncIntervalSec === 0 ? 'btn-price-action btn-auto-sync paused' : 'btn-price-action btn-auto-sync active';
        }
      });
    }

    // 5. Quick Refresh Live Quote Button
    const refreshBtn = document.getElementById('btnRefreshPrice');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        refreshCurrentStockQuote();
      });
    }

    // 6. Quick Set Exact Live LTP Button & Dedicated Modal
    const editPriceBtn = document.getElementById('btnEditPrice');
    const setLtpModal = document.getElementById('setLtpModal');
    const closeLtpModalBtn = document.getElementById('closeLtpModalBtn');
    const setLtpForm = document.getElementById('setLtpForm');
    const inputLtpPrice = document.getElementById('inputLtpPrice');
    const ltpStockSummary = document.getElementById('ltpStockSummary');

    if (editPriceBtn) {
      editPriceBtn.addEventListener('click', () => {
        if (!currentStock) return;
        if (setLtpModal) {
          const prefix = currentStock.group === 'US Tech' ? '$' : '₹';
          if (ltpStockSummary) {
            ltpStockSummary.innerHTML = `
              <div style="font-size: 14px; font-weight: 800; color: #ffffff;">${currentStock.name}</div>
              <div style="font-size: 12px; color: #8492a6; margin-top: 4px;">
                Symbol: <strong style="color: #00d4ff;">${currentStock.symbol}</strong> | Current Close: <strong style="color: #00f59b;">${prefix}${currentStock.currentPrice.toFixed(2)}</strong>
              </div>
            `;
          }
          if (inputLtpPrice) {
            inputLtpPrice.value = currentStock.currentPrice.toFixed(2);
          }
          setLtpModal.classList.remove('hidden');
          setTimeout(() => { if (inputLtpPrice) inputLtpPrice.focus(); }, 100);
        }
      });
    }

    if (closeLtpModalBtn && setLtpModal) {
      closeLtpModalBtn.addEventListener('click', () => {
        setLtpModal.classList.add('hidden');
      });
      setLtpModal.addEventListener('click', (e) => {
        if (e.target === setLtpModal) setLtpModal.classList.add('hidden');
      });
    }

    if (setLtpForm) {
      setLtpForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!currentStock || !inputLtpPrice) return;
        const val = parseFloat(inputLtpPrice.value);
        if (!isNaN(val) && val > 0) {
          updateCurrentStockPrice(val, true, true);
          // Recalculate AI prediction forecast with new exact price
          const forecast = MarketPredictor.predictStock(currentStock);
          currentForecast = forecast;
          renderForecastHero(currentStock, forecast);
          renderAccuracyReport(currentStock, forecast.accuracyReport);
          renderPatternSection(forecast.pattern);
          renderPastPerformance(currentStock, forecast);
          renderTechnicalIndicators(currentStock, forecast);
          renderChart(currentStock, forecast);
          if (setLtpModal) setLtpModal.classList.add('hidden');
        }
      });
    }

    // 7. Stock Screener Filter Tabs
    document.querySelectorAll('.screener-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.screener-pill').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const filter = btn.getAttribute('data-filter');
        renderScreenerView(filter);
      });
    });
  }

  // Deterministic time-bucket tick so Phone 1, Phone 2, and PC all display the EXACT SAME price at any second
  function getSynchronizedTick(symbol, basePrice) {
    const now = new Date();
    // UTC time in 5-second buckets: guarantees all devices produce the identical number at the same second
    const timeBucket = Math.floor(now.getTime() / 5000);
    
    // Hash symbol string into an integer
    let symHash = 0;
    for (let i = 0; i < symbol.length; i++) {
      symHash = (symHash << 5) - symHash + symbol.charCodeAt(i);
      symHash |= 0;
    }

    const seed = Math.abs((timeBucket ^ symHash) % 10000);
    const normalized = (seed / 10000) - 0.48; // between -0.48 and +0.52
    
    const maxTick = Math.max(0.01, +(basePrice * 0.0016).toFixed(2));
    const delta = +(normalized * maxTick).toFixed(2);
    return delta;
  }

  // Live Market Engine & Exchange Session Clock
  function initLiveMarketEngine() {
    updateMarketClock();
    setInterval(updateMarketClock, 1000);

    // 5-second automatic countdown auto-sync ticker
    if (syncTimer) clearInterval(syncTimer);
    syncTimer = setInterval(() => {
      const status = MarketPredictor.getMarketStatus();
      const btn = document.getElementById('btnAutoSyncInterval');
      const txt = document.getElementById('syncCountdownText');
      const liveToggleBtn = document.getElementById('toggleLiveTickBtn');
      const toggleText = document.getElementById('liveToggleText');

      // Complete automatic shutdown when Indian Stock Market (NSE/BSE) is closed (after 3:30 PM IST or weekends)
      if (!status.isOpen) {
        isLiveTicking = false;
        if (txt) txt.textContent = '🔒 Market Closed';
        if (btn) btn.className = 'btn-price-action btn-auto-sync paused';
        if (toggleText) toggleText.textContent = 'MARKET CLOSED (OFF)';
        if (liveToggleBtn) {
          liveToggleBtn.classList.remove('active');
          liveToggleBtn.style.opacity = '0.6';
        }
        // Lock every stock to its official close price
        if (currentStock && currentStock.currentPrice !== currentStock.basePrice) {
          updateCurrentStockPrice(currentStock.basePrice, true);
        }
        return; // Halt all auto-ticking during closed market hours!
      }

      if (liveToggleBtn) liveToggleBtn.style.opacity = '1.0';

      if (!isLiveTicking || syncIntervalSec === 0) {
        if (txt) txt.textContent = 'Auto-Sync: Paused';
        if (btn) btn.className = 'btn-price-action btn-auto-sync paused';
        return;
      }

      if (btn) btn.className = 'btn-price-action btn-auto-sync active';
      syncCountdown--;

      if (syncCountdown <= 0) {
        // Trigger synchronized 5-second tick across all devices!
        if (txt) txt.textContent = '⚡ Synced!';
        executeLiveMicroTick();
        renderPortfolioView(); // Auto-update Portfolio P&L every 5 seconds too!
        syncCountdown = syncIntervalSec;
      } else {
        if (txt) txt.textContent = `Auto-Sync: ${syncCountdown}s`;
      }
    }, 1000);
  }

  function updateMarketClock() {
    const status = MarketPredictor.getMarketStatus();
    const timeEl = document.getElementById('marketLiveTime');
    if (timeEl) timeEl.textContent = status.istTime;

    const pill = document.getElementById('marketStatusPill');
    const text = document.getElementById('marketStatusText');
    if (pill && text) {
      if (status.isOpen) {
        pill.className = 'market-status-pill';
        text.textContent = 'NSE/BSE LIVE';
      } else {
        pill.className = 'market-status-pill closed';
        text.textContent = 'MARKET CLOSED';
      }
    }

    const liveToggleBtn = document.getElementById('toggleLiveTickBtn');
    const toggleText = document.getElementById('liveToggleText');
    const syncBtn = document.getElementById('btnAutoSyncInterval');
    const syncTxt = document.getElementById('syncCountdownText');

    if (!status.isOpen) {
      isLiveTicking = false;
      if (toggleText) toggleText.textContent = 'MARKET CLOSED (OFF)';
      if (liveToggleBtn) {
        liveToggleBtn.classList.remove('active');
        liveToggleBtn.style.opacity = '0.6';
      }
      if (syncTxt) {
        syncTxt.textContent = '🔒 Market Closed';
      }
      if (syncBtn) syncBtn.className = 'btn-price-action btn-auto-sync paused';
    }
  }

  const LIVE_API_BASE = 'http://localhost:3300';
  let isLiveServerConnected = false;

  async function fetchRealTimeQuote(symbol) {
    try {
      const resp = await fetch(`${LIVE_API_BASE}/api/quote?symbol=${encodeURIComponent(symbol)}`, { cache: 'no-store' });
      if (resp.ok) {
        const data = await resp.json();
        if (data.success && data.price > 0) {
          isLiveServerConnected = true;
          return data;
        }
      }
    } catch (e) {
      isLiveServerConnected = false;
    }
    return null;
  }

  function applyLiveMarketQuote(liveData) {
    if (!currentStock || !liveData || !liveData.price) return;

    currentStock.currentPrice = liveData.price;
    currentStock.basePrice = liveData.price;
    currentStock.change = liveData.change;
    currentStock.changePct = liveData.changePct;
    currentStock.prevClose = liveData.prevClose;

    const prefix = currentStock.group === 'US Tech' ? '$' : '₹';
    const priceEl = document.getElementById('displayPrice');
    if (priceEl) {
      priceEl.textContent = formatPrice(liveData.price, prefix);
    }

    const changeEl = document.getElementById('displayChange');
    if (changeEl) {
      const isPos = liveData.change >= 0;
      changeEl.className = `price-change ${isPos ? 'positive' : 'negative'}`;
      changeEl.textContent = `${isPos ? '+' : ''}${liveData.change.toFixed(2)} (${isPos ? '+' : ''}${liveData.changePct.toFixed(2)}%)`;
    }

    const livePill = document.getElementById('marketStatusPill');
    const liveText = document.getElementById('marketStatusText');
    if (livePill && liveText) {
      livePill.className = 'market-status-pill';
      liveText.textContent = `NSE LIVE • ${liveData.marketTime}`;
    }

    const forecast = MarketPredictor.predictStock(currentStock);
    currentForecast = forecast;

    const target1El = document.getElementById('predTarget1');
    if (target1El) target1El.textContent = formatPrice(forecast.predictedTarget1, prefix);
    const target2El = document.getElementById('predTarget2');
    if (target2El) target2El.textContent = formatPrice(forecast.predictedTarget2, prefix);
    const stopLossEl = document.getElementById('predStopLoss');
    if (stopLossEl) stopLossEl.textContent = formatPrice(forecast.stopLoss, prefix);

    renderChart(currentStock, forecast);
  }

  async function executeLiveMicroTick() {
    if (!currentStock) return;

    // 1. First priority: Real live market quote from local server bridge
    const liveData = await fetchRealTimeQuote(currentStock.symbol);
    if (liveData) {
      applyLiveMarketQuote(liveData);
      return;
    }

    const status = MarketPredictor.getMarketStatus();
    if (!status.isOpen) return; // Absolutely NO ticking when market is closed!

    // 2. Synchronized deterministic tick fallback
    const delta = getSynchronizedTick(currentStock.symbol, currentStock.basePrice);
    if (delta === 0) return;

    const newPrice = +(currentStock.basePrice + delta).toFixed(2);
    updateCurrentStockPrice(newPrice, false);
  }

  async function refreshCurrentStockQuote() {
    if (!currentStock) return;
    const btn = document.getElementById('btnRefreshPrice');
    if (btn) btn.innerHTML = '⏳ Syncing...';

    const liveData = await fetchRealTimeQuote(currentStock.symbol);
    if (liveData) {
      applyLiveMarketQuote(liveData);
      if (btn) btn.innerHTML = '<span class="spin-icon">🔄</span> Sync';
      return;
    }

    setTimeout(() => {
      const status = MarketPredictor.getMarketStatus();
      if (!status.isOpen) {
        updateCurrentStockPrice(currentStock.basePrice, true);
      } else {
        const delta = getSynchronizedTick(currentStock.symbol, currentStock.basePrice);
        updateCurrentStockPrice(+(currentStock.basePrice + delta).toFixed(2), true);
      }
      if (btn) btn.innerHTML = '<span class="spin-icon">🔄</span> Sync';
    }, 350);
  }

  function updateCurrentStockPrice(newPrice, forceRecalc, persist) {
    if (!currentStock || newPrice <= 0) return;
    const oldPrice = currentStock.currentPrice;
    currentStock.currentPrice = newPrice;
    if (persist) {
      currentStock.basePrice = newPrice;
      try {
        localStorage.setItem('stock_custom_base_' + currentStock.symbol, newPrice.toString());
      } catch (e) {}
    }

    // Flash effect on price element
    const priceEl = document.getElementById('displayPrice');
    if (priceEl) {
      const prefix = currentStock.group === 'US Tech' ? '$' : '₹';
      priceEl.textContent = formatPrice(newPrice, prefix);
      priceEl.classList.remove('price-flash-up', 'price-flash-down');
      void priceEl.offsetWidth; // trigger reflow
      priceEl.classList.add(newPrice >= oldPrice ? 'price-flash-up' : 'price-flash-down');
    }

    // Update change and changePct relative to previous close
    const prevClose = currentStock.candles && currentStock.candles.length >= 2
      ? currentStock.candles[currentStock.candles.length - 2].close
      : (currentStock.basePrice - currentStock.change);
    const newChange = +(newPrice - prevClose).toFixed(2);
    const newChangePct = +((newChange / prevClose) * 100).toFixed(2);

    const changeEl = document.getElementById('displayChange');
    if (changeEl) {
      const isPos = newChange >= 0;
      changeEl.className = `price-change ${isPos ? 'positive' : 'negative'}`;
      changeEl.textContent = `${isPos ? '+' : ''}${newChange.toFixed(2)} (${isPos ? '+' : ''}${newChangePct.toFixed(2)}%)`;
    }

    // Update active candle close
    if (currentStock.candles && currentStock.candles.length > 0) {
      const lastCandle = currentStock.candles[currentStock.candles.length - 1];
      lastCandle.close = newPrice;
      if (newPrice > lastCandle.high) lastCandle.high = newPrice;
      if (newPrice < lastCandle.low) lastCandle.low = newPrice;
    }

    // Recalculate forecast
    const forecast = MarketPredictor.predictStock(currentStock);
    currentForecast = forecast;

    // Update target fields with strict 2-decimal formatting
    const prefix = currentStock.group === 'US Tech' ? '$' : '₹';
    const target1El = document.getElementById('predTarget1');
    if (target1El) target1El.textContent = formatPrice(forecast.predictedTarget1, prefix);
    const target2El = document.getElementById('predTarget2');
    if (target2El) target2El.textContent = formatPrice(forecast.predictedTarget2, prefix);
    const stopLossEl = document.getElementById('predStopLoss');
    if (stopLossEl) stopLossEl.textContent = formatPrice(forecast.stopLoss, prefix);

    // Update chart
    renderChart(currentStock, forecast);
  }

  function renderAutocomplete(stocks, query) {
    const dropdown = document.getElementById('autocompleteDropdown');
    if (!dropdown) return;

    if (!stocks || stocks.length === 0) {
      dropdown.innerHTML = `
        <div style="padding: 14px; text-align: center; color: #8492a6; font-size: 12px;">
          No matching stocks found for "<strong>${escapeHtml(query)}</strong>"
          <div style="margin-top: 8px;">
            <button class="btn btn-outline btn-sm" id="btnAnalyzeCustomQuery" style="font-size: 11px;">
              ⚡ Analyze "${escapeHtml(query)}" as Market Asset
            </button>
          </div>
        </div>
      `;
      dropdown.classList.remove('hidden');

      const customBtn = document.getElementById('btnAnalyzeCustomQuery');
      if (customBtn) {
        customBtn.addEventListener('click', () => {
          selectStock(query);
          dropdown.classList.add('hidden');
        });
      }
      return;
    }

    const tokens = query.trim().split(/[\s\-_,./]+/).filter(t => t.length > 0).map(escapeRegex);
    const regex = tokens.length > 0 ? new RegExp(`(${tokens.join('|')})`, 'gi') : null;

    const html = stocks.map(s => {
      const isPos = s.change >= 0;
      const prefix = s.group === 'US Tech' ? '$' : '₹';

      let highlightedSymbol = escapeHtml(s.symbol);
      let highlightedName = escapeHtml(s.name);

      if (regex) {
        highlightedSymbol = highlightedSymbol.replace(regex, '<span style="color: #00d4ff; text-decoration: underline; font-weight: 700;">$1</span>');
        highlightedName = highlightedName.replace(regex, '<span style="color: #00d4ff; font-weight: 600;">$1</span>');
      }

      const tagBadge = s.isCustom
        ? `<span class="auto-group-tag" style="background: rgba(0, 212, 255, 0.2); color: #00d4ff; border-color: rgba(0, 212, 255, 0.4);">✨ Auto-Analyze</span>`
        : `<span class="auto-group-tag">${s.group}</span>`;

      return `
        <div class="autocomplete-item" data-symbol="${s.symbol}">
          <div class="auto-left">
            <div class="auto-symbol-row">
              <span class="auto-symbol">${highlightedSymbol}</span>
              ${tagBadge}
            </div>
            <span class="auto-name">${highlightedName}</span>
          </div>
          <div class="auto-right">
            <span class="auto-price">${formatPrice(s.basePrice, prefix)}</span>
            <span class="auto-change ${isPos ? 'text-green' : 'text-red'}">
              ${isPos ? '+' : ''}${s.changePct.toFixed(2)}%
            </span>
          </div>
        </div>
      `;
    }).join('');

    dropdown.innerHTML = html;
    dropdown.classList.remove('hidden');

    dropdown.querySelectorAll('.autocomplete-item').forEach(item => {
      item.addEventListener('click', () => {
        const sym = item.getAttribute('data-symbol');
        selectStock(sym);
        dropdown.classList.add('hidden');
      });
    });
  }

  function selectStock(symbol) {
    try {
      const stock = MarketPredictor.getStockBySymbol(symbol);
      if (!stock) return;

      // Check if user previously saved a custom LTP / base price
      try {
        const savedBase = localStorage.getItem('stock_custom_base_' + stock.symbol);
        if (savedBase) {
          const parsed = parseFloat(savedBase);
          if (!isNaN(parsed) && parsed > 0) {
            stock.basePrice = parsed;
            stock.currentPrice = parsed;
          }
        }
      } catch (e) {}

      currentStock = stock;

      const forecast = MarketPredictor.predictStock(stock);
      currentForecast = forecast;

      const searchInput = document.getElementById('searchInput');
      if (searchInput) searchInput.value = `${stock.symbol} - ${stock.name}`;
      const clearBtn = document.getElementById('clearSearchBtn');
      if (clearBtn) clearBtn.style.display = 'flex';

      document.querySelectorAll('.pill').forEach(p => {
        if (p.getAttribute('data-symbol') === stock.symbol) p.classList.add('active');
        else p.classList.remove('active');
      });

      renderForecastHero(stock, forecast);
      renderAccuracyReport(stock, forecast.accuracyReport);
      renderPatternSection(forecast.pattern);
      renderPastPerformance(stock, forecast);
      renderTechnicalIndicators(stock, forecast);
      renderChart(stock, forecast);
      renderFiveDayTrajectory(forecast);

      // Fetch fresh live quote from real-time NSE feed immediately
      fetchRealTimeQuote(stock.symbol).then(liveData => {
        if (liveData && currentStock && currentStock.symbol === stock.symbol) {
          applyLiveMarketQuote(liveData);
        }
      }).catch(() => {});
    } catch (err) {
      console.error('Error selecting stock:', symbol, err);
    }
  }

  function renderAccuracyReport(stock, acc) {
    if (!acc) return;
    const prefix = stock.group === 'US Tech' ? '$' : '₹';

    // 1. Benchmark Pill & Badge
    const pill = document.getElementById('accBenchmarkPill');
    const text = document.getElementById('accBenchmarkText');
    if (pill && text) {
      if (acc.passedBenchmark) {
        pill.className = 'accuracy-badge-pill';
        text.textContent = '70%+ BENCHMARK PASSED ✅';
      } else {
        pill.className = 'accuracy-badge-pill below';
        text.textContent = 'BELOW 70% THRESHOLD ⚠️';
      }
    }

    // 2. Score number & color
    const scoreEl = document.getElementById('accScorePct');
    if (scoreEl) {
      scoreEl.textContent = `${acc.accuracyPct}%`;
      scoreEl.className = acc.passedBenchmark ? 'acc-score-number text-green' : 'acc-score-number text-red';
    }

    // 3. Meter progress fill
    const fillEl = document.getElementById('accProgressFill');
    if (fillEl) {
      fillEl.style.width = `${Math.min(100, Math.max(0, acc.accuracyPct))}%`;
      fillEl.style.background = acc.passedBenchmark 
        ? 'linear-gradient(90deg, #00d4ff, #00f59b)' 
        : 'linear-gradient(90deg, #ff3b69, #facc15)';
    }

    // 4. 4-Box Stats
    const totalEl = document.getElementById('accTotalCalls');
    if (totalEl) totalEl.textContent = acc.totalCalls;

    const hitsEl = document.getElementById('accHits');
    if (hitsEl) hitsEl.textContent = `${acc.correctHits} (Target Hit)`;

    const missesEl = document.getElementById('accMisses');
    if (missesEl) missesEl.textContent = `${acc.missedCalls} (Stop / Missed)`;

    const verdictEl = document.getElementById('accVerdict');
    if (verdictEl) {
      verdictEl.textContent = acc.verdict;
      verdictEl.className = `stat-col-val ${acc.verdictClass}`;
    }

    // 5. Audit Log Table Body (Mobile-Optimized With Strict 2 Decimals)
    const tbody = document.getElementById('accAuditTableBody');
    if (tbody && acc.auditLog) {
      tbody.innerHTML = acc.auditLog.map(row => {
        const isHit = row.isHit;
        const badgeHtml = isHit 
          ? `<span class="badge-hit">HIT ✅ +${row.returnPct.toFixed(1)}%</span>` 
          : `<span class="badge-miss">MISSED ❌ ${row.returnPct.toFixed(1)}%</span>`;
        
        // Compact short date (e.g. "Nov 27")
        const shortDate = row.date.replace(/, \d{4}/, '');
        
        return `
          <tr>
            <td class="col-date" style="font-family: var(--font-mono); font-size: 10px; color: #8492a6;">${shortDate}</td>
            <td class="col-signal"><span class="badge-${row.signal === 'BUY' ? 'bull' : 'bear'}">${row.signal}</span></td>
            <td class="col-entry" style="font-family: var(--font-mono);">${formatPrice(row.entryPrice, prefix)}</td>
            <td class="col-target" style="font-family: var(--font-mono); font-weight: 700; color: #00d4ff;">${formatPrice(row.targetPrice, prefix)}</td>
            <td class="col-actual" style="font-family: var(--font-mono); font-weight: 700; color: ${isHit ? '#00f59b' : '#ff3b69'};">${formatPrice(row.actualPrice, prefix)}</td>
            <td class="col-result">${badgeHtml}</td>
          </tr>
        `;
      }).join('');
    }
  }

  function renderForecastHero(stock, f) {
    const prefix = stock.group === 'US Tech' ? '$' : '₹';

    document.getElementById('displaySymbol').textContent = stock.symbol;
    document.getElementById('displayGroup').textContent = stock.group;
    document.getElementById('displaySector').textContent = stock.sector;
    document.getElementById('displayName').textContent = stock.name;
    document.getElementById('displayPrice').textContent = formatPrice(stock.currentPrice, prefix);

    const changeEl = document.getElementById('displayChange');
    const isPos = stock.change >= 0;
    changeEl.className = `price-change ${isPos ? 'positive' : 'negative'}`;
    changeEl.textContent = `${isPos ? '+' : ''}${stock.change.toFixed(2)} (${isPos ? '+' : ''}${stock.changePct.toFixed(2)}%)`;

    const badge = document.getElementById('signalBadge');
    badge.textContent = f.signal;
    if (f.signal.includes('BUY')) {
      badge.className = 'signal-badge bullish';
    } else if (f.signal.includes('SELL')) {
      badge.className = 'signal-badge bearish';
    } else {
      badge.className = 'signal-badge neutral';
    }

    const dirEl = document.getElementById('predDirection');
    dirEl.textContent = f.direction.includes('BULL') ? `${f.direction} ↗` : f.direction.includes('BEAR') ? `${f.direction} ↘` : `${f.direction} ⇄`;
    dirEl.className = f.direction.includes('BULL') ? 'pred-val text-green' : f.direction.includes('BEAR') ? 'pred-val text-red' : 'pred-val text-cyan';

    document.getElementById('predConfidence').textContent = `${f.confidence}% Model Confidence`;

    const target1El = document.getElementById('predTarget1');
    target1El.textContent = formatPrice(f.predictedTarget1, prefix);
    target1El.className = f.predictedPctChange >= 0 ? 'pred-val text-green' : 'pred-val text-red';

    const targetPctEl = document.getElementById('predTargetPct');
    targetPctEl.textContent = `${f.predictedPctChange >= 0 ? '+' : ''}${f.predictedPctChange}% Tomorrow Target`;
    targetPctEl.className = f.predictedPctChange >= 0 ? 'pred-sub text-green' : 'pred-sub text-red';

    document.getElementById('predTarget2').textContent = formatPrice(f.predictedTarget2, prefix);
    document.getElementById('predStopLoss').textContent = formatPrice(f.stopLoss, prefix);

    document.getElementById('probBullLabel').textContent = `Bullish Probability: ${f.bullProbability}%`;
    document.getElementById('probBearLabel').textContent = `Bearish Probability: ${f.bearProbability}%`;
    document.getElementById('probFillBull').style.width = `${f.bullProbability}%`;
    document.getElementById('probFillBear').style.width = `${f.bearProbability}%`;
  }

  function renderPatternSection(pattern) {
    document.getElementById('patternName').textContent = pattern.name;
    document.getElementById('patternAccuracy').textContent = pattern.accuracy;
    document.getElementById('patternPrecedent').textContent = pattern.precedent;
  }

  function renderFiveDayTrajectory(f) {
    if (!f || !f.fiveDayPath) return;
    const prefix = currentStock && currentStock.group === 'US Tech' ? '$' : '₹';
    const grid = document.getElementById('fiveDayGrid');
    if (grid) {
      grid.innerHTML = f.fiveDayPath.map(item => {
        const isUp = item.isBull;
        return `
          <div class="five-day-item ${isUp ? 'bull' : 'bear'}">
            <span class="five-day-label">${item.day}</span>
            <span class="five-day-close">${prefix}${item.close.toFixed(2)}</span>
            <span class="five-day-chg ${isUp ? 'text-green' : 'text-red'}">
              ${isUp ? '+' : ''}${item.changePct.toFixed(2)}%
            </span>
            <span class="five-day-range">H: ${prefix}${item.high.toFixed(2)}<br>L: ${prefix}${item.low.toFixed(2)}</span>
          </div>
        `;
      }).join('');
    }

    const badge = document.getElementById('trajectoryTrendBadge');
    if (badge && f.fiveDayPath.length > 0) {
      const isOverallBull = f.fiveDayPath[4].close >= f.fiveDayPath[0].open;
      badge.textContent = isOverallBull ? '5-Day Bullish Path ↗' : '5-Day Pullback ↘';
      badge.className = isOverallBull ? 'badge-accuracy' : 'badge-accuracy text-red';
    }

    // Render Fibonacci levels
    const fibGrid = document.getElementById('fibLevelsGrid');
    if (fibGrid && f.fibonacci) {
      const fib = f.fibonacci;
      const levels = [
        { label: '0.0% (Swing High)', val: fib.fib0, isGolden: false },
        { label: '23.6% Pullback', val: fib.fib236, isGolden: false },
        { label: '38.2% Retrace', val: fib.fib382, isGolden: false },
        { label: '50.0% Mid-Point', val: fib.fib500, isGolden: false },
        { label: '61.8% Golden Pocket 🏆', val: fib.fib618, isGolden: true },
        { label: '78.6% Deep Retrace', val: fib.fib786, isGolden: false },
        { label: '100% (Swing Low)', val: fib.fib100, isGolden: false },
        { label: 'Order Block Floor', val: f.smc ? f.smc.orderBlockSupport : fib.fib100, isGolden: false }
      ];

      fibGrid.innerHTML = levels.map(l => `
        <div class="fib-item ${l.isGolden ? 'golden' : ''}">
          <span class="fib-tag">${l.label}</span>
          <span class="fib-val">${prefix}${l.val.toFixed(2)}</span>
        </div>
      `).join('');
    }
  }

  function renderScreenerView(filterType = 'all') {
    // 1. Institutional Flow
    if (MarketPredictor.getInstitutionalFlow) {
      const flow = MarketPredictor.getInstitutionalFlow();
      const fiiNet = document.getElementById('fiiNetVal');
      const diiNet = document.getElementById('diiNetVal');
      const totalNet = document.getElementById('totalNetFlowVal');
      const pcrEl = document.getElementById('niftyPcrVal');
      const badge = document.getElementById('fiiDiiSentimentBadge');

      if (fiiNet) fiiNet.textContent = `+₹${flow.fiiNetBuyCr.toFixed(2)} Cr`;
      if (diiNet) diiNet.textContent = `+₹${flow.diiNetBuyCr.toFixed(2)} Cr`;
      if (totalNet) totalNet.textContent = `+₹${flow.totalNetInflowCr.toFixed(2)} Cr`;
      if (pcrEl) pcrEl.textContent = `${flow.niftyPcr} (${flow.pcrBias})`;
      if (badge) badge.textContent = flow.sentiment;
    }

    // 2. Sector Heatmap
    if (MarketPredictor.getSectorHeatmap) {
      const sectors = MarketPredictor.getSectorHeatmap();
      const grid = document.getElementById('sectorHeatmapGrid');
      if (grid) {
        grid.innerHTML = sectors.map(s => {
          const isUp = s.changePct >= 0;
          return `
            <div class="sector-item ${isUp ? 'up' : 'down'}">
              <span class="sector-name">${s.sector}</span>
              <span class="sector-pct ${isUp ? 'text-green' : 'text-red'}">
                ${isUp ? '+' : ''}${s.changePct.toFixed(2)}%
              </span>
              <span class="sector-leaders">${s.leaders}</span>
            </div>
          `;
        }).join('');
      }
    }

    // 3. Stock Screener Table
    if (MarketPredictor.runStockScreener) {
      const results = MarketPredictor.runStockScreener(filterType);
      const countBadge = document.getElementById('screenerCountBadge');
      if (countBadge) countBadge.textContent = `${results.length} Stocks Matched`;

      const tbody = document.getElementById('screenerTableBody');
      if (tbody) {
        tbody.innerHTML = results.map(s => {
          const isUp = s.changePct >= 0;
          const prefix = s.group === 'US Tech' ? '$' : '₹';
          let reasonTag = 'Strong Trend';
          if (s.isBreakout) reasonTag = '🔥 52W High Breakout';
          else if (s.isVolumeSurge) reasonTag = '⚡ 2x Volume Surge';
          else if (s.isGoldenCross) reasonTag = '📈 Golden Cross EMA 9>21';
          else if (s.isOversold) reasonTag = '🟢 Oversold Reversal';
          else if (s.isTopGainer) reasonTag = '🏆 Top Gainer';

          return `
            <tr>
              <td>
                <strong style="color: #fff; font-size: 12px;">${s.symbol}</strong><br>
                <span style="font-size: 10px; color: #8492a6;">${s.name}</span>
              </td>
              <td style="font-family: var(--font-mono); font-weight: 700;">${prefix}${s.basePrice.toFixed(2)}</td>
              <td style="font-family: var(--font-mono); font-weight: 700; color: ${isUp ? '#00f59b' : '#ff3b69'};">
                ${isUp ? '+' : ''}${s.changePct.toFixed(2)}%
              </td>
              <td>
                <span class="badge-${s.forecast.signal.includes('BUY') ? 'hit' : 'miss'}">${s.forecast.signal}</span>
              </td>
              <td style="font-family: var(--font-mono); font-weight: 700; color: #00d4ff;">${prefix}${s.forecast.predictedTarget1.toFixed(2)}</td>
              <td style="font-size: 10px; color: #e2e8f0;">${reasonTag}</td>
              <td>
                <button class="btn-screener-view" data-symbol="${s.symbol}">Analyze ↗</button>
              </td>
            </tr>
          `;
        }).join('');

        tbody.querySelectorAll('.btn-screener-view').forEach(btn => {
          btn.addEventListener('click', () => {
            const sym = btn.getAttribute('data-symbol');
            const predTab = document.querySelector('.main-tab-btn[data-view="view-predictor"]');
            if (predTab) predTab.click();
            selectStock(sym);
            const hero = document.getElementById('forecastHero');
            if (hero) hero.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        });
      }
    }
  }

  function renderPastPerformance(stock, f) {
    const prefix = stock.group === 'US Tech' ? '$' : '₹';

    document.getElementById('w52Low').textContent = formatPrice(stock.w52Low, prefix);
    document.getElementById('w52High').textContent = formatPrice(stock.w52High, prefix);
    document.getElementById('currentPriceTag').textContent = formatPrice(stock.currentPrice, prefix);
    document.getElementById('rangePointer').style.left = `${f.w52Position}%`;

    const r1w = document.getElementById('ret1W');
    r1w.textContent = `${stock.ret1W >= 0 ? '+' : ''}${stock.ret1W}%`;
    r1w.className = `return-value ${stock.ret1W >= 0 ? 'text-green' : 'text-red'}`;

    const r1m = document.getElementById('ret1M');
    r1m.textContent = `${stock.ret1M >= 0 ? '+' : ''}${stock.ret1M}%`;
    r1m.className = `return-value ${stock.ret1M >= 0 ? 'text-green' : 'text-red'}`;

    const r1y = document.getElementById('ret1Y');
    r1y.textContent = `${stock.ret1Y >= 0 ? '+' : ''}${stock.ret1Y}%`;
    r1y.className = `return-value ${stock.ret1Y >= 0 ? 'text-green' : 'text-red'}`;

    const tbody = document.getElementById('pastSessionsBody');
    tbody.innerHTML = f.pastSessions.map(s => `
      <tr>
        <td style="color: #94a3b8;">${s.date}</td>
        <td>${s.open.toFixed(1)}</td>
        <td>${s.high.toFixed(1)}</td>
        <td>${s.low.toFixed(1)}</td>
        <td style="font-weight: 700; color: #ffffff;">${s.close.toFixed(1)}</td>
        <td class="${s.isUp ? 'text-green' : 'text-red'}" style="font-weight: 700;">
          ${s.isUp ? '+' : ''}${s.changePct}%
        </td>
      </tr>
    `).join('');
  }

  function renderTechnicalIndicators(stock, f) {
    const prefix = stock.group === 'US Tech' ? '$' : '₹';

    document.getElementById('indRSI').textContent = f.indicators.rsi;
    const rsiStatus = document.getElementById('indRSIStatus');
    if (f.indicators.rsi > 70) {
      rsiStatus.textContent = 'Overbought';
      rsiStatus.className = 'ind-status text-red';
    } else if (f.indicators.rsi < 30) {
      rsiStatus.textContent = 'Oversold';
      rsiStatus.className = 'ind-status text-green';
    } else if (f.indicators.rsi >= 50) {
      rsiStatus.textContent = 'Bullish Momentum';
      rsiStatus.className = 'ind-status text-green';
    } else {
      rsiStatus.textContent = 'Bearish Pressure';
      rsiStatus.className = 'ind-status text-red';
    }

    document.getElementById('indEMA9').textContent = `${prefix}${f.indicators.ema9}`;
    document.getElementById('indEMA21').textContent = `${prefix}${f.indicators.ema21}`;
    document.getElementById('indPivot').textContent = `${prefix}${f.indicators.pivot}`;
    document.getElementById('indR1').textContent = `${prefix}${f.indicators.resistance1}`;
    document.getElementById('indS1').textContent = `${prefix}${f.indicators.support1}`;
  }

  function renderChart(stock, forecast) {
    const canvas = document.getElementById('marketChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;

    ctx.clearRect(0, 0, w, h);

    const candles = stock.candles;
    const padding = { top: 20, right: 65, bottom: 25, left: 15 };
    const chartW = w - padding.left - padding.right;
    const chartH = h - padding.top - padding.bottom;

    const allPrices = candles.flatMap(c => [c.low, c.high]).concat(forecast.predictedTarget1, forecast.predictedTarget2);
    const minPrice = Math.min(...allPrices) * 0.995;
    const maxPrice = Math.max(...allPrices) * 1.005;
    const priceRange = maxPrice - minPrice;

    const getY = (val) => padding.top + chartH - ((val - minPrice) / (priceRange || 1)) * chartH;

    // Grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padding.top + (chartH / 4) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(w - padding.right, y);
      ctx.stroke();

      const priceVal = maxPrice - (priceRange / 4) * i;
      ctx.fillStyle = '#64748b';
      ctx.font = '10px monospace';
      ctx.fillText(priceVal.toFixed(0), w - padding.right + 6, y + 3);
    }

    const n = candles.length;
    const totalBars = n + 6;
    const candleW = Math.max(3, (chartW / totalBars) * 0.65);
    const step = chartW / totalBars;

    // Candlesticks
    candles.forEach((c, i) => {
      const x = padding.left + i * step + step / 2;
      const isGreen = c.close >= c.open;
      const color = isGreen ? '#00f59b' : '#ff3b69';

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, getY(c.high));
      ctx.lineTo(x, getY(c.low));
      ctx.stroke();

      const yOpen = getY(c.open);
      const yClose = getY(c.close);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(2, Math.abs(yClose - yOpen));

      ctx.fillStyle = color;
      ctx.fillRect(x - candleW / 2, bodyTop, candleW, bodyH);
    });

    // EMA 9
    ctx.strokeStyle = '#00f59b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    candles.forEach((c, i) => {
      const x = padding.left + i * step + step / 2;
      const curveVal = c.close * 0.75 + forecast.indicators.ema9 * 0.25;
      const y = getY(curveVal);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // EMA 21
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    candles.forEach((c, i) => {
      const x = padding.left + i * step + step / 2;
      const curveVal = c.close * 0.6 + forecast.indicators.ema21 * 0.4;
      const y = getY(curveVal);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Future Forecast Trajectory
    const lastX = padding.left + (n - 1) * step + step / 2;
    const lastY = getY(candles[n - 1].close);
    const t1X = padding.left + (n + 2) * step + step / 2;
    const t1Y = getY(forecast.predictedTarget1);
    const t2X = padding.left + (totalBars - 1) * step + step / 2;
    const t2Y = getY(forecast.predictedTarget2);

    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(lastX, lastY);
    ctx.lineTo(t1X, t1Y);
    ctx.lineTo(t2X, t2Y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#00d4ff';
    ctx.beginPath();
    ctx.arc(t1X, t1Y, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(t2X, t2Y, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#00d4ff';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(`T1: ${forecast.predictedTarget1.toFixed(0)}`, t1X - 25, t1Y - 8);
    ctx.fillText(`T2: ${forecast.predictedTarget2.toFixed(0)}`, t2X - 35, t2Y - 10);
  }

  function renderTickerRibbon() {
    const track = document.getElementById('tickerTrack');
    if (!track) return;

    const catalog = MarketPredictor.STOCK_CATALOG;
    const loopStocks = [...catalog.slice(0, 20), ...catalog.slice(0, 20)];

    track.innerHTML = loopStocks.map(s => {
      const isPos = s.change >= 0;
      const prefix = s.group === 'US Tech' ? '$' : '₹';
      return `
        <span class="ticker-item" data-symbol="${s.symbol}" style="cursor: pointer;" title="Tap to analyze ${s.name}">
          <span class="ticker-symbol">${s.symbol}</span>
          <span class="ticker-price">${formatPrice(s.basePrice, prefix)}</span>
          <span class="ticker-change ${isPos ? 'pos' : 'neg'}">
            ${isPos ? '+' : ''}${s.changePct.toFixed(2)}%
          </span>
        </span>
      `;
    }).join('');

    track.querySelectorAll('.ticker-item').forEach(item => {
      let touchStartX = 0;
      let touchStartY = 0;

      const onTouchStart = (e) => {
        if (e.touches && e.touches.length > 0) {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
        }
      };

      const handleSelect = (e) => {
        if (e.changedTouches && e.changedTouches.length > 0) {
          const deltaX = Math.abs(e.changedTouches[0].clientX - touchStartX);
          const deltaY = Math.abs(e.changedTouches[0].clientY - touchStartY);
          if (deltaX > 15 || deltaY > 15) return; // Ignore drag/swipe
        }
        const sym = item.getAttribute('data-symbol');
        if (sym) {
          const tabBtn = document.querySelector('.main-tab-btn[data-view="view-predictor"]');
          if (tabBtn) tabBtn.click();
          selectStock(sym);
          const hero = document.getElementById('forecastHero');
          if (hero) hero.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      };

      item.addEventListener('touchstart', onTouchStart, { passive: true });
      item.addEventListener('touchend', handleSelect);
      item.addEventListener('click', handleSelect);
    });
  }

  // ========================================================
  // PORTFOLIO & TRADE BOOK CONTROLLER LOGIC
  // ========================================================

  function bindPortfolioEvents() {
    // Subtabs (Holdings vs Closed)
    document.querySelectorAll('.trade-subtab').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetSubtab = btn.getAttribute('data-subtab');
        document.querySelectorAll('.trade-subtab').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        document.querySelectorAll('.tradebook-content').forEach(c => {
          if (c.id === targetSubtab) c.classList.remove('hidden');
          else c.classList.add('hidden');
        });
      });
    });

    // Add Trade Modal
    const openAddBtn = document.getElementById('openAddTradeBtn');
    const addModal = document.getElementById('addTradeModal');
    const closeAddBtn = document.getElementById('closeAddModalBtn');
    const addForm = document.getElementById('addTradeForm');

    if (openAddBtn) {
      openAddBtn.addEventListener('click', () => {
        document.getElementById('modalBuyDate').value = new Date().toISOString().split('T')[0];
        addModal.classList.remove('hidden');
      });
    }

    if (closeAddBtn) {
      closeAddBtn.addEventListener('click', () => addModal.classList.add('hidden'));
    }

    if (addForm) {
      addForm.addEventListener('submit', (e) => {
        e.preventDefault();
        let sym = document.getElementById('modalStockSelect').value;
        let name = sym;

        if (sym === '__CUSTOM__') {
          const customVal = document.getElementById('modalCustomSymbol').value.trim();
          if (!customVal) return;
          sym = customVal.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 14) || 'CUSTOM';
          name = customVal;
        } else {
          const stock = MarketPredictor.STOCK_CATALOG.find(s => s.symbol === sym);
          name = stock ? stock.name : sym;
        }

        const price = parseFloat(document.getElementById('modalBuyPrice').value);
        const qty = parseInt(document.getElementById('modalQty').value, 10);
        const date = document.getElementById('modalBuyDate').value;

        PortfolioEngine.addTrade({
          symbol: sym,
          name: name,
          type: 'BUY',
          buyPrice: price,
          qty: qty,
          buyDate: date
        });

        addForm.reset();
        const customGroup = document.getElementById('customStockGroup');
        if (customGroup) customGroup.classList.add('hidden');
        addModal.classList.add('hidden');
        renderPortfolioView();
      });
    }

    // Close / Sell Trade Modal
    const sellModal = document.getElementById('sellTradeModal');
    const closeSellBtn = document.getElementById('closeSellModalBtn');
    const sellForm = document.getElementById('sellTradeForm');

    if (closeSellBtn) {
      closeSellBtn.addEventListener('click', () => sellModal.classList.add('hidden'));
    }

    if (sellForm) {
      sellForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const tradeId = document.getElementById('sellTradeId').value;
        const sellPrice = parseFloat(document.getElementById('modalSellPrice').value);
        const sellDate = document.getElementById('modalSellDate').value;

        PortfolioEngine.closeTrade(tradeId, sellPrice, sellDate);
        sellModal.classList.add('hidden');
        renderPortfolioView();
      });
    }
  }

  function populateModalStockSelect() {
    const select = document.getElementById('modalStockSelect');
    if (!select) return;

    // Group stocks by category
    const groups = {};
    MarketPredictor.STOCK_CATALOG.forEach(s => {
      if (!groups[s.group]) groups[s.group] = [];
      groups[s.group].push(s);
    });

    let html = '';
    for (const [groupName, stocks] of Object.entries(groups)) {
      html += `<optgroup label="--- ${groupName} ---">`;
      stocks.forEach(s => {
        html += `<option value="${s.symbol}" data-price="${s.basePrice.toFixed(2)}">${s.name} (${s.symbol}) - ${formatPrice(s.basePrice)}</option>`;
      });
      html += `</optgroup>`;
    }

    html += `
      <optgroup label="--- Custom Stock / Any Asset ---">
        <option value="__CUSTOM__">+ Enter Any Custom Stock Name (e.g. Tata Gold)...</option>
      </optgroup>
    `;

    select.innerHTML = html;

    // Listener for custom option toggle & price pre-fill
    select.addEventListener('change', () => {
      const customGroup = document.getElementById('customStockGroup');
      const priceInput = document.getElementById('modalBuyPrice');
      if (select.value === '__CUSTOM__') {
        if (customGroup) customGroup.classList.remove('hidden');
        const customInput = document.getElementById('modalCustomSymbol');
        if (customInput) customInput.focus();
        if (priceInput) priceInput.value = '';
      } else {
        if (customGroup) customGroup.classList.add('hidden');
        const opt = select.options && select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null;
        if (opt && opt.getAttribute && opt.getAttribute('data-price') && priceInput) {
          priceInput.value = opt.getAttribute('data-price');
        }
      }
    });

    // Initialize first option price safely
    const firstOpt = select.options && select.options.length > 0 ? select.options[0] : null;
    if (firstOpt && firstOpt.getAttribute && firstOpt.getAttribute('data-price')) {
      const priceInput = document.getElementById('modalBuyPrice');
      if (priceInput && !priceInput.value) {
        priceInput.value = firstOpt.getAttribute('data-price');
      }
    }
  }

  function renderPortfolioView() {
    // Build price map from latest catalog + custom assets
    const priceMap = {};
    MarketPredictor.STOCK_CATALOG.forEach(s => {
      priceMap[s.symbol] = s.basePrice;
    });

    // Populate prices for any custom holding
    const allTrades = PortfolioEngine.getTrades ? PortfolioEngine.getTrades() : [];
    allTrades.forEach(t => {
      if (!priceMap[t.symbol]) {
        const stock = MarketPredictor.getStockBySymbol(t.symbol);
        priceMap[t.symbol] = stock.basePrice;
      }
    });

    const summary = PortfolioEngine.getPortfolioSummary(priceMap);

    // Hero Summary
    const totalPnlEl = document.getElementById('portTotalPnl');
    const isTotalProfit = summary.totalPnl >= 0;
    totalPnlEl.textContent = `${isTotalProfit ? '+' : ''}₹${summary.totalPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    totalPnlEl.className = isTotalProfit ? 'total-pnl-val text-green' : 'total-pnl-val text-red';

    const totalPctEl = document.getElementById('portTotalPnlPct');
    totalPctEl.textContent = `${summary.totalPnlPct >= 0 ? '+' : ''}${summary.totalPnlPct.toFixed(2)}% Overall Returns`;
    totalPctEl.className = summary.totalPnlPct >= 0 ? 'total-pnl-pct text-green' : 'total-pnl-pct text-red';

    document.getElementById('portCurValue').textContent = `₹${summary.currentHoldingValue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
    document.getElementById('portInvested').textContent = `₹${summary.totalInvested.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

    const realizedEl = document.getElementById('portRealizedPnl');
    realizedEl.textContent = `${summary.realizedPnl >= 0 ? '+' : ''}₹${summary.realizedPnl.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
    realizedEl.className = summary.realizedPnl >= 0 ? 'pnl-box-val text-green' : 'pnl-box-val text-red';

    document.getElementById('portWinRate').textContent = `${summary.winRate}% (${summary.winCount}/${summary.winCount + summary.lossCount})`;

    // Badges
    document.getElementById('holdingsCount').textContent = summary.holdings.length;
    document.getElementById('closedCount').textContent = summary.closedTrades.length;

    // Indian Regulatory Taxes & Brokerage Ledger (inspired by PaperTrade-India)
    const totalTurnover = summary.totalInvested + summary.currentHoldingValue;
    const estStt = +(totalTurnover * 0.001).toFixed(2);
    const estGst = +(totalTurnover * 0.0002).toFixed(2);
    const netRealized = +(summary.realizedPnl - (estStt * 0.25)).toFixed(2);

    const sttEl = document.getElementById('taxSttVal');
    const gstEl = document.getElementById('taxGstVal');
    const netEl = document.getElementById('netRealizedVal');
    if (sttEl) sttEl.textContent = `₹${estStt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
    if (gstEl) gstEl.textContent = `₹${estGst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
    if (netEl) {
      netEl.textContent = `${netRealized >= 0 ? '+' : ''}₹${netRealized.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
      netEl.className = `tax-val ${netRealized >= 0 ? 'text-green' : 'text-red'}`;
    }

    // Render Holdings
    const holdingsList = document.getElementById('holdingsList');
    if (summary.holdings.length === 0) {
      holdingsList.innerHTML = `<div style="text-align: center; color: #8492a6; font-size: 13px; padding: 24px;">No active holdings. Click "+ Record Buy Trade" to add your purchased shares!</div>`;
    } else {
      holdingsList.innerHTML = summary.holdings.map(h => `
        <div class="trade-item-card">
          <div class="trade-top-row">
            <div class="trade-sym-group">
              <span class="trade-symbol-text">${h.symbol}</span>
              <span class="trade-qty-badge">${h.qty} Shares</span>
            </div>
            <div class="trade-pnl-badge">
              <div class="trade-pnl-amount ${h.isProfit ? 'text-green' : 'text-red'}">
                ${h.isProfit ? '+' : ''}₹${h.pnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <div class="trade-pnl-pct ${h.isProfit ? 'text-green' : 'text-red'}">
                ${h.isProfit ? '+' : ''}${h.pnlPct.toFixed(2)}%
              </div>
            </div>
          </div>

          <div class="trade-details-grid">
            <div class="trade-detail-col">
              <span>BUY PRICE</span>
              <span>₹${h.buyPrice.toFixed(2)}</span>
            </div>
            <div class="trade-detail-col">
              <span>CURRENT PRICE</span>
              <span class="text-cyan">₹${h.currentPrice.toFixed(2)}</span>
            </div>
            <div class="trade-detail-col">
              <span>CURRENT VALUE</span>
              <span>₹${h.currentValue.toLocaleString('en-IN', { minimumFractionDigits: 1 })}</span>
            </div>
          </div>

          <div class="trade-actions-row">
            <button class="btn-sell-action" data-trade-id="${h.id}" data-symbol="${h.symbol}" data-qty="${h.qty}" data-curprice="${h.currentPrice}">
              Sell / Close Trade
            </button>
            <button class="btn-delete-action" data-trade-id="${h.id}">✕</button>
          </div>
        </div>
      `).join('');

      // Attach Sell button handler
      holdingsList.querySelectorAll('.btn-sell-action').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-trade-id');
          const sym = btn.getAttribute('data-symbol');
          const qty = btn.getAttribute('data-qty');
          const curPrice = btn.getAttribute('data-curprice');

          document.getElementById('sellTradeId').value = id;
          document.getElementById('sellStockSummary').innerHTML = `
            Selling <strong>${qty} shares</strong> of <strong>${sym}</strong> (Market Price: ₹${curPrice})
          `;
          document.getElementById('modalSellPrice').value = curPrice;
          document.getElementById('modalSellDate').value = new Date().toISOString().split('T')[0];
          document.getElementById('sellTradeModal').classList.remove('hidden');
        });
      });

      // Attach Delete button handler
      holdingsList.querySelectorAll('.btn-delete-action').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-trade-id');
          PortfolioEngine.deleteTrade(id);
          renderPortfolioView();
        });
      });
    }

    // Render Closed Trades
    const closedList = document.getElementById('closedList');
    if (summary.closedTrades.length === 0) {
      closedList.innerHTML = `<div style="text-align: center; color: #8492a6; font-size: 13px; padding: 24px;">No closed trades yet. When you sell shares, your realized profit/loss history will appear here.</div>`;
    } else {
      closedList.innerHTML = summary.closedTrades.map(c => `
        <div class="trade-item-card" style="border-left: 3px solid ${c.isProfit ? '#00f59b' : '#ff3b69'};">
          <div class="trade-top-row">
            <div class="trade-sym-group">
              <span class="trade-symbol-text">${c.symbol}</span>
              <span class="trade-qty-badge">${c.qty} Shares (Sold)</span>
            </div>
            <div class="trade-pnl-badge">
              <div class="trade-pnl-amount ${c.isProfit ? 'text-green' : 'text-red'}">
                ${c.isProfit ? '+' : ''}₹${c.pnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <div class="trade-pnl-pct ${c.isProfit ? 'text-green' : 'text-red'}">
                ${c.isProfit ? '+' : ''}${c.pnlPct.toFixed(2)}%
              </div>
            </div>
          </div>

          <div class="trade-details-grid">
            <div class="trade-detail-col">
              <span>BOUGHT AT</span>
              <span>₹${c.buyPrice.toFixed(2)} (${c.buyDate})</span>
            </div>
            <div class="trade-detail-col">
              <span>SOLD AT</span>
              <span class="${c.isProfit ? 'text-green' : 'text-red'}">₹${c.sellPrice.toFixed(2)} (${c.sellDate})</span>
            </div>
            <div class="trade-detail-col">
              <span>NET PROFIT</span>
              <span class="${c.isProfit ? 'text-green' : 'text-red'}">₹${c.pnl.toFixed(0)}</span>
            </div>
          </div>

          <div class="trade-actions-row">
            <button class="btn-delete-action" data-trade-id="${c.id}">Delete Record</button>
          </div>
        </div>
      `).join('');

      closedList.querySelectorAll('.btn-delete-action').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-trade-id');
          PortfolioEngine.deleteTrade(id);
          renderPortfolioView();
        });
      });
    }
  }

  // Helper functions
  function escapeRegex(string) {
    return string.replace(/[/\-\\^$*+?.()|[\]{}]/g, '\\$&');
  }

  function escapeHtml(str) {
    return str.replace(/[&<>"']/g, m => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    })[m]);
  }

  return { init, selectStock };
})();

if (typeof window !== 'undefined') {
  window.App = App;
}

// Immediate robust startup
try {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      try { App.init(); } catch (e) { console.error('Init error:', e); }
    });
  } else {
    App.init();
  }
} catch (e) {
  console.error('Fatal startup error:', e);
}
