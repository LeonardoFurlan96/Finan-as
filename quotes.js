// js/quotes.js
window.AppQuotes = (() => {
  const BRAPI_FREE_NO_TOKEN = new Set(['PETR4', 'VALE3', 'MGLU3', 'ITUB4']);

  function getBrapiToken() {
    const { BRAPI_TOKEN_STORAGE, safeStorageGet } = window.AppCore;
    return safeStorageGet(BRAPI_TOKEN_STORAGE) || '';
  }

  function saveBrapiToken(token) {
    const { BRAPI_TOKEN_STORAGE, safeStorageSet, safeStorageRemove } = window.AppCore;
    const clean = String(token || '').trim();
    if (!clean) {
      safeStorageRemove(BRAPI_TOKEN_STORAGE);
      return '';
    }
    safeStorageSet(BRAPI_TOKEN_STORAGE, clean);
    return clean;
  }

  async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 12000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  /* =========================================================================
     1. CÂMBIO USD/BRL (AwesomeAPI -> BCB PTAX -> Open ExchangeRate)
     ========================================================================= */
  async function fetchUsdBrlLive() {
    try {
      const data = await fetchJsonWithTimeout('https://economia.awesomeapi.com.br/json/last/USD-BRL');
      const item = data?.USDBRL;
      const bid = Number(item?.bid);
      if (isFinite(bid) && bid > 0) {
        return {
          cotacaoAtual: bid,
          variacaoDiaPct: Number(item?.pctChange) || 0,
          nomeAtivo: 'Dólar Comercial (AwesomeAPI)',
          fonte: 'AwesomeAPI'
        };
      }
    } catch (e) {
      console.warn('[AppQuotes] AwesomeAPI USD/BRL falhou:', e.message);
    }

    try {
      const end = new Date();
      const start = new Date(end.getTime() - 7 * 86400 * 1000);
      const fmtBcb = (d) =>
        `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-${d.getFullYear()}`;
      const bcbUrl =
        `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/` +
        `CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)` +
        `?@dataInicial='${fmtBcb(start)}'&@dataFinalCotacao='${fmtBcb(end)}'&$top=1&$orderby=dataHoraCotacao%20desc&$format=json`;

      const data = await fetchJsonWithTimeout(bcbUrl);
      const row = data?.value?.[0];
      const venda = Number(row?.cotacaoVenda);
      if (isFinite(venda) && venda > 0) {
        return {
          cotacaoAtual: venda,
          variacaoDiaPct: 0,
          nomeAtivo: 'Dólar PTAX (Banco Central)',
          fonte: 'BCB PTAX'
        };
      }
    } catch (e) {
      console.warn('[AppQuotes] BCB PTAX falhou:', e.message);
    }

    try {
      const data = await fetchJsonWithTimeout('https://open.er-api.com/v6/latest/USD');
      const brl = Number(data?.rates?.BRL);
      if (isFinite(brl) && brl > 0) {
        return {
          cotacaoAtual: brl,
          variacaoDiaPct: 0,
          nomeAtivo: 'Dólar Comercial (ER-API)',
          fonte: 'OpenER-API'
        };
      }
    } catch (e) {
      console.warn('[AppQuotes] OpenER-API falhou:', e.message);
    }

    return null;
  }

  /* =========================================================================
     2. COTAÇÕES B3 EM LOTE (Endpoint público Brapi /api/quote/list sem token!)
     ========================================================================= */
  async function fetchBrapiListMap(searchQuery = '') {
    const map = new Map();
    try {
      const url = searchQuery
        ? `https://brapi.dev/api/quote/list?search=${encodeURIComponent(searchQuery)}&limit=50`
        : 'https://brapi.dev/api/quote/list';
      const data = await fetchJsonWithTimeout(url, {}, 14000);
      const stocks = Array.isArray(data?.stocks) ? data.stocks : [];
      stocks.forEach(item => {
        const tk = String(item?.stock || '').trim().toUpperCase();
        const price = Number(item?.close);
        if (tk && isFinite(price) && price > 0) {
          map.set(tk, {
            cotacaoAtual: price,
            variacaoDiaPct: Number(item?.change) || 0,
            nomeAtivo: item?.name || tk,
            fonte: 'Brapi Lista B3'
          });
        }
      });
    } catch (e) {
      console.warn('[AppQuotes] Brapi /api/quote/list falhou:', e.message);
    }
    return map;
  }

  async function fetchFromBrapiSingle(ticker, token) {
    const clean = String(ticker || '').trim().toUpperCase();
    if (!clean) return null;
    if (!token && !BRAPI_FREE_NO_TOKEN.has(clean)) return null;

    const url = token
      ? `https://brapi.dev/api/quote/${encodeURIComponent(clean)}?token=${encodeURIComponent(token)}`
      : `https://brapi.dev/api/quote/${encodeURIComponent(clean)}`;

    const data = await fetchJsonWithTimeout(url, {}, 9000);
    const res = data?.results?.[0];
    const price = Number(res?.regularMarketPrice);
    if (!isFinite(price) || price <= 0) return null;

    return {
      cotacaoAtual: price,
      variacaoDiaPct: Number(res?.regularMarketChangePercent) || 0,
      nomeAtivo: res?.shortName || res?.longName || clean,
      fonte: 'Brapi Intraday'
    };
  }

  async function fetchFromYahoo(yahooSymbol, fallbackName) {
    const targetUrl = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1d&range=2d`;
    const proxyUrls = [
      { url: `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`, wrapped: true },
      { url: `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`, wrapped: false }
    ];

    for (const proxy of proxyUrls) {
      try {
        const rawData = await fetchJsonWithTimeout(proxy.url, {}, 10000);
        const data = proxy.wrapped && rawData?.contents ? JSON.parse(rawData.contents) : rawData;
        const meta = data?.chart?.result?.[0]?.meta;
        const price = Number(meta?.regularMarketPrice);
        if (isFinite(price) && price > 0) {
          const prevClose = Number(meta?.chartPreviousClose || meta?.previousClose || 0);
          const varPct = prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0;
          return {
            cotacaoAtual: price,
            variacaoDiaPct: Number(varPct.toFixed(2)),
            nomeAtivo: meta?.shortName || meta?.longName || fallbackName,
            fonte: 'Yahoo Finance'
          };
        }
      } catch (_) {
        // Tenta próximo proxy
      }
    }
    return null;
  }

  async function fetchB3TickerQuote(ticker, preloadedListMap = null) {
    const clean = String(ticker || '').trim().toUpperCase();
    if (!clean) return null;
    const brapiToken = getBrapiToken();

    // 1. Se tiver token Brapi ou for uma das 4 ações de teste gratuitas, tenta cotação intraday
    try {
      const singleRes = await fetchFromBrapiSingle(clean, brapiToken);
      if (singleRes) return singleRes;
    } catch (e) {
      console.warn(`[AppQuotes] Brapi single falhou para ${clean}:`, e.message);
    }

    // 2. Consulta o mapa em lote da Brapi (/api/quote/list - gratuito, sem token, todos os ativos B3)
    if (preloadedListMap && preloadedListMap.has(clean)) {
      return preloadedListMap.get(clean);
    }

    // 3. Busca específica na lista da Brapi caso o ativo tenha menor volume e não veio no top 2000
    const searchMap = await fetchBrapiListMap(clean);
    if (searchMap.has(clean)) {
      return searchMap.get(clean);
    }

    // 4. Fallback Yahoo Finance (.SA)
    const yahooSymbol = clean.endsWith('.SA') ? clean : `${clean}.SA`;
    return await fetchFromYahoo(yahooSymbol, clean);
  }

  async function fetchUsdTickerQuote(ticker) {
    const clean = String(ticker || '').trim().toUpperCase();
    if (!clean) return null;
    return await fetchFromYahoo(clean, clean);
  }

  function getActiveB3Tickers() {
    const { state } = window.AppCore;
    const set = new Set();
    (state.operacoes || []).forEach(o => { if (o.ticker) set.add(String(o.ticker).trim().toUpperCase()); });
    (state.proventos || []).forEach(p => { if (p.ticker) set.add(String(p.ticker).trim().toUpperCase()); });
    return Array.from(set);
  }

  function getActiveUsdTickers() {
    const { state } = window.AppCore;
    const set = new Set();
    (state.investimentosUsd || []).forEach(u => {
      if (u.ticker && u.classeAtivo !== 'RENDA_FIXA_USD') {
        set.add(String(u.ticker).trim().toUpperCase());
      }
    });
    return Array.from(set);
  }

  async function refreshAllQuotes({ silent = false, onProgress = null } = {}) {
    const { state, saveState } = window.AppCore;
    const b3Tickers = getActiveB3Tickers();
    const usdTickers = getActiveUsdTickers();

    let updatedCount = 0;
    let failedTickers = [];

    if (onProgress) onProgress('Buscando câmbio USD/BRL...');
    const usdQuote = await fetchUsdBrlLive();
    if (usdQuote && usdQuote.cotacaoAtual > 0) {
      state.cotacoes['USDBRL'] = {
        mercado: 'CURRENCY',
        cotacaoAtual: usdQuote.cotacaoAtual,
        variacaoDiaPct: usdQuote.variacaoDiaPct,
        nomeAtivo: usdQuote.nomeAtivo,
        manual: false
      };
      updatedCount++;
    }

    // Carrega todos os ativos da B3 de uma única vez via endpoint público sem token
    let b3ListMap = new Map();
    if (b3Tickers.length > 0) {
      if (onProgress) onProgress('Carregando cotações B3...');
      b3ListMap = await fetchBrapiListMap();
    }

    for (const tk of b3Tickers) {
      if (onProgress) onProgress(`Atualizando B3: ${tk}...`);
      const q = await fetchB3TickerQuote(tk, b3ListMap);
      if (q && q.cotacaoAtual > 0) {
        state.cotacoes[tk] = {
          mercado: 'B3',
          cotacaoAtual: q.cotacaoAtual,
          variacaoDiaPct: q.variacaoDiaPct,
          nomeAtivo: q.nomeAtivo || tk,
          manual: false
        };
        updatedCount++;
      } else {
        failedTickers.push(tk);
      }
    }

    for (const tk of usdTickers) {
      if (onProgress) onProgress(`Atualizando USD: ${tk}...`);
      const q = await fetchUsdTickerQuote(tk);
      if (q && q.cotacaoAtual > 0) {
        state.cotacoes[tk] = {
          mercado: 'USD',
          cotacaoAtual: q.cotacaoAtual,
          variacaoDiaPct: q.variacaoDiaPct,
          nomeAtivo: q.nomeAtivo || tk,
          manual: false
        };
        updatedCount++;
      } else {
        failedTickers.push(tk);
      }
    }

    state.lastQuoteUpdate = new Date().toISOString();
    saveState();

    if (typeof window.onPageDataUpdated === 'function') {
      window.onPageDataUpdated();
    }

    return {
      usdRate: AppCore.getUsdBrlRate(),
      usdUpdated: Boolean(usdQuote),
      b3Total: b3Tickers.length,
      usdTotal: usdTickers.length,
      updatedCount,
      failedTickers,
      silent
    };
  }

  return {
    getBrapiToken,
    saveBrapiToken,
    fetchUsdBrlLive,
    fetchB3TickerQuote,
    fetchUsdTickerQuote,
    refreshAllQuotes
  };
})();
