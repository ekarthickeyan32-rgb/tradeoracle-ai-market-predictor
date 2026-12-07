/**
 * TradeOracle AI - Portfolio & Trade Book Engine
 * Tracks Buy / Sell Transactions, Calculates Realized & Unrealized P&L, Persists in LocalStorage
 */

var PortfolioEngine = (() => {
  const STORAGE_KEY = 'tradeoracle_portfolio_trades_v1';

  // Default seeded sample trades so the user sees a populated P&L dashboard immediately
  const DEFAULT_TRADES = [
    {
      id: 'trade_gold_1',
      symbol: 'TATAGOLD',
      name: 'Tata Gold Exchange Traded Fund',
      type: 'BUY',
      qty: 1000,
      buyPrice: 11.20,
      buyDate: '2026-10-10',
      status: 'OPEN', // Still holding
      sellPrice: null,
      sellDate: null
    },
    {
      id: 'trade_1',
      symbol: 'TATAMOTORS',
      name: 'Tata Motors Ltd',
      type: 'BUY',
      qty: 100,
      buyPrice: 840.00,
      buyDate: '2026-10-15',
      status: 'OPEN', // Still holding
      sellPrice: null,
      sellDate: null
    },
    {
      id: 'trade_2',
      symbol: 'TCS',
      name: 'Tata Consultancy Services',
      type: 'BUY',
      qty: 15,
      buyPrice: 3950.00,
      buyDate: '2026-10-28',
      status: 'OPEN', // Still holding
      sellPrice: null,
      sellDate: null
    },
    {
      id: 'trade_3',
      symbol: 'TATASTEEL',
      name: 'Tata Steel Ltd',
      type: 'BUY',
      qty: 300,
      buyPrice: 142.50,
      buyDate: '2026-10-05',
      status: 'CLOSED', // Sold
      sellPrice: 156.80,
      sellDate: '2026-11-20'
    },
    {
      id: 'trade_4',
      symbol: 'RELIANCE',
      name: 'Reliance Industries Ltd',
      type: 'BUY',
      qty: 50,
      buyPrice: 2740.00,
      buyDate: '2026-09-12',
      status: 'CLOSED', // Sold
      sellPrice: 2890.00,
      sellDate: '2026-11-10'
    }
  ];

  let trades = [];

  function init() {
    loadTrades();
  }

  function loadTrades() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        trades = JSON.parse(saved);
      } else {
        trades = [...DEFAULT_TRADES];
        saveTrades();
      }
    } catch (e) {
      trades = [...DEFAULT_TRADES];
    }
  }

  function saveTrades() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trades));
    } catch (e) {
      console.warn('Failed to save portfolio trades to localStorage', e);
    }
  }

  function addTrade(tradeData) {
    const newTrade = {
      id: 'trade_' + Date.now(),
      symbol: tradeData.symbol.toUpperCase(),
      name: tradeData.name || tradeData.symbol.toUpperCase(),
      type: tradeData.type || 'BUY',
      qty: parseInt(tradeData.qty, 10),
      buyPrice: parseFloat(tradeData.buyPrice),
      buyDate: tradeData.buyDate || new Date().toISOString().split('T')[0],
      status: 'OPEN',
      sellPrice: null,
      sellDate: null
    };

    trades.unshift(newTrade);
    saveTrades();
    return newTrade;
  }

  function closeTrade(tradeId, sellPrice, sellDate) {
    const trade = trades.find(t => t.id === tradeId);
    if (!trade) return false;

    trade.status = 'CLOSED';
    trade.sellPrice = parseFloat(sellPrice);
    trade.sellDate = sellDate || new Date().toISOString().split('T')[0];
    saveTrades();
    return true;
  }

  function deleteTrade(tradeId) {
    trades = trades.filter(t => t.id !== tradeId);
    saveTrades();
  }

  // Calculate comprehensive portfolio statistics
  function getPortfolioSummary(currentPricesMap = {}) {
    let totalInvested = 0;
    let currentHoldingValue = 0;
    let unrealizedPnl = 0;
    let realizedPnl = 0;
    let winCount = 0;
    let lossCount = 0;

    const holdings = [];
    const closedTrades = [];

    trades.forEach(t => {
      if (t.status === 'OPEN') {
        const invested = t.qty * t.buyPrice;
        totalInvested += invested;

        const currentPrice = currentPricesMap[t.symbol] || t.buyPrice;
        const curValue = t.qty * currentPrice;
        currentHoldingValue += curValue;

        const pnl = curValue - invested;
        const pnlPct = (pnl / (invested || 1)) * 100;
        unrealizedPnl += pnl;

        holdings.push({
          ...t,
          currentPrice,
          invested,
          currentValue: curValue,
          pnl,
          pnlPct,
          isProfit: pnl >= 0
        });
      } else if (t.status === 'CLOSED') {
        const invested = t.qty * t.buyPrice;
        const exitValue = t.qty * (t.sellPrice || t.buyPrice);
        const pnl = exitValue - invested;
        const pnlPct = (pnl / (invested || 1)) * 100;
        realizedPnl += pnl;

        if (pnl >= 0) winCount++;
        else lossCount++;

        closedTrades.push({
          ...t,
          invested,
          exitValue,
          pnl,
          pnlPct,
          isProfit: pnl >= 0
        });
      }
    });

    const totalPnl = unrealizedPnl + realizedPnl;
    const totalPnlPct = totalInvested > 0 ? (unrealizedPnl / totalInvested) * 100 : 0;
    const totalClosed = winCount + lossCount;
    const winRate = totalClosed > 0 ? Math.round((winCount / totalClosed) * 100) : 0;

    return {
      totalInvested,
      currentHoldingValue,
      unrealizedPnl,
      realizedPnl,
      totalPnl,
      totalPnlPct,
      winRate,
      winCount,
      lossCount,
      holdings,
      closedTrades
    };
  }

  return {
    init,
    getTrades: () => [...trades],
    addTrade,
    closeTrade,
    deleteTrade,
    getPortfolioSummary
  };
})();

if (typeof window !== 'undefined') {
  window.PortfolioEngine = PortfolioEngine;
}
