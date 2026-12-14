// js/page-b3.js
window.PageB3 = (() => {
  const {
    state,
    saveState,
    generateId,
    escapeHtmlAttr,
    parseBrNumber,
    parseBrDate,
    extractTickerB3,
    normalizeBrokerName,
    fmtBRL,
    fmtPct,
    fmtDate
  } = window.AppCore;

  let currentSubTab = 'posicoes';
  let stagingItems = [];
  let charts = {
    alocacao: null,
    custoSaldo: null,
    proventos: null
  };

  function init() {
    AppLayout.init('b3');
    if (window.CalcObjetivos) CalcObjetivos.ensureStateStructures();

    const today = new Date().toISOString().split('T')[0];
    const opDataEl = document.getElementById('opData');
    const prDataEl = document.getElementById('prData');
    if (opDataEl) opDataEl.value = today;
    if (prDataEl) prDataEl.value = today;

    refreshObjetivoSelectors();
    window.onPageDataUpdated = () => renderAll();
    renderAll();
  }

  function refreshObjetivoSelectors() {
    if (!window.CalcObjetivos) return;
    CalcObjetivos.ensureStateStructures();

    const objetivos = CalcObjetivos.getObjetivos();

    const dashFilterEl = document.getElementById('dashFilterObjetivo');
    if (dashFilterEl) {
      const prev = dashFilterEl.value || 'ALL';
      dashFilterEl.innerHTML =
        `<option value="ALL">Todos</option>` +
        `<option value="GERAL">🏦 Carteira Geral</option>` +
        objetivos.map(o => `<option value="${escapeHtmlAttr(o.id)}">${o.icone || '🎯'} ${escapeHtmlAttr(o.nome)}</option>`).join('');

      const validValues = new Set(['ALL', 'GERAL', ...objetivos.map(o => String(o.id))]);
      dashFilterEl.value = validValues.has(prev) ? prev : 'ALL';
    }

    const opObjEl = document.getElementById('opObjetivoSelect');
    if (opObjEl) {
      const prevOp = opObjEl.value || 'GERAL';
      opObjEl.innerHTML = CalcObjetivos.buildObjetivoOptionsHtml(prevOp, '🏦 Carteira Geral (Manter vínculo atual)');
    }
  }

  function switchSubTab(subName) {
    currentSubTab = subName;
    ['posicoes', 'operacoes', 'proventos'].forEach(name => {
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
    }
  }

  function setDashDatePreset(preset) {
    const startInput = document.getElementById('dashDateStart');
    const endInput = document.getElementById('dashDateEnd');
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
    document.getElementById('filterPrDateStart').value = '';
    document.getElementById('filterPrDateEnd').value = '';
    document.getElementById('filterPrTipo').value = '';
    document.getElementById('filterProventos').value = '';
    renderProventosTable();
  }

  /* =========================================================================
     CRUD OPERAÇÕES, PROVENTOS E VÍNCULO COM OBJETIVOS B3
     ========================================================================= */

  function changeTickerObjetivo(ticker, objetivoId) {
    if (!window.CalcObjetivos) return;
    CalcObjetivos.setB3TickerObjetivo(ticker, objetivoId);
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function handleAddOperacao(e) {
    e.preventDefault();
    const rawTicker = document.getElementById('opTicker').value.trim().toUpperCase();
    const ticker = extractTickerB3(rawTicker) || rawTicker;
    const preco = Number(document.getElementById('opPreco').value);
    const selectedObj = document.getElementById('opObjetivoSelect')?.value || 'GERAL';

    const op = {
      id: generateId('OP'),
      data: document.getElementById('opData').value,
      tipo: document.getElementById('opTipo').value,
      ticker,
      corretora: document.getElementById('opCorretora').value.trim(),
      quantidade: Number(document.getElementById('opQuantidade').value),
      preco,
      taxas: Number(document.getElementById('opTaxas').value) || 0,
      observacao: document.getElementById('opObs').value.trim()
    };

    state.operacoes.push(op);
    if (!state.cotacoes[ticker]) {
      state.cotacoes[ticker] = {
        mercado: 'B3',
        cotacaoAtual: preco,
        variacaoDiaPct: 0,
        nomeAtivo: ticker,
        manual: true
      };
    }

    if (window.CalcObjetivos && selectedObj && selectedObj !== 'GERAL') {
      CalcObjetivos.setB3TickerObjetivo(ticker, selectedObj);
    }

    document.getElementById('opTicker').value = '';
    document.getElementById('opQuantidade').value = '';
    document.getElementById('opPreco').value = '';
    document.getElementById('opTaxas').value = '0';
    document.getElementById('opObs').value = '';

    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function deleteOperacao(id) {
    if (!confirm('Remover esta operação?')) return;
    state.deletedIds = Array.from(new Set([...(state.deletedIds || []), String(id)]));
    state.operacoes = state.operacoes.filter(o => String(o.id) !== String(id));
    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function toggleProventoFields() {
    const tipo = document.getElementById('prTipo').value;
    const btnJcp = document.getElementById('btnCalcJcp');
    const divBonif = document.getElementById('divQtdBonificada');
    const lblValor = document.getElementById('lblValorLiquido');

    btnJcp.classList.toggle('hidden', tipo !== 'JCP');
    divBonif.classList.toggle('hidden', tipo !== 'BONIFICACAO');
    lblValor.textContent = tipo === 'BONIFICACAO'
      ? 'Custo Atribuído Total (R$ — opcional)'
      : 'Valor Líquido Recebido (R$)';
  }

  function aplicarDescontoIRJCP() {
    const input = document.getElementById('prValor');
    const bruto = Number(input.value);
    if (bruto > 0) input.value = (bruto * 0.85).toFixed(2);
  }

  function handleAddProvento(e) {
    e.preventDefault();
    const tipo = document.getElementById('prTipo').value;
    const rawTicker = document.getElementById('prTicker').value.trim().toUpperCase();

    const pr = {
      id: generateId('PR'),
      data: document.getElementById('prData').value,
      tipo,
      ticker: extractTickerB3(rawTicker) || rawTicker,
      valorLiquido: Number(document.getElementById('prValor').value) || 0,
      qtdBonificada: tipo === 'BONIFICACAO' ? (Number(document.getElementById('prQtdBonif').value) || 0) : 0,
      observacao: document.getElementById('prObs').value.trim()
    };

    state.proventos.push(pr);
    document.getElementById('prTicker').value = '';
    document.getElementById('prValor').value = '';
    document.getElementById('prQtdBonif').value = '';
    document.getElementById('prObs').value = '';

    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function deleteProvento(id) {
    if (!confirm('Remover este lançamento de provento/bonificação?')) return;
    state.deletedIds = Array.from(new Set([...(state.deletedIds || []), String(id)]));
    state.proventos = state.proventos.filter(p => String(p.id) !== String(id));
    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function updateManualPrice(ticker, newValue) {
    const val = Number(newValue);
    if (isNaN(val) || val < 0) return;
    if (!state.cotacoes[ticker]) state.cotacoes[ticker] = { mercado: 'B3' };
    state.cotacoes[ticker].cotacaoAtual = val;
    state.cotacoes[ticker].manual = true;
    saveState();
    renderAll();
  }

  /* =========================================================================
     CÁLCULO DE CARTEIRA E PROVENTOS ANUAIS
     ========================================================================= */

  function calculateAnnualProventos() {
    const byYear = {};
    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth() + 1;

    state.proventos.forEach(pr => {
      if (pr.tipo === 'BONIFICACAO' || !pr.data) return;
      const yearStr = String(pr.data).slice(0, 4);
      if (!/^\d{4}$/.test(yearStr)) return;

      if (!byYear[yearStr]) {
        byYear[yearStr] = { year: Number(yearStr), DIVIDENDO: 0, JCP: 0, RENDIMENTO: 0, total: 0 };
      }

      const val = Number(pr.valorLiquido) || 0;
      const tipoKey = byYear[yearStr][pr.tipo] !== undefined ? pr.tipo : 'RENDIMENTO';
      byYear[yearStr][tipoKey] += val;
      byYear[yearStr].total += val;
    });

    return Object.values(byYear)
      .sort((a, b) => b.year - a.year)
      .map(item => {
        const mesesBase = item.year === currentYear ? currentMonth : 12;
        return {
          ...item,
          mesesBase,
          mediaMensalAno: mesesBase > 0 ? item.total / mesesBase : 0,
          mediaMensal12m: item.total / 12
        };
      });
  }

  function calculatePortfolio() {
    const dashStart = document.getElementById('dashDateStart')?.value || '';
    const dashEnd   = document.getElementById('dashDateEnd')?.value || '';
    const filterObj = document.getElementById('dashFilterObjetivo')?.value || 'ALL';

    const inDateRange = (dateStr) => {
      if (!dateStr) return true;
      if (dashStart && dateStr < dashStart) return false;
      if (dashEnd && dateStr > dashEnd) return false;
      return true;
    };

    const matchesObjetivoFilter = (ticker) => {
      if (filterObj === 'ALL') return true;
      const assigned = window.CalcObjetivos ? CalcObjetivos.getB3TickerObjetivo(ticker) : 'GERAL';
      return assigned === filterObj;
    };

    const events = [];

    state.operacoes.forEach(op => {
      if (!dashEnd || (op.data || '') <= dashEnd) {
        events.push({ sortDate: op.data || '1900-01-01', order: op.tipo === 'COMPRA' ? 1 : 3, kind: 'OP', data: op });
      }
    });

    state.proventos.forEach(pr => {
      if (!dashEnd || (pr.data || '') <= dashEnd) {
        events.push({ sortDate: pr.data || '1900-01-01', order: pr.tipo === 'BONIFICACAO' ? 2 : 4, kind: 'PR', data: pr });
      }
    });

    events.sort((a, b) => a.sortDate.localeCompare(b.sortDate) || a.order - b.order);

    const assets = {};
    let lucroRealizadoVendas = 0;
    let totalProventosPeriodo = 0;

    const ensureAsset = (ticker) => {
      if (!assets[ticker]) {
        assets[ticker] = { ticker, quantidade: 0, custoTotal: 0, precoMedio: 0, proventosRecebidos: 0, lucroRealizado: 0 };
      }
      return assets[ticker];
    };

    events.forEach(ev => {
      if (ev.kind === 'OP') {
        const op = ev.data;
        const a = ensureAsset(op.ticker);
        const qtd = Number(op.quantidade) || 0;
        const preco = Number(op.preco) || 0;
        const taxas = Number(op.taxas) || 0;

        if (op.tipo === 'COMPRA') {
          const custoCompra = (qtd * preco) + taxas;
          a.quantidade += qtd;
          a.custoTotal += custoCompra;
          a.precoMedio = a.quantidade > 0 ? a.custoTotal / a.quantidade : 0;
        } else if (op.tipo === 'VENDA') {
          const qtdVendida = Math.min(qtd, a.quantidade);
          const valorLiquidoVenda = (qtd * preco) - taxas;
          const custoBaixado = qtdVendida * a.precoMedio;
          const resultado = valorLiquidoVenda - custoBaixado;

          a.quantidade -= qtdVendida;
          a.custoTotal = Math.max(0, a.custoTotal - custoBaixado);
          if (a.quantidade === 0) {
            a.custoTotal = 0;
            a.precoMedio = 0;
          }
          if (inDateRange(op.data) && matchesObjetivoFilter(op.ticker)) {
            a.lucroRealizado += resultado;
            lucroRealizadoVendas += resultado;
          }
        }
      } else if (ev.kind === 'PR') {
        const pr = ev.data;
        const a = ensureAsset(pr.ticker);
        if (pr.tipo === 'BONIFICACAO') {
          a.quantidade += (Number(pr.qtdBonificada) || 0);
          a.custoTotal += (Number(pr.valorLiquido) || 0);
          a.precoMedio = a.quantidade > 0 ? a.custoTotal / a.quantidade : 0;
        } else if (inDateRange(pr.data) && matchesObjetivoFilter(pr.ticker)) {
          const val = Number(pr.valorLiquido) || 0;
          a.proventosRecebidos += val;
          totalProventosPeriodo += val;
        }
      }
    });

    const activeList = Object.values(assets)
      .filter(a => a.quantidade > 0 && matchesObjetivoFilter(a.ticker))
      .map(a => {
        const quoteObj = state.cotacoes[a.ticker] || { cotacaoAtual: 0, variacaoDiaPct: 0, nomeAtivo: a.ticker };
        const cotacao = Number(quoteObj.cotacaoAtual) || 0;
        const saldoAtual = a.quantidade * cotacao;
        const lucroPosicao = saldoAtual - a.custoTotal;
        const lucroPosicaoPct = a.custoTotal > 0 ? (lucroPosicao / a.custoTotal) * 100 : 0;
        const yocPct = a.custoTotal > 0 ? (a.proventosRecebidos / a.custoTotal) * 100 : 0;
        const objetivoId = window.CalcObjetivos ? CalcObjetivos.getB3TickerObjetivo(a.ticker) : 'GERAL';

        return {
          ...a,
          objetivoId,
          nomeAtivo: quoteObj.nomeAtivo || a.ticker,
          cotacao,
          variacaoDiaPct: Number(quoteObj.variacaoDiaPct) || 0,
          manualQuote: Boolean(quoteObj.manual),
          saldoAtual,
          lucroPosicao,
          lucroPosicaoPct,
          yocPct
        };
      })
      .sort((a, b) => b.saldoAtual - a.saldoAtual);

    const patrimonioTotal = activeList.reduce((acc, item) => acc + item.saldoAtual, 0);
    const custoTotalCarteira = activeList.reduce((acc, item) => acc + item.custoTotal, 0);

    activeList.forEach(item => {
      item.participacaoPct = patrimonioTotal > 0 ? (item.saldoAtual / patrimonioTotal) * 100 : 0;
    });

    return {
      activeList,
      patrimonioTotal,
      custoTotalCarteira,
      valorizacaoReais: patrimonioTotal - custoTotalCarteira,
      valorizacaoPct: custoTotalCarteira > 0 ? ((patrimonioTotal - custoTotalCarteira) / custoTotalCarteira) * 100 : 0,
      totalProventosGeral: totalProventosPeriodo,
      yocGeral: custoTotalCarteira > 0 ? (totalProventosPeriodo / custoTotalCarteira) * 100 : 0,
      lucroRealizadoVendas,
      retornoTotalGeral: (patrimonioTotal - custoTotalCarteira) + totalProventosPeriodo + lucroRealizadoVendas,
      dashStart,
      dashEnd,
      filterObj
    };
  }

  /* =========================================================================
     RENDERIZAÇÃO DE TABELAS E GRÁFICOS B3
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

    if (currentSubTab === 'posicoes') {
      renderCharts(summary);
    }
  }

  function renderKPIs(s) {
    document.getElementById('kpiPatrimonio').textContent = fmtBRL(s.patrimonioTotal);
    document.getElementById('kpiAtivosCount').textContent = `${s.activeList.length} ativo(s) em custódia`;
    document.getElementById('kpiCusto').textContent = fmtBRL(s.custoTotalCarteira);

    const elVal = document.getElementById('kpiValorizacao');
    const elValPct = document.getElementById('kpiValorizacaoPct');
    elVal.textContent = fmtBRL(s.valorizacaoReais);
    elVal.className = `text-2xl font-bold mt-1 ${s.valorizacaoReais >= 0 ? 'text-emerald-600' : 'text-rose-600'}`;
    elValPct.textContent = fmtPct(s.valorizacaoPct);
    elValPct.className = `text-xs font-semibold mt-1 ${s.valorizacaoPct >= 0 ? 'text-emerald-600' : 'text-rose-600'}`;

    document.getElementById('kpiProventos').textContent = fmtBRL(s.totalProventosGeral);
    document.getElementById('kpiYoC').textContent = `Yield on Cost: ${s.yocGeral.toFixed(2).replace('.', ',')}%`;

    const elRet = document.getElementById('kpiRetornoTotal');
    elRet.textContent = fmtBRL(s.retornoTotalGeral);
    elRet.className = `text-2xl font-bold mt-1 ${s.retornoTotalGeral >= 0 ? 'text-emerald-600' : 'text-rose-600'}`;
    document.getElementById('kpiRetornoTotalSub').textContent = `Lucro em vendas: ${fmtBRL(s.lucroRealizadoVendas)}`;
  }

  function renderAnnualProventosTable(annualList) {
    const tbody = document.getElementById('annualProventosTableBody');
    const totalHistorico = annualList.reduce((acc, y) => acc + y.total, 0);
    document.getElementById('annualGlobalSummaryBadge').textContent = `Total Histórico: ${fmtBRL(totalHistorico)}`;

    if (annualList.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="py-6 text-center text-slate-400">Nenhum provento registrado ainda.</td></tr>`;
      return;
    }

    tbody.innerHTML = annualList.map(row => `
      <tr class="hover:bg-slate-50 transition">
        <td class="py-3 px-4 font-bold text-slate-900">${row.year}</td>
        <td class="py-3 px-4 text-right text-slate-600">${fmtBRL(row.DIVIDENDO)}</td>
        <td class="py-3 px-4 text-right text-slate-600">${fmtBRL(row.JCP)}</td>
        <td class="py-3 px-4 text-right text-slate-600">${fmtBRL(row.RENDIMENTO)}</td>
        <td class="py-3 px-4 text-right font-bold text-emerald-700">${fmtBRL(row.total)}</td>
        <td class="py-3 px-4 text-center text-xs text-slate-500">${row.mesesBase} mês(es)</td>
        <td class="py-3 px-4 text-right font-bold text-blue-700">${fmtBRL(row.mediaMensalAno)} / mês</td>
        <td class="py-3 px-4 text-right text-slate-600">${fmtBRL(row.mediaMensal12m)} / mês</td>
      </tr>
    `).join('');
  }

  function renderPortfolioTable(list) {
    const tbody = document.getElementById('portfolioTableBody');
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="11" class="py-8 text-center text-slate-400">Nenhuma posição ativa em carteira no filtro selecionado.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(item => {
      const profitClass = item.lucroPosicao >= 0 ? 'text-emerald-600' : 'text-rose-600';
      const dayClass = item.variacaoDiaPct >= 0 ? 'text-emerald-600' : 'text-rose-600';
      const currentObjId = String(item.objetivoId || 'GERAL');
      const objOptionsHtml = window.CalcObjetivos
        ? CalcObjetivos.buildObjetivoOptionsHtml(currentObjId, '🏦 Carteira Geral')
        : `<option value="GERAL" selected>🏦 Carteira Geral</option>`;
      const objSelectStyle = currentObjId !== 'GERAL'
        ? 'border-blue-300 bg-blue-50/60 text-blue-800 font-semibold'
        : 'border-slate-300 bg-white text-slate-700';

      return `
        <tr class="hover:bg-slate-50 transition">
          <td class="py-3 px-4">
            <div class="font-bold text-slate-900">${item.ticker}</div>
            <div class="text-xs text-slate-400 truncate max-w-[140px]">${item.nomeAtivo}</div>
          </td>
          <td class="py-3 px-4">
            <select onchange="PageB3.changeTickerObjetivo('${escapeHtmlAttr(item.ticker)}', this.value)"
              title="Vincular ou transferir este ativo para um objetivo"
              class="max-w-[185px] rounded-lg border ${objSelectStyle} px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500">
              ${objOptionsHtml}
            </select>
          </td>
          <td class="py-3 px-4 text-right font-medium">${item.quantidade.toLocaleString('pt-BR')}</td>
          <td class="py-3 px-4 text-right">${fmtBRL(item.precoMedio)}</td>
          <td class="py-3 px-4 text-right">
            <input
              type="number"
              step="0.01"
              value="${item.cotacao.toFixed(2)}"
              onchange="PageB3.updateManualPrice('${item.ticker}', this.value)"
              class="w-24 text-right rounded border border-slate-300 px-2 py-1 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
              title="${item.manualQuote ? 'Cotação editada manualmente' : 'Cotação via Google Finance'}"
            />
          </td>
          <td class="py-3 px-4 text-right text-xs font-semibold ${dayClass}">${fmtPct(item.variacaoDiaPct)}</td>
          <td class="py-3 px-4 text-right text-slate-600">${fmtBRL(item.custoTotal)}</td>
          <td class="py-3 px-4 text-right font-bold text-slate-900">${fmtBRL(item.saldoAtual)}</td>
          <td class="py-3 px-4 text-right font-semibold ${profitClass}">
            <div>${fmtBRL(item.lucroPosicao)}</div>
            <div class="text-xs">${fmtPct(item.lucroPosicaoPct)}</div>
          </td>
          <td class="py-3 px-4 text-right text-emerald-700">
            <div>${fmtBRL(item.proventosRecebidos)}</div>
            <div class="text-xs text-slate-400">YoC ${item.yocPct.toFixed(2).replace('.', ',')}%</div>
          </td>
          <td class="py-3 px-4 text-right font-medium text-slate-700">${item.participacaoPct.toFixed(1).replace('.', ',')}%</td>
        </tr>
      `;
    }).join('');
  }

  function renderOperacoesTable() {
    const filterTicker = (document.getElementById('filterOperacoes')?.value || '').trim().toUpperCase();
    const filterCorr   = (document.getElementById('filterOpCorretora')?.value || '').trim().toLowerCase();
    const tbody = document.getElementById('operacoesTableBody');
    if (!tbody) return;

    const rows = [...state.operacoes]
      .filter(op => {
        const matchTicker = !filterTicker || (op.ticker || '').includes(filterTicker);
        const matchCorr   = !filterCorr || (op.corretora || '').toLowerCase().includes(filterCorr);
        return matchTicker && matchCorr;
      })
      .sort((a, b) => (b.data || '').localeCompare(a.data || ''));

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" class="py-6 text-center text-slate-400">Nenhuma operação encontrada.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map(op => {
      const total = (Number(op.quantidade) * Number(op.preco)) + (op.tipo === 'COMPRA' ? (Number(op.taxas) || 0) : -(Number(op.taxas) || 0));
      const badge = op.tipo === 'COMPRA' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800';
      return `
        <tr class="hover:bg-slate-50">
          <td class="py-2.5 px-4 whitespace-nowrap">${fmtDate(op.data)}</td>
          <td class="py-2.5 px-4"><span class="px-2 py-0.5 rounded text-xs font-semibold ${badge}">${op.tipo}</span></td>
          <td class="py-2.5 px-4 font-bold">${op.ticker}</td>
          <td class="py-2.5 px-4 text-xs font-medium text-slate-700">${op.corretora || '-'}</td>
          <td class="py-2.5 px-4 text-right">${op.quantidade}</td>
          <td class="py-2.5 px-4 text-right">${fmtBRL(op.preco)}</td>
          <td class="py-2.5 px-4 text-right text-slate-500">${fmtBRL(op.taxas)}</td>
          <td class="py-2.5 px-4 text-right font-semibold">${fmtBRL(total)}</td>
          <td class="py-2.5 px-4 text-xs text-slate-500">${op.observacao || '-'}</td>
          <td class="py-2.5 px-4 text-center">
            <button type="button" onclick="PageB3.deleteOperacao('${op.id}')" class="text-rose-600 hover:underline text-xs font-medium">Excluir</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderProventosTable() {
    const filterTicker = (document.getElementById('filterProventos')?.value || '').trim().toUpperCase();
    const filterTipo   = document.getElementById('filterPrTipo')?.value || '';
    const dateStart    = document.getElementById('filterPrDateStart')?.value || '';
    const dateEnd      = document.getElementById('filterPrDateEnd')?.value || '';
    const tbody = document.getElementById('proventosTableBody');
    if (!tbody) return;

    const rows = [...state.proventos]
      .filter(pr => {
        if (filterTicker && !(pr.ticker || '').includes(filterTicker)) return false;
        if (filterTipo && pr.tipo !== filterTipo) return false;
        if (dateStart && (pr.data || '') < dateStart) return false;
        if (dateEnd && (pr.data || '') > dateEnd) return false;
        return true;
      })
      .sort((a, b) => (b.data || '').localeCompare(a.data || ''));

    const totalFiltrado = rows.reduce((acc, pr) => acc + (pr.tipo !== 'BONIFICACAO' ? (Number(pr.valorLiquido) || 0) : 0), 0);
    document.getElementById('proventosFilteredTotalBadge').textContent =
      `Total no Filtro: ${fmtBRL(totalFiltrado)} (${rows.length} registro${rows.length === 1 ? '' : 's'})`;

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="py-6 text-center text-slate-400">Nenhum provento encontrado para os filtros aplicados.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map(pr => `
      <tr class="hover:bg-slate-50">
        <td class="py-2.5 px-4 whitespace-nowrap">${fmtDate(pr.data)}</td>
        <td class="py-2.5 px-4"><span class="px-2 py-0.5 rounded text-xs font-semibold bg-emerald-100 text-emerald-800">${pr.tipo}</span></td>
        <td class="py-2.5 px-4 font-bold">${pr.ticker}</td>
        <td class="py-2.5 px-4 text-right font-semibold text-emerald-700">${fmtBRL(pr.valorLiquido)}</td>
        <td class="py-2.5 px-4 text-right">${Number(pr.qtdBonificada) > 0 ? `+${pr.qtdBonificada} ações` : '-'}</td>
        <td class="py-2.5 px-4 text-xs text-slate-500">${pr.observacao || '-'}</td>
        <td class="py-2.5 px-4 text-center">
          <button type="button" onclick="PageB3.deleteProvento('${pr.id}')" class="text-rose-600 hover:underline text-xs font-medium">Excluir</button>
        </td>
      </tr>
    `).join('');
  }

  function renderCharts(summary = calculatePortfolio()) {
    if (typeof Chart === 'undefined') return;
    const palette = ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316', '#6366f1'];

    if (charts.alocacao) charts.alocacao.destroy();
    charts.alocacao = new Chart(document.getElementById('chartAlocacao'), {
      type: 'doughnut',
      data: {
        labels: summary.activeList.map(a => a.ticker),
        datasets: [{ data: summary.activeList.map(a => Number(a.saldoAtual.toFixed(2))), backgroundColor: palette }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
    });

    if (charts.custoSaldo) charts.custoSaldo.destroy();
    charts.custoSaldo = new Chart(document.getElementById('chartCustoSaldo'), {
      type: 'bar',
      data: {
        labels: summary.activeList.map(a => a.ticker),
        datasets: [
          { label: 'Custo Investido', data: summary.activeList.map(a => Number(a.custoTotal.toFixed(2))), backgroundColor: '#94a3b8' },
          { label: 'Saldo Atual', data: summary.activeList.map(a => Number(a.saldoAtual.toFixed(2))), backgroundColor: '#2563eb' }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });

    const monthly = {};
    state.proventos.forEach(pr => {
      if (pr.tipo === 'BONIFICACAO' || !pr.data) return;
      if (summary.dashStart && pr.data < summary.dashStart) return;
      if (summary.dashEnd && pr.data > summary.dashEnd) return;
      if (summary.filterObj && summary.filterObj !== 'ALL') {
        const assigned = window.CalcObjetivos ? CalcObjetivos.getB3TickerObjetivo(pr.ticker) : 'GERAL';
        if (assigned !== summary.filterObj) return;
      }

      const ym = String(pr.data).slice(0, 7);
      if (!monthly[ym]) monthly[ym] = { DIVIDENDO: 0, JCP: 0, RENDIMENTO: 0 };
      const key = monthly[ym][pr.tipo] !== undefined ? pr.tipo : 'RENDIMENTO';
      monthly[ym][key] += (Number(pr.valorLiquido) || 0);
    });
    const months = Object.keys(monthly).sort();

    if (charts.proventos) charts.proventos.destroy();
    charts.proventos = new Chart(document.getElementById('chartProventos'), {
      type: 'bar',
      data: {
        labels: months,
        datasets: [
          { label: 'Dividendos', data: months.map(m => monthly[m].DIVIDENDO), backgroundColor: '#10b981' },
          { label: 'JCP', data: months.map(m => monthly[m].JCP), backgroundColor: '#3b82f6' },
          { label: 'Rendimentos', data: months.map(m => monthly[m].RENDIMENTO), backgroundColor: '#f59e0b' }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true } } }
    });
  }

  /* =========================================================================
     IMPORTADOR INTELIGENTE B3 (EXCEL + IA GEMINI)
     ========================================================================= */

  function openSmartImportModal() {
    document.getElementById('geminiApiKeyInput').value = AppAI.getApiKey();
    document.getElementById('importStatusBanner').classList.add('hidden');
    const modal = document.getElementById('smartImportModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeSmartImportModal() {
    const modal = document.getElementById('smartImportModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function saveGeminiKey() {
    const val = document.getElementById('geminiApiKeyInput').value;
    const saved = AppAI.saveApiKey(val);
    showImportBanner(saved ? 'Chave API salva neste navegador.' : 'Chave API removida.', saved ? 'success' : 'info');
  }

  function showImportBanner(msg, type = 'info') {
    const el = document.getElementById('importStatusBanner');
    el.classList.remove('hidden', 'bg-blue-50', 'text-blue-800', 'bg-emerald-50', 'text-emerald-800', 'bg-rose-50', 'text-rose-800');
    if (type === 'success') el.classList.add('bg-emerald-50', 'text-emerald-800');
    else if (type === 'error') el.classList.add('bg-rose-50', 'text-rose-800');
    else el.classList.add('bg-blue-50', 'text-blue-800');
    el.textContent = msg;
  }

  function isDuplicateOperacao(op) {
    return state.operacoes.some(existing =>
      existing.data === op.data &&
      existing.ticker === op.ticker &&
      existing.tipo === op.tipo &&
      Number(existing.quantidade) === Number(op.quantidade) &&
      Math.abs(Number(existing.preco) - Number(op.preco)) < 0.02
    );
  }

  function isDuplicateProvento(pr) {
    return state.proventos.some(existing => {
      if (existing.data !== pr.data || existing.ticker !== pr.ticker || existing.tipo !== pr.tipo) return false;
      if (pr.tipo === 'BONIFICACAO') {
        return Number(existing.qtdBonificada) === Number(pr.qtdBonificada);
      }
      return Math.abs(Number(existing.valorLiquido) - Number(pr.valorLiquido)) < 0.02;
    });
  }

  function handleB3ExcelUpload(event) {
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

          const keys = Object.keys(rows[0]).map(k => k.toLowerCase().trim());

          if (sheetName === 'Operacoes' && keys.includes('ticker') && keys.includes('preco')) {
            rows.forEach(r => {
              const tk = extractTickerB3(r.ticker || r.Ticker);
              const dt = parseBrDate(r.data || r.Data);
              if (!tk || !dt) return;
              extracted.push({
                kind: 'OP',
                data: dt,
                tipo: String(r.tipo || 'COMPRA').toUpperCase(),
                ticker: tk,
                corretora: String(r.corretora || ''),
                quantidade: parseBrNumber(r.quantidade),
                preco: parseBrNumber(r.preco),
                taxas: parseBrNumber(r.taxas),
                observacao: String(r.observacao || 'Importado via backup')
              });
            });
            return;
          }

          if (sheetName === 'Proventos' && keys.includes('ticker') && keys.includes('valorliquido')) {
            rows.forEach(r => {
              const tk = extractTickerB3(r.ticker || r.Ticker);
              const dt = parseBrDate(r.data || r.Data);
              if (!tk || !dt) return;
              extracted.push({
                kind: 'PR',
                data: dt,
                tipo: String(r.tipo || 'DIVIDENDO').toUpperCase(),
                ticker: tk,
                valorLiquido: parseBrNumber(r.valorLiquido),
                qtdBonificada: parseBrNumber(r.qtdBonificada),
                observacao: String(r.observacao || 'Importado via backup')
              });
            });
            return;
          }

          if (keys.some(k => k.includes('movimentação') || k.includes('movimentacao')) && keys.some(k => k.includes('produto'))) {
            rows.forEach(r => {
              const getCol = (substr) => {
                const foundKey = Object.keys(r).find(k => k.toLowerCase().includes(substr));
                return foundKey ? r[foundKey] : '';
              };

              const entradaSaida = String(getCol('entrada')).toLowerCase();
              const mov = String(getCol('movimentação') || getCol('movimentacao')).toLowerCase().trim();
              const dt = parseBrDate(getCol('data'));
              const tk = extractTickerB3(getCol('produto'));
              const corr = normalizeBrokerName(getCol('instituição') || getCol('instituicao'));
              const qtd = parseBrNumber(getCol('quantidade'));
              const precoUnit = parseBrNumber(getCol('preço') || getCol('preco'));
              const valorOp = parseBrNumber(getCol('valor'));

              if (!dt || !tk || !mov) return;

              if (mov.includes('transferência - liquidação') || mov.includes('transferencia - liquidacao')) {
                const tipoOp = entradaSaida.includes('deb') || entradaSaida.includes('sa') ? 'VENDA' : 'COMPRA';
                const unit = precoUnit > 0 ? precoUnit : (qtd > 0 ? valorOp / qtd : 0);
                if (qtd > 0 && unit > 0) {
                  extracted.push({
                    kind: 'OP',
                    data: dt,
                    tipo: tipoOp,
                    ticker: tk,
                    corretora: corr,
                    quantidade: qtd,
                    preco: Number(unit.toFixed(4)),
                    taxas: 0,
                    observacao: 'Extrato B3 (Movimentação)'
                  });
                }
              } else if (mov.includes('dividendo') && valorOp > 0) {
                extracted.push({ kind: 'PR', data: dt, tipo: 'DIVIDENDO', ticker: tk, corretora: corr, valorLiquido: valorOp, qtdBonificada: 0, observacao: `Extrato B3 (${corr || 'B3'})` });
              } else if (mov.includes('juros sobre capital') && valorOp > 0) {
                extracted.push({ kind: 'PR', data: dt, tipo: 'JCP', ticker: tk, corretora: corr, valorLiquido: valorOp, qtdBonificada: 0, observacao: `Extrato B3 Líquido (${corr || 'B3'})` });
              } else if (mov.includes('rendimento') && valorOp > 0) {
                extracted.push({ kind: 'PR', data: dt, tipo: 'RENDIMENTO', ticker: tk, corretora: corr, valorLiquido: valorOp, qtdBonificada: 0, observacao: `Extrato B3 (${corr || 'B3'})` });
              } else if ((mov.includes('bonificação') || mov.includes('bonificacao')) && qtd > 0) {
                extracted.push({ kind: 'PR', data: dt, tipo: 'BONIFICACAO', ticker: tk, corretora: corr, valorLiquido: valorOp, qtdBonificada: qtd, observacao: 'Bonificação Extrato B3' });
              }
            });
          }

          if (keys.some(k => k.includes('código de negociação') || k.includes('codigo de negociacao'))) {
            rows.forEach(r => {
              const getCol = (substr) => {
                const foundKey = Object.keys(r).find(k => k.toLowerCase().includes(substr));
                return foundKey ? r[foundKey] : '';
              };
              const dt = parseBrDate(getCol('data'));
              const tipoRaw = String(getCol('tipo de movimentação') || getCol('tipo de movimentacao')).toLowerCase();
              const tk = extractTickerB3(getCol('código de negociação') || getCol('codigo de negociacao'));
              const corr = normalizeBrokerName(getCol('instituição') || getCol('instituicao'));
              const qtd = parseBrNumber(getCol('quantidade'));
              const preco = parseBrNumber(getCol('preço') || getCol('preco'));

              if (!dt || !tk || qtd <= 0 || preco <= 0) return;
              extracted.push({
                kind: 'OP',
                data: dt,
                tipo: tipoRaw.includes('venda') ? 'VENDA' : 'COMPRA',
                ticker: tk,
                corretora: corr,
                quantidade: qtd,
                preco,
                taxas: 0,
                observacao: 'Extrato B3 (Negociação)'
              });
            });
          }
        });

        if (extracted.length === 0) {
          showImportBanner('Nenhuma operação ou provento reconhecido automaticamente nesta planilha. Tente enviar pelo painel "Leitura com IA".', 'error');
          return;
        }

        populateStagingTable(extracted, `Leitura autônoma concluída: ${extracted.length} registro(s) extraído(s) do Excel da B3.`);
      } catch (err) {
        showImportBanner('Erro ao processar planilha Excel: ' + err.message, 'error');
      }
    };
    reader.readAsArrayBuffer(file);
    event.target.value = '';
  }

  async function runAiExtraction() {
    const apiKey = document.getElementById('geminiApiKeyInput').value.trim() || AppAI.getApiKey();
    if (!apiKey) {
      showImportBanner('Informe sua chave API gratuita do Google AI Studio antes de analisar com IA.', 'error');
      return;
    }
    AppAI.saveApiKey(apiKey);

    const fileInput = document.getElementById('aiFileInput');
    const textPrompt = document.getElementById('aiTextPrompt').value.trim();
    const file = fileInput.files[0];

    if (!file && !textPrompt) {
      showImportBanner('Envie um arquivo (PDF/Excel/CSV) ou digite/cole um texto para a IA analisar.', 'error');
      return;
    }

    const btn = document.getElementById('btnRunAiExtract');
    btn.disabled = true;
    btn.innerHTML = '<span>⏳</span> Analisando documento com IA...';
    showImportBanner('A IA está lendo os lançamentos e classificando cada operação e provento...', 'info');

    try {
      const systemInstruction = `Você é um especialista contábil em investimentos da B3 (Brasil).
Analise o conteúdo fornecido (extrato mensal da B3, nota de corretagem, planilha ou texto) e extraia TODAS as operações de compra/venda e TODOS os proventos/bonificações.

Regras obrigatórias:
1. Normalize os tickers da B3 removendo o "F" do mercado fracionário (ex: ITSA4F -> ITSA4).
2. Converta todas as datas para o formato ISO YYYY-MM-DD.
3. Em "operacoes", inclua apenas compras e vendas efetivas.
4. Em "proventos", classifique "tipo" estritamente como: "DIVIDENDO", "JCP", "RENDIMENTO" ou "BONIFICACAO".
5. Retorne EXCLUSIVAMENTE um JSON válido com esta estrutura exata:
{
  "operacoes": [
    { "data": "YYYY-MM-DD", "tipo": "COMPRA", "ticker": "ITSA4", "corretora": "XP Investimentos", "quantidade": 100, "preco": 10.50, "taxas": 0, "observacao": "Via IA" }
  ],
  "proventos": [
    { "data": "YYYY-MM-DD", "tipo": "DIVIDENDO", "ticker": "BBAS3", "corretora": "BB Investimentos", "valorLiquido": 85.40, "qtdBonificada": 0, "observacao": "Via IA" }
  ]
}`;

      const parts = [{ text: systemInstruction }];
      if (textPrompt) parts.push({ text: `Texto informado pelo usuário:\n${textPrompt}` });
      if (file) {
        const filePart = await AppAI.buildFilePart(file);
        if (filePart) parts.push(filePart);
      }

      const parsed = await AppAI.callGeminiJson(apiKey, parts, (msg) => showImportBanner(msg, 'info'));

      const extracted = [];
      (parsed.operacoes || []).forEach(op => {
        const tk = extractTickerB3(op.ticker);
        const dt = parseBrDate(op.data);
        if (!tk || !dt || Number(op.quantidade) <= 0) return;
        extracted.push({
          kind: 'OP',
          data: dt,
          tipo: String(op.tipo || 'COMPRA').toUpperCase() === 'VENDA' ? 'VENDA' : 'COMPRA',
          ticker: tk,
          corretora: normalizeBrokerName(op.corretora),
          quantidade: Number(op.quantidade) || 0,
          preco: Number(op.preco) || 0,
          taxas: Number(op.taxas) || 0,
          observacao: op.observacao || 'Extraído via IA'
        });
      });

      (parsed.proventos || []).forEach(pr => {
        const tk = extractTickerB3(pr.ticker);
        const dt = parseBrDate(pr.data);
        if (!tk || !dt) return;
        const validTypes = ['DIVIDENDO', 'JCP', 'RENDIMENTO', 'BONIFICACAO'];
        const tipo = validTypes.includes(String(pr.tipo).toUpperCase()) ? String(pr.tipo).toUpperCase() : 'DIVIDENDO';
        extracted.push({
          kind: 'PR',
          data: dt,
          tipo,
          ticker: tk,
          corretora: normalizeBrokerName(pr.corretora),
          valorLiquido: Number(pr.valorLiquido) || 0,
          qtdBonificada: Number(pr.qtdBonificada) || 0,
          observacao: pr.observacao || 'Extraído via IA'
        });
      });

      if (extracted.length === 0) {
        showImportBanner('A IA leu o conteúdo, mas não encontrou compras, vendas ou proventos válidos.', 'error');
        return;
      }

      fileInput.value = '';
      populateStagingTable(extracted, `IA concluiu a análise: ${extracted.length} registro(s) classificado(s). Revise abaixo antes de confirmar.`);
    } catch (err) {
      showImportBanner('Falha ao consultar a IA: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<span>✨</span> Analisar com IA e Classificar Itens';
    }
  }

  function populateStagingTable(items, bannerMsg) {
    stagingItems = items.map((item, idx) => {
      const isDup = item.kind === 'OP' ? isDuplicateOperacao(item) : isDuplicateProvento(item);
      return { ...item, _idx: idx, isDuplicate: isDup, selected: !isDup };
    });

    const novosCount = stagingItems.filter(i => !i.isDuplicate).length;
    const dupCount = stagingItems.filter(i => i.isDuplicate).length;

    showImportBanner(bannerMsg, 'success');
    document.getElementById('stagingSummaryText').textContent =
      `${novosCount} novo(s) marcado(s) para importar • ${dupCount} já existente(s) desmarcado(s) automaticamente.`;
    document.getElementById('stagingContainer').classList.remove('hidden');

    renderStagingRows();
  }

  function renderStagingRows() {
    const tbody = document.getElementById('stagingTableBody');
    tbody.innerHTML = stagingItems.map((item, idx) => {
      const badgeColor = item.kind === 'OP'
        ? (item.tipo === 'COMPRA' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800')
        : 'bg-emerald-100 text-emerald-800';
      const valorDisplay = item.kind === 'OP'
        ? `${fmtBRL(item.preco)} / un`
        : (item.tipo === 'BONIFICACAO' ? `+${item.qtdBonificada} ações` : fmtBRL(item.valorLiquido));
      const qtdDisplay = item.kind === 'OP'
        ? item.quantidade
        : (item.tipo === 'BONIFICACAO' ? item.qtdBonificada : '-');

      return `
        <tr class="${item.isDuplicate ? 'bg-amber-50/40 text-slate-400' : 'hover:bg-slate-50'}">
          <td class="py-2 px-3 text-center">
            <input type="checkbox" ${item.selected ? 'checked' : ''} onchange="PageB3.toggleStagingItem(${idx}, this.checked)" class="rounded border-slate-300 text-indigo-600" />
          </td>
          <td class="py-2 px-3"><span class="px-2 py-0.5 rounded font-semibold ${badgeColor}">${item.tipo}</span></td>
          <td class="py-2 px-3 whitespace-nowrap">${fmtDate(item.data)}</td>
          <td class="py-2 px-3 font-bold text-slate-800">${item.ticker}</td>
          <td class="py-2 px-3">${item.corretora || '-'}</td>
          <td class="py-2 px-3 text-right">${qtdDisplay}</td>
          <td class="py-2 px-3 text-right font-semibold">${valorDisplay}</td>
          <td class="py-2 px-3">${item.isDuplicate ? '<span class="text-amber-700 font-medium">Já existe</span>' : '<span class="text-emerald-700 font-semibold">Novo</span>'}</td>
        </tr>
      `;
    }).join('');
  }

  function toggleStagingItem(idx, checked) {
    if (stagingItems[idx]) stagingItems[idx].selected = checked;
  }

  function toggleAllStaging(checked) {
    stagingItems.forEach(item => { item.selected = checked; });
    renderStagingRows();
  }

  function confirmStagingImport() {
    const selected = stagingItems.filter(i => i.selected);
    if (selected.length === 0) {
      alert('Marque pelo menos um item para lançar na carteira.');
      return;
    }

    let opAdded = 0;
    let prAdded = 0;

    selected.forEach(item => {
      if (item.kind === 'OP') {
        state.operacoes.push({
          id: generateId('OP'),
          data: item.data,
          tipo: item.tipo,
          ticker: item.ticker,
          corretora: item.corretora || '',
          quantidade: Number(item.quantidade) || 0,
          preco: Number(item.preco) || 0,
          taxas: Number(item.taxas) || 0,
          observacao: item.observacao || ''
        });
        if (!state.cotacoes[item.ticker]) {
          state.cotacoes[item.ticker] = {
            mercado: 'B3',
            cotacaoAtual: Number(item.preco) || 0,
            variacaoDiaPct: 0,
            nomeAtivo: item.ticker,
            manual: true
          };
        }
        opAdded++;
      } else {
        state.proventos.push({
          id: generateId('PR'),
          data: item.data,
          tipo: item.tipo,
          ticker: item.ticker,
          valorLiquido: Number(item.valorLiquido) || 0,
          qtdBonificada: Number(item.qtdBonificada) || 0,
          observacao: item.observacao || ''
        });
        prAdded++;
      }
    });

    stagingItems = [];
    document.getElementById('stagingContainer').classList.add('hidden');
    closeSmartImportModal();

    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
    alert(`Importação concluída!\n• ${opAdded} operação(ões) B3\n• ${prAdded} provento(s) B3`);
  }

  async function refreshQuotes() {
    if (!window.AppQuotes) return;
    const btn = document.getElementById('btnRefreshB3Quotes');
    const prevHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span>⏳</span> Atualizando...';
    }
    try {
      const res = await AppQuotes.refreshAllQuotes({
        onProgress: (msg) => { if (btn) btn.innerHTML = `<span>⏳</span> ${msg}`; }
      });
      renderAll();
      if (res.failedTickers.length > 0) {
        alert(
          `Cotações atualizadas!\n• Dólar: R$ ${res.usdRate.toFixed(2).replace('.', ',')}\n` +
          `• Não encontrados automaticamente: ${res.failedTickers.join(', ')} (você pode editá-los manualmente na tabela).`
        );
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = prevHtml || '<span>🔄</span> Atualizar Cotações';
      }
    }
  }

  function configureBrapiToken() {
    if (!window.AppQuotes) return;
    const atual = AppQuotes.getBrapiToken();
    const novo = prompt(
      'Opcional: cole seu token gratuito da Brapi (brapi.dev/dashboard).\nDeixe em branco para usar o modo gratuito automático (Brapi + Yahoo Finance):',
      atual
    );
    if (novo === null) return;
    AppQuotes.saveBrapiToken(novo);
    refreshQuotes();
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    switchSubTab,
    setDashDatePreset,
    clearProventosFilters,
    changeTickerObjetivo,
    handleAddOperacao,
    deleteOperacao,
    toggleProventoFields,
    aplicarDescontoIRJCP,
    handleAddProvento,
    deleteProvento,
    updateManualPrice,
    refreshQuotes,
    configureBrapiToken,
    renderAll,
    renderOperacoesTable,
    renderProventosTable,
    openSmartImportModal,
    closeSmartImportModal,
    saveGeminiKey,
    handleB3ExcelUpload,
    runAiExtraction,
    toggleStagingItem,
    toggleAllStaging,
    confirmStagingImport
  };
})();