// js/page-mensal.js
window.PageMensal = (() => {
  const {
    FIN_CATEGORIAS,
    state,
    saveState,
    generateId,
    escapeHtmlAttr,
    parseBrNumber,
    parseBrDate,
    normalizeFinCategoria,
    fmtBRL,
    fmtDate
  } = window.AppCore;

  let finStagingItems = [];
  let charts = {
    finRecDesp: null,
    finCategorias: null,
    finContas: null
  };

  function init() {
    AppLayout.init('mensal');

    const today = AppCore.todayIso();
    const finDataEl = document.getElementById('finData');
    if (finDataEl) finDataEl.value = today;

    updateCategoriaOptions();
    populateYearOptions();

    window.onPageDataUpdated = () => {
      populateYearOptions();
      renderAll();
    };

    renderAll();
  }

  function updateCategoriaOptions() {
    const tipoEl = document.getElementById('finTipo');
    const catEl = document.getElementById('finCategoria');
    if (!tipoEl || !catEl) return;

    const tipo = tipoEl.value === 'RECEITA' ? 'RECEITA' : 'DESPESA';
    const options = FIN_CATEGORIAS[tipo];
    const currentVal = catEl.value;

    catEl.innerHTML = options
      .map(cat => `<option value="${escapeHtmlAttr(cat)}">${cat}</option>`)
      .join('');

    if (options.includes(currentVal)) {
      catEl.value = currentVal;
    }
  }

  /* =========================================================================
     INTEGRAÇÃO AUTOMÁTICA COM PARCELAS DE CARTÃO DE CRÉDITO
     ========================================================================= */

  function addMonthsToYm(ymStr, monthsToAdd) {
    const match = String(ymStr || '').match(/^(\d{4})-(\d{2})/);
    if (!match) return '';
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const totalMonths = year * 12 + month + monthsToAdd;
    const outYear = Math.floor(totalMonths / 12);
    const outMonth = String((totalMonths % 12) + 1).padStart(2, '0');
    return `${outYear}-${outMonth}`;
  }

  function getCardInstallmentsForFilter(selYear, selMonth) {
    const includeCard = document.getElementById('finIncludeCartao')?.checked ?? true;
    if (!includeCard || !Array.isArray(state.cartaoCredito) || state.cartaoCredito.length === 0) {
      return [];
    }

    const installments = [];
    state.cartaoCredito.forEach(cc => {
      const total = Number(cc.valorTotal) || 0;
      const numParcelas = Math.max(1, parseInt(cc.parcelas, 10) || 1);
      const startYm = String(cc.mesPrimeiraFatura || '').slice(0, 7);
      if (total === 0 || !/^\d{4}-\d{2}$/.test(startYm)) return;

      const valorParcela = total / numParcelas;

      for (let i = 0; i < numParcelas; i++) {
        const ym = addMonthsToYm(startYm, i);
        if (!ym) continue;
        if (selYear !== 'ALL' && !ym.startsWith(selYear)) continue;
        if (selMonth !== 'ALL' && ym.slice(5, 7) !== selMonth) continue;

        installments.push({
          ym,
          data: `${ym}-28`,
          cartao: String(cc.cartao || 'Cartão de Crédito').trim(),
          categoria: normalizeFinCategoria(cc.categoria, 'DESPESA'),
          descricao: cc.descricao || 'Compra no Cartão',
          valor: valorParcela
        });
      }
    });

    return installments;
  }

  function buildConsolidatedCardInvoices(cardInstallments) {
    const grouped = new Map();
    const todayYm = AppCore.todayIso().slice(0, 7);

    cardInstallments.forEach(inst => {
      const key = `${inst.ym}__${inst.cartao}`;
      if (!grouped.has(key)) {
        grouped.set(key, {
          id: `CARD_AUTO_${key}`,
          isVirtualCardInvoice: true,
          data: `${inst.ym}-28`,
          ym: inst.ym,
          tipo: 'DESPESA',
          categoria: 'Cartão de Crédito',
          descricao: `Fatura Consolidada — ${inst.cartao} (${inst.ym.slice(5, 7)}/${inst.ym.slice(0, 4)})`,
          contaCartao: inst.cartao,
          valor: 0,
          status: inst.ym < todayYm ? 'PAGO' : 'PENDENTE',
          observacao: 'Calculado automaticamente pela aba Cartão de Crédito',
          qtdItens: 0
        });
      }
      const entry = grouped.get(key);
      entry.valor += inst.valor;
      entry.qtdItens += 1;
    });

    return Array.from(grouped.values());
  }

  /* =========================================================================
     FILTROS & CRUD CONTAS MENSAIS
     ========================================================================= */

  function populateYearOptions() {
    const sel = document.getElementById('finFilterYear');
    if (!sel) return;
    const previousSelection = sel.value;
    const currentYear = String(new Date().getFullYear());
    const yearSet = new Set([currentYear, String(Number(currentYear) - 1), String(Number(currentYear) - 2)]);

    state.contasMensais.forEach(c => {
      if (c.data && /^\d{4}/.test(c.data)) {
        yearSet.add(c.data.slice(0, 4));
      }
    });

    (state.cartaoCredito || []).forEach(cc => {
      const startYm = String(cc.mesPrimeiraFatura || '').slice(0, 7);
      const numParcelas = Math.max(1, parseInt(cc.parcelas, 10) || 1);
      if (/^\d{4}-\d{2}$/.test(startYm)) {
        yearSet.add(startYm.slice(0, 4));
        const endYm = addMonthsToYm(startYm, numParcelas - 1);
        if (endYm) yearSet.add(endYm.slice(0, 4));
      }
    });

    const sortedYears = Array.from(yearSet).sort((a, b) => b.localeCompare(a));
    sel.innerHTML = sortedYears.map(y => `<option value="${y}">${y}</option>`).join('') +
      `<option value="ALL">Todos os Anos</option>`;

    if (previousSelection && (yearSet.has(previousSelection) || previousSelection === 'ALL')) {
      sel.value = previousSelection;
    } else {
      sel.value = currentYear;
    }
  }

  function populateAccountOptions() {
    const sel = document.getElementById('finFilterAccount');
    if (!sel) return;
    const prev = sel.value;
    const accSet = new Set();

    state.contasMensais.forEach(c => {
      if (c.contaCartao) accSet.add(c.contaCartao.trim());
    });
    (state.cartaoCredito || []).forEach(cc => {
      if (cc.cartao) accSet.add(cc.cartao.trim());
    });

    const sorted = Array.from(accSet).sort((a, b) => a.localeCompare(b));
    sel.innerHTML = `<option value="ALL">Todas as Contas</option>` +
      sorted.map(acc => `<option value="${escapeHtmlAttr(acc)}">${escapeHtmlAttr(acc)}</option>`).join('');
    if (prev && (prev === 'ALL' || accSet.has(prev))) sel.value = prev;
  }

  function resetFilters() {
    document.getElementById('finFilterYear').value = String(new Date().getFullYear());
    document.getElementById('finFilterMonth').value = 'ALL';
    document.getElementById('finFilterAccount').value = 'ALL';
    document.getElementById('finFilterStatus').value = 'ALL';
    document.getElementById('finFilterTipo').value = 'ALL';
    document.getElementById('finFilterSearch').value = '';
    renderAll();
  }

  function toggleMonthSelection(monthStr) {
    const sel = document.getElementById('finFilterMonth');
    sel.value = sel.value === monthStr ? 'ALL' : monthStr;
    renderAll();
  }

  function handleAddContaMensal(e) {
    e.preventDefault();
    const tipo = document.getElementById('finTipo').value === 'RECEITA' ? 'RECEITA' : 'DESPESA';
    const item = {
      id: generateId('FIN'),
      data: document.getElementById('finData').value,
      tipo,
      categoria: normalizeFinCategoria(document.getElementById('finCategoria').value, tipo),
      descricao: document.getElementById('finDescricao').value.trim(),
      contaCartao: document.getElementById('finContaCartao').value.trim(),
      valor: Number(document.getElementById('finValor').value) || 0,
      status: document.getElementById('finStatus').value,
      observacao: document.getElementById('finObs').value.trim()
    };

    state.contasMensais.push(item);
    document.getElementById('finDescricao').value = '';
    document.getElementById('finValor').value = '';
    document.getElementById('finObs').value = '';
    updateCategoriaOptions();

    saveState();
    populateYearOptions();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function toggleContaStatus(id) {
    const item = state.contasMensais.find(c => String(c.id) === String(id));
    if (!item) return;
    item.status = item.status === 'PAGO' ? 'PENDENTE' : 'PAGO';
    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function deleteContaMensal(id) {
    if (!confirm('Remover este lançamento financeiro?')) return;
    state.deletedIds = Array.from(new Set([...(state.deletedIds || []), String(id)]));
    state.contasMensais = state.contasMensais.filter(c => String(c.id) !== String(id));
    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  /* =========================================================================
     RENDERIZAÇÃO DE KPIS, BALANÇO ANUAL, GRÁFICOS E TABELA
     ========================================================================= */

  function renderAll() {
    populateAccountOptions();

    const selYear    = document.getElementById('finFilterYear')?.value || String(new Date().getFullYear());
    const selMonth   = document.getElementById('finFilterMonth')?.value || 'ALL';
    const selAccount = document.getElementById('finFilterAccount')?.value || 'ALL';
    const selStatus  = document.getElementById('finFilterStatus')?.value || 'ALL';
    const selTipo    = document.getElementById('finFilterTipo')?.value || 'ALL';
    const searchQ    = (document.getElementById('finFilterSearch')?.value || '').trim().toLowerCase();

    // Parcelas de cartão do ano selecionado (para balanço mensal e detalhamento)
    const yearCardInstallments = getCardInstallmentsForFilter(selYear, 'ALL')
      .filter(inst => selAccount === 'ALL' || inst.cartao === selAccount);

    const yearCardInvoices = buildConsolidatedCardInvoices(yearCardInstallments)
      .filter(inv => selStatus === 'ALL' || inv.status === selStatus);

    const baseYearItems = state.contasMensais.filter(c => {
      if (selYear !== 'ALL' && !(c.data || '').startsWith(selYear)) return false;
      if (selAccount !== 'ALL' && (c.contaCartao || '') !== selAccount) return false;
      if (selStatus !== 'ALL' && (c.status || 'PAGO') !== selStatus) return false;
      return true;
    });

    const yearCombined = [...baseYearItems, ...yearCardInvoices];

    const periodCombined = yearCombined.filter(c => {
      if (selMonth !== 'ALL' && (c.data || '').slice(5, 7) !== selMonth) return false;
      return true;
    });

    const periodCardInstallments = yearCardInstallments.filter(inst => {
      if (selMonth !== 'ALL' && inst.ym.slice(5, 7) !== selMonth) return false;
      if (selStatus !== 'ALL') {
        const todayYm = AppCore.todayIso().slice(0, 7);
        const st = inst.ym < todayYm ? 'PAGO' : 'PENDENTE';
        if (st !== selStatus) return false;
      }
      return true;
    });

    // KPIs
    const receitas = periodCombined.filter(c => c.tipo === 'RECEITA').reduce((acc, c) => acc + (Number(c.valor) || 0), 0);
    const despesas = periodCombined.filter(c => c.tipo === 'DESPESA').reduce((acc, c) => acc + (Number(c.valor) || 0), 0);
    const despesasPendentes = periodCombined
      .filter(c => c.tipo === 'DESPESA' && c.status === 'PENDENTE')
      .reduce((acc, c) => acc + (Number(c.valor) || 0), 0);

    const saldo = receitas - despesas;
    const taxaPoupanca = receitas > 0 ? (saldo / receitas) * 100 : 0;

    const mesesComReceita = new Set(
      periodCombined.filter(c => c.tipo === 'RECEITA' && c.data).map(c => c.data.slice(0, 7))
    );
    const qtdMesesReceita = mesesComReceita.size;
    const mediaMensalReceitas = qtdMesesReceita > 0 ? receitas / qtdMesesReceita : 0;

    const mesesComDespesa = new Set(
      periodCombined.filter(c => c.tipo === 'DESPESA' && c.data).map(c => c.data.slice(0, 7))
    );
    const qtdMesesAtivos = mesesComDespesa.size;
    const mediaMensalDespesas = qtdMesesAtivos > 0 ? despesas / qtdMesesAtivos : 0;

    document.getElementById('finKpiReceitas').textContent = fmtBRL(receitas);
    document.getElementById('finKpiReceitasSub').textContent =
      `${periodCombined.filter(c => c.tipo === 'RECEITA').length} lançamento(s)`;

    document.getElementById('finKpiDespesas').textContent = fmtBRL(despesas);
    document.getElementById('finKpiDespesasSub').textContent = `Em aberto (pendente): ${fmtBRL(despesasPendentes)}`;

    const elSaldo = document.getElementById('finKpiSaldo');
    elSaldo.textContent = fmtBRL(saldo);
    elSaldo.className = `text-2xl font-bold mt-1 ${saldo >= 0 ? 'text-emerald-600' : 'text-rose-600'}`;
    document.getElementById('finKpiPoupanca').textContent = `Taxa de poupança: ${taxaPoupanca.toFixed(1).replace('.', ',')}%`;

    document.getElementById('finKpiMediaReceitas').textContent = fmtBRL(mediaMensalReceitas);
    document.getElementById('finKpiMediaReceitasSub').textContent = `Base: ${qtdMesesReceita} mês(es) com entrada`;

    document.getElementById('finKpiMediaMensal').textContent = fmtBRL(mediaMensalDespesas);
    document.getElementById('finKpiMediaSub').textContent = `Base: ${qtdMesesAtivos} mês(es) com gastos`;

    renderMonthlyBalanceTable(yearCombined, selYear, selMonth);

    // Tabela Detalhada
    const tableRows = periodCombined
      .filter(c => {
        if (selTipo !== 'ALL' && c.tipo !== selTipo) return false;
        if (searchQ) {
          const hay = `${c.descricao} ${c.categoria} ${c.contaCartao} ${c.observacao}`.toLowerCase();
          if (!hay.includes(searchQ)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.data || '').localeCompare(a.data || ''));

    document.getElementById('finCountBadge').textContent = `${tableRows.length} item(ns)`;
    const tbody = document.getElementById('finTransactionsBody');

    if (tableRows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="py-8 text-center text-slate-400">Nenhum lançamento encontrado para este filtro.</td></tr>`;
    } else {
      tbody.innerHTML = tableRows.map(item => {
        const isRec = item.tipo === 'RECEITA';
        const tipoBadge = isRec ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800';
        const valColor  = isRec ? 'text-emerald-700' : 'text-rose-700';
        const isPago    = (item.status || 'PAGO') === 'PAGO';
        const statusBtn = isPago
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
          : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100';

        if (item.isVirtualCardInvoice) {
          return `
            <tr class="bg-indigo-50/40 hover:bg-indigo-50/70 transition">
              <td class="py-2.5 px-4 whitespace-nowrap text-slate-600">${fmtDate(item.data)}</td>
              <td class="py-2.5 px-4"><span class="px-2 py-0.5 rounded text-xs font-semibold bg-indigo-100 text-indigo-800">FATURA</span></td>
              <td class="py-2.5 px-4 text-xs font-medium text-indigo-900">${escapeHtmlAttr(item.categoria)}</td>
              <td class="py-2.5 px-4">
                <div class="font-semibold text-slate-900">${escapeHtmlAttr(item.descricao)}</div>
                <div class="text-[11px] text-indigo-600">${item.qtdItens} compra(s)/parcela(s) consolidada(s)</div>
              </td>
              <td class="py-2.5 px-4 text-xs font-medium text-slate-700">${item.contaCartao}</td>
              <td class="py-2.5 px-4 text-right font-bold text-rose-700">- ${fmtBRL(item.valor)}</td>
              <td class="py-2.5 px-4 text-center">
                <span class="px-2.5 py-1 rounded-full border text-xs font-semibold ${isPago ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}">
                  ${isPago ? '✅ Fechada/Paga' : '⏳ Aberta'}
                </span>
              </td>
              <td class="py-2.5 px-4 text-center">
                <a href="cartao.html" class="text-indigo-600 hover:underline text-xs font-semibold">Detalhar &rarr;</a>
              </td>
            </tr>
          `;
        }

        return `
          <tr class="hover:bg-slate-50 transition">
            <td class="py-2.5 px-4 whitespace-nowrap">${fmtDate(item.data)}</td>
            <td class="py-2.5 px-4"><span class="px-2 py-0.5 rounded text-xs font-semibold ${tipoBadge}">${item.tipo}</span></td>
            <td class="py-2.5 px-4 text-xs font-medium text-slate-700">${escapeHtmlAttr(item.categoria)}</td>
            <td class="py-2.5 px-4">
              <div class="font-medium text-slate-900">${escapeHtmlAttr(item.descricao)}</div>
              ${item.observacao ? `<div class="text-[11px] text-slate-400">${escapeHtmlAttr(item.observacao)}</div>` : ''}
            </td>
            <td class="py-2.5 px-4 text-xs text-slate-600">${escapeHtmlAttr(item.contaCartao || '-')}</td>
            <td class="py-2.5 px-4 text-right font-bold ${valColor}">${isRec ? '+' : '-'} ${fmtBRL(item.valor)}</td>
            <td class="py-2.5 px-4 text-center">
              <button type="button" onclick="PageMensal.toggleContaStatus('${item.id}')" class="px-2.5 py-1 rounded-full border text-xs font-semibold transition ${statusBtn}">
                ${isPago ? '✅ Pago' : '⏳ Pendente'}
              </button>
            </td>
            <td class="py-2.5 px-4 text-center">
              <button type="button" onclick="PageMensal.deleteContaMensal('${item.id}')" class="text-rose-600 hover:underline text-xs font-medium">Excluir</button>
            </td>
          </tr>
        `;
      }).join('');
    }

    renderCharts(yearCombined, periodCombined, periodCardInstallments, selYear);
  }

  function renderMonthlyBalanceTable(yearCombined, selYear, selMonth) {
    const monthNames = [
      { num: '01', name: 'Janeiro' },
      { num: '02', name: 'Fevereiro' },
      { num: '03', name: 'Março' },
      { num: '04', name: 'Abril' },
      { num: '05', name: 'Maio' },
      { num: '06', name: 'Junho' },
      { num: '07', name: 'Julho' },
      { num: '08', name: 'Agosto' },
      { num: '09', name: 'Setembro' },
      { num: '10', name: 'Outubro' },
      { num: '11', name: 'Novembro' },
      { num: '12', name: 'Dezembro' }
    ];

    document.getElementById('finMonthlyBalanceBadge').textContent =
      selYear === 'ALL' ? 'Visão Consolidada: Todos os Anos' : `Ano Selecionado: ${selYear}`;

    let acumulado = 0;
    let totalRec = 0;
    let totalDesp = 0;
    let totalPend = 0;

    const rowsHtml = monthNames.map(m => {
      const itemsM = yearCombined.filter(c => (c.data || '').slice(5, 7) === m.num);
      const rec = itemsM.filter(c => c.tipo === 'RECEITA').reduce((a, b) => a + (Number(b.valor) || 0), 0);
      const desp = itemsM.filter(c => c.tipo === 'DESPESA').reduce((a, b) => a + (Number(b.valor) || 0), 0);
      const pend = itemsM.filter(c => c.tipo === 'DESPESA' && c.status === 'PENDENTE').reduce((a, b) => a + (Number(b.valor) || 0), 0);
      const bal = rec - desp;
      acumulado += bal;

      totalRec += rec;
      totalDesp += desp;
      totalPend += pend;

      const compPct = rec > 0 ? (desp / rec) * 100 : 0;
      const isSelected = selMonth === m.num;
      const rowBg = isSelected ? 'bg-blue-50/80 ring-1 ring-inset ring-blue-300' : 'hover:bg-slate-50';
      const balColor = bal > 0 ? 'text-emerald-700' : (bal < 0 ? 'text-rose-600' : 'text-slate-400');
      const acumColor = acumulado > 0 ? 'text-emerald-700' : (acumulado < 0 ? 'text-rose-600' : 'text-slate-500');

      return `
        <tr onclick="PageMensal.toggleMonthSelection('${m.num}')" class="cursor-pointer transition ${rowBg}">
          <td class="py-2.5 px-4 font-semibold text-slate-800 flex items-center gap-2">
            <span>${m.name}</span>
            ${isSelected ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-blue-600 text-white">Filtrado</span>' : ''}
          </td>
          <td class="py-2.5 px-4 text-right text-emerald-700 font-medium">${fmtBRL(rec)}</td>
          <td class="py-2.5 px-4 text-right text-rose-700 font-medium">${fmtBRL(desp)}</td>
          <td class="py-2.5 px-4 text-right font-bold ${balColor}">${fmtBRL(bal)}</td>
          <td class="py-2.5 px-4 text-right font-semibold ${acumColor}">${fmtBRL(acumulado)}</td>
          <td class="py-2.5 px-4 text-right text-xs text-slate-600">${rec > 0 ? compPct.toFixed(1).replace('.', ',') + '%' : '-'}</td>
          <td class="py-2.5 px-4 text-right text-xs ${pend > 0 ? 'text-amber-700 font-semibold' : 'text-slate-400'}">${fmtBRL(pend)}</td>
        </tr>
      `;
    }).join('');

    const totalBal = totalRec - totalDesp;
    const totalCompPct = totalRec > 0 ? (totalDesp / totalRec) * 100 : 0;
    const totalBalColor = totalBal >= 0 ? 'text-emerald-700' : 'text-rose-700';

    document.getElementById('finMonthlyBalanceBody').innerHTML = rowsHtml;
    document.getElementById('finMonthlyBalanceFoot').innerHTML = `
      <tr>
        <td class="py-3 px-4 uppercase text-xs">Total Consolidado</td>
        <td class="py-3 px-4 text-right text-emerald-700">${fmtBRL(totalRec)}</td>
        <td class="py-3 px-4 text-right text-rose-700">${fmtBRL(totalDesp)}</td>
        <td class="py-3 px-4 text-right ${totalBalColor}">${fmtBRL(totalBal)}</td>
        <td class="py-3 px-4 text-right ${totalBalColor}">${fmtBRL(acumulado)}</td>
        <td class="py-3 px-4 text-right text-xs">${totalRec > 0 ? totalCompPct.toFixed(1).replace('.', ',') + '%' : '-'}</td>
        <td class="py-3 px-4 text-right text-xs text-amber-800">${fmtBRL(totalPend)}</td>
      </tr>
    `;
  }

  function renderCharts(yearCombined, periodCombined, periodCardInstallments) {
    if (typeof Chart === 'undefined') return;
    const palette = ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316', '#6366f1', '#14b8a6', '#e11d48'];

    const monthCodes = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
    const monthLabels = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

    const recByMonth = monthCodes.map(m =>
      yearCombined.filter(c => c.tipo === 'RECEITA' && (c.data || '').slice(5, 7) === m)
        .reduce((a, b) => a + (Number(b.valor) || 0), 0)
    );
    const despByMonth = monthCodes.map(m =>
      yearCombined.filter(c => c.tipo === 'DESPESA' && (c.data || '').slice(5, 7) === m)
        .reduce((a, b) => a + (Number(b.valor) || 0), 0)
    );

    if (charts.finRecDesp) charts.finRecDesp.destroy();
    charts.finRecDesp = new Chart(document.getElementById('chartFinRecDesp'), {
      type: 'bar',
      data: {
        labels: monthLabels,
        datasets: [
          { label: 'Receitas', data: recByMonth, backgroundColor: '#10b981' },
          { label: 'Despesas', data: despByMonth, backgroundColor: '#f43f5e' }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });

    // Despesas por Categoria (soma lançamentos diretos + categorias reais das parcelas do cartão)
    const catMap = {};
    periodCombined
      .filter(c => c.tipo === 'DESPESA' && !c.isVirtualCardInvoice)
      .forEach(c => {
        const cat = c.categoria || 'Outros';
        catMap[cat] = (catMap[cat] || 0) + (Number(c.valor) || 0);
      });

    periodCardInstallments.forEach(inst => {
      const cat = inst.categoria || 'Outros';
      catMap[cat] = (catMap[cat] || 0) + (Number(inst.valor) || 0);
    });

    const sortedCats = Object.entries(catMap).sort((a, b) => b[1] - a[1]);

    if (charts.finCategorias) charts.finCategorias.destroy();
    charts.finCategorias = new Chart(document.getElementById('chartFinCategorias'), {
      type: 'doughnut',
      data: {
        labels: sortedCats.map(x => x[0]),
        datasets: [{
          data: sortedCats.map(x => Number(x[1].toFixed(2))),
          backgroundColor: palette
        }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
    });

    // Despesas por Conta / Cartão
    const accMap = {};
    periodCombined.filter(c => c.tipo === 'DESPESA').forEach(c => {
      const acc = c.contaCartao || 'Não informado';
      accMap[acc] = (accMap[acc] || 0) + (Number(c.valor) || 0);
    });
    const sortedAccs = Object.entries(accMap).sort((a, b) => b[1] - a[1]);

    if (charts.finContas) charts.finContas.destroy();
    charts.finContas = new Chart(document.getElementById('chartFinContas'), {
      type: 'bar',
      data: {
        labels: sortedAccs.map(x => x[0]),
        datasets: [{
          label: 'Total Gasto (R$)',
          data: sortedAccs.map(x => Number(x[1].toFixed(2))),
          backgroundColor: '#3b82f6'
        }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });
  }

  /* =========================================================================
     IMPORTADOR INTELIGENTE DE CONTAS MENSAIS (EXCEL + IA GEMINI)
     ========================================================================= */

  function openImportModal() {
    document.getElementById('finGeminiApiKeyInput').value = AppAI.getApiKey();
    document.getElementById('finImportStatusBanner').classList.add('hidden');
    const modal = document.getElementById('finImportModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeImportModal() {
    const modal = document.getElementById('finImportModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function saveGeminiKey() {
    const val = document.getElementById('finGeminiApiKeyInput').value;
    const saved = AppAI.saveApiKey(val);
    showImportBanner(saved ? 'Chave API salva neste navegador.' : 'Chave API removida.', saved ? 'success' : 'info');
  }

  function showImportBanner(msg, type = 'info') {
    const el = document.getElementById('finImportStatusBanner');
    el.classList.remove('hidden', 'bg-blue-50', 'text-blue-800', 'bg-emerald-50', 'text-emerald-800', 'bg-rose-50', 'text-rose-800');
    if (type === 'success') el.classList.add('bg-emerald-50', 'text-emerald-800');
    else if (type === 'error') el.classList.add('bg-rose-50', 'text-rose-800');
    else el.classList.add('bg-blue-50', 'text-blue-800');
    el.textContent = msg;
  }

  function isDuplicateContaMensal(item) {
    return state.contasMensais.some(existing =>
      existing.data === item.data &&
      existing.tipo === item.tipo &&
      Math.abs(Number(existing.valor) - Number(item.valor)) < 0.02 &&
      String(existing.descricao || '').toLowerCase().trim() === String(item.descricao || '').toLowerCase().trim()
    );
  }

  function handleDirectExcelUpload(event) {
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

          rows.forEach(r => {
            const findCol = (terms) => {
              const k = Object.keys(r).find(key => terms.some(t => key.toLowerCase().includes(t)));
              return k ? r[k] : '';
            };

            const dt = parseBrDate(findCol(['data', 'vencimento', 'date']));
            const desc = String(findCol(['descri', 'hist', 'lançamento', 'lancamento', 'estabelecimento', 'item'])).trim();
            const rawVal = parseBrNumber(findCol(['valor', 'quantia', 'total', 'amount']));
            const rawTipo = String(findCol(['tipo', 'natureza', 'moviment'])).toUpperCase();
            const rawCat = String(findCol(['categoria', 'grupo', 'classifica'])).trim();
            const acc = String(findCol(['conta', 'cart', 'banco', 'pagamento'])).trim();
            const st = String(findCol(['status', 'situa'])).toUpperCase();

            if (!dt || !desc || rawVal === 0) return;

            let tipo = 'DESPESA';
            if (rawTipo.includes('REC') || rawTipo.includes('ENTRAD') || rawTipo.includes('CRED')) {
              tipo = 'RECEITA';
            } else if (rawVal < 0) {
              tipo = 'DESPESA';
            }

            extracted.push({
              data: dt,
              tipo,
              categoria: normalizeFinCategoria(rawCat, tipo),
              descricao: desc,
              contaCartao: acc,
              valor: Math.abs(rawVal),
              status: st.includes('PEND') || st.includes('ABERT') ? 'PENDENTE' : 'PAGO',
              observacao: `Excel (${sheetName})`
            });
          });
        });

        if (extracted.length === 0) {
          showImportBanner('Não foi possível mapear automaticamente sem cabeçalhos padrão. Envie este arquivo pelo painel "Análise Inteligente com IA" ao lado!', 'error');
          return;
        }

        populateStagingTable(extracted, `Leitura direta concluída: ${extracted.length} lançamento(s) identificado(s).`);
      } catch (err) {
        showImportBanner('Erro ao ler planilha: ' + err.message, 'error');
      }
    };
    reader.readAsArrayBuffer(file);
    event.target.value = '';
  }

  async function runAiExtraction() {
    const apiKey = document.getElementById('finGeminiApiKeyInput').value.trim() || AppAI.getApiKey();
    if (!apiKey) {
      showImportBanner('Informe sua chave API gratuita do Google AI Studio no campo acima antes de analisar.', 'error');
      return;
    }
    AppAI.saveApiKey(apiKey);

    const fileInput = document.getElementById('finAiFileInput');
    const textPrompt = document.getElementById('finAiTextPrompt').value.trim();
    const accountHint = document.getElementById('finAiAccountHint').value.trim();
    const file = fileInput.files[0];

    if (!file && !textPrompt) {
      showImportBanner('Envie um arquivo (PDF de extrato ou planilha .xlsm/.xlsx) ou cole um texto para a IA analisar.', 'error');
      return;
    }

    const btn = document.getElementById('btnRunFinAiExtract');
    btn.disabled = true;
    btn.innerHTML = '<span>⏳</span> A IA está analisando os lançamentos...';
    showImportBanner('Processando documento e classificando receitas e despesas...', 'info');

    try {
      const systemInstruction = `Você é um analista financeiro pessoal especializado em extratos bancários e planilhas financeiras no Brasil.
Analise o arquivo ou texto enviado e extraia TODOS os lançamentos individuais de RECEITA e DESPESA.

Regras obrigatórias:
1. Converta todas as datas para o formato ISO YYYY-MM-DD.
2. Classifique "tipo" estritamente como "RECEITA" (salário, Pix recebido, rendimentos, reembolso, créditos) ou "DESPESA" (boletos, Pix enviado, débitos, tarifas, compras à vista).
3. Ignore linhas de saldo anterior, saldo final ou subtotais.
4. TRAVA ANTI-DUPLICIDADE: Ignore pagamentos de fatura de cartão de crédito no extrato bancário (ex: "Pagamento de fatura", "Pagto Fatura", "Débito automático fatura") e transferências internas entre contas de mesma titularidade, pois as compras no crédito são gerenciadas na aba Cartão de Crédito.
5. Para "categoria", utilize EXCLUSIVAMENTE os seguintes valores padrão em português, respeitando o "tipo":
   - Se "tipo" for "DESPESA": "Investimentos financeiros", "Compras", "Moradia", "Outros", "Transporte", "Lazer" ou "Supermercado".
   - Se "tipo" for "RECEITA": "Salário", "Diárias", "Outros" ou "Retorno Investimentos".
6. Em "contaCartao", identifique o banco ou conta (ex: "Nubank", "Itaú", "Banco do Brasil")${accountHint ? ` — o usuário informou que a origem é "${accountHint}".` : '.'}
7. Em "valor", retorne sempre um número decimal positivo (ex: 149.90).
8. Em "status", use "PAGO" para lançamentos efetivados ou "PENDENTE" para futuros/em aberto.
9. Retorne EXCLUSIVAMENTE um JSON válido neste formato exato:
{
  "lancamentos": [
    {
      "data": "YYYY-MM-DD",
      "tipo": "DESPESA",
      "categoria": "Supermercado",
      "descricao": "Supermercado Angeloni",
      "contaCartao": "Nubank",
      "valor": 245.80,
      "status": "PAGO",
      "observacao": ""
    }
  ]
}`;

      const parts = [{ text: systemInstruction }];
      if (textPrompt) parts.push({ text: `Texto / extrato informado pelo usuário:\n${textPrompt}` });
      if (file) {
        const filePart = await AppAI.buildFilePart(file);
        if (filePart) parts.push(filePart);
      }

      const parsed = await AppAI.callGeminiJson(apiKey, parts, (msg) => showImportBanner(msg, 'info'));

      const isIgnoredTransferOrBillPayment = (descText, catText) => {
        const norm = `${descText} ${catText}`
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase();
        const patterns = [
          /\bpag(amen)?to\s+(de\s+)?fatura\b/,
          /\bpgto\s+(de\s+)?fatura\b/,
          /\bdebito\s+automatico\s+fatura\b/,
          /\bfatura\s+cartao\b/,
          /\btransferencia\s+entre\s+contas\s+proprias\b/,
          /\btransf(erencia)?\s+mesma\s+titularidade\b/,
          /\bmesma\s+titularidade\b/
        ];
        return patterns.some(rx => rx.test(norm));
      };

      const extracted = [];
      let ignoredCount = 0;

      (parsed.lancamentos || []).forEach(item => {
        const dt = parseBrDate(item.data);
        const val = Math.abs(Number(item.valor) || 0);
        const desc = String(item.descricao || '').trim();
        const tipo = String(item.tipo || 'DESPESA').toUpperCase() === 'RECEITA' ? 'RECEITA' : 'DESPESA';
        const cat = normalizeFinCategoria(item.categoria, tipo);
        if (!dt || val <= 0 || !desc) return;

        if (isIgnoredTransferOrBillPayment(desc, cat)) {
          ignoredCount++;
          return;
        }

        extracted.push({
          data: dt,
          tipo,
          categoria: cat,
          descricao: desc,
          contaCartao: String(item.contaCartao || accountHint || '').trim(),
          valor: Number(val.toFixed(2)),
          status: String(item.status || 'PAGO').toUpperCase() === 'PENDENTE' ? 'PENDENTE' : 'PAGO',
          observacao: String(item.observacao || 'Via IA').trim()
        });
      });

      if (extracted.length === 0) {
        showImportBanner('A IA analisou o material, mas não encontrou receitas ou despesas válidas.', 'error');
        return;
      }

      fileInput.value = '';
      const ignoredNote = ignoredCount > 0
        ? ` (${ignoredCount} pagamento(s) de fatura / transferência(s) interna(s) ignorado(s) pela trava anti-duplicidade)`
        : '';
      populateStagingTable(extracted, `IA classificou ${extracted.length} lançamento(s) com sucesso${ignoredNote}. Confira abaixo antes de confirmar.`);
    } catch (err) {
      showImportBanner('Falha ao consultar a IA: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<span>✨</span> Analisar Extrato com IA e Categorizar';
    }
  }

  function populateStagingTable(items, bannerMsg) {
    finStagingItems = items.map((item, idx) => {
      const isDup = isDuplicateContaMensal(item);
      return { ...item, _idx: idx, isDuplicate: isDup, selected: !isDup };
    });

    const novos = finStagingItems.filter(i => !i.isDuplicate).length;
    const dups  = finStagingItems.filter(i => i.isDuplicate).length;

    showImportBanner(bannerMsg, 'success');
    document.getElementById('finStagingSummaryText').textContent =
      `${novos} novo(s) marcado(s) • ${dups} já existente(s) desmarcado(s) automaticamente.`;
    document.getElementById('finStagingContainer').classList.remove('hidden');

    renderStagingRows();
  }

  function handleStagingTipoChange(idx, newTipo) {
    const normalizedTipo = newTipo === 'RECEITA' ? 'RECEITA' : 'DESPESA';
    finStagingItems[idx].tipo = normalizedTipo;
    finStagingItems[idx].categoria = normalizeFinCategoria(finStagingItems[idx].categoria, normalizedTipo);
    renderStagingRows();
  }

  function updateStagingField(idx, field, value) {
    if (finStagingItems[idx]) {
      finStagingItems[idx][field] = value;
    }
  }

  function renderStagingRows() {
    const tbody = document.getElementById('finStagingTableBody');
    tbody.innerHTML = finStagingItems.map((item, idx) => {
      const isRec = item.tipo === 'RECEITA';
      const badge = isRec ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800';
      const allowedCategories = isRec ? FIN_CATEGORIAS.RECEITA : FIN_CATEGORIAS.DESPESA;
      const currentCat = normalizeFinCategoria(item.categoria, item.tipo);
      item.categoria = currentCat;

      const categoryOptionsHtml = allowedCategories
        .map(cat => `<option value="${escapeHtmlAttr(cat)}" ${cat === currentCat ? 'selected' : ''}>${cat}</option>`)
        .join('');

      return `
        <tr class="${item.isDuplicate ? 'bg-amber-50/40 text-slate-400' : 'hover:bg-slate-50'}">
          <td class="py-2 px-3 text-center">
            <input type="checkbox" ${item.selected ? 'checked' : ''} onchange="PageMensal.updateStagingField(${idx}, 'selected', this.checked)" class="rounded border-slate-300 text-indigo-600" />
          </td>
          <td class="py-2 px-3">
            <select onchange="PageMensal.handleStagingTipoChange(${idx}, this.value)" class="rounded border border-slate-200 px-1.5 py-0.5 text-xs font-semibold ${badge}">
              <option value="DESPESA" ${!isRec ? 'selected' : ''}>DESPESA</option>
              <option value="RECEITA" ${isRec ? 'selected' : ''}>RECEITA</option>
            </select>
          </td>
          <td class="py-2 px-3 whitespace-nowrap">${fmtDate(item.data)}</td>
          <td class="py-2 px-3">
            <select onchange="PageMensal.updateStagingField(${idx}, 'categoria', this.value)" class="w-44 rounded border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500">
              ${categoryOptionsHtml}
            </select>
          </td>
          <td class="py-2 px-3">
            <input type="text" value="${escapeHtmlAttr(item.descricao)}" oninput="PageMensal.updateStagingField(${idx}, 'descricao', this.value)" class="w-full min-w-[180px] rounded border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500" />
          </td>
          <td class="py-2 px-3">
            <input type="text" value="${escapeHtmlAttr(item.contaCartao || '')}" onchange="PageMensal.updateStagingField(${idx}, 'contaCartao', this.value)" class="w-28 rounded border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-800" />
          </td>
          <td class="py-2 px-3 text-right font-bold ${isRec ? 'text-emerald-700' : 'text-rose-700'}">${fmtBRL(item.valor)}</td>
          <td class="py-2 px-3">
            ${item.isDuplicate
              ? '<span class="text-amber-700 font-medium">Já existe</span>'
              : '<span class="text-emerald-700 font-semibold">Novo</span>'}
          </td>
        </tr>
      `;
    }).join('');
  }

  function toggleAllStaging(checked) {
    finStagingItems.forEach(i => { i.selected = checked; });
    renderStagingRows();
  }

  function confirmStagingImport() {
    const selected = finStagingItems.filter(i => i.selected);
    if (selected.length === 0) {
      alert('Marque pelo menos um lançamento para importar.');
      return;
    }

    selected.forEach(item => {
      const tipo = item.tipo === 'RECEITA' ? 'RECEITA' : 'DESPESA';
      state.contasMensais.push({
        id: generateId('FIN'),
        data: item.data,
        tipo,
        categoria: normalizeFinCategoria(item.categoria, tipo),
        descricao: String(item.descricao || '').trim() || 'Sem descrição',
        contaCartao: item.contaCartao || '',
        valor: Number(item.valor) || 0,
        status: item.status || 'PAGO',
        observacao: item.observacao || ''
      });
    });

    finStagingItems = [];
    document.getElementById('finStagingContainer').classList.add('hidden');
    closeImportModal();

    saveState();
    populateYearOptions();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
    alert(`${selected.length} lançamento(s) importado(s) para Contas Mensais com sucesso!`);
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    updateCategoriaOptions,
    resetFilters,
    toggleMonthSelection,
    handleAddContaMensal,
    toggleContaStatus,
    deleteContaMensal,
    renderAll,
    openImportModal,
    closeImportModal,
    saveGeminiKey,
    handleDirectExcelUpload,
    runAiExtraction,
    handleStagingTipoChange,
    updateStagingField,
    toggleAllStaging,
    confirmStagingImport
  };
})();