import React, { useState, useEffect } from 'react';

export default function App() {
  const [ticker, setTicker] = useState('');
  const [apiKey, setApiKey] = useState(
    localStorage.getItem('twelvedata_api_key') || ''
  );
  const [showApiKeyInput, setShowApiKeyInput] = useState(
    !localStorage.getItem('twelvedata_api_key')
  );
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [loadingStep, setLoadingStep] = useState('');

  useEffect(() => {
    if (!document.querySelector('script[src*="tailwindcss"]')) {
      const script = document.createElement('script');
      script.src = 'https://cdn.tailwindcss.com';
      document.head.appendChild(script);
    }
  }, []);

  const saveApiKey = () => {
    if (!apiKey.trim()) return;
    localStorage.setItem('twelvedata_api_key', apiKey.trim());
    setShowApiKeyInput(false);
  };

  // Fetch helper para Twelve Data
  const fetchTD = async (endpoint, params) => {
    const url = `https://api.twelvedata.com/${endpoint}?${new URLSearchParams({
      ...params,
      apikey: apiKey,
    })}`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.status === 'error') throw new Error(data.message || 'API error');
    return data;
  };

  const analyzeStock = async (symbolOverride) => {
    const symbol = (symbolOverride || ticker).trim().toUpperCase();
    if (!symbol) {
      setError('Ingresa un ticker valido');
      return;
    }
    if (!apiKey) {
      setError('Configura tu API key');
      setShowApiKeyInput(true);
      return;
    }

    setTicker(symbol);
    setLoading(true);
    setError(null);
    setAnalysis(null);

    try {
      setLoadingStep('Obteniendo precio en tiempo real...');

      // 1. Quote actual
      const quote = await fetchTD('quote', { symbol });

      setLoadingStep('Cargando indicadores tecnicos...');

      // 2. Datos en paralelo: serie de precios, MA50, MA200, RSI, ATR del stock
      // Y serie de precios del SPY para relative strength
      const [series, ma50Data, ma200Data, rsiData, spySeries] =
        await Promise.all([
          fetchTD('time_series', { symbol, interval: '1day', outputsize: 30 }),
          fetchTD('sma', {
            symbol,
            interval: '1day',
            time_period: 50,
            outputsize: 1,
          }),
          fetchTD('sma', {
            symbol,
            interval: '1day',
            time_period: 200,
            outputsize: 1,
          }),
          fetchTD('rsi', {
            symbol,
            interval: '1day',
            time_period: 14,
            outputsize: 1,
          }),
          fetchTD('time_series', {
            symbol: 'SPY',
            interval: '1day',
            outputsize: 30,
          }),
        ]);

      const currentPrice = parseFloat(quote.close);
      const ma50 = parseFloat(ma50Data.values[0].sma);
      const ma200 = parseFloat(ma200Data.values[0].sma);
      const rsi = parseFloat(rsiData.values[0].rsi);

      const priceChange = parseFloat(quote.change);
      const priceChangePercent = parseFloat(quote.percent_change);

      // Cambios semanal y mensual
      const stockPrices = series.values
        .map((v) => parseFloat(v.close))
        .reverse();
      const spyPrices = spySeries.values
        .map((v) => parseFloat(v.close))
        .reverse();

      const stockMonthAgo = stockPrices[Math.max(0, stockPrices.length - 22)];
      const stockWeekAgo = stockPrices[Math.max(0, stockPrices.length - 5)];
      const spyMonthAgo = spyPrices[Math.max(0, spyPrices.length - 22)];
      const spyWeekAgo = spyPrices[Math.max(0, spyPrices.length - 5)];
      const spyCurrent = spyPrices[spyPrices.length - 1];

      const monthlyChangePercent =
        ((currentPrice - stockMonthAgo) / stockMonthAgo) * 100;
      const weeklyChangePercent =
        ((currentPrice - stockWeekAgo) / stockWeekAgo) * 100;
      const spyMonthlyChangePercent =
        ((spyCurrent - spyMonthAgo) / spyMonthAgo) * 100;
      const spyWeeklyChangePercent =
        ((spyCurrent - spyWeekAgo) / spyWeekAgo) * 100;

      const relStrengthMonthly = monthlyChangePercent - spyMonthlyChangePercent;
      const relStrengthWeekly = weeklyChangePercent - spyWeeklyChangePercent;

      // Volatilidad (desv estandar de retornos diarios)
      const last20 = stockPrices.slice(-21);
      const returns = [];
      for (let i = 1; i < last20.length; i++) {
        returns.push((last20[i] - last20[i - 1]) / last20[i - 1]);
      }
      const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
      const variance =
        returns.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / returns.length;
      const volatility = Math.sqrt(variance) * 100;

      // Slope (pendiente de regresion)
      const slopeData = stockPrices.slice(-20);
      const n = slopeData.length;
      const xMean = (n - 1) / 2;
      const yMean = slopeData.reduce((a, b) => a + b, 0) / n;
      let num = 0,
        den = 0;
      for (let i = 0; i < n; i++) {
        num += (i - xMean) * (slopeData[i] - yMean);
        den += Math.pow(i - xMean, 2);
      }
      const slope = (num / den / yMean) * 100;

      const ma50Distance = ((currentPrice - ma50) / ma50) * 100;
      const ma200Distance = ((currentPrice - ma200) / ma200) * 100;
      const ma50Status = currentPrice > ma50 ? 'Price Above' : 'Price Below';
      const ma200Status = currentPrice > ma200 ? 'Price Above' : 'Price Below';

      // SCORING ESTRICTO
      let score = 0;
      const reasons = [];

      // 1. Relative Strength Mensual (peso 3)
      if (relStrengthMonthly > 10) {
        score += 3;
        reasons.push(
          `+3: Leader - supera SPY +${relStrengthMonthly.toFixed(1)}% mensual`
        );
      } else if (relStrengthMonthly > 3) {
        score += 2;
        reasons.push(
          `+2: Supera SPY +${relStrengthMonthly.toFixed(1)}% mensual`
        );
      } else if (relStrengthMonthly > -3) {
        reasons.push(
          `0: Similar al SPY (${
            relStrengthMonthly >= 0 ? '+' : ''
          }${relStrengthMonthly.toFixed(1)}%)`
        );
      } else if (relStrengthMonthly > -10) {
        score -= 2;
        reasons.push(
          `-2: Underperform vs SPY (${relStrengthMonthly.toFixed(1)}%)`
        );
      } else {
        score -= 3;
        reasons.push(
          `-3: Laggard - debil vs SPY (${relStrengthMonthly.toFixed(1)}%)`
        );
      }

      // 2. Relative Strength Semanal (peso 2)
      if (relStrengthWeekly > 3) {
        score += 2;
        reasons.push(
          `+2: Momentum semanal supera SPY (+${relStrengthWeekly.toFixed(1)}%)`
        );
      } else if (relStrengthWeekly > 0) {
        score += 1;
        reasons.push(`+1: Ligero outperform semanal`);
      } else if (relStrengthWeekly > -3) {
        /* neutral */
      } else {
        score -= 2;
        reasons.push(
          `-2: Debilidad semanal vs SPY (${relStrengthWeekly.toFixed(1)}%)`
        );
      }

      // 3. Slope (peso 2)
      if (slope > 0.3) {
        score += 2;
        reasons.push(
          `+2: Tendencia ascendente fuerte (+${slope.toFixed(2)}%/dia)`
        );
      } else if (slope > 0.1) {
        score += 1;
        reasons.push(`+1: Tendencia ascendente moderada`);
      } else if (slope > -0.1) {
        reasons.push(`0: Sin tendencia clara`);
      } else if (slope > -0.3) {
        score -= 1;
        reasons.push(`-1: Tendencia descendente moderada`);
      } else {
        score -= 2;
        reasons.push(
          `-2: Tendencia descendente fuerte (${slope.toFixed(2)}%/dia)`
        );
      }

      // 4. Posicion vs MA50 (peso 1)
      if (ma50Distance > 10) {
        score += 1;
        reasons.push(`+1: Fuerte sobre MA50 (+${ma50Distance.toFixed(1)}%)`);
      } else if (ma50Distance < -10) {
        score -= 1;
        reasons.push(`-1: Lejos bajo MA50 (${ma50Distance.toFixed(1)}%)`);
      } else if (ma50Distance < -5) {
        score -= 1;
        reasons.push(`-1: Bajo MA50 (${ma50Distance.toFixed(1)}%)`);
      }

      // 5. Posicion vs MA200 (peso 2)
      if (ma200Distance > 20) {
        score += 1;
        reasons.push(`+1: Muy sobre MA200 (+${ma200Distance.toFixed(1)}%)`);
      } else if (ma200Distance < 0) {
        score -= 2;
        reasons.push(
          `-2: Bajo MA200 (${ma200Distance.toFixed(1)}%) - bearish LP`
        );
      }

      // 6. RSI (peso 2)
      if (rsi >= 75) {
        score -= 2;
        reasons.push(`-2: RSI muy sobrecomprado (${rsi.toFixed(1)})`);
      } else if (rsi >= 65) {
        score -= 1;
        reasons.push(`-1: RSI sobrecomprado (${rsi.toFixed(1)})`);
      } else if (rsi >= 55) {
        score += 1;
        reasons.push(`+1: RSI saludable (${rsi.toFixed(1)})`);
      } else if (rsi >= 45) {
        reasons.push(`0: RSI neutral (${rsi.toFixed(1)})`);
      } else if (rsi >= 35) {
        score -= 1;
        reasons.push(`-1: RSI debil (${rsi.toFixed(1)})`);
      } else if (rsi >= 25) {
        score += 1;
        reasons.push(`+1: RSI sobrevendido (${rsi.toFixed(1)})`);
      } else {
        score += 2;
        reasons.push(`+2: RSI extremadamente sobrevendido (${rsi.toFixed(1)})`);
      }

      // 7. Volatilidad
      if (volatility > 5) {
        score -= 1;
        reasons.push(`-1: Volatilidad extrema (${volatility.toFixed(1)}%)`);
      } else if (volatility > 3.5) {
        score -= 1;
        reasons.push(`-1: Volatilidad alta (${volatility.toFixed(1)}%)`);
      }

      // 8. Cambio diario extremo
      if (Math.abs(priceChangePercent) > 5) {
        score -= 1;
        reasons.push(
          `-1: Movimiento diario extremo (${priceChangePercent.toFixed(1)}%)`
        );
      }

      let signal, signalEmoji;
      if (score >= 8) {
        signal = 'STRONG BULLISH';
        signalEmoji = '🚀';
      } else if (score >= 4) {
        signal = 'BULLISH';
        signalEmoji = '📈';
      } else if (score >= -2) {
        signal = 'NEUTRAL';
        signalEmoji = '➡️';
      } else if (score >= -6) {
        signal = 'BEARISH';
        signalEmoji = '📉';
      } else {
        signal = 'STRONG BEARISH';
        signalEmoji = '⚠️';
      }

      let targetMultiplier, stopMultiplier;
      if (signal === 'STRONG BULLISH') {
        targetMultiplier = 1.15;
        stopMultiplier = 0.94;
      } else if (signal === 'BULLISH') {
        targetMultiplier = 1.1;
        stopMultiplier = 0.95;
      } else if (signal === 'NEUTRAL') {
        targetMultiplier = 1.05;
        stopMultiplier = 0.96;
      } else if (signal === 'BEARISH') {
        targetMultiplier = 1.03;
        stopMultiplier = 0.93;
      } else {
        targetMultiplier = 1.02;
        stopMultiplier = 0.9;
      }

      const targetPrice = currentPrice * targetMultiplier;
      const stopLoss = currentPrice * stopMultiplier;
      const targetUpside = ((targetPrice - currentPrice) / currentPrice) * 100;
      const stopLossDownside = ((stopLoss - currentPrice) / currentPrice) * 100;
      const rrRatio = Math.abs(targetUpside / stopLossDownside);

      let rsiStatus, rsiContext;
      if (rsi > 70) {
        rsiStatus = 'Overbought';
        rsiContext = 'Posible reversion bajista';
      } else if (rsi < 30) {
        rsiStatus = 'Oversold';
        rsiContext = 'Posible rebote alcista';
      } else if (rsi > 55) {
        rsiStatus = 'Bullish Momentum';
        rsiContext = 'Fuerza compradora';
      } else if (rsi < 45) {
        rsiStatus = 'Bearish Momentum';
        rsiContext = 'Presion vendedora';
      } else {
        rsiStatus = 'Neutral Momentum';
        rsiContext = 'Sin extremos';
      }

      let strategy;
      if (signal === 'STRONG BULLISH')
        strategy =
          'Setup excepcional - leader del mercado superando al SPY con margen amplio. Posicion alcista agresiva con stop ajustado.';
      else if (signal === 'BULLISH')
        strategy =
          'Posicion alcista moderada - supera al mercado pero sin sobresalir. Target conservador con stop bajo soporte.';
      else if (signal === 'NEUTRAL')
        strategy =
          'Performance similar al mercado. Sin edge claro. Considerar otras oportunidades o esperar setup definido.';
      else if (signal === 'BEARISH')
        strategy =
          'Underperformer - se queda atras del mercado. Evitar largos. Considerar otras opciones del sector.';
      else
        strategy =
          'Setup fuertemente bajista - laggard con multiples señales negativas. NO comprar. Considerar reducir exposicion.';

      setAnalysis({
        ticker: symbol,
        companyName: quote.name || symbol,
        exchange: quote.exchange || 'US',
        currentPrice,
        priceChange,
        priceChangePercent,
        monthlyChangePercent,
        weeklyChangePercent,
        spyMonthlyChangePercent,
        spyWeeklyChangePercent,
        relStrengthMonthly,
        relStrengthWeekly,
        signal,
        signalEmoji,
        score,
        scoreReasons: reasons,
        volatility,
        slope,
        entryPrice: currentPrice,
        entryNote:
          ma50Status === 'Price Above'
            ? 'MA50 actua como soporte'
            : 'MA50 actua como resistencia',
        targetPrice,
        targetUpside,
        stopLoss,
        stopLossDownside,
        riskReward: `1 : ${rrRatio.toFixed(2)}`,
        riskRewardQuality:
          rrRatio > 2.5
            ? 'Excellent Setup'
            : rrRatio > 1.8
            ? 'Good Setup'
            : rrRatio > 1.2
            ? 'Fair Setup'
            : 'Poor Setup',
        ma50,
        ma50Status,
        ma50Distance,
        ma200,
        ma200Status,
        ma200Distance,
        trendStatus: signal,
        trendNote:
          ma50Status === 'Price Above' && ma200Status === 'Price Above'
            ? 'Above All MAs'
            : ma50Status === 'Price Below' && ma200Status === 'Price Below'
            ? 'Below Key MAs'
            : 'Mixed Signals',
        rsi,
        rsiStatus,
        rsiContext,
        strategy,
      });
    } catch (err) {
      console.error(err);
      setError(
        err.message ||
          'Error al obtener datos. Verifica el ticker y tu API key.'
      );
    } finally {
      setLoading(false);
      setLoadingStep('');
    }
  };

  const getSignalColor = (signal) => {
    if (signal === 'STRONG BULLISH')
      return 'text-emerald-300 bg-emerald-500/20 border-emerald-400/40';
    if (signal === 'BULLISH')
      return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30';
    if (signal === 'NEUTRAL')
      return 'text-amber-400 bg-amber-500/10 border-amber-500/30';
    if (signal === 'BEARISH')
      return 'text-red-400 bg-red-500/10 border-red-500/30';
    return 'text-red-300 bg-red-500/20 border-red-400/40';
  };

  const getScoreColor = (score) => {
    if (score >= 8) return 'text-emerald-300';
    if (score >= 4) return 'text-emerald-400';
    if (score >= -2) return 'text-amber-400';
    if (score >= -6) return 'text-red-400';
    return 'text-red-300';
  };

  const getRsiColor = (rsi) => {
    if (rsi < 30) return 'from-emerald-500 to-emerald-300';
    if (rsi > 70) return 'from-red-500 to-red-300';
    return 'from-amber-500 via-yellow-400 to-emerald-400';
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-950 text-white">
      <div className="border-b border-indigo-900/30 bg-slate-950/70 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-6 py-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-xl">
              📊
            </div>
            <div>
              <h1 className="text-xl font-bold">TechAnalyzer Pro</h1>
              <p className="text-xs text-indigo-300/60">
                🟢 Datos via Twelve Data · vs SPY scoring
              </p>
            </div>
          </div>
          {apiKey && !showApiKeyInput && (
            <button
              onClick={() => setShowApiKeyInput(true)}
              className="text-xs text-indigo-300/60 hover:text-indigo-200"
            >
              🔑 Cambiar API Key
            </button>
          )}
        </div>
      </div>

      {showApiKeyInput && (
        <div className="max-w-5xl mx-auto px-6 pt-10">
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-6 mb-6">
            <h3 className="font-bold text-amber-200 mb-2">
              🔑 Configura tu API Key de Twelve Data
            </h3>
            <p className="text-sm text-amber-100/70 mb-3">
              <a
                href="https://twelvedata.com/register"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-amber-200"
              >
                Registrate gratis en Twelve Data
              </a>{' '}
              (800 llamadas/dia, NO requiere tarjeta)
            </p>
            <div className="flex gap-3">
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Pega tu Twelve Data API key..."
                className="flex-1 px-4 py-3 bg-slate-900/60 border border-amber-500/20 rounded-lg text-white font-mono text-sm"
              />
              <button
                onClick={saveApiKey}
                disabled={!apiKey.trim()}
                className="px-5 py-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-900 rounded-lg font-bold text-sm"
              >
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="max-w-5xl mx-auto px-6 pt-6 pb-8">
        <div className="text-center mb-8">
          <h2 className="text-4xl md:text-5xl font-black mb-3 bg-gradient-to-r from-white via-indigo-100 to-purple-200 bg-clip-text text-transparent">
            Technical Analysis Engine
          </h2>
          <p className="text-indigo-200/60 text-sm max-w-2xl mx-auto">
            Datos REALES con MA50/200, RSI(14), comparacion vs SPY.
          </p>
        </div>

        <div className="max-w-2xl mx-auto">
          <div className="flex gap-3">
            <input
              type="text"
              value={ticker}
              onChange={(e) => setTicker(e.target.value.toUpperCase())}
              onKeyPress={(e) => e.key === 'Enter' && analyzeStock()}
              placeholder="🔍  AAPL, MSFT, NVDA..."
              className="flex-1 px-4 py-4 bg-slate-900/60 border border-indigo-500/20 rounded-xl text-white font-mono"
              disabled={loading}
            />
            <button
              onClick={() => analyzeStock()}
              disabled={loading || !ticker.trim() || !apiKey}
              className="px-6 py-4 bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-400 hover:to-purple-500 disabled:opacity-40 rounded-xl font-semibold text-sm shadow-lg shadow-indigo-500/20"
            >
              {loading ? '⏳ Analizando...' : '⚡ Analizar'}
            </button>
          </div>
          {error && (
            <div className="mt-3 px-4 py-3 bg-red-500/10 border border-red-500/30 rounded-lg text-red-300 text-sm">
              ⚠️ {error}
            </div>
          )}
        </div>

        {!analysis && !loading && apiKey && (
          <div className="mt-6 flex flex-wrap gap-2 justify-center">
            <span className="text-xs text-indigo-300/50 mr-2 self-center">
              Prueba:
            </span>
            {['NVDA', 'INTC', 'AAPL', 'WBA', 'F', 'PLTR'].map((sym) => (
              <button
                key={sym}
                onClick={() => analyzeStock(sym)}
                className="px-3 py-1.5 text-xs font-mono bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/20 rounded-md text-indigo-200"
              >
                {sym}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading && (
        <div className="max-w-5xl mx-auto px-6 py-16">
          <div className="bg-slate-900/40 border border-indigo-500/20 rounded-2xl p-12 text-center">
            <div className="text-4xl mb-4">⏳</div>
            <p className="text-indigo-200">Analizando {ticker}...</p>
            <p className="text-indigo-300/50 text-sm mt-2">{loadingStep}</p>
          </div>
        </div>
      )}

      {analysis && !loading && (
        <div className="max-w-5xl mx-auto px-6 pb-16 space-y-4">
          <div className="bg-slate-900/40 border border-indigo-500/20 rounded-2xl p-6">
            <div className="flex items-start justify-between gap-4 mb-5 pb-5 border-b border-indigo-500/10">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 flex items-center justify-center text-xl font-black">
                  {analysis.ticker.slice(0, 2)}
                </div>
                <div>
                  <h2 className="text-2xl font-bold">{analysis.companyName}</h2>
                  <p className="text-indigo-300/60 text-sm font-mono">
                    {analysis.ticker} - {analysis.exchange}{' '}
                    <span className="text-emerald-400 text-xs">🟢 LIVE</span>
                  </p>
                </div>
              </div>
              <div
                className={`px-3 py-1.5 rounded-lg border text-xs font-bold ${getSignalColor(
                  analysis.signal
                )}`}
              >
                {analysis.signalEmoji} {analysis.signal}
              </div>
            </div>
            <div className="font-mono text-4xl font-bold">
              ${analysis.currentPrice.toFixed(2)}
            </div>
            <div className="flex items-center gap-3 text-sm font-mono flex-wrap mt-1">
              <span
                className={
                  analysis.priceChange >= 0
                    ? 'text-emerald-400'
                    : 'text-red-400'
                }
              >
                {analysis.priceChange >= 0 ? '+' : ''}
                {analysis.priceChange.toFixed(2)} (
                {analysis.priceChangePercent.toFixed(2)}%) today
              </span>
              <span className="text-indigo-300/40">|</span>
              <span
                className={
                  analysis.weeklyChangePercent >= 0
                    ? 'text-emerald-400/70'
                    : 'text-red-400/70'
                }
              >
                {analysis.weeklyChangePercent >= 0 ? '+' : ''}
                {analysis.weeklyChangePercent.toFixed(2)}% week
              </span>
              <span className="text-indigo-300/40">|</span>
              <span
                className={
                  analysis.monthlyChangePercent >= 0
                    ? 'text-emerald-400/70'
                    : 'text-red-400/70'
                }
              >
                {analysis.monthlyChangePercent >= 0 ? '+' : ''}
                {analysis.monthlyChangePercent.toFixed(2)}% month
              </span>
            </div>
          </div>

          <div className="bg-gradient-to-br from-purple-900/40 to-indigo-900/40 border border-purple-500/30 rounded-2xl p-6">
            <h3 className="text-sm font-bold uppercase tracking-wider text-purple-200 mb-4">
              ⚔️ Performance vs S&P 500 (SPY)
            </h3>
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-slate-950/50 rounded-lg p-4">
                <div className="text-xs text-purple-300/60 uppercase mb-1">
                  vs SPY (Semana)
                </div>
                <div
                  className={`font-mono text-xl font-bold ${
                    analysis.relStrengthWeekly > 0
                      ? 'text-emerald-400'
                      : 'text-red-400'
                  }`}
                >
                  {analysis.relStrengthWeekly >= 0 ? '+' : ''}
                  {analysis.relStrengthWeekly.toFixed(2)}%
                </div>
                <div className="text-xs text-purple-300/50 mt-1">
                  Stock: {analysis.weeklyChangePercent.toFixed(2)}% · SPY:{' '}
                  {analysis.spyWeeklyChangePercent.toFixed(2)}%
                </div>
              </div>
              <div className="bg-slate-950/50 rounded-lg p-4">
                <div className="text-xs text-purple-300/60 uppercase mb-1">
                  vs SPY (Mes)
                </div>
                <div
                  className={`font-mono text-xl font-bold ${
                    analysis.relStrengthMonthly > 0
                      ? 'text-emerald-400'
                      : 'text-red-400'
                  }`}
                >
                  {analysis.relStrengthMonthly >= 0 ? '+' : ''}
                  {analysis.relStrengthMonthly.toFixed(2)}%
                </div>
                <div className="text-xs text-purple-300/50 mt-1">
                  Stock: {analysis.monthlyChangePercent.toFixed(2)}% · SPY:{' '}
                  {analysis.spyMonthlyChangePercent.toFixed(2)}%
                </div>
              </div>
            </div>
          </div>

          <div className="bg-gradient-to-br from-indigo-900/40 to-purple-900/40 border border-indigo-500/30 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-indigo-200">
                🎯 Technical Score
              </h3>
              <div
                className={`text-3xl font-black ${getScoreColor(
                  analysis.score
                )}`}
              >
                {analysis.score > 0 ? '+' : ''}
                {analysis.score}
              </div>
            </div>
            <div className="text-xs text-indigo-200/60 mb-4">
              Range: -14 (Strong Bearish) ↔ +14 (Strong Bullish) · Slope:{' '}
              {analysis.slope.toFixed(2)}%/day
            </div>
            <div className="space-y-1.5">
              {analysis.scoreReasons.map((r, i) => (
                <div key={i} className="text-xs text-indigo-100/80 font-mono">
                  {r}
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-slate-900/40 border border-indigo-500/20 rounded-xl p-5 border-l-4 border-l-indigo-400">
              <div className="text-xs text-indigo-300/70 mb-2 uppercase font-semibold">
                🎯 Entry Price
              </div>
              <div className="font-mono text-2xl font-bold">
                ${analysis.entryPrice.toFixed(2)}
              </div>
              <div className="text-xs text-indigo-300/50 mt-1">
                {analysis.entryNote}
              </div>
            </div>
            <div className="bg-slate-900/40 border border-indigo-500/20 rounded-xl p-5 border-l-4 border-l-emerald-400">
              <div className="text-xs text-emerald-300/80 mb-2 uppercase font-semibold">
                📈 Target
              </div>
              <div className="font-mono text-2xl font-bold text-emerald-400">
                ${analysis.targetPrice.toFixed(2)}
              </div>
              <div className="text-xs text-emerald-300/60 mt-1">
                +{analysis.targetUpside.toFixed(2)}% Profit
              </div>
            </div>
            <div className="bg-slate-900/40 border border-indigo-500/20 rounded-xl p-5 border-l-4 border-l-red-400">
              <div className="text-xs text-red-300/80 mb-2 uppercase font-semibold">
                🛡️ Stop Loss
              </div>
              <div className="font-mono text-2xl font-bold text-red-400">
                ${analysis.stopLoss.toFixed(2)}
              </div>
              <div className="text-xs text-red-300/60 mt-1">
                {analysis.stopLossDownside.toFixed(2)}% Risk
              </div>
            </div>
            <div className="bg-slate-900/40 border border-indigo-500/20 rounded-xl p-5 border-l-4 border-l-amber-400">
              <div className="text-xs text-amber-300/80 mb-2 uppercase font-semibold">
                ⚖️ Risk / Reward
              </div>
              <div className="font-mono text-2xl font-bold text-amber-400">
                {analysis.riskReward}
              </div>
              <div className="text-xs text-amber-300/60 mt-1">
                {analysis.riskRewardQuality}
              </div>
            </div>
          </div>

          <div className="bg-slate-900/40 border border-indigo-500/20 rounded-2xl p-6">
            <h3 className="text-sm font-bold uppercase tracking-wider text-indigo-200 mb-5">
              📊 Moving Averages
            </h3>
            <div className="space-y-3">
              <div className="bg-slate-950/50 rounded-lg p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-indigo-300/60 uppercase mb-1">
                    MA 50
                  </div>
                  <div className="font-mono text-xl font-bold">
                    ${analysis.ma50.toFixed(2)}
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={`text-sm font-semibold ${
                      analysis.ma50Status === 'Price Above'
                        ? 'text-emerald-400'
                        : 'text-red-400'
                    }`}
                  >
                    {analysis.ma50Status}
                  </div>
                  <div className="text-xs text-indigo-300/50 font-mono">
                    {analysis.ma50Distance >= 0 ? '+' : ''}
                    {analysis.ma50Distance.toFixed(2)}%
                  </div>
                </div>
              </div>
              <div className="bg-slate-950/50 rounded-lg p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-indigo-300/60 uppercase mb-1">
                    MA 200
                  </div>
                  <div className="font-mono text-xl font-bold">
                    ${analysis.ma200.toFixed(2)}
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={`text-sm font-semibold ${
                      analysis.ma200Status === 'Price Above'
                        ? 'text-emerald-400'
                        : 'text-red-400'
                    }`}
                  >
                    {analysis.ma200Status}
                  </div>
                  <div className="text-xs text-indigo-300/50 font-mono">
                    {analysis.ma200Distance >= 0 ? '+' : ''}
                    {analysis.ma200Distance.toFixed(2)}%
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-slate-900/40 border border-indigo-500/20 rounded-2xl p-6">
            <h3 className="text-sm font-bold uppercase tracking-wider text-indigo-200 mb-4">
              📉 RSI (14) · Volatility: {analysis.volatility.toFixed(2)}%
            </h3>
            <div className="font-mono text-4xl font-bold mb-4">
              {analysis.rsi.toFixed(2)}
            </div>
            <div className="relative h-3 bg-slate-950 rounded-full overflow-hidden mb-1">
              <div
                className={`absolute inset-y-0 left-0 bg-gradient-to-r ${getRsiColor(
                  analysis.rsi
                )} rounded-full`}
                style={{ width: `${Math.min(100, analysis.rsi)}%` }}
              />
            </div>
            <div className="flex justify-between text-xs font-mono text-indigo-300/40 mb-3">
              <span>0</span>
              <span>30</span>
              <span>50</span>
              <span>70</span>
              <span>100</span>
            </div>
            <div className="text-xs text-indigo-200/70 mb-3">
              <span className="font-semibold">{analysis.rsiStatus}</span> -{' '}
              {analysis.rsiContext}
            </div>
          </div>

          <div
            className={`bg-slate-900/40 border border-indigo-500/20 rounded-2xl p-6 border-l-4 ${
              analysis.score >= 4
                ? 'border-l-emerald-400'
                : analysis.score <= -4
                ? 'border-l-red-400'
                : 'border-l-amber-400'
            }`}
          >
            <h3 className="text-sm font-bold uppercase tracking-wider mb-4">
              ⚡ Strategy Recommendation
            </h3>
            <p className="text-sm text-indigo-100/90 leading-relaxed">
              {analysis.strategy}
            </p>
          </div>

          <button
            onClick={() => {
              setAnalysis(null);
              setTicker('');
            }}
            className="w-full py-3 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/20 rounded-xl text-sm font-semibold"
          >
            🔄 Analizar otra accion
          </button>

          <div className="text-center text-xs text-indigo-300/40 pt-4">
            <p>
              Datos reales via Twelve Data · Relative Strength vs SPY · 8-factor
              scoring
            </p>
            <p className="mt-1">
              ⚠️ Not financial advice. Educational purposes only.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
