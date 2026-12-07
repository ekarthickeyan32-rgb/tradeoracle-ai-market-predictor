# TradeOracle AI - Share Market Historical & Future Movement Predictor (v2.0)

> **AI-Powered Stock Market Autocomplete Search, Historical Pattern Matching, and Future Trajectory Forecasting**

TradeOracle AI is an ultra-lightweight, high-speed financial terminal application built for active market participants. It allows users to search any stock with real-time autocompletion, analyzes historical price action and past patterns, and forecasts future price trajectories with mathematical confidence.

---

## 🌟 Key Features in v2.0

### 1. Instant Autocomplete Search (Type-to-Find)
- **Live Search**: As you type (e.g. typing `"TA"`), an instant suggestions dropdown lists all matching equities:
  - **Tata Motors** (`TATAMOTORS`)
  - **Tata Consultancy Services** (`TCS`)
  - **Tata Steel** (`TATASTEEL`)
  - **Tata Power** (`TATAPOWER`)
  - **Tata Consumer** (`TATACONSUM`)
  - **Titan Company** (`TITAN`)
  - Also includes Reliance, Adani, HDFC, SBI, ICICI, Infosys, and global tech leaders (Nvidia, Tesla, Apple, etc.).

### 2. Historical Track Record & Precedent Recognition ("Past Analysis")
- **Historical Pattern Identification**: Automatically detects patterns such as *Bullish Momentum Expansion*, *Oversold Mean Reversion*, *Volatility Squeeze*, or *Ascending Consolidation*.
- **Historical Precedent Win-Rate**: Shows how similar setups performed in past sessions (e.g. *"7 similar setups occurred in past 6 months; 6 resulted in a +3.2% rally over the following 3 sessions"*).
- **52-Week Range Bar**: Visual diamond indicator showing where current price sits between 52-Week Low and 52-Week High.
- **Multi-Timeframe Returns**: Displays past 1-Week, 1-Month, and 1-Year percentage returns.
- **Past Daily Sessions Ledger**: Table showing recent trading days with Open, High, Low, Close, and % Change.

### 3. Future AI Movement Forecasting ("Future Predictor")
- **Directional Bias**: STRONG BULLISH ↗, MODERATE BULLISH, SIDEWAYS ⇄, BEARISH ↘.
- **Confidence Score**: Probability percentage (e.g. 86% Bullish Probability).
- **Target 1 (Tomorrow)**: Immediate short-term target.
- **Target 2 (Extended)**: Multi-session wave expansion target.
- **Stop-Loss Protection**: Invalidation price level for capital preservation.
- **Interactive Trajectory Chart**: Solid candles for past data + glowing dotted curve extending into the future.

---

## 📂 Project Structure

```
Share market app/
├── index.html           # Main Application UI & Layout
├── style.css            # Dark Financial Terminal Stylesheet (v2.0)
├── app.js               # Application Controller, Autocomplete & Chart Engine
├── engine/
│   └── predictor.js     # Stock Catalog, Indicator Math & Pattern Recognition
├── README.md            # Documentation
└── .gitignore           # Git ignore configuration
```

---

## 🚀 How to Run

### Option 1: Live NSE/BSE Feed Server (Recommended)
Run the local Node.js bridge (`zero external dependencies`):
```bash
node live_server.js
```
Then open `http://localhost:3300` in your browser (or double-click `Start_Live_App.bat` on Windows).

### Option 2: Direct Offline / Browser Mode
Directly open `index.html` in your web browser, or build the Android APK using `android_project/build_apk.ps1`.

---

## ⚠️ Disclaimer
TradeOracle AI is built strictly for quantitative educational and research purposes. See [DISCLAIMER.md](./DISCLAIMER.md). Stock market investments carry market risks. Always consult a certified financial advisor before trading.

---

## 📄 Copyright & Commercial Licensing
Copyright (c) 2026 **E. Karthickeyan — Sivasakthi Stores** *(Built with assistance from Antigravity)*. All Rights Reserved.  
See [LICENSE](./LICENSE) for terms. For commercial licensing or custom deployments:
- **Email:** karthickeyan32@yahoo.co.in
- **Phone:** +91 9841979392
- **Address:** #18, Mounasamy Street, Ambattur, Chennai 600053, Tamil Nadu, India
