// js/core.js
window.AppCore = (() => {
  const STORAGE_KEY         = 'financas_pessoais_v9';
  const LEGACY_KEYS         = ['b3_portfolio_gsheets_v8', 'b3_portfolio_gsheets_v7', 'b3_portfolio_gsheets_v6'];
  const URL_KEY             = 'b3_gsheets_webapp_url';
  const TOKEN_KEY           = 'b3_gsheets_secret_token';
  const GEMINI_KEY_STORAGE  = 'b3_gemini_api_key';
  const BRAPI_TOKEN_STORAGE = 'b3_brapi_api_token';

  const FIN_CATEGORIAS = {
    DESPESA: [
      'Investimentos financeiros',
      'Compras',
      'Moradia',
      'Outros',
      'Transporte',
      'Lazer',
      'Supermercado'
    ],
    RECEITA: [
      'Salário',
      'Diárias',
      'Outros',
      'Retorno Investimentos'
    ]
  };

  const CARTAO_CATEGORIAS = [
    'Supermercado',
    'Alimentação',
    'Trabalho',
    'Compras',
    'Lazer',
    'Transporte',
    'Moradia',
    'Saúde / Farmácia',
    'Assinaturas / Serviços',
    'Outros'
  ];

  const MONTH_NAME_MAP = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
  };

  const state = {
    operacoes: [],
    proventos: [],
    cotacoes: {},
    contasMensais: [],
    cartaoCredito: [],
    investimentosUsd: [],
    usdProventos: [],
    conversoesUsd: [],
    rendaFixa: [],
    objetivos: [],
    b3AtivoObjetivos: {},
    usdAtivoObjetivos: {},
    metaFaculdade: {
      valorAlvo: 150000,
      dataAlvo: '2042-01-01',
      aporteMensalPlanejado: 500,
      taxaAnualEstimada: 10.5
    },
    deletedIds: [],
    lastSync: null,
    lastQuoteUpdate: null
  };

  function safeStorageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function safeStorageSet(key, val) {
    try { localStorage.setItem(key, val); } catch (e) {}
  }

  function safeStorageRemove(key) {
    try { localStorage.removeItem(key); } catch (e) {}
  }

  function toLocalIso(d) {
    const dt = d instanceof Date ? d : new Date(d);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function todayIso() {
    return toLocalIso(new Date());
  }

  function generateId(prefix = 'ID') {
    return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  }

  function normalizeYearMonth(val) {
    if (val === null || val === undefined || val === '') return '';
    if (val instanceof Date && !isNaN(val.getTime())) {
      return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}`;
    }
    const s = String(val).trim();
    if (!s) return '';
    const ym = s.match(/^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?(?:[T\s].*)?$/);
    if (ym) return `${ym[1]}-${ym[2].padStart(2, '0')}`;
    const brFull = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (brFull) return `${brFull[3]}-${brFull[2].padStart(2, '0')}`;
    const brYm = s.match(/^(\d{1,2})\/(\d{4})$/);
    if (brYm) return `${brYm[2]}-${brYm[1].padStart(2, '0')}`;
    const jsDate = s.match(/^[A-Za-z]{3}\s+([A-Za-z]{3})\s+\d{1,2}\s+(\d{4})/);
    if (jsDate) {
      const mm = MONTH_NAME_MAP[jsDate[1].toLowerCase()];
      if (mm) return `${jsDate[2]}-${mm}`;
    }
    return '';
  }

  function parseBrNumber(val) {
    if (typeof val === 'number') return isFinite(val) ? val : 0;
    if (typeof val !== 'string') return 0;
    let s = val.replace(/[\u2212\u2013\u2014]/g, '-').replace(/[R$US$\s]/g, '').trim();
    if (!s || s === '-') return 0;

    // Sinal negativo: "-50,00", "(50,00)" ou "50,00-"
    let negative = false;
    if (/^\(.*\)$/.test(s)) {
      negative = true;
      s = s.slice(1, -1);
    }
    if (/-$/.test(s)) {
      negative = true;
      s = s.slice(0, -1);
    }
    if (s.startsWith('-')) {
      negative = true;
      s = s.slice(1);
    } else if (s.startsWith('+')) {
      s = s.slice(1);
    }

    const hasComma = s.includes(',');
    const hasDot = s.includes('.');
    if (hasComma && hasDot) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (hasComma) {
      s = s.replace(',', '.');
    }
    const n = Number(s);
    if (!isFinite(n)) return 0;
    return negative ? -Math.abs(n) : n;
  }

  function parseBrDate(val) {
    if (!val) return '';
    if (typeof val === 'number' && val > 20000) {
      const utcDays = Math.floor(val - 25569);
      const d = new Date(utcDays * 86400 * 1000);
      return d.toISOString().split('T')[0];
    }
    if (val instanceof Date && !isNaN(val.getTime())) {
      return val.toISOString().split('T')[0];
    }
    const s = String(val).trim();
    const brMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (brMatch) {
      return `${brMatch[3]}-${brMatch[2].padStart(2, '0')}-${brMatch[1].padStart(2, '0')}`;
    }
    const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    const jsDate = s.match(/^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})/);
    if (jsDate) {
      const mm = MONTH_NAME_MAP[jsDate[1].toLowerCase()];
      if (mm) return `${jsDate[3]}-${mm}-${jsDate[2].padStart(2, '0')}`;
    }
    return '';
  }

  function sanitizeCartaoRecord(cc) {
    if (!cc || typeof cc !== 'object') return cc;
    const rawYm = cc.mesPrimeiraFatura;
    const normYm = normalizeYearMonth(rawYm) || normalizeYearMonth(cc.dataCompra);
    const normData = parseBrDate(cc.dataCompra) || String(cc.dataCompra || '').trim();
    return {
      ...cc,
      dataCompra: normData,
      valorTotal: parseBrNumber(cc.valorTotal),
      parcelas: Math.max(1, parseInt(cc.parcelas, 10) || 1),
      mesPrimeiraFatura: normYm
    };
  }

  function loadState() {
    try {
      let raw = safeStorageGet(STORAGE_KEY);
      let migratedFromLegacy = false;

      if (!raw) {
        for (const oldKey of LEGACY_KEYS) {
          raw = safeStorageGet(oldKey);
          if (raw) {
            migratedFromLegacy = true;
            break;
          }
        }
      }

      if (raw) {
        const parsed = JSON.parse(raw);
        state.operacoes        = Array.isArray(parsed.operacoes)        ? parsed.operacoes        : [];
        state.proventos        = Array.isArray(parsed.proventos)        ? parsed.proventos        : [];
        state.cotacoes         = parsed.cotacoes && typeof parsed.cotacoes === 'object' ? parsed.cotacoes : {};
        state.contasMensais    = Array.isArray(parsed.contasMensais)    ? parsed.contasMensais    : [];
        state.cartaoCredito    = Array.isArray(parsed.cartaoCredito)
          ? parsed.cartaoCredito.map(sanitizeCartaoRecord)
          : [];
        state.investimentosUsd  = Array.isArray(parsed.investimentosUsd)  ? parsed.investimentosUsd  : [];
        state.usdProventos      = Array.isArray(parsed.usdProventos)      ? parsed.usdProventos      : [];
        state.conversoesUsd     = Array.isArray(parsed.conversoesUsd)     ? parsed.conversoesUsd     : [];
        state.rendaFixa         = Array.isArray(parsed.rendaFixa)         ? parsed.rendaFixa         : [];
        state.objetivos         = Array.isArray(parsed.objetivos)         ? parsed.objetivos         : [];
        state.b3AtivoObjetivos  = parsed.b3AtivoObjetivos && typeof parsed.b3AtivoObjetivos === 'object'
          ? parsed.b3AtivoObjetivos
          : {};
        state.usdAtivoObjetivos = parsed.usdAtivoObjetivos && typeof parsed.usdAtivoObjetivos === 'object'
          ? parsed.usdAtivoObjetivos
          : {};
        state.deletedIds       = Array.isArray(parsed.deletedIds)       ? parsed.deletedIds       : [];
        state.lastSync         = parsed.lastSync || null;
        state.lastQuoteUpdate  = parsed.lastQuoteUpdate || null;

        if (parsed.metaFaculdade && typeof parsed.metaFaculdade === 'object') {
          state.metaFaculdade = { ...state.metaFaculdade, ...parsed.metaFaculdade };
        }

        if (migratedFromLegacy) {
          saveState();
        }
      }
    } catch (e) {
      console.error('Erro ao carregar estado local:', e);
    }
    return state;
  }

  function saveState() {
    safeStorageSet(STORAGE_KEY, JSON.stringify(state));
  }

  function escapeHtmlAttr(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function extractTickerB3(rawProduct) {
    const s = String(rawProduct || '').toUpperCase().trim();
    const m = s.match(/\b([A-Z]{4}(?:11|3|4|5|6|34|35|39)F?)\b/);
    if (!m) return '';
    let tk = m[1];
    if (/^[A-Z]{4}(?:3|4|5|6|11)F$/.test(tk)) {
      tk = tk.slice(0, -1);
    }
    return tk;
  }

  function normalizeBrokerName(rawInst) {
    const s = String(rawInst || '').trim();
    const u = s.toUpperCase();
    if (!u) return '';
    if (u.includes('XP INVESTIMENTOS')) return 'XP Investimentos';
    if (u.includes('BTG PACTUAL')) return 'BTG Pactual';
    if (u.includes('NU INVEST') || u.includes('NUBANK') || u.includes('EASYNVEST')) return 'Nubank / NuInvest';
    if (u.includes('CLEAR')) return 'Clear';
    if (u.includes('RICO')) return 'Rico';
    if (u.includes('INTER')) return 'Inter';
    if (u.includes('NOMAD')) return 'Nomad';
    if (u.includes('AVENUE')) return 'Avenue';
    if (u.includes('AGORA') || u.includes('ÁGORA')) return 'Ágora';
    if (u.includes('GENIAL')) return 'Genial';
    if (u.includes('ITAU') || u.includes('ITAÚ')) return 'Itaú Corretora';
    if (u.includes('BB BANCO DE INVESTIMENTO') || u.includes('BANCO DO BRASIL')) return 'BB Investimentos';
    return s;
  }

  function normalizeFinCategoria(rawCat, tipo) {
    const validList = tipo === 'RECEITA' ? FIN_CATEGORIAS.RECEITA : FIN_CATEGORIAS.DESPESA;
    const clean = String(rawCat || '').trim();
    if (!clean) return 'Outros';

    const exact = validList.find(c => c.toLowerCase() === clean.toLowerCase());
    if (exact) return exact;

    const stripAccents = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const norm = stripAccents(clean);
    const accentMatch = validList.find(c => stripAccents(c) === norm);
    if (accentMatch) return accentMatch;

    if (tipo === 'RECEITA') {
      if (norm.includes('salar')) return 'Salário';
      if (norm.includes('diar')) return 'Diárias';
      if (norm.includes('retorno') || norm.includes('invest') || norm.includes('divid') || norm.includes('rendim') || norm.includes('jcp')) {
        return 'Retorno Investimentos';
      }
      return 'Outros';
    } else {
      if (norm.includes('invest') || norm.includes('aporte')) return 'Investimentos financeiros';
      if (norm.includes('supermercad') || norm.includes('mercad') || norm.includes('hortifruti') || norm.includes('acougue')) return 'Supermercado';
      if (norm.includes('morad') || norm.includes('alug') || norm.includes('condom') || norm.includes('energia') || norm.includes('agua') || norm.includes('internet') || norm.includes('iptu')) return 'Moradia';
      if (norm.includes('transp') || norm.includes('combust') || norm.includes('posto') || norm.includes('uber') || norm.includes('estacion') || norm.includes('pedag')) return 'Transporte';
      if (norm.includes('lazer') || norm.includes('viag') || norm.includes('cinema') || norm.includes('restaur') || norm.includes('lanche') || norm.includes('ifood') || norm.includes('aliment')) return 'Lazer';
      if (norm.includes('compr') || norm.includes('loja') || norm.includes('vestuar') || norm.includes('eletron')) return 'Compras';
      return 'Outros';
    }
  }

  const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const fmtUSD = (v) => Number(v || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  const fmtPct = (v) => `${Number(v || 0) >= 0 ? '+' : ''}${Number(v || 0).toFixed(2).replace('.', ',')}%`;

  const fmtDate = (iso) => {
    if (!iso || !String(iso).includes('-')) return iso || '';
    const [y, m, d] = String(iso).slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  };

  function getUsdBrlRate() {
    const q = state.cotacoes['USDBRL'];
    const rate = Number(q?.cotacaoAtual) || 0;
    return rate > 0 ? rate : 5.50;
  }

  function setUsdBrlRate(newRate, isManual = true) {
    const val = Number(newRate);
    if (!isFinite(val) || val <= 0) return;
    const prev = state.cotacoes['USDBRL'] || {};
    state.cotacoes['USDBRL'] = {
      ...prev,
      mercado: 'CURRENCY',
      cotacaoAtual: val,
      nomeAtivo: prev.nomeAtivo || 'Dólar Comercial (USD/BRL)',
      manual: Boolean(isManual)
    };
    saveState();
  }

  function exportFullExcelBackup() {
    if (typeof XLSX === 'undefined') {
      alert('Biblioteca Excel indisponível. Verifique sua conexão e recarregue a página.');
      return;
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.operacoes), 'Operacoes');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.proventos), 'Proventos');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.contasMensais), 'ContasMensais');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.cartaoCredito), 'CartaoCredito');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.investimentosUsd), 'InvestimentosUSD');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.usdProventos), 'ProventosUSD');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.conversoesUsd), 'ConversoesUSD');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.rendaFixa), 'RendaFixa');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.objetivos), 'Objetivos');

    const cotArr = Object.entries(state.cotacoes).map(([ticker, info]) => ({
      ticker,
      mercado: info.mercado || 'B3',
      cotacaoAtual: info.cotacaoAtual || 0,
      variacaoDiaPct: info.variacaoDiaPct || 0,
      nomeAtivo: info.nomeAtivo || ticker
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cotArr), 'Cotacoes');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([state.metaFaculdade]), 'MetaFaculdade');

    const today = todayIso();
    XLSX.writeFile(wb, `backup_patrimonial_completo_${today}.xlsx`);
  }

  loadState();

  return {
    STORAGE_KEY,
    URL_KEY,
    TOKEN_KEY,
    GEMINI_KEY_STORAGE,
    BRAPI_TOKEN_STORAGE,
    FIN_CATEGORIAS,
    CARTAO_CATEGORIAS,
    state,
    loadState,
    saveState,
    safeStorageGet,
    safeStorageSet,
    safeStorageRemove,
    generateId,
    toLocalIso,
    todayIso,
    escapeHtmlAttr,
    parseBrNumber,
    parseBrDate,
    normalizeYearMonth,
    extractTickerB3,
    normalizeBrokerName,
    normalizeFinCategoria,
    fmtBRL,
    fmtUSD,
    fmtPct,
    fmtDate,
    getUsdBrlRate,
    setUsdBrlRate,
    exportFullExcelBackup
  };
})();
