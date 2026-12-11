// js/page-dolar.js
window.PageDolar = (() => {
  const {
    state,
    saveState,
    generateId,
    escapeHtmlAttr,
    parseBrNumber,
    parseBrDate,
    normalizeBrokerName,
    fmtBRL,
    fmtUSD,
    fmtPct,
    fmtDate,
    getUsdBrlRate,
    setUsdBrlRate
  } = window.AppCore;

  let currentSubTab = 'posicoes';
  let usdStagingItems = [];
  let charts = {
    classes: null,
    alocacao: null,
    custoSaldo: null,
    proventos: null,
    convMensal: null,
    convVet: null
  };

  const CLASSE_META = {
    ACAO: { label: 'Ação (Stock)', badge: 'bg-blue-100 text-blue-800', color: '#2563eb' },
    ETF: { label: 'ETF', badge: 'bg-indigo-100 text-indigo-800', color: '#6366f1' },
    REIT: { label: 'REIT', badge: 'bg-amber-100 text-amber-800', color: '#f59e0b' },
    RENDA_FIXA_USD: { label: 'Renda Fixa USD', badge: 'bg-emerald-100 text-emerald-800', color: '#10b981' }
  };

  function ensureCollections() {
    if (!Array.isArray(state.investimentosUsd)) state.investimentosUsd = [];
    if (!Array.isArray(state.usdProventos)) state.usdProventos = [];
    if (!Array.isArray(state.conversoesUsd)) state.conversoesUsd = [];
    if (!state.usdAtivoObjetivos || typeof state.usdAtivoObjetivos !== 'object') {
      state.usdAtivoObjetivos = {};
    }
  }

  function normalizeTickerUsd(raw) {
    return String(raw || '').toUpperCase().trim().replace(/[^A-Z0-9._-]/g, '');
  }

  function formatQty(q) {
    const num = Number(q) || 0;
    if (Number.isInteger(num)) return num.toLocaleString('pt-BR');
    return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  }

  function init() {
    ensureCollections();
    AppLayout.init('dolar');
    if (window.CalcObjetivos) CalcObjetivos.ensureStateStructures();

    const today = new Date().toISOString().split('T')[0];
    const opDataEl = document.getElementById('usdOpData');
    const prDataEl = document.getElementById('usdPrData');
    const convDataEl = document.getElementById('convData');
    if (opDataEl) opDataEl.value = today;
    if (prDataEl) prDataEl.value = today;
    if (convDataEl) convDataEl.value = today;

    const spotInput = document.getElementById('usdBrlSpotInput');
    if (spotInput) spotInput.value = getUsdBrlRate().toFixed(2);

    refreshObjetivoSelectors();
    onOperacaoClasseChange();
    window.onPageDataUpdated = () => {
      const spotEl = document.getElementById('usdBrlSpotInput');
      if (spotEl && document.activeElement !== spotEl) {
        spotEl.value = getUsdBrlRate().toFixed(2);
      }
      renderAll();
    };
    renderAll();
  }

  function updateSpotUsdBrl(rawVal) {
    const val = Number(rawVal);
    if (!isFinite(val) || val <= 0) return;
    if (typeof setUsdBrlRate === 'function') {
      setUsdBrlRate(val, true);
    } else {
      state.cotacoes['USDBRL'] = { mercado: 'CURRENCY', cotacaoAtual: val, manual: true };
      saveState();
    }
    renderAll();
  }

  function refreshObjetivoSelectors() {
    if (!window.CalcObjetivos) return;
    CalcObjetivos.ensureStateStructures();

    const objetivos = CalcObjetivos.getObjetivos();

    const dashFilterEl = document.getElementById('usdDashFilterObjetivo');
    if (dashFilterEl) {
      const prev = dashFilterEl.value || 'ALL';
      dashFilterEl.innerHTML =
        `<option value="ALL">Todos</option>` +
        `<option value="GERAL">🏦 Carteira Geral</option>` +
        objetivos.map(o => `<option value="${escapeHtmlAttr(o.id)}">${o.icone || '🎯'} ${escapeHtmlAttr(o.nome)}</option>`).join('');

      const validValues = new Set(['ALL', 'GERAL', ...objetivos.map(o => String(o.id))]);
      dashFilterEl.value = validValues.has(prev) ? prev : 'ALL';
    }

    const opObjEl = document.getElementById('usdOpObjetivoSelect');
    if (opObjEl) {
      const prevOp = opObjEl.value || 'GERAL';
      opObjEl.innerHTML = CalcObjetivos.buildObjetivoOptionsHtml(prevOp, '🏦 Carteira Geral (Manter vínculo atual)');
    }
  }

  function switchSubTab(subName) {
    currentSubTab = subName;
    ['posicoes', 'operacoes', 'proventos', 'conversoes'].forEach(name => {
      const sec = document.getElementById(`sub-${name}`);
      const btn = document.getElementById(`sub-btn-${name}`);
      const isActive = name === subName;

      if (sec) sec.classList.toggle('hidden', !isActive);
      if (btn) {
        btn.className = isActive
          ? 'px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white transition'
          : 'px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition';
      }
    });

    if (subName === 'posicoes') {
      renderCharts();
    } else if (subName === 'conversoes') {
      renderConversoesCharts();
    }
  }

  function setDashDatePreset(preset) {
    const startInput = document.getElementById('usdDashDateStart');
    const endInput = document.getElementById('usdDashDateEnd');
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];

    if (preset === 'all') {
      startInput.value = '';
      endInput.value = '';
    } else if (preset === 'ytd') {
      startInput.value = `${now.getFullYear()}-01-01`;
      endInput.value = todayStr;
    } else if (preset === '12m') {
      const past = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate());
      startInput.value = past.toISOString().split('T')[0];
      endInput.value = todayStr;
    }
    renderAll();
  }

  function clearProventosFilters() {
    document.getElementById('usdFilterPrDateStart').value = '';
    document.getElementById('usdFilterPrDateEnd').value = '';
    document.getElementById('usdFilterPrTipo').value = '';
    document.getElementById('usdFilterProventos').value = '';
    renderProventosTable();
  }

  /* =========================================================================
     CRUD OPERAÇÕES USD (AÇÕES, ETFs, REITs, RENDA FIXA USD) & OBJETIVOS
     ========================================================================= */

  function onOperacaoClasseChange() {
    const classe = document.getElementById('usdOpClasse')?.value || 'ACAO';
    const isRf = classe === 'RENDA_FIXA_USD';

    const rfExtras = document.getElementById('usdOpRfExtras');
    const lblTicker = document.getElementById('lblUsdOpTicker');
    const tickerInput = document.getElementById('usdOpTicker');
    const lblQtd = document.getElementById('lblUsdOpQuantidade');
    const qtdInput = document.getElementById('usdOpQuantidade');
    const lblPreco = document.getElementById('lblUsdOpPreco');
    const precoInput = document.getElementById('usdOpPreco');

    if (rfExtras) rfExtras.classList.toggle('hidden', !isRf);

    if (isRf) {
      if (lblTicker) lblTicker.textContent = 'Código / Título RF';
      if (tickerInput) tickerInput.placeholder = 'Ex: TBILL-6M, CD-NOMAD';
      if (lblQtd) lblQtd.textContent = 'Qtd. (1 p/ lote único)';
      if (qtdInput && !qtdInput.value) qtdInput.value = '1';
      if (lblPreco) lblPreco.textContent = 'Valor Aplicado / Unit. (US$)';
      if (precoInput) precoInput.placeholder = '1000.00';
    } else {
      if (lblTicker) lblTicker.textContent = 'Ticker (EUA)';
      if (tickerInput) tickerInput.placeholder = classe === 'ETF' ? 'Ex: VOO, SCHD' : (classe === 'REIT' ? 'Ex: O, VNQ' : 'Ex: AAPL, MSFT');
      if (lblQtd) lblQtd.textContent = 'Quantidade (Cotas)';
      if (qtdInput && qtdInput.value === '1') qtdInput.value = '';
      if (lblPreco) lblPreco.textContent = 'Preço Unit. (US$)';
      if (precoInput) precoInput.placeholder = '185.50';
    }
  }

  function changeTickerObjetivo(ticker, objetivoId) {
    if (!window.CalcObjetivos) return;
    CalcObjetivos.setUsdTickerObjetivo(ticker, objetivoId);
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function handleAddOperacao(e) {
    e.preventDefault();
    ensureCollections();

    const classeAtivo = document.getElementById('usdOpClasse').value || 'ACAO';
    const ticker = normalizeTickerUsd(document.getElementById('usdOpTicker').value);
    if (!ticker) return;

    const preco = Number(document.getElementById('usdOpPreco').value) || 0;
    const quantidade = Number(document.getElementById('usdOpQuantidade').value) || 0;
    const selectedObj = document.getElementById('usdOpObjetivoSelect')?.value || 'GERAL';
    const nomeAtivo = (document.getElementById('usdOpNomeAtivo')?.value || '').trim();
    const taxaRendimento = (document.getElementById('usdOpTaxaRendimento')?.value || '').trim();
    const vencimento = document.getElementById('usdOpVencimento')?.value || '';

    const op = {
      id: generateId('USD_OP'),
      data: document.getElementById('usdOpData').value,
      tipo: document.getElementById('usdOpTipo').value,
      classeAtivo,
      ticker,
      nomeAtivo: nomeAtivo || ticker,
      corretora: normalizeBrokerName(document.getElementById('usdOpCorretora').value.trim()),
      quantidade,
      preco,
      taxas: Number(document.getElementById('usdOpTaxas').value) || 0,
      taxaRendimento: classeAtivo === 'RENDA_FIXA_USD' ? taxaRendimento : '',
      vencimento: classeAtivo === 'RENDA_FIXA_USD' ? vencimento : '',
      observacao: document.getElementById('usdOpObs').value.trim()
    };

    state.investimentosUsd.push(op);

    if (!state.cotacoes[ticker]) {
      state.cotacoes[ticker] = {
        mercado: classeAtivo === 'RENDA_FIXA_USD' ? 'RF_USD' : 'USD',
        cotacaoAtual: preco,
        variacaoDiaPct: 0,
        nomeAtivo: nomeAtivo || ticker,
        manual: true
      };
    } else if (nomeAtivo) {
      state.cotacoes[ticker].nomeAtivo = nomeAtivo;
    }

    if (window.CalcObjetivos && selectedObj && selectedObj !== 'GERAL') {
      CalcObjetivos.setUsdTickerObjetivo(ticker, selectedObj);
    }

    document.getElementById('usdOpTicker').value = '';
    document.getElementById('usdOpQuantidade').value = classeAtivo === 'RENDA_FIXA_USD' ? '1' : '';
    document.getElementById('usdOpPreco').value = '';
    document.getElementById('usdOpTaxas').value = '0';
    if (document.getElementById('usdOpNomeAtivo')) document.getElementById('usdOpNomeAtivo').value = '';
    if (document.getElementById('usdOpTaxaRendimento')) document.getElementById('usdOpTaxaRendimento').value = '';
    if (document.getElementById('usdOpVencimento')) document.getElementById('usdOpVencimento').value = '';
    document.getElementById('usdOpObs').value = '';

    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function deleteOperacao(id) {
    if (!confirm('Remover esta operação em Dólar?')) return;
    ensureCollections();
    state.deletedIds = Array.from(new Set([...(state.deletedIds || []), String(id)]));
    state.investimentosUsd = state.investimentosUsd.filter(o => String(o.id) !== String(id));
    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function updateManualPrice(ticker, newValue) {
    const val = Number(newValue);
    if (isNaN(val) || val < 0) return;
    if (!state.cotacoes[ticker]) state.cotacoes[ticker] = { mercado: 'USD' };
    state.cotacoes[ticker].cotacaoAtual = val;
    state.cotacoes[ticker].manual = true;
    saveState();
    renderAll();
  }

  /* =========================================================================
     CRUD DIVIDENDOS, JUROS RF USD & BONIFICAÇÕES
     ========================================================================= */

  function toggleProventoFields() {
    const tipo = document.getElementById('usdPrTipo').value;
    const isBonif = tipo === 'BONIFICACAO';
    const isDiv = tipo === 'DIVIDENDO' || tipo === 'REIT_DIVIDEND';

    document.getElementById('btnCalcIrEua').classList.toggle('hidden', !isDiv);
    document.getElementById('divUsdQtdBonificada').classList.toggle('hidden', !isBonif);
    document.getElementById('divUsdPrBruto').classList.toggle('hidden', isBonif);
    document.getElementById('divUsdPrImposto').classList.toggle('hidden', isBonif);
    document.getElementById('lblUsdPrLiquido').textContent = isBonif
      ? 'Custo Atribuído (US$ — opcional)'
      : 'Valor Líquido (US$)';
  }

  function syncProventoValues(changed) {
    const brutoEl = document.getElementById('usdPrValorBruto');
    const impEl = document.getElementById('usdPrImposto');
    const liqEl = document.getElementById('usdPrValorLiquido');

    const bruto = Math.max(0, Number(brutoEl.value) || 0);
    let imp = Math.max(0, Number(impEl.value) || 0);
    let liq = Math.max(0, Number(liqEl.value) || 0);

    if (changed === 'bruto' || changed === 'imposto') {
      liq = Math.max(0, bruto - imp);
      liqEl.value = bruto > 0 ? liq.toFixed(2) : '';
    } else if (changed === 'liquido') {
      imp = Math.max(0, bruto - liq);
      impEl.value = bruto > 0 ? imp.toFixed(2) : '0';
    }
  }

  function aplicarDescontoIREUA() {
    const bruto = Math.max(0, Number(document.getElementById('usdPrValorBruto').value) || 0);
    if (bruto <= 0) return;
    const imp = Number((bruto * 0.30).toFixed(2));
    const liq = Number((bruto - imp).toFixed(2));
    document.getElementById('usdPrImposto').value = imp.toFixed(2);
    document.getElementById('usdPrValorLiquido').value = liq.toFixed(2);
  }

  function handleAddProvento(e) {
    e.preventDefault();
    ensureCollections();

    const tipo = document.getElementById('usdPrTipo').value;
    const ticker = normalizeTickerUsd(document.getElementById('usdPrTicker').value);
    if (!ticker) return;

    const valorBruto = tipo === 'BONIFICACAO' ? 0 : (Number(document.getElementById('usdPrValorBruto').value) || 0);
    const impostoRetido = tipo === 'BONIFICACAO' ? 0 : (Number(document.getElementById('usdPrImposto').value) || 0);
    const rawLiq = document.getElementById('usdPrValorLiquido').value;
    const valorLiquido = rawLiq !== ''
      ? Math.max(0, Number(rawLiq))
      : Math.max(0, Number((valorBruto - impostoRetido).toFixed(2)));

    const pr = {
      id: generateId('USD_PR'),
      data: document.getElementById('usdPrData').value,
      tipo,
      ticker,
      valorBruto: valorBruto > 0 ? valorBruto : valorLiquido,
      impostoRetido,
      valorLiquido,
      qtdBonificada: tipo === 'BONIFICACAO' ? (Number(document.getElementById('usdPrQtdBonif').value) || 0) : 0,
      observacao: document.getElementById('usdPrObs').value.trim()
    };

    state.usdProventos.push(pr);

    document.getElementById('usdPrTicker').value = '';
    document.getElementById('usdPrValorBruto').value = '';
    document.getElementById('usdPrImposto').value = '0';
    document.getElementById('usdPrValorLiquido').value = '';
    document.getElementById('usdPrQtdBonif').value = '';
    document.getElementById('usdPrObs').value = '';

    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function deleteProvento(id) {
    if (!confirm('Remover este lançamento de provento/juros em Dólar?')) return;
    ensureCollections();
    state.deletedIds = Array.from(new Set([...(state.deletedIds || []), String(id)]));
    state.usdProventos = state.usdProventos.filter(p => String(p.id) !== String(id));
    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  /* =========================================================================
     CRUD CONVERSÕES BRL <-> USD (IOF, SPREAD E CÂMBIO EFETIVO VET)
     ========================================================================= */

  function aplicarIofPreset(rate) {
    const brl = Math.max(0, Number(document.getElementById('convValorBRL').value) || 0);
    if (brl <= 0) return;
    const iof = Number((brl * rate).toFixed(2));
    document.getElementById('convIofBRL').value = iof.toFixed(2);
    syncConversaoCalc('iof');
  }

  function syncConversaoCalc(changed) {
    const brl = Math.max(0, Number(document.getElementById('convValorBRL').value) || 0);
    const spot = Math.max(0, Number(document.getElementById('convCotacaoComercial').value) || 0);
    const iof = Math.max(0, Number(document.getElementById('convIofBRL').value) || 0);
    let spread = Math.max(0, Number(document.getElementById('convSpreadBRL').value) || 0);
    let usd = Math.max(0, Number(document.getElementById('convValorUSD').value) || 0);

    if (changed === 'usd' && brl > 0 && usd > 0 && spot > 0) {
      // Se o usuário informou R$ gasto, cotação comercial, IOF e US$ líquido recebido:
      // Valor equivalente em R$ na cotação comercial = usd * spot. Diferença total = brl - (usd * spot)
      const totalCustoImpl = Math.max(0, brl - (usd * spot));
      spread = Math.max(0, Number((totalCustoImpl - iof).toFixed(2)));
      document.getElementById('convSpreadBRL').value = spread.toFixed(2);
    } else if ((changed === 'brl' || changed === 'comercial' || changed === 'iof' || changed === 'spread') && brl > 0 && spot > 0 && !document.getElementById('convValorUSD').dataset.manual) {
      const liquidoBrl = Math.max(0, brl - iof - spread);
      usd = Number((liquidoBrl / spot).toFixed(2));
      document.getElementById('convValorUSD').value = usd > 0 ? usd.toFixed(2) : '';
    }

    if (changed === 'usd') {
      document.getElementById('convValorUSD').dataset.manual = usd > 0 ? '1' : '';
    }

    const vet = (brl > 0 && usd > 0) ? (brl / usd) : 0;
    const custoTotalBrl = iof + spread;
    const custoPct = brl > 0 ? (custoTotalBrl / brl) * 100 : 0;

    const previewEl = document.getElementById('convVetPreview');
    if (previewEl) {
      previewEl.textContent = vet > 0
        ? `Câmbio Efetivo (VET): R$ ${vet.toFixed(4).replace('.', ',')} / US$ • Encargos: ${fmtBRL(custoTotalBrl)} (${custoPct.toFixed(2).replace('.', ',')}%)`
        : 'Câmbio Efetivo (VET): R$ 0,0000 / US$';
    }
  }

  function handleAddConversao(e) {
    e.preventDefault();
    ensureCollections();

    const tipo = document.getElementById('convTipo').value || 'REMESSA_BRL_USD';
    const valorBRL = Math.max(0, Number(document.getElementById('convValorBRL').value) || 0);
    const cotacaoComercial = Math.max(0, Number(document.getElementById('convCotacaoComercial').value) || 0);
    const iofBRL = Math.max(0, Number(document.getElementById('convIofBRL').value) || 0);
    const spreadBRL = Math.max(0, Number(document.getElementById('convSpreadBRL').value) || 0);
    const valorUSD = Math.max(0, Number(document.getElementById('convValorUSD').value) || 0);

    if (valorBRL <= 0 || valorUSD <= 0) {
      alert('Informe valores válidos em Reais (R$) e Dólares (US$).');
      return;
    }

    const conv = {
      id: generateId('USD_CONV'),
      data: document.getElementById('convData').value,
      tipo,
      corretora: normalizeBrokerName(document.getElementById('convCorretora').value.trim()),
      valorBRL,
      cotacaoComercial,
      iofBRL,
      spreadBRL,
      valorUSD,
      cambioEfetivo: Number((valorBRL / valorUSD).toFixed(4)),
      observacao: document.getElementById('convObs').value.trim()
    };

    state.conversoesUsd.push(conv);

    document.getElementById('convValorBRL').value = '';
    document.getElementById('convCotacaoComercial').value = '';
    document.getElementById('convIofBRL').value = '0';
    document.getElementById('convSpreadBRL').value = '0';
    const usdEl = document.getElementById('convValorUSD');
    usdEl.value = '';
    delete usdEl.dataset.manual;
    document.getElementById('convObs').value = '';
    syncConversaoCalc('reset');

    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function deleteConversao(id) {
    if (!confirm('Remover este registro de conversão de câmbio?')) return;
    ensureCollections();
    state.deletedIds = Array.from(new Set([...(state.deletedIds || []), String(id)]));
    state.conversoesUsd = state.conversoesUsd.filter(c => String(c.id) !== String(id));
    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  /* =========================================================================
     CÁLCULO CONSOLIDADO (ATIVOS USD + DIVIDENDOS + CONVERSÕES BRL -> USD)
     ========================================================================= */

  function calculateConversionsSummary() {
    ensureCollections();
    const spotRate = getUsdBrlRate();

    let totalGastoBRL = 0;
    let totalRecebidoUSD = 0;
    let totalIofBRL = 0;
    let totalSpreadBRL = 0;
    let remessasCount = 0;

    let totalRepatriadoUSD = 0;
    let totalRepatriadoBRL = 0;

    state.conversoesUsd.forEach(c => {
      const brl = Number(c.valorBRL) || 0;
      const usd = Number(c.valorUSD) || 0;
      const iof = Number(c.iofBRL) || 0;
      const spread = Number(c.spreadBRL) || 0;

      if (c.tipo === 'REPATRIACAO_USD_BRL') {
        totalRepatriadoUSD += usd;
        totalRepatriadoBRL += brl;
      } else {
        totalGastoBRL += brl;
        totalRecebidoUSD += usd;
        totalIofBRL += iof;
        totalSpreadBRL += spread;
        remessasCount += 1;
      }
    });

    const totalCustosBRL = totalIofBRL + totalSpreadBRL;
    const custoPct = totalGastoBRL > 0 ? (totalCustosBRL / totalGastoBRL) * 100 : 0;
    const cambioEfetivoMedio = totalRecebidoUSD > 0 ? (totalGastoBRL / totalRecebidoUSD) : 0;
    const diffSpotPct = cambioEfetivoMedio > 0 ? ((spotRate - cambioEfetivoMedio) / cambioEfetivoMedio) * 100 : 0;

    // Fluxo de caixa USD global (para calcular quanto está em conta USD não investida)
    let totalComprasAtivosUSD = 0;
    let totalVendasAtivosUSD = 0;
    state.investimentosUsd.forEach(op => {
      const qtd = Number(op.quantidade) || 0;
      const preco = Number(op.preco) || 0;
      const taxas = Number(op.taxas) || 0;
      if (op.tipo === 'VENDA') {
        totalVendasAtivosUSD += Math.max(0, (qtd * preco) - taxas);
      } else {
        totalComprasAtivosUSD += (qtd * preco) + taxas;
      }
    });

    const totalProventosLiquidosHistoricoUSD = state.usdProventos.reduce(
      (acc, pr) => acc + (pr.tipo !== 'BONIFICACAO' ? (Number(pr.valorLiquido) || 0) : 0),
      0
    );

    const caixaUsdDisponivel = (totalRecebidoUSD - totalRepatriadoUSD + totalProventosLiquidosHistoricoUSD + totalVendasAtivosUSD) - totalComprasAtivosUSD;

    return {
      spotRate,
      remessasCount,
      totalGastoBRL,
      totalRecebidoUSD,
      totalIofBRL,
      totalSpreadBRL,
      totalCustosBRL,
      custoPct,
      cambioEfetivoMedio,
      diffSpotPct,
      totalRepatriadoUSD,
      totalRepatriadoBRL,
      caixaUsdDisponivel
    };
  }

  function calculateAnnualProventos() {
    ensureCollections();
    const byYear = {};
    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth() + 1;
    const spotRate = getUsdBrlRate();

    state.usdProventos.forEach(pr => {
      if (pr.tipo === 'BONIFICACAO' || !pr.data) return;
      const yearStr = String(pr.data).slice(0, 4);
      if (!/^\d{4}$/.test(yearStr)) return;

      if (!byYear[yearStr]) {
        byYear[yearStr] = { year: Number(yearStr), DIVIDENDO: 0, REIT_DIVIDEND: 0, JUROS_RF_USD: 0, total: 0 };
      }

      const val = Number(pr.valorLiquido) || 0;
      const tipoKey = byYear[yearStr][pr.tipo] !== undefined ? pr.tipo : 'DIVIDENDO';
      byYear[yearStr][tipoKey] += val;
      byYear[yearStr].total += val;
    });

    return Object.values(byYear)
      .sort((a, b) => b.year - a.year)
      .map(item => {
        const mesesBase = item.year === currentYear ? currentMonth : 12;
        return {
          ...item,
          totalBRL: item.total * spotRate,
          mesesBase,
          mediaMensalAno: mesesBase > 0 ? item.total / mesesBase : 0
        };
      });
  }

  function calculatePortfolio() {
    ensureCollections();
    const dashStart = document.getElementById('usdDashDateStart')?.value || '';
    const dashEnd = document.getElementById('usdDashDateEnd')?.value || '';
    const filterObj = document.getElementById('usdDashFilterObjetivo')?.value || 'ALL';
    const filterClasse = document.getElementById('usdDashFilterClasse')?.value || 'ALL';
    const spotRate = getUsdBrlRate();

    const inDateRange = (dateStr) => {
      if (!dateStr) return true;
      if (dashStart && dateStr < dashStart) return false;
      if (dashEnd && dateStr > dashEnd) return false;
      return true;
    };

    const matchesObjetivoFilter = (ticker) => {
      if (filterObj === 'ALL') return true;
      const assigned = window.CalcObjetivos ? CalcObjetivos.getUsdTickerObjetivo(ticker) : 'GERAL';
      return assigned === filterObj;
    };

    const events = [];
    state.investimentosUsd.forEach(op => {
      if (!dashEnd || (op.data || '') <= dashEnd) {
        events.push({ sortDate: op.data || '1900-01-01', order: op.tipo === 'COMPRA' ? 1 : 3, kind: 'OP', data: op });
      }
    });

    state.usdProventos.forEach(pr => {
      if (!dashEnd || (pr.data || '') <= dashEnd) {
        events.push({ sortDate: pr.data || '1900-01-01', order: pr.tipo === 'BONIFICACAO' ? 2 : 4, kind: 'PR', data: pr });
      }
    });

    events.sort((a, b) => a.sortDate.localeCompare(b.sortDate) || a.order - b.order);

    const assets = {};
    let lucroRealizadoVendasUSD = 0;
    let totalProventosPeriodoUSD = 0;

    const ensureAsset = (ticker, classeAtivo = 'ACAO', nomeAtivo = '', taxaRendimento = '', vencimento = '') => {
      if (!assets[ticker]) {
        assets[ticker] = {
          ticker,
          classeAtivo: classeAtivo || 'ACAO',
          nomeAtivo: nomeAtivo || ticker,
          taxaRendimento: taxaRendimento || '',
          vencimento: vencimento || '',
          quantidade: 0,
          custoTotalUSD: 0,
          precoMedioUSD: 0,
          proventosRecebidosUSD: 0,
          lucroRealizadoUSD: 0
        };
      } else {
        if (classeAtivo) assets[ticker].classeAtivo = classeAtivo;
        if (nomeAtivo) assets[ticker].nomeAtivo = nomeAtivo;
        if (taxaRendimento) assets[ticker].taxaRendimento = taxaRendimento;
        if (vencimento) assets[ticker].vencimento = vencimento;
      }
      return assets[ticker];
    };

    events.forEach(ev => {
      if (ev.kind === 'OP') {
        const op = ev.data;
        const a = ensureAsset(op.ticker, op.classeAtivo, op.nomeAtivo, op.taxaRendimento, op.vencimento);
        const qtd = Number(op.quantidade) || 0;
        const preco = Number(op.preco) || 0;
        const taxas = Number(op.taxas) || 0;

        if (op.tipo === 'COMPRA') {
          const custoCompra = (qtd * preco) + taxas;
          a.quantidade += qtd;
          a.custoTotalUSD += custoCompra;
          a.precoMedioUSD = a.quantidade > 0 ? a.custoTotalUSD / a.quantidade : 0;
        } else if (op.tipo === 'VENDA') {
          const qtdVendida = Math.min(qtd, a.quantidade);
          const valorLiquidoVenda = (qtd * preco) - taxas;
          const custoBaixado = qtdVendida * a.precoMedioUSD;
          const resultado = valorLiquidoVenda - custoBaixado;

          a.quantidade -= qtdVendida;
          a.custoTotalUSD = Math.max(0, a.custoTotalUSD - custoBaixado);
          if (a.quantidade <= 1e-9) {
            a.quantidade = 0;
            a.custoTotalUSD = 0;
            a.precoMedioUSD = 0;
          }
          if (inDateRange(op.data) && matchesObjetivoFilter(op.ticker) && (filterClasse === 'ALL' || a.classeAtivo === filterClasse)) {
            a.lucroRealizadoUSD += resultado;
            lucroRealizadoVendasUSD += resultado;
          }
        }
      } else if (ev.kind === 'PR') {
        const pr = ev.data;
        const a = ensureAsset(pr.ticker);
        if (pr.tipo === 'BONIFICACAO') {
          a.quantidade += (Number(pr.qtdBonificada) || 0);
          a.custoTotalUSD += (Number(pr.valorLiquido) || 0);
          a.precoMedioUSD = a.quantidade > 0 ? a.custoTotalUSD / a.quantidade : 0;
        } else if (inDateRange(pr.data) && matchesObjetivoFilter(pr.ticker) && (filterClasse === 'ALL' || a.classeAtivo === filterClasse)) {
          const val = Number(pr.valorLiquido) || 0;
          a.proventosRecebidosUSD += val;
          totalProventosPeriodoUSD += val;
        }
      }
    });

    const activeList = Object.values(assets)
      .filter(a => a.quantidade > 1e-9 && matchesObjetivoFilter(a.ticker) && (filterClasse === 'ALL' || a.classeAtivo === filterClasse))
      .map(a => {
        const quoteObj = state.cotacoes[a.ticker] || { cotacaoAtual: a.precoMedioUSD, variacaoDiaPct: 0, nomeAtivo: a.nomeAtivo || a.ticker };
        const cotacao = Number(quoteObj.cotacaoAtual) > 0 ? Number(quoteObj.cotacaoAtual) : a.precoMedioUSD;
        const saldoAtualUSD = a.quantidade * cotacao;
        const lucroPosicaoUSD = saldoAtualUSD - a.custoTotalUSD;
        const lucroPosicaoPct = a.custoTotalUSD > 0 ? (lucroPosicaoUSD / a.custoTotalUSD) * 100 : 0;
        const yocPct = a.custoTotalUSD > 0 ? (a.proventosRecebidosUSD / a.custoTotalUSD) * 100 : 0;
        const objetivoId = window.CalcObjetivos ? CalcObjetivos.getUsdTickerObjetivo(a.ticker) : 'GERAL';

        return {
          ...a,
          objetivoId,
          nomeAtivo: a.nomeAtivo && a.nomeAtivo !== a.ticker ? a.nomeAtivo : (quoteObj.nomeAtivo || a.ticker),
          cotacao,
          variacaoDiaPct: Number(quoteObj.variacaoDiaPct) || 0,
          manualQuote: Boolean(quoteObj.manual),
          saldoAtualUSD,
          saldoAtualBRL: saldoAtualUSD * spotRate,
          lucroPosicaoUSD,
          lucroPosicaoPct,
          yocPct
        };
      })
      .sort((a, b) => b.saldoAtualUSD - a.saldoAtualUSD);

    const patrimonioTotalUSD = activeList.reduce((acc, item) => acc + item.saldoAtualUSD, 0);
    const custoTotalCarteiraUSD = activeList.reduce((acc, item) => acc + item.custoTotalUSD, 0);

    const byClasseUSD = { ACAO: 0, ETF: 0, REIT: 0, RENDA_FIXA_USD: 0 };
    activeList.forEach(item => {
      item.participacaoPct = patrimonioTotalUSD > 0 ? (item.saldoAtualUSD / patrimonioTotalUSD) * 100 : 0;
      const clsKey = byClasseUSD[item.classeAtivo] !== undefined ? item.classeAtivo : 'ACAO';
      byClasseUSD[clsKey] += item.saldoAtualUSD;
    });

    const convSummary = calculateConversionsSummary();
    const valorTotalAtualComCaixaBRL = (patrimonioTotalUSD + Math.max(0, convSummary.caixaUsdDisponivel) + convSummary.totalRepatriadoUSD) * spotRate;
    const resultadoRealBRL = convSummary.totalGastoBRL > 0
      ? (valorTotalAtualComCaixaBRL - convSummary.totalGastoBRL)
      : ((patrimonioTotalUSD - custoTotalCarteiraUSD + totalProventosPeriodoUSD) * spotRate);

    return {
      activeList,
      byClasseUSD,
      spotRate,
      patrimonioTotalUSD,
      patrimonioTotalBRL: patrimonioTotalUSD * spotRate,
      custoTotalCarteiraUSD,
      custoTotalCarteiraBRL: custoTotalCarteiraUSD * spotRate,
      valorizacaoUSD: patrimonioTotalUSD - custoTotalCarteiraUSD,
      valorizacaoPct: custoTotalCarteiraUSD > 0 ? ((patrimonioTotalUSD - custoTotalCarteiraUSD) / custoTotalCarteiraUSD) * 100 : 0,
      totalProventosPeriodoUSD,
      totalProventosPeriodoBRL: totalProventosPeriodoUSD * spotRate,
      yocGeral: custoTotalCarteiraUSD > 0 ? (totalProventosPeriodoUSD / custoTotalCarteiraUSD) * 100 : 0,
      lucroRealizadoVendasUSD,
      resultadoRealBRL,
      convSummary,
      dashStart,
      dashEnd,
      filterObj,
      filterClasse
    };
  }

  /* =========================================================================
     RENDERIZAÇÃO COMPLETA (KPIs, GRÁFICOS, TABELAS E CONVERSÕES)
     ========================================================================= */

  function renderAll() {
    refreshObjetivoSelectors();

    const summary = calculatePortfolio();
    const annualProventos = calculateAnnualProventos();

    renderKPIs(summary);
    renderAnnualProventosTable(annualProventos);
    renderPortfolioTable(summary.activeList);
    renderOperacoesTable();
    renderProventosTable();
    renderConversoesSection(summary.convSummary);

    if (currentSubTab === 'posicoes') {
      renderCharts(summary);
    } else if (currentSubTab === 'conversoes') {
      renderConversoesCharts();
    }
  }

  function renderKPIs(s) {
    const classesAtivas = Object.values(s.byClasseUSD).filter(v => v > 0).length;

    document.getElementById('usdKpiPatrimonio').textContent = fmtUSD(s.patrimonioTotalUSD);
    document.getElementById('usdKpiPatrimonioBrl').textContent = `≈ ${fmtBRL(s.patrimonioTotalBRL)}`;
    document.getElementById('usdKpiAtivosCount').textContent = `${s.activeList.length} ativo(s) • ${classesAtivas} classe(s)`;

    document.getElementById('usdKpiCusto').textContent = fmtUSD(s.custoTotalCarteiraUSD);
    document.getElementById('usdKpiCustoBrl').textContent = `≈ ${fmtBRL(s.custoTotalCarteiraBRL)} (câmbio atual)`;

    const elVal = document.getElementById('usdKpiValorizacao');
    const elValPct = document.getElementById('usdKpiValorizacaoPct');
    elVal.textContent = fmtUSD(s.valorizacaoUSD);
    elVal.className = `text-2xl font-bold mt-1 ${s.valorizacaoUSD >= 0 ? 'text-emerald-600' : 'text-rose-600'}`;
    elValPct.textContent = fmtPct(s.valorizacaoPct);
    elValPct.className = `text-xs font-semibold mt-0.5 ${s.valorizacaoPct >= 0 ? 'text-emerald-600' : 'text-rose-600'}`;
    document.getElementById('usdKpiResultadoRealBrl').textContent = `Resultado total BRL: ${fmtBRL(s.resultadoRealBRL)}`;

    document.getElementById('usdKpiProventos').textContent = fmtUSD(s.totalProventosPeriodoUSD);
    document.getElementById('usdKpiProventosBrl').textContent = `≈ ${fmtBRL(s.totalProventosPeriodoBRL)} líquidos`;
    document.getElementById('usdKpiYoC').textContent = `Yield on Cost: ${s.yocGeral.toFixed(2).replace('.', ',')}%`;

    const c = s.convSummary;
    document.getElementById('usdKpiCambioMedio').textContent = c.cambioEfetivoMedio > 0
      ? `R$ ${c.cambioEfetivoMedio.toFixed(2).replace('.', ',')}`
      : `R$ ${s.spotRate.toFixed(2).replace('.', ',')}`;
    const caixaEl = document.getElementById('usdKpiCaixaUsd');
    caixaEl.textContent = `Caixa livre: ${fmtUSD(c.caixaUsdDisponivel)}`;
    caixaEl.className = `text-xs font-semibold mt-0.5 ${c.caixaUsdDisponivel >= -0.01 ? 'text-slate-700' : 'text-amber-700'}`;
    document.getElementById('usdKpiRemessasResumo').textContent =
      `Gasto: ${fmtBRL(c.totalGastoBRL)} → ${fmtUSD(c.totalRecebidoUSD)}`;
  }

  function renderAnnualProventosTable(annualList) {
    const tbody = document.getElementById('usdAnnualProventosTableBody');
    const totalHistoricoUSD = annualList.reduce((acc, y) => acc + y.total, 0);
    const totalHistoricoBRL = totalHistoricoUSD * getUsdBrlRate();
    document.getElementById('usdAnnualGlobalSummaryBadge').textContent =
      `Total Histórico: ${fmtUSD(totalHistoricoUSD)} (≈ ${fmtBRL(totalHistoricoBRL)})`;

    if (annualList.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="py-6 text-center text-slate-400">Nenhum dividendo ou rendimento em Dólar registrado ainda.</td></tr>`;
      return;
    }

    tbody.innerHTML = annualList.map(row => `
      <tr class="hover:bg-slate-50 transition">
        <td class="py-3 px-4 font-bold text-slate-900">${row.year}</td>
        <td class="py-3 px-4 text-right text-slate-600">${fmtUSD(row.DIVIDENDO)}</td>
        <td class="py-3 px-4 text-right text-slate-600">${fmtUSD(row.REIT_DIVIDEND)}</td>
        <td class="py-3 px-4 text-right text-slate-600">${fmtUSD(row.JUROS_RF_USD)}</td>
        <td class="py-3 px-4 text-right font-bold text-emerald-700">${fmtUSD(row.total)}</td>
        <td class="py-3 px-4 text-right text-slate-600">${fmtBRL(row.totalBRL)}</td>
        <td class="py-3 px-4 text-center text-xs text-slate-500">${row.mesesBase} mês(es)</td>
        <td class="py-3 px-4 text-right font-bold text-blue-700">${fmtUSD(row.mediaMensalAno)} / mês</td>
      </tr>
    `).join('');
  }

  function renderPortfolioTable(list) {
    const tbody = document.getElementById('usdPortfolioTableBody');
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="12" class="py-8 text-center text-slate-400">Nenhuma posição ativa em Dólar no filtro selecionado.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(item => {
      const profitClass = item.lucroPosicaoUSD >= 0 ? 'text-emerald-600' : 'text-rose-600';
      const dayClass = item.variacaoDiaPct >= 0 ? 'text-emerald-600' : 'text-rose-600';
      const clsMeta = CLASSE_META[item.classeAtivo] || CLASSE_META.ACAO;
      const currentObjId = String(item.objetivoId || 'GERAL');
      const objOptionsHtml = window.CalcObjetivos
        ? CalcObjetivos.buildObjetivoOptionsHtml(currentObjId, '🏦 Carteira Geral')
        : `<option value="GERAL" selected>🏦 Carteira Geral</option>`;
      const objSelectStyle = currentObjId !== 'GERAL'
        ? 'border-blue-300 bg-blue-50/60 text-blue-800 font-semibold'
        : 'border-slate-300 bg-white text-slate-700';

      const rfSubDetails = item.classeAtivo === 'RENDA_FIXA_USD' && (item.taxaRendimento || item.vencimento)
        ? `<div class="text-[11px] text-emerald-700 font-medium">${escapeHtmlAttr(item.taxaRendimento || '')}${item.vencimento ? ` • Venc. ${fmtDate(item.vencimento)}` : ''}</div>`
        : '';

      return `
        <tr class="hover:bg-slate-50 transition">
          <td class="py-3 px-4">
            <div class="font-bold text-slate-900">${escapeHtmlAttr(item.ticker)}</div>
            <div class="text-xs text-slate-400 truncate max-w-[160px]">${escapeHtmlAttr(item.nomeAtivo)}</div>
            ${rfSubDetails}
          </td>
          <td class="py-3 px-4 whitespace-nowrap">
            <span class="px-2 py-0.5 rounded text-xs font-semibold ${clsMeta.badge}">${clsMeta.label}</span>
          </td>
          <td class="py-3 px-4">
            <select onchange="PageDolar.changeTickerObjetivo('${escapeHtmlAttr(item.ticker)}', this.value)"
              title="Vincular ou transferir este ativo para um objetivo"
              class="max-w-[180px] rounded-lg border ${objSelectStyle} px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500">
              ${objOptionsHtml}
            </select>
          </td>
          <td class="py-3 px-4 text-right font-medium">${formatQty(item.quantidade)}</td>
          <td class="py-3 px-4 text-right">${fmtUSD(item.precoMedioUSD)}</td>
          <td class="py-3 px-4 text-right">
            <input
              type="number"
              step="0.01"
              value="${item.cotacao.toFixed(2)}"
              onchange="PageDolar.updateManualPrice('${escapeHtmlAttr(item.ticker)}', this.value)"
              class="w-24 text-right rounded border border-slate-300 px-2 py-1 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
              title="${item.manualQuote ? 'Cotação / saldo editado manualmente' : 'Cotação via Google Finance'}"
            />
          </td>
          <td class="py-3 px-4 text-right text-xs font-semibold ${dayClass}">${fmtPct(item.variacaoDiaPct)}</td>
          <td class="py-3 px-4 text-right text-slate-600">${fmtUSD(item.custoTotalUSD)}</td>
          <td class="py-3 px-4 text-right">
            <div class="font-bold text-slate-900">${fmtUSD(item.saldoAtualUSD)}</div>
            <div class="text-[11px] text-slate-500">${fmtBRL(item.saldoAtualBRL)}</div>
          </td>
          <td class="py-3 px-4 text-right font-semibold ${profitClass}">
            <div>${fmtUSD(item.lucroPosicaoUSD)}</div>
            <div class="text-xs">${fmtPct(item.lucroPosicaoPct)}</div>
          </td>
          <td class="py-3 px-4 text-right text-emerald-700">
            <div>${fmtUSD(item.proventosRecebidosUSD)}</div>
            <div class="text-xs text-slate-400">YoC ${item.yocPct.toFixed(2).replace('.', ',')}%</div>
          </td>
          <td class="py-3 px-4 text-right font-medium text-slate-700">${item.participacaoPct.toFixed(1).replace('.', ',')}%</td>
        </tr>
      `;
    }).join('');
  }

  function renderOperacoesTable() {
    ensureCollections();
    const filterTicker = (document.getElementById('usdFilterOperacoes')?.value || '').trim().toUpperCase();
    const filterClasse = document.getElementById('usdFilterOpClasse')?.value || '';
    const filterCorr = (document.getElementById('usdFilterOpCorretora')?.value || '').trim().toLowerCase();
    const tbody = document.getElementById('usdOperacoesTableBody');
    if (!tbody) return;

    const rows = [...state.investimentosUsd]
      .filter(op => {
        if (filterTicker && !(op.ticker || '').includes(filterTicker)) return false;
        if (filterClasse && (op.classeAtivo || 'ACAO') !== filterClasse) return false;
        if (filterCorr && !(op.corretora || '').toLowerCase().includes(filterCorr)) return false;
        return true;
      })
      .sort((a, b) => (b.data || '').localeCompare(a.data || ''));

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="11" class="py-6 text-center text-slate-400">Nenhuma operação em Dólar encontrada.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map(op => {
      const total = (Number(op.quantidade) * Number(op.preco)) + (op.tipo === 'COMPRA' ? (Number(op.taxas) || 0) : -(Number(op.taxas) || 0));
      const badge = op.tipo === 'COMPRA' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800';
      const clsMeta = CLASSE_META[op.classeAtivo] || CLASSE_META.ACAO;
      const obsExtra = [op.nomeAtivo && op.nomeAtivo !== op.ticker ? op.nomeAtivo : '', op.taxaRendimento, op.observacao]
        .filter(Boolean)
        .join(' • ');

      return `
        <tr class="hover:bg-slate-50">
          <td class="py-2.5 px-4 whitespace-nowrap">${fmtDate(op.data)}</td>
          <td class="py-2.5 px-4"><span class="px-2 py-0.5 rounded text-xs font-semibold ${badge}">${op.tipo}</span></td>
          <td class="py-2.5 px-4"><span class="px-2 py-0.5 rounded text-xs font-semibold ${clsMeta.badge}">${clsMeta.label}</span></td>
          <td class="py-2.5 px-4 font-bold">${escapeHtmlAttr(op.ticker)}</td>
          <td class="py-2.5 px-4 text-xs font-medium text-slate-700">${escapeHtmlAttr(op.corretora || '-')}</td>
          <td class="py-2.5 px-4 text-right">${formatQty(op.quantidade)}</td>
          <td class="py-2.5 px-4 text-right">${fmtUSD(op.preco)}</td>
          <td class="py-2.5 px-4 text-right text-slate-500">${fmtUSD(op.taxas)}</td>
          <td class="py-2.5 px-4 text-right font-semibold">${fmtUSD(total)}</td>
          <td class="py-2.5 px-4 text-xs text-slate-500">${escapeHtmlAttr(obsExtra || '-')}</td>
          <td class="py-2.5 px-4 text-center">
            <button type="button" onclick="PageDolar.deleteOperacao('${escapeHtmlAttr(op.id)}')" class="text-rose-600 hover:underline text-xs font-medium">Excluir</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderProventosTable() {
    ensureCollections();
    const filterTicker = (document.getElementById('usdFilterProventos')?.value || '').trim().toUpperCase();
    const filterTipo = document.getElementById('usdFilterPrTipo')?.value || '';
    const dateStart = document.getElementById('usdFilterPrDateStart')?.value || '';
    const dateEnd = document.getElementById('usdFilterPrDateEnd')?.value || '';
    const tbody = document.getElementById('usdProventosTableBody');
    if (!tbody) return;

    const rows = [...state.usdProventos]
      .filter(pr => {
        if (filterTicker && !(pr.ticker || '').includes(filterTicker)) return false;
        if (filterTipo && pr.tipo !== filterTipo) return false;
        if (dateStart && (pr.data || '') < dateStart) return false;
        if (dateEnd && (pr.data || '') > dateEnd) return false;
        return true;
      })
      .sort((a, b) => (b.data || '').localeCompare(a.data || ''));

    const totalFiltradoUSD = rows.reduce((acc, pr) => acc + (pr.tipo !== 'BONIFICACAO' ? (Number(pr.valorLiquido) || 0) : 0), 0);
    const totalFiltradoBRL = totalFiltradoUSD * getUsdBrlRate();
    document.getElementById('usdProventosFilteredTotalBadge').textContent =
      `Total Líquido no Filtro: ${fmtUSD(totalFiltradoUSD)} (≈ ${fmtBRL(totalFiltradoBRL)} • ${rows.length} registro${rows.length === 1 ? '' : 's'})`;

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" class="py-6 text-center text-slate-400">Nenhum dividendo ou rendimento encontrado para os filtros aplicados.</td></tr>`;
      return;
    }

    const tipoLabels = {
      DIVIDENDO: 'Dividendo',
      REIT_DIVIDEND: 'Dividendo REIT',
      JUROS_RF_USD: 'Juros RF USD',
      BONIFICACAO: 'Bonificação / Split'
    };

    tbody.innerHTML = rows.map(pr => `
      <tr class="hover:bg-slate-50">
        <td class="py-2.5 px-4 whitespace-nowrap">${fmtDate(pr.data)}</td>
        <td class="py-2.5 px-4"><span class="px-2 py-0.5 rounded text-xs font-semibold bg-emerald-100 text-emerald-800">${tipoLabels[pr.tipo] || pr.tipo}</span></td>
        <td class="py-2.5 px-4 font-bold">${escapeHtmlAttr(pr.ticker)}</td>
        <td class="py-2.5 px-4 text-right text-slate-600">${fmtUSD(pr.valorBruto ?? pr.valorLiquido)}</td>
        <td class="py-2.5 px-4 text-right text-rose-600">${fmtUSD(pr.impostoRetido || 0)}</td>
        <td class="py-2.5 px-4 text-right font-bold text-emerald-700">${fmtUSD(pr.valorLiquido)}</td>
        <td class="py-2.5 px-4 text-right">${Number(pr.qtdBonificada) > 0 ? `+${formatQty(pr.qtdBonificada)} cotas` : '-'}</td>
        <td class="py-2.5 px-4 text-xs text-slate-500">${escapeHtmlAttr(pr.observacao || '-')}</td>
        <td class="py-2.5 px-4 text-center">
          <button type="button" onclick="PageDolar.deleteProvento('${escapeHtmlAttr(pr.id)}')" class="text-rose-600 hover:underline text-xs font-medium">Excluir</button>
        </td>
      </tr>
    `).join('');
  }

  function renderConversoesSection(convSummary = calculateConversionsSummary()) {
    document.getElementById('convKpiTotalBrl').textContent = fmtBRL(convSummary.totalGastoBRL);
    document.getElementById('convKpiCount').textContent = `${convSummary.remessasCount} remessa(s) BRL → USD`;

    document.getElementById('convKpiTotalUsd').textContent = fmtUSD(convSummary.totalRecebidoUSD);
    document.getElementById('convKpiSaldoCaixaSub').textContent = `Caixa USD não investido: ${fmtUSD(convSummary.caixaUsdDisponivel)}`;

    document.getElementById('convKpiCustosTotal').textContent = `${fmtBRL(convSummary.totalCustosBRL)} (${convSummary.custoPct.toFixed(2).replace('.', ',')}%)`;
    document.getElementById('convKpiCustosBreakdown').textContent =
      `IOF: ${fmtBRL(convSummary.totalIofBRL)} • Spread/Taxas: ${fmtBRL(convSummary.totalSpreadBRL)}`;

    document.getElementById('convKpiCambioEfetivo').textContent = convSummary.cambioEfetivoMedio > 0
      ? `R$ ${convSummary.cambioEfetivoMedio.toFixed(4).replace('.', ',')}`
      : 'R$ 0,0000';
    const vsSpotEl = document.getElementById('convKpiCambioVsSpot');
    vsSpotEl.textContent = `Spot atual: R$ ${convSummary.spotRate.toFixed(2).replace('.', ',')} (${fmtPct(convSummary.diffSpotPct)})`;
    vsSpotEl.className = `text-xs font-semibold mt-1 ${convSummary.diffSpotPct >= 0 ? 'text-emerald-600' : 'text-rose-600'}`;

    renderConversoesTable();
  }

  function renderConversoesTable() {
    ensureCollections();
    const filterTipo = document.getElementById('convFilterTipo')?.value || '';
    const filterCorr = (document.getElementById('convFilterCorretora')?.value || '').trim().toLowerCase();
    const tbody = document.getElementById('conversoesTableBody');
    if (!tbody) return;

    const rows = [...state.conversoesUsd]
      .filter(c => {
        if (filterTipo && (c.tipo || 'REMESSA_BRL_USD') !== filterTipo) return false;
        if (filterCorr && !(c.corretora || '').toLowerCase().includes(filterCorr)) return false;
        return true;
      })
      .sort((a, b) => (b.data || '').localeCompare(a.data || ''));

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="11" class="py-6 text-center text-slate-400">Nenhuma conversão BRL ↔ USD registrada ainda.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map(c => {
      const brl = Number(c.valorBRL) || 0;
      const usd = Number(c.valorUSD) || 0;
      const iof = Number(c.iofBRL) || 0;
      const spread = Number(c.spreadBRL) || 0;
      const encargos = iof + spread;
      const custoPct = brl > 0 ? (encargos / brl) * 100 : 0;
      const vet = usd > 0 ? (brl / usd) : 0;
      const isRepat = c.tipo === 'REPATRIACAO_USD_BRL';

      return `
        <tr class="hover:bg-slate-50">
          <td class="py-2.5 px-4 whitespace-nowrap">${fmtDate(c.data)}</td>
          <td class="py-2.5 px-4">
            <span class="px-2 py-0.5 rounded text-xs font-semibold ${isRepat ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'}">
              ${isRepat ? 'USD → BRL' : 'BRL → USD'}
            </span>
          </td>
          <td class="py-2.5 px-4 text-xs font-medium text-slate-700">${escapeHtmlAttr(c.corretora || '-')}</td>
          <td class="py-2.5 px-4 text-right font-semibold text-slate-900">${fmtBRL(brl)}</td>
          <td class="py-2.5 px-4 text-right text-rose-600">${fmtBRL(iof)}</td>
          <td class="py-2.5 px-4 text-right text-rose-600">${fmtBRL(spread)}</td>
          <td class="py-2.5 px-4 text-right text-xs font-semibold text-slate-600">${custoPct.toFixed(2).replace('.', ',')}%</td>
          <td class="py-2.5 px-4 text-right font-bold text-emerald-700">${fmtUSD(usd)}</td>
          <td class="py-2.5 px-4 text-right font-bold text-indigo-700">R$ ${vet.toFixed(4).replace('.', ',')}</td>
          <td class="py-2.5 px-4 text-xs text-slate-500">${escapeHtmlAttr(c.observacao || '-')}</td>
          <td class="py-2.5 px-4 text-center">
            <button type="button" onclick="PageDolar.deleteConversao('${escapeHtmlAttr(c.id)}')" class="text-rose-600 hover:underline text-xs font-medium">Excluir</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderCharts(summary = calculatePortfolio()) {
    if (typeof Chart === 'undefined') return;
    const palette = ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316', '#6366f1'];

    const classKeys = Object.keys(summary.byClasseUSD).filter(k => summary.byClasseUSD[k] > 0);
    if (charts.classes) charts.classes.destroy();
    charts.classes = new Chart(document.getElementById('chartUsdClasses'), {
      type: 'doughnut',
      data: {
        labels: classKeys.map(k => CLASSE_META[k]?.label || k),
        datasets: [{
          data: classKeys.map(k => Number(summary.byClasseUSD[k].toFixed(2))),
          backgroundColor: classKeys.map(k => CLASSE_META[k]?.color || '#2563eb')
        }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
    });

    if (charts.alocacao) charts.alocacao.destroy();
    charts.alocacao = new Chart(document.getElementById('chartUsdAlocacao'), {
      type: 'doughnut',
      data: {
        labels: summary.activeList.map(a => a.ticker),
        datasets: [{ data: summary.activeList.map(a => Number(a.saldoAtualUSD.toFixed(2))), backgroundColor: palette }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
    });

    if (charts.custoSaldo) charts.custoSaldo.destroy();
    charts.custoSaldo = new Chart(document.getElementById('chartUsdCustoSaldo'), {
      type: 'bar',
      data: {
        labels: summary.activeList.map(a => a.ticker),
        datasets: [
          { label: 'Custo Investido (US$)', data: summary.activeList.map(a => Number(a.custoTotalUSD.toFixed(2))), backgroundColor: '#94a3b8' },
          { label: 'Saldo Atual (US$)', data: summary.activeList.map(a => Number(a.saldoAtualUSD.toFixed(2))), backgroundColor: '#2563eb' }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });

    const monthly = {};
    state.usdProventos.forEach(pr => {
      if (pr.tipo === 'BONIFICACAO' || !pr.data) return;
      if (summary.dashStart && pr.data < summary.dashStart) return;
      if (summary.dashEnd && pr.data > summary.dashEnd) return;
      if (summary.filterObj && summary.filterObj !== 'ALL') {
        const assigned = window.CalcObjetivos ? CalcObjetivos.getUsdTickerObjetivo(pr.ticker) : 'GERAL';
        if (assigned !== summary.filterObj) return;
      }

      const ym = String(pr.data).slice(0, 7);
      if (!monthly[ym]) monthly[ym] = { DIVIDENDO: 0, REIT_DIVIDEND: 0, JUROS_RF_USD: 0 };
      const key = monthly[ym][pr.tipo] !== undefined ? pr.tipo : 'DIVIDENDO';
      monthly[ym][key] += (Number(pr.valorLiquido) || 0);
    });
    const months = Object.keys(monthly).sort();

    if (charts.proventos) charts.proventos.destroy();
    charts.proventos = new Chart(document.getElementById('chartUsdProventos'), {
      type: 'bar',
      data: {
        labels: months,
        datasets: [
          { label: 'Dividendos (Stocks/ETFs)', data: months.map(m => Number(monthly[m].DIVIDENDO.toFixed(2))), backgroundColor: '#10b981' },
          { label: 'Dividendos (REITs)', data: months.map(m => Number(monthly[m].REIT_DIVIDEND.toFixed(2))), backgroundColor: '#f59e0b' },
          { label: 'Juros Renda Fixa USD', data: months.map(m => Number(monthly[m].JUROS_RF_USD.toFixed(2))), backgroundColor: '#3b82f6' }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true } } }
    });
  }

  function renderConversoesCharts() {
    if (typeof Chart === 'undefined') return;
    ensureCollections();

    const remessas = [...state.conversoesUsd]
      .filter(c => c.tipo !== 'REPATRIACAO_USD_BRL' && c.data)
      .sort((a, b) => (a.data || '').localeCompare(b.data || ''));

    const byMonth = {};
    remessas.forEach(c => {
      const ym = String(c.data).slice(0, 7);
      if (!byMonth[ym]) byMonth[ym] = { brl: 0, usd: 0 };
      byMonth[ym].brl += Number(c.valorBRL) || 0;
      byMonth[ym].usd += Number(c.valorUSD) || 0;
    });
    const months = Object.keys(byMonth).sort();

    if (charts.convMensal) charts.convMensal.destroy();
    charts.convMensal = new Chart(document.getElementById('chartConvMensal'), {
      type: 'bar',
      data: {
        labels: months,
        datasets: [
          { label: 'Gasto em Reais (R$)', data: months.map(m => Number(byMonth[m].brl.toFixed(2))), backgroundColor: '#6366f1', yAxisID: 'y' },
          { label: 'Recebido em Dólar (US$)', data: months.map(m => Number(byMonth[m].usd.toFixed(2))), backgroundColor: '#10b981', yAxisID: 'y1' }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { type: 'linear', position: 'left', title: { display: true, text: 'Reais (R$)' } },
          y1: { type: 'linear', position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'Dólares (US$)' } }
        }
      }
    });

    if (charts.convVet) charts.convVet.destroy();
    charts.convVet = new Chart(document.getElementById('chartConvVet'), {
      type: 'line',
      data: {
        labels: remessas.map(c => fmtDate(c.data)),
        datasets: [
          {
            label: 'Câmbio Efetivo Pago (VET R$/US$)',
            data: remessas.map(c => Number((Number(c.valorBRL) / Math.max(0.0001, Number(c.valorUSD))).toFixed(4))),
            borderColor: '#4f46e5',
            backgroundColor: 'rgba(79, 70, 229, 0.1)',
            fill: true,
            tension: 0.25
          },
          {
            label: 'Cotação Comercial Informada (R$/US$)',
            data: remessas.map(c => Number(c.cotacaoComercial) > 0 ? Number(c.cotacaoComercial) : null),
            borderColor: '#10b981',
            borderDash: [5, 4],
            spanGaps: true,
            tension: 0.25
          }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });
  }

  /* =========================================================================
     IMPORTADOR INTELIGENTE USD & CÂMBIO (EXCEL BACKUP + IA GEMINI)
     ========================================================================= */

  function openSmartImportModal() {
    document.getElementById('usdGeminiApiKeyInput').value = AppAI.getApiKey();
    document.getElementById('usdImportStatusBanner').classList.add('hidden');
    const modal = document.getElementById('usdSmartImportModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeSmartImportModal() {
    const modal = document.getElementById('usdSmartImportModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function saveGeminiKey() {
    const val = document.getElementById('usdGeminiApiKeyInput').value;
    const saved = AppAI.saveApiKey(val);
    showImportBanner(saved ? 'Chave API salva neste navegador.' : 'Chave API removida.', saved ? 'success' : 'info');
  }

  function showImportBanner(msg, type = 'info') {
    const el = document.getElementById('usdImportStatusBanner');
    el.classList.remove('hidden', 'bg-blue-50', 'text-blue-800', 'bg-emerald-50', 'text-emerald-800', 'bg-rose-50', 'text-rose-800');
    if (type === 'success') el.classList.add('bg-emerald-50', 'text-emerald-800');
    else if (type === 'error') el.classList.add('bg-rose-50', 'text-rose-800');
    else el.classList.add('bg-blue-50', 'text-blue-800');
    el.textContent = msg;
  }

  function isDuplicateItem(item) {
    ensureCollections();
    if (item.kind === 'OP') {
      return state.investimentosUsd.some(existing =>
        existing.data === item.data &&
        existing.ticker === item.ticker &&
        existing.tipo === item.tipo &&
        Math.abs(Number(existing.quantidade) - Number(item.quantidade)) < 0.0001 &&
        Math.abs(Number(existing.preco) - Number(item.preco)) < 0.02
      );
    }
    if (item.kind === 'PR') {
      return state.usdProventos.some(existing =>
        existing.data === item.data &&
        existing.ticker === item.ticker &&
        existing.tipo === item.tipo &&
        Math.abs(Number(existing.valorLiquido) - Number(item.valorLiquido)) < 0.02
      );
    }
    if (item.kind === 'CONV') {
      return state.conversoesUsd.some(existing =>
        existing.data === item.data &&
        Math.abs(Number(existing.valorBRL) - Number(item.valorBRL)) < 0.05 &&
        Math.abs(Number(existing.valorUSD) - Number(item.valorUSD)) < 0.05
      );
    }
    return false;
  }

  function handleUsdExcelUpload(event) {
    if (typeof XLSX === 'undefined') {
      showImportBanner('Biblioteca Excel indisponível. Verifique sua conexão.', 'error');
      return;
    }
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        const extracted = [];

        wb.SheetNames.forEach(sheetName => {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' });
          if (!rows || rows.length === 0) return;

          if (sheetName === 'InvestimentosUSD') {
            rows.forEach(r => {
              const tk = normalizeTickerUsd(r.ticker);
              const dt = parseBrDate(r.data);
              if (!tk || !dt) return;
              extracted.push({
                kind: 'OP',
                data: dt,
                tipo: String(r.tipo || 'COMPRA').toUpperCase(),
                classeAtivo: String(r.classeAtivo || 'ACAO').toUpperCase(),
                ticker: tk,
                nomeAtivo: String(r.nomeAtivo || tk),
                corretora: String(r.corretora || ''),
                quantidade: parseBrNumber(r.quantidade),
                preco: parseBrNumber(r.preco),
                taxas: parseBrNumber(r.taxas),
                taxaRendimento: String(r.taxaRendimento || ''),
                vencimento: parseBrDate(r.vencimento) || '',
                observacao: String(r.observacao || 'Importado via backup')
              });
            });
          } else if (sheetName === 'ProventosUSD') {
            rows.forEach(r => {
              const tk = normalizeTickerUsd(r.ticker);
              const dt = parseBrDate(r.data);
              if (!tk || !dt) return;
              extracted.push({
                kind: 'PR',
                data: dt,
                tipo: String(r.tipo || 'DIVIDENDO').toUpperCase(),
                ticker: tk,
                valorBruto: parseBrNumber(r.valorBruto || r.valorLiquido),
                impostoRetido: parseBrNumber(r.impostoRetido),
                valorLiquido: parseBrNumber(r.valorLiquido),
                qtdBonificada: parseBrNumber(r.qtdBonificada),
                observacao: String(r.observacao || 'Importado via backup')
              });
            });
          } else if (sheetName === 'ConversoesUSD') {
            rows.forEach(r => {
              const dt = parseBrDate(r.data);
              const brl = parseBrNumber(r.valorBRL);
              const usd = parseBrNumber(r.valorUSD);
              if (!dt || brl <= 0 || usd <= 0) return;
              extracted.push({
                kind: 'CONV',
                data: dt,
                tipo: String(r.tipo || 'REMESSA_BRL_USD').toUpperCase(),
                corretora: String(r.corretora || ''),
                valorBRL: brl,
                cotacaoComercial: parseBrNumber(r.cotacaoComercial),
                iofBRL: parseBrNumber(r.iofBRL),
                spreadBRL: parseBrNumber(r.spreadBRL),
                valorUSD: usd,
                observacao: String(r.observacao || 'Importado via backup')
              });
            });
          }
        });

        if (extracted.length === 0) {
          showImportBanner('Nenhum registro USD encontrado nas abas InvestimentosUSD, ProventosUSD ou ConversoesUSD. Use o painel "Leitura com IA" para extratos de corretoras.', 'error');
          return;
        }

        populateStagingTable(extracted, `Leitura concluída: ${extracted.length} registro(s) USD extraído(s) da planilha.`);
      } catch (err) {
        showImportBanner('Erro ao processar planilha Excel: ' + err.message, 'error');
      }
    };
    reader.readAsArrayBuffer(file);
    event.target.value = '';
  }

  async function runAiExtraction() {
    const apiKey = document.getElementById('usdGeminiApiKeyInput').value.trim() || AppAI.getApiKey();
    if (!apiKey) {
      showImportBanner('Informe sua chave API gratuita do Google AI Studio antes de analisar com IA.', 'error');
      return;
    }
    AppAI.saveApiKey(apiKey);

    const fileInput = document.getElementById('usdAiFileInput');
    const textPrompt = document.getElementById('usdAiTextPrompt').value.trim();
    const file = fileInput.files[0];

    if (!file && !textPrompt) {
      showImportBanner('Envie um arquivo (PDF/Print/Excel/CSV) ou digite/cole um texto para a IA analisar.', 'error');
      return;
    }

    const btn = document.getElementById('btnRunUsdAiExtract');
    btn.disabled = true;
    btn.innerHTML = '<span>⏳</span> Analisando extrato USD com IA...';
    showImportBanner('A IA está extraindo remessas de câmbio (IOF/Spread), operações USD e dividendos...', 'info');

    try {
      const systemInstruction = `Você é um especialista contábil em investimentos internacionais em Dólar (Nomad, Avenue, Inter Global, Wise, Interactive Brokers, Charles Schwab).
Analise o extrato, comprovante de câmbio, nota de corretagem ou texto fornecido e extraia:
1. "conversoes": Remessas BRL -> USD ou Repatriações USD -> BRL (com valor gasto/recebido em R$, IOF, spread/taxas e valor líquido em US$).
2. "operacoes": Compras e vendas/resgates de Ações ("ACAO"), ETFs ("ETF"), REITs ("REIT") ou Renda Fixa USD ("RENDA_FIXA_USD" como Treasury, Time Deposit, CD, HYSA).
3. "proventos": Dividendos ("DIVIDENDO"), dividendos de REITs ("REIT_DIVIDEND"), juros de Renda Fixa USD ("JUROS_RF_USD") e bonificações/splits ("BONIFICACAO"), separando valor bruto em US$, imposto retido na fonte EUA em US$ e valor líquido em US$.

Regras obrigatórias:
- Converta todas as datas para YYYY-MM-DD.
- Retorne EXCLUSIVAMENTE um JSON válido com esta estrutura exata:
{
  "conversoes": [
    { "data": "YYYY-MM-DD", "tipo": "REMESSA_BRL_USD", "corretora": "Nomad", "valorBRL": 2500.00, "cotacaoComercial": 5.65, "iofBRL": 9.50, "spreadBRL": 25.00, "valorUSD": 436.37, "observacao": "Remessa via IA" }
  ],
  "operacoes": [
    { "data": "YYYY-MM-DD", "tipo": "COMPRA", "classeAtivo": "ETF", "ticker": "VOO", "nomeAtivo": "Vanguard S&P 500 ETF", "corretora": "Nomad", "quantidade": 0.85, "preco": 485.20, "taxas": 0, "taxaRendimento": "", "vencimento": "", "observacao": "Via IA" }
  ],
  "proventos": [
    { "data": "YYYY-MM-DD", "tipo": "DIVIDENDO", "ticker": "SCHD", "valorBruto": 20.00, "impostoRetido": 6.00, "valorLiquido": 14.00, "qtdBonificada": 0, "observacao": "Via IA" }
  ]
}`;

      const parts = [{ text: systemInstruction }];
      if (textPrompt) parts.push({ text: `Texto informado pelo usuário:
${textPrompt}` });
      if (file) {
        const filePart = await AppAI.buildFilePart(file);
        if (filePart) parts.push(filePart);
      }

      const parsed = await AppAI.callGeminiJson(apiKey, parts, (msg) => showImportBanner(msg, 'info'));
      const extracted = [];

      (parsed.conversoes || []).forEach(c => {
        const dt = parseBrDate(c.data);
        const brl = Number(c.valorBRL) || 0;
        const usd = Number(c.valorUSD) || 0;
        if (!dt || brl <= 0 || usd <= 0) return;
        extracted.push({
          kind: 'CONV',
          data: dt,
          tipo: String(c.tipo || 'REMESSA_BRL_USD').toUpperCase() === 'REPATRIACAO_USD_BRL' ? 'REPATRIACAO_USD_BRL' : 'REMESSA_BRL_USD',
          corretora: normalizeBrokerName(c.corretora),
          valorBRL: brl,
          cotacaoComercial: Number(c.cotacaoComercial) || 0,
          iofBRL: Number(c.iofBRL) || 0,
          spreadBRL: Number(c.spreadBRL) || 0,
          valorUSD: usd,
          observacao: c.observacao || 'Extraído via IA'
        });
      });

      (parsed.operacoes || []).forEach(op => {
        const tk = normalizeTickerUsd(op.ticker);
        const dt = parseBrDate(op.data);
        if (!tk || !dt || Number(op.quantidade) <= 0) return;
        const validClasses = ['ACAO', 'ETF', 'REIT', 'RENDA_FIXA_USD'];
        const cls = validClasses.includes(String(op.classeAtivo).toUpperCase()) ? String(op.classeAtivo).toUpperCase() : 'ACAO';
        extracted.push({
          kind: 'OP',
          data: dt,
          tipo: String(op.tipo || 'COMPRA').toUpperCase() === 'VENDA' ? 'VENDA' : 'COMPRA',
          classeAtivo: cls,
          ticker: tk,
          nomeAtivo: String(op.nomeAtivo || tk),
          corretora: normalizeBrokerName(op.corretora),
          quantidade: Number(op.quantidade) || 0,
          preco: Number(op.preco) || 0,
          taxas: Number(op.taxas) || 0,
          taxaRendimento: String(op.taxaRendimento || ''),
          vencimento: parseBrDate(op.vencimento) || '',
          observacao: op.observacao || 'Extraído via IA'
        });
      });

      (parsed.proventos || []).forEach(pr => {
        const tk = normalizeTickerUsd(pr.ticker);
        const dt = parseBrDate(pr.data);
        if (!tk || !dt) return;
        const validTypes = ['DIVIDENDO', 'REIT_DIVIDEND', 'JUROS_RF_USD', 'BONIFICACAO'];
        const tipo = validTypes.includes(String(pr.tipo).toUpperCase()) ? String(pr.tipo).toUpperCase() : 'DIVIDENDO';
        extracted.push({
          kind: 'PR',
          data: dt,
          tipo,
          ticker: tk,
          valorBruto: Number(pr.valorBruto) || Number(pr.valorLiquido) || 0,
          impostoRetido: Number(pr.impostoRetido) || 0,
          valorLiquido: Number(pr.valorLiquido) || 0,
          qtdBonificada: Number(pr.qtdBonificada) || 0,
          observacao: pr.observacao || 'Extraído via IA'
        });
      });

      if (extracted.length === 0) {
        showImportBanner('A IA leu o conteúdo, mas não encontrou remessas, operações ou dividendos USD válidos.', 'error');
        return;
      }

      fileInput.value = '';
      populateStagingTable(extracted, `IA concluiu a análise: ${extracted.length} registro(s) classificado(s). Revise antes de confirmar.`);
    } catch (err) {
      showImportBanner('Falha ao consultar a IA: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<span>✨</span> Analisar com IA (Câmbio, Operações e Dividendos)';
    }
  }

  function populateStagingTable(items, bannerMsg) {
    usdStagingItems = items.map((item, idx) => {
      const isDup = isDuplicateItem(item);
      return { ...item, _idx: idx, isDuplicate: isDup, selected: !isDup };
    });

    const novosCount = usdStagingItems.filter(i => !i.isDuplicate).length;
    const dupCount = usdStagingItems.filter(i => i.isDuplicate).length;

    showImportBanner(bannerMsg, 'success');
    document.getElementById('usdStagingSummaryText').textContent =
      `${novosCount} novo(s) marcado(s) para importar • ${dupCount} já existente(s) desmarcado(s) automaticamente.`;
    document.getElementById('usdStagingContainer').classList.remove('hidden');

    renderStagingRows();
  }

  function renderStagingRows() {
    const tbody = document.getElementById('usdStagingTableBody');
    tbody.innerHTML = usdStagingItems.map((item, idx) => {
      let typeLabel = '';
      let badgeColor = '';
      let assetDetail = '';
      let qtyOrBrl = '';
      let usdDisplay = '';

      if (item.kind === 'CONV') {
        typeLabel = item.tipo === 'REPATRIACAO_USD_BRL' ? 'Câmbio USD→BRL' : 'Câmbio BRL→USD';
        badgeColor = 'bg-indigo-100 text-indigo-800';
        assetDetail = `IOF ${fmtBRL(item.iofBRL)} • Spread ${fmtBRL(item.spreadBRL)}`;
        qtyOrBrl = fmtBRL(item.valorBRL);
        usdDisplay = fmtUSD(item.valorUSD);
      } else if (item.kind === 'OP') {
        typeLabel = `${item.tipo} (${CLASSE_META[item.classeAtivo]?.label || item.classeAtivo})`;
        badgeColor = item.tipo === 'COMPRA' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800';
        assetDetail = item.ticker;
        qtyOrBrl = `${formatQty(item.quantidade)} un.`;
        usdDisplay = fmtUSD((Number(item.quantidade) || 0) * (Number(item.preco) || 0));
      } else {
        typeLabel = item.tipo;
        badgeColor = 'bg-emerald-100 text-emerald-800';
        assetDetail = item.ticker;
        qtyOrBrl = item.tipo === 'BONIFICACAO' ? `+${formatQty(item.qtdBonificada)} cotas` : `IR ${fmtUSD(item.impostoRetido || 0)}`;
        usdDisplay = fmtUSD(item.valorLiquido);
      }

      return `
        <tr class="${item.isDuplicate ? 'bg-amber-50/40 text-slate-400' : 'hover:bg-slate-50'}">
          <td class="py-2 px-3 text-center">
            <input type="checkbox" ${item.selected ? 'checked' : ''} onchange="PageDolar.toggleStagingItem(${idx}, this.checked)" class="rounded border-slate-300 text-indigo-600" />
          </td>
          <td class="py-2 px-3"><span class="px-2 py-0.5 rounded font-semibold ${badgeColor}">${escapeHtmlAttr(typeLabel)}</span></td>
          <td class="py-2 px-3 whitespace-nowrap">${fmtDate(item.data)}</td>
          <td class="py-2 px-3 font-bold text-slate-800">${escapeHtmlAttr(assetDetail)}</td>
          <td class="py-2 px-3">${escapeHtmlAttr(item.corretora || '-')}</td>
          <td class="py-2 px-3 text-right">${qtyOrBrl}</td>
          <td class="py-2 px-3 text-right font-semibold">${usdDisplay}</td>
          <td class="py-2 px-3">${item.isDuplicate ? '<span class="text-amber-700 font-medium">Já existe</span>' : '<span class="text-emerald-700 font-semibold">Novo</span>'}</td>
        </tr>
      `;
    }).join('');
  }

  function toggleStagingItem(idx, checked) {
    if (usdStagingItems[idx]) usdStagingItems[idx].selected = checked;
  }

  function toggleAllStaging(checked) {
    usdStagingItems.forEach(item => { item.selected = checked; });
    renderStagingRows();
  }

  function confirmStagingImport() {
    ensureCollections();
    const selected = usdStagingItems.filter(i => i.selected);
    if (selected.length === 0) {
      alert('Marque pelo menos um item para lançar.');
      return;
    }

    let opAdded = 0;
    let prAdded = 0;
    let convAdded = 0;

    selected.forEach(item => {
      if (item.kind === 'CONV') {
        state.conversoesUsd.push({
          id: generateId('USD_CONV'),
          data: item.data,
          tipo: item.tipo,
          corretora: item.corretora || '',
          valorBRL: Number(item.valorBRL) || 0,
          cotacaoComercial: Number(item.cotacaoComercial) || 0,
          iofBRL: Number(item.iofBRL) || 0,
          spreadBRL: Number(item.spreadBRL) || 0,
          valorUSD: Number(item.valorUSD) || 0,
          cambioEfetivo: Number(item.valorUSD) > 0 ? Number((Number(item.valorBRL) / Number(item.valorUSD)).toFixed(4)) : 0,
          observacao: item.observacao || ''
        });
        convAdded++;
      } else if (item.kind === 'OP') {
        state.investimentosUsd.push({
          id: generateId('USD_OP'),
          data: item.data,
          tipo: item.tipo,
          classeAtivo: item.classeAtivo || 'ACAO',
          ticker: item.ticker,
          nomeAtivo: item.nomeAtivo || item.ticker,
          corretora: item.corretora || '',
          quantidade: Number(item.quantidade) || 0,
          preco: Number(item.preco) || 0,
          taxas: Number(item.taxas) || 0,
          taxaRendimento: item.taxaRendimento || '',
          vencimento: item.vencimento || '',
          observacao: item.observacao || ''
        });
        if (!state.cotacoes[item.ticker]) {
          state.cotacoes[item.ticker] = {
            mercado: item.classeAtivo === 'RENDA_FIXA_USD' ? 'RF_USD' : 'USD',
            cotacaoAtual: Number(item.preco) || 0,
            variacaoDiaPct: 0,
            nomeAtivo: item.nomeAtivo || item.ticker,
            manual: true
          };
        }
        opAdded++;
      } else {
        state.usdProventos.push({
          id: generateId('USD_PR'),
          data: item.data,
          tipo: item.tipo,
          ticker: item.ticker,
          valorBruto: Number(item.valorBruto) || Number(item.valorLiquido) || 0,
          impostoRetido: Number(item.impostoRetido) || 0,
          valorLiquido: Number(item.valorLiquido) || 0,
          qtdBonificada: Number(item.qtdBonificada) || 0,
          observacao: item.observacao || ''
        });
        prAdded++;
      }
    });

    usdStagingItems = [];
    document.getElementById('usdStagingContainer').classList.add('hidden');
    closeSmartImportModal();

    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
    alert(`Importação concluída!
• ${convAdded} conversão(ões) BRL ↔ USD
• ${opAdded} operação(ões) USD
• ${prAdded} dividendo(s)/juros USD`);
  }

  async function refreshQuotes() {
    if (!window.AppQuotes) return;
    const btn = document.getElementById('btnRefreshUsdQuotes');
    const prevText = btn ? btn.textContent : '🔄 Atualizar';
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳...';
    }
    try {
      await AppQuotes.refreshAllQuotes();
      const spotEl = document.getElementById('usdBrlSpotInput');
      if (spotEl) spotEl.value = getUsdBrlRate().toFixed(2);
      renderAll();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = prevText;
      }
    }
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    switchSubTab,
    updateSpotUsdBrl,
    refreshQuotes,
    setDashDatePreset,
    clearProventosFilters,
    onOperacaoClasseChange,
    changeTickerObjetivo,
    handleAddOperacao,
    deleteOperacao,
    updateManualPrice,
    toggleProventoFields,
    syncProventoValues,
    aplicarDescontoIREUA,
    handleAddProvento,
    deleteProvento,
    aplicarIofPreset,
    syncConversaoCalc,
    handleAddConversao,
    deleteConversao,
    renderAll,
    renderOperacoesTable,
    renderProventosTable,
    renderConversoesTable,
    openSmartImportModal,
    closeSmartImportModal,
    saveGeminiKey,
    handleUsdExcelUpload,
    runAiExtraction,
    toggleStagingItem,
    toggleAllStaging,
    confirmStagingImport
  };
})();
