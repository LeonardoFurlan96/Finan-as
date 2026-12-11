// js/page-rf.js
window.PageRF = (() => {
  const {
    state,
    saveState,
    generateId,
    escapeHtmlAttr,
    parseBrDate,
    normalizeBrokerName,
    fmtBRL,
    fmtPct,
    fmtDate
  } = window.AppCore;

  let rfStagingItems = [];
  let targetUpdateTitleId = null;
  let charts = {
    indexador: null,
    tipo: null,
    vencimentos: null
  };

  function init() {
    AppLayout.init('renda-fixa');
    if (window.CalcObjetivos) CalcObjetivos.ensureStateStructures();

    const today = new Date().toISOString().split('T')[0];
    document.getElementById('rfDataAplicacao').value = today;

    refreshObjetivoSelectors();
    window.onPageDataUpdated = () => renderAll();
    renderAll();
  }

  function refreshObjetivoSelectors() {
    if (!window.CalcObjetivos) return;
    CalcObjetivos.ensureStateStructures();

    const formSel = document.getElementById('rfObjetivoSelect');
    if (formSel) {
      const prevForm = formSel.value || 'GERAL';
      formSel.innerHTML = CalcObjetivos.buildObjetivoOptionsHtml(prevForm, '🏦 Carteira Geral (Sem objetivo)');
    }

    const filterSel = document.getElementById('rfFilterObjetivo');
    if (filterSel) {
      const prevFilter = filterSel.value || 'ALL';
      const objetivos = CalcObjetivos.getObjetivos();
      filterSel.innerHTML =
        `<option value="ALL">Todos</option>` +
        `<option value="GERAL">🏦 Carteira Geral</option>` +
        objetivos.map(o => `<option value="${escapeHtmlAttr(o.id)}">${o.icone || '🎯'} ${escapeHtmlAttr(o.nome)}</option>`).join('');

      const validValues = new Set(['ALL', 'GERAL', ...objetivos.map(o => String(o.id))]);
      filterSel.value = validValues.has(prevFilter) ? prevFilter : 'ALL';
    }
  }

  /* =========================================================================
     SINCRONIZAÇÃO DE CAMPOS NO FORMULÁRIO PRINCIPAL
     ========================================================================= */

  function onFormVencimentoChange() {
    const venc = document.getElementById('rfVencimento').value;
    const today = new Date().toISOString().split('T')[0];
    const chk = document.getElementById('rfResgateLiquidado');
    if (chk && venc && venc <= today) {
      chk.checked = true;
    }
  }

  function syncFormValues(changedField) {
    const appEl = document.getElementById('rfValorAplicado');
    const brutoEl = document.getElementById('rfValorBruto');
    const impEl = document.getElementById('rfImpostos');
    const liqEl = document.getElementById('rfValorLiquido');

    const appVal = Number(appEl.value) || 0;
    let brutoVal = Number(brutoEl.value) || 0;
    let impVal = Math.max(0, Number(impEl.value) || 0);
    let liqVal = Math.max(0, Number(liqEl.value) || 0);

    if (changedField === 'aplicado') {
      if (!brutoEl.dataset.touched) {
        brutoVal = appVal;
        brutoEl.value = appVal > 0 ? appVal.toFixed(2) : '';
      }
      liqVal = Math.max(0, brutoVal - impVal);
      liqEl.value = brutoVal > 0 ? liqVal.toFixed(2) : '';
    } else if (changedField === 'bruto') {
      brutoEl.dataset.touched = '1';
      liqVal = Math.max(0, brutoVal - impVal);
      liqEl.value = brutoVal > 0 ? liqVal.toFixed(2) : '';
    } else if (changedField === 'impostos') {
      liqVal = Math.max(0, brutoVal - impVal);
      liqEl.value = liqVal.toFixed(2);
    } else if (changedField === 'liquido') {
      impVal = Math.max(0, brutoVal - liqVal);
      impEl.value = impVal.toFixed(2);
    }
  }

  /* =========================================================================
     CRUD TÍTULOS DE RENDA FIXA + VÍNCULO COM OBJETIVOS
     ========================================================================= */

  function handleAddTitulo(e) {
    e.preventDefault();
    const valorAplicado = Number(document.getElementById('rfValorAplicado').value) || 0;
    const valorAtualBruto = Number(document.getElementById('rfValorBruto').value) || valorAplicado;
    const impostos = Math.max(0, Number(document.getElementById('rfImpostos').value) || 0);
    const rawLiq = document.getElementById('rfValorLiquido').value;
    const valorLiquido = rawLiq !== '' ? Math.max(0, Number(rawLiq)) : Math.max(0, valorAtualBruto - impostos);
    const objetivoSelecionado = document.getElementById('rfObjetivoSelect')?.value || 'GERAL';

    const item = {
      id: generateId('RF'),
      dataAplicacao: document.getElementById('rfDataAplicacao').value,
      vencimento: document.getElementById('rfVencimento').value || '',
      objetivo: objetivoSelecionado,
      instituicao: normalizeBrokerName(document.getElementById('rfInstituicao').value.trim()),
      emissor: document.getElementById('rfEmissor').value.trim(),
      tipoTitulo: document.getElementById('rfTipoTitulo').value,
      indexador: document.getElementById('rfIndexador').value,
      taxaContratada: document.getElementById('rfTaxa').value.trim(),
      valorAplicado,
      valorAtualBruto,
      impostos,
      valorLiquido,
      resgateLiquidado: document.getElementById('rfResgateLiquidado').checked,
      liquidezDiaria: document.getElementById('rfLiquidez').value,
      observacao: document.getElementById('rfObs').value.trim()
    };

    state.rendaFixa.push(item);

    document.getElementById('rfVencimento').value = '';
    document.getElementById('rfEmissor').value = '';
    document.getElementById('rfTaxa').value = '';
    document.getElementById('rfValorAplicado').value = '';
    const brutoEl = document.getElementById('rfValorBruto');
    brutoEl.value = '';
    delete brutoEl.dataset.touched;
    document.getElementById('rfImpostos').value = '0';
    document.getElementById('rfValorLiquido').value = '';
    document.getElementById('rfResgateLiquidado').checked = false;
    document.getElementById('rfObs').value = '';

    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function changeTituloObjetivo(id, newObjetivoId) {
    const item = state.rendaFixa.find(t => String(t.id) === String(id));
    if (!item) return;

    item.objetivo = newObjetivoId || 'GERAL';
    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function updateInlineField(id, field, rawVal) {
    const val = Math.max(0, Number(rawVal) || 0);
    const item = state.rendaFixa.find(t => String(t.id) === String(id));
    if (!item) return;

    if (field === 'valorAtualBruto') {
      item.valorAtualBruto = val;
      const imp = Math.max(0, Number(item.impostos) || 0);
      item.valorLiquido = Math.max(0, Number((val - imp).toFixed(2)));
    } else if (field === 'impostos') {
      item.impostos = val;
      const bruto = Number(item.valorAtualBruto) || Number(item.valorAplicado) || 0;
      item.valorLiquido = Math.max(0, Number((bruto - val).toFixed(2)));
    } else if (field === 'valorLiquido') {
      item.valorLiquido = val;
      const bruto = Number(item.valorAtualBruto) || Number(item.valorAplicado) || 0;
      item.impostos = Math.max(0, Number((bruto - val).toFixed(2)));
    }

    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function deleteTitulo(id) {
    if (!confirm('Remover este título de Renda Fixa?')) return;
    state.deletedIds = Array.from(new Set([...(state.deletedIds || []), String(id)]));
    state.rendaFixa = state.rendaFixa.filter(t => String(t.id) !== String(id));
    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  /* =========================================================================
     MODAL DE RESGATE / VENCIMENTO (IMPOSTOS E VALOR LÍQUIDO MANUAL)
     ========================================================================= */

  function openRedemptionModal(id) {
    const raw = state.rendaFixa.find(t => String(t.id) === String(id));
    if (!raw) return;
    const evaluated = CalcRF.evaluateTitle(raw);

    document.getElementById('redTitleId').value = evaluated.id;
    document.getElementById('redTitleHeader').textContent = `${evaluated.tipoTitulo} — ${evaluated.emissor}`;
    document.getElementById('redTitleSub').textContent =
      `${evaluated.instituicao || 'Corretora'} • Vencimento: ${evaluated.vencimento ? fmtDate(evaluated.vencimento) : 'N/A'}`;
    document.getElementById('redValorAplicado').textContent = fmtBRL(evaluated.valorAplicado);

    document.getElementById('redValorBruto').value = evaluated.valorAtualBruto.toFixed(2);
    document.getElementById('redImpostos').value = evaluated.impostos.toFixed(2);
    document.getElementById('redValorLiquido').value = evaluated.valorLiquido.toFixed(2);

    updateRedemptionProfitPreview();

    const modal = document.getElementById('rfRedemptionModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeRedemptionModal() {
    const modal = document.getElementById('rfRedemptionModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function syncRedemptionCalc(source) {
    const bruto = Math.max(0, Number(document.getElementById('redValorBruto').value) || 0);
    let imp = Math.max(0, Number(document.getElementById('redImpostos').value) || 0);
    let liq = Math.max(0, Number(document.getElementById('redValorLiquido').value) || 0);

    if (source === 'bruto' || source === 'impostos') {
      liq = Math.max(0, bruto - imp);
      document.getElementById('redValorLiquido').value = liq.toFixed(2);
    } else if (source === 'liquido') {
      imp = Math.max(0, bruto - liq);
      document.getElementById('redImpostos').value = imp.toFixed(2);
    }

    updateRedemptionProfitPreview();
  }

  function updateRedemptionProfitPreview() {
    const id = document.getElementById('redTitleId').value;
    const raw = state.rendaFixa.find(t => String(t.id) === String(id));
    const aplicado = raw ? (Number(raw.valorAplicado) || 0) : 0;
    const liq = Math.max(0, Number(document.getElementById('redValorLiquido').value) || 0);

    const lucro = liq - aplicado;
    const pct = aplicado > 0 ? (lucro / aplicado) * 100 : 0;
    const el = document.getElementById('redResumoLucro');
    el.textContent = `${fmtBRL(lucro)} (${fmtPct(pct)})`;
    el.className = `font-bold text-sm ${lucro >= 0 ? 'text-emerald-700' : 'text-rose-700'}`;
  }

  function saveRedemptionModal() {
    const id = document.getElementById('redTitleId').value;
    const item = state.rendaFixa.find(t => String(t.id) === String(id));
    if (!item) return;

    const bruto = Math.max(0, Number(document.getElementById('redValorBruto').value) || 0);
    const imp = Math.max(0, Number(document.getElementById('redImpostos').value) || 0);
    const liq = Math.max(0, Number(document.getElementById('redValorLiquido').value) || 0);

    item.valorAtualBruto = bruto;
    item.impostos = imp;
    item.valorLiquido = liq;
    item.resgateLiquidado = true;

    closeRedemptionModal();
    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function openAiForCurrentRedemption() {
    const id = document.getElementById('redTitleId').value;
    closeRedemptionModal();
    openImportModal(id);
  }

  /* =========================================================================
     RENDERIZAÇÃO DE ALERTA DE VENCIDOS, KPIS, GRÁFICOS E TABELA
     ========================================================================= */

  const STANDARD_RF_TIPOS = [
    'Tesouro IPCA+',
    'Tesouro Selic',
    'Tesouro Prefixado',
    'CDB',
    'LCI',
    'LCA',
    'Debênture Incentivada',
    'CRI / CRA',
    'Outro'
  ];

  function populateTipoFilter(items) {
    const sel = document.getElementById('rfFilterTipo');
    if (!sel) return;
    const prev = sel.value || 'ALL';
    const knownSet = new Set(STANDARD_RF_TIPOS.map(t => t.toLowerCase()));
    const extraTipos = [];
    const seenExtra = new Set();

    (items || []).forEach(i => {
      const raw = String(i.tipoTitulo || '').trim();
      if (!raw) return;
      const low = raw.toLowerCase();
      if (!knownSet.has(low) && !seenExtra.has(low)) {
        seenExtra.add(low);
        extraTipos.push(raw);
      }
    });
    extraTipos.sort((a, b) => a.localeCompare(b));

    const allOptions = [...STANDARD_RF_TIPOS, ...extraTipos];
    sel.innerHTML =
      `<option value="ALL">Todos</option>` +
      `<option value="TESOURO_DIRETO">🏛️ Tesouro Direto (Todos)</option>` +
      allOptions.map(tp => `<option value="${escapeHtmlAttr(tp)}">${escapeHtmlAttr(tp)}</option>`).join('');

    const validSet = new Set(['ALL', 'TESOURO_DIRETO', ...allOptions]);
    sel.value = validSet.has(prev) ? prev : 'ALL';
  }

  function populateInstituicaoFilter(items) {
    const sel = document.getElementById('rfFilterInstituicao');
    if (!sel) return;
    const prev = sel.value;
    const instSet = new Set(items.map(i => i.instituicao).filter(Boolean));
    const sorted = Array.from(instSet).sort((a, b) => a.localeCompare(b));

    sel.innerHTML = `<option value="ALL">Todas</option>` +
      sorted.map(inst => `<option value="${escapeHtmlAttr(inst)}">${inst}</option>`).join('');
    if (prev && (prev === 'ALL' || instSet.has(prev))) sel.value = prev;
  }

  function setDatePreset(preset) {
    const basisEl = document.getElementById('rfFilterDateBasis');
    const startEl = document.getElementById('rfFilterDateStart');
    const endEl   = document.getElementById('rfFilterDateEnd');
    if (!startEl || !endEl) return;

    const now = new Date();
    const toIso = (d) => d.toISOString().split('T')[0];

    if (preset === 'ytd') {
      const y = now.getFullYear();
      startEl.value = `${y}-01-01`;
      endEl.value = `${y}-12-31`;
    } else if (preset === '12m') {
      if (basisEl) basisEl.value = 'APLICACAO';
      const past = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate());
      startEl.value = toIso(past);
      endEl.value = toIso(now);
    } else if (preset === 'next12m') {
      if (basisEl) basisEl.value = 'VENCIMENTO';
      const future = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
      startEl.value = toIso(now);
      endEl.value = toIso(future);
    } else {
      startEl.value = '';
      endEl.value = '';
    }
    renderAll();
  }

  function clearFilters() {
    const ids = [
      ['rfFilterObjetivo', 'ALL'],
      ['rfFilterTipo', 'ALL'],
      ['rfFilterStatus', 'ALL'],
      ['rfFilterInstituicao', 'ALL'],
      ['rfFilterIndexador', 'ALL'],
      ['rfFilterLiquidez', 'ALL'],
      ['rfFilterDateBasis', 'APLICACAO'],
      ['rfFilterDateStart', ''],
      ['rfFilterDateEnd', '']
    ];
    ids.forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    });
    renderAll();
  }

  function renderAll() {
    refreshObjetivoSelectors();

    const fullPortfolio = CalcRF.analyzePortfolio(state.rendaFixa, 'ALL');
    populateTipoFilter(fullPortfolio.items);
    populateInstituicaoFilter(fullPortfolio.items);
    renderVencidosAlertBanner(fullPortfolio.items);

    const selObj       = document.getElementById('rfFilterObjetivo')?.value || 'ALL';
    const selTipo      = document.getElementById('rfFilterTipo')?.value || 'ALL';
    const selStatus    = document.getElementById('rfFilterStatus')?.value || 'ALL';
    const selInst      = document.getElementById('rfFilterInstituicao')?.value || 'ALL';
    const selIdx       = document.getElementById('rfFilterIndexador')?.value || 'ALL';
    const selLiq       = document.getElementById('rfFilterLiquidez')?.value || 'ALL';
    const dateBasis    = document.getElementById('rfFilterDateBasis')?.value || 'APLICACAO';
    const dateStart    = document.getElementById('rfFilterDateStart')?.value || '';
    const dateEnd      = document.getElementById('rfFilterDateEnd')?.value || '';

    const filteredItems = fullPortfolio.items.filter(t => {
      const itemObj = String(t.objetivo || 'GERAL');
      if (selObj !== 'ALL' && itemObj !== selObj) return false;

      if (selTipo !== 'ALL') {
        const tipoNorm = String(t.tipoTitulo || '').trim();
        if (selTipo === 'TESOURO_DIRETO') {
          if (!/^tesouro/i.test(tipoNorm) && !tipoNorm.toLowerCase().includes('tesouro')) return false;
        } else if (tipoNorm.toLowerCase() !== selTipo.toLowerCase()) {
          return false;
        }
      }

      if (selStatus === 'VENCIDO_PENDENTE' && !t.vencidoPendente) return false;
      if (selStatus === 'ATIVO' && t.isVencido) return false;
      if (selStatus === 'RESGATADO' && !t.resgateLiquidado) return false;
      if (selInst !== 'ALL' && (t.instituicao || '') !== selInst) return false;
      if (selIdx !== 'ALL' && String(t.indexador || '').toUpperCase() !== selIdx) return false;
      if (selLiq !== 'ALL' && String(t.liquidezDiaria || 'NAO').toUpperCase() !== selLiq) return false;

      if (dateStart || dateEnd) {
        const refDate = dateBasis === 'VENCIMENTO' ? (t.vencimento || '') : (t.dataAplicacao || '');
        if (!refDate) return false;
        if (dateStart && refDate < dateStart) return false;
        if (dateEnd && refDate > dateEnd) return false;
      }

      return true;
    });

    const summary = CalcRF.analyzePortfolio(filteredItems, 'ALL', {
      includeRedeemedInTotals: selStatus === 'RESGATADO'
    });

    renderKPIs(summary);
    renderCharts(summary);
    renderTable(summary.items);
  }

  function renderVencidosAlertBanner(allItems) {
    const pendentes = allItems.filter(t => t.vencidoPendente);
    const banner = document.getElementById('rfVencidosAlertBanner');
    const listEl = document.getElementById('rfVencidosAlertList');

    if (pendentes.length === 0) {
      banner.classList.add('hidden');
      return;
    }

    banner.classList.remove('hidden');
    listEl.innerHTML = pendentes.map(t => `
      <div class="bg-white border border-amber-300 rounded-lg px-3.5 py-2.5 flex flex-col md:flex-row md:items-center md:justify-between gap-2">
        <div class="text-xs">
          <span class="font-bold text-slate-900">${t.tipoTitulo} — ${t.emissor}</span>
          <span class="text-slate-500">(${t.instituicao || 'Instituição'})</span>
          <span class="ml-2 px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold">Venceu em ${fmtDate(t.vencimento)}</span>
          <span class="ml-2 text-slate-600">Aplicado: <strong>${fmtBRL(t.valorAplicado)}</strong></span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="PageRF.openRedemptionModal('${t.id}')"
            class="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition">
            ✏️ Informar Impostos e Líquido
          </button>
          <button type="button" onclick="PageRF.openImportModal('${t.id}')"
            class="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition">
            🤖 Procurar no Extrato (IA)
          </button>
        </div>
      </div>
    `).join('');
  }

  function renderKPIs(s) {
    const isRedeemedView = Boolean(s.includeRedeemedInTotals);

    document.getElementById('rfKpiBruto').textContent = fmtBRL(s.totalBruto);
    if (isRedeemedView) {
      document.getElementById('rfKpiCount').textContent = `${s.resgatadosCount} resgatado(s) (histórico)`;
    } else {
      document.getElementById('rfKpiCount').textContent = s.resgatadosCount > 0
        ? `${s.activeCount} ativo(s) • ${s.resgatadosCount} resgatado(s) fora da soma`
        : `${s.activeCount} título(s) ativo(s)`;
    }

    document.getElementById('rfKpiLiquido').textContent = fmtBRL(s.totalLiquido);
    if (isRedeemedView) {
      document.getElementById('rfKpiImpostos').textContent = `Impostos pagos: ${fmtBRL(s.totalImpostos)}`;
    } else {
      document.getElementById('rfKpiImpostos').textContent = s.resgatadoImpostos > 0
        ? `Impostos ativos: ${fmtBRL(s.totalImpostos)} • Resgates: ${fmtBRL(s.resgatadoImpostos)}`
        : `Impostos inf.: ${fmtBRL(s.totalImpostos)}`;
    }

    document.getElementById('rfKpiAplicado').textContent = fmtBRL(s.totalAplicado);

    const elLucro = document.getElementById('rfKpiLucroLiquido');
    const elLucroPct = document.getElementById('rfKpiLucroLiquidoPct');
    elLucro.textContent = fmtBRL(s.lucroLiquido);
    elLucro.className = `text-2xl font-bold mt-1 ${s.lucroLiquido >= 0 ? 'text-emerald-600' : 'text-rose-600'}`;

    if (isRedeemedView) {
      elLucroPct.textContent = `${fmtPct(s.lucroLiquidoPct)} líquido realizado`;
    } else {
      elLucroPct.textContent = s.resgatadosCount > 0
        ? `${fmtPct(s.lucroLiquidoPct)} ativos • Realizado (resgates): ${fmtBRL(s.lucroRealizadoLiquido)}`
        : `${fmtPct(s.lucroLiquidoPct)} líquido`;
    }
    elLucroPct.className = `text-xs font-semibold mt-1 ${s.lucroLiquidoPct >= 0 ? 'text-emerald-600' : 'text-rose-600'}`;

    const liqPct = s.totalBruto > 0 ? (s.liquidezImediata / s.totalBruto) * 100 : 0;
    document.getElementById('rfKpiLiquidez').textContent = fmtBRL(s.liquidezImediata);
    document.getElementById('rfKpiLiquidezPct').textContent = `${liqPct.toFixed(1).replace('.', ',')}% da carteira ativa`;
  }

  function renderTable(items) {
    document.getElementById('rfTableCountBadge').textContent = `${items.length} título(s)`;
    const tbody = document.getElementById('rfTableBody');

    if (items.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" class="py-8 text-center text-slate-400">Nenhum título de Renda Fixa encontrado para este filtro.</td></tr>`;
      return;
    }

    tbody.innerHTML = items.map(t => {
      let rowHighlight = 'hover:bg-slate-50 transition';
      let statusBadge = '';

      if (t.vencidoPendente) {
        rowHighlight = 'bg-amber-50/90 border-l-4 border-l-amber-500 hover:bg-amber-100/70 transition';
        statusBadge = `<div class="mt-1"><span class="px-2 py-0.5 rounded bg-amber-200 text-amber-950 text-[11px] font-bold">⚠️ VENCIDO — Informar Impostos e Líquido</span></div>`;
      } else if (t.resgateLiquidado) {
        rowHighlight = 'bg-slate-100/70 opacity-85 hover:opacity-100 transition';
        statusBadge = `<div class="mt-1"><span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-semibold">✅ Resgatado (Fora da soma ativa)</span></div>`;
      }

      let vencHtml = '<span class="text-slate-400">Sem vencimento</span>';
      if (t.vencimento) {
        const dias = t.diasParaVencimento;
        const vencColor = t.vencidoPendente
          ? 'text-rose-700 font-bold'
          : (dias !== null && dias <= 60 && dias > 0 ? 'text-amber-600 font-semibold' : 'text-slate-600');
        const diasLabel = dias !== null
          ? (dias > 0 ? ` (em ${dias}d)` : (dias === 0 ? ' (hoje)' : ` (há ${Math.abs(dias)}d)`))
          : '';
        vencHtml = `<div class="${vencColor}">Venc.: ${fmtDate(t.vencimento)}${diasLabel}</div>`;
      }

      const currentObjId = String(t.objetivo || 'GERAL');
      const objOptionsHtml = window.CalcObjetivos
        ? CalcObjetivos.buildObjetivoOptionsHtml(currentObjId, '🏦 Carteira Geral')
        : `<option value="GERAL" selected>🏦 Carteira Geral</option>`;
      const objSelectStyle = currentObjId !== 'GERAL'
        ? 'border-blue-300 bg-blue-50/60 text-blue-800 font-semibold'
        : 'border-slate-300 bg-white text-slate-700';

      const profitClass = t.rendimentoLiquido >= 0 ? 'text-emerald-600' : 'text-rose-600';

      return `
        <tr class="${rowHighlight}">
          <td class="py-3 px-4">
            <div class="font-bold text-slate-900">${t.tipoTitulo}</div>
            <div class="text-xs text-slate-600">${t.emissor}</div>
            ${statusBadge}
          </td>
          <td class="py-3 px-4">
            <select onchange="PageRF.changeTituloObjetivo('${escapeHtmlAttr(t.id)}', this.value)"
              title="Vincular ou transferir este título para um objetivo"
              class="max-w-[185px] rounded-lg border ${objSelectStyle} px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500">
              ${objOptionsHtml}
            </select>
          </td>
          <td class="py-3 px-4 text-xs font-medium text-slate-700">${t.instituicao || '-'}</td>
          <td class="py-3 px-4">
            <div class="text-xs font-bold text-blue-700">${t.indexador} • ${t.taxaContratada}</div>
            <div class="text-[11px] text-slate-500">${t.liquidezSim ? '⚡ Liquidez Diária' : '🔒 No Vencimento'}</div>
          </td>
          <td class="py-3 px-4 text-xs">
            <div class="text-slate-500">Aplic.: ${fmtDate(t.dataAplicacao)}</div>
            ${vencHtml}
          </td>
          <td class="py-3 px-4 text-right text-slate-600">${fmtBRL(t.valorAplicado)}</td>
          <td class="py-3 px-4 text-right">
            <input
              type="number"
              step="0.01"
              value="${t.valorAtualBruto.toFixed(2)}"
              onchange="PageRF.updateInlineField('${t.id}', 'valorAtualBruto', this.value)"
              class="w-28 text-right rounded border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              title="Saldo bruto atual ou bruto no resgate"
            />
          </td>
          <td class="py-3 px-4 text-right">
            <input
              type="number"
              step="0.01"
              min="0"
              value="${t.impostos.toFixed(2)}"
              onchange="PageRF.updateInlineField('${t.id}', 'impostos', this.value)"
              class="w-24 text-right rounded border ${t.vencidoPendente ? 'border-amber-400 bg-white' : 'border-slate-300 bg-white'} px-2 py-1 text-xs font-semibold text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-500"
              title="Impostos incidentes (IR + IOF)"
            />
            ${t.isento ? '<div class="text-[10px] text-emerald-700 font-semibold mt-0.5">Isento IR</div>' : ''}
          </td>
          <td class="py-3 px-4 text-right">
            <input
              type="number"
              step="0.01"
              min="0"
              value="${t.valorLiquido.toFixed(2)}"
              onchange="PageRF.updateInlineField('${t.id}', 'valorLiquido', this.value)"
              class="w-28 text-right rounded border ${t.vencidoPendente ? 'border-amber-400 bg-white' : 'border-slate-300 bg-white'} px-2 py-1 text-xs font-bold text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              title="Valor líquido atual ou resgatado"
            />
            <div class="text-[11px] font-semibold ${profitClass} mt-0.5">${fmtBRL(t.rendimentoLiquido)} (${fmtPct(t.rentabilidadeLiquidaPct)})</div>
          </td>
          <td class="py-3 px-4 text-center space-y-1">
            ${(t.isVencido || t.vencidoPendente) ? `
              <div>
                <button type="button" onclick="PageRF.openRedemptionModal('${t.id}')"
                  class="px-2 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition">
                  ${t.vencidoPendente ? '⚠️ Registrar Resgate' : '✏️ Editar Resgate'}
                </button>
              </div>
            ` : ''}
            <div>
              <button type="button" onclick="PageRF.deleteTitulo('${t.id}')"
                class="text-rose-600 hover:underline text-xs font-medium">Excluir</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderCharts(summary) {
    if (typeof Chart === 'undefined') return;
    const palette = ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899', '#6366f1'];

    const idxEntries = Object.entries(summary.byIndexador).sort((a, b) => b[1] - a[1]);
    if (charts.indexador) charts.indexador.destroy();
    charts.indexador = new Chart(document.getElementById('chartRfIndexador'), {
      type: 'doughnut',
      data: {
        labels: idxEntries.map(x => x[0]),
        datasets: [{ data: idxEntries.map(x => Number(x[1].toFixed(2))), backgroundColor: palette }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
    });

    const tipoEntries = Object.entries(summary.byTipoTitulo).sort((a, b) => b[1] - a[1]);
    if (charts.tipo) charts.tipo.destroy();
    charts.tipo = new Chart(document.getElementById('chartRfTipo'), {
      type: 'doughnut',
      data: {
        labels: tipoEntries.map(x => x[0]),
        datasets: [{ data: tipoEntries.map(x => Number(x[1].toFixed(2))), backgroundColor: palette }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
    });

    const vencYears = Object.keys(summary.byVencimentoYear).sort();
    if (charts.vencimentos) charts.vencimentos.destroy();
    charts.vencimentos = new Chart(document.getElementById('chartRfVencimentos'), {
      type: 'bar',
      data: {
        labels: vencYears,
        datasets: [{
          label: 'Saldo Bruto (R$)',
          data: vencYears.map(y => Number(summary.byVencimentoYear[y].toFixed(2))),
          backgroundColor: '#2563eb'
        }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });
  }

  /* =========================================================================
     IMPORTADOR / EXTRATOR DE EXTRATO RENDA FIXA VIA IA GEMINI
     ========================================================================= */

  function openImportModal(targetId = null) {
    targetUpdateTitleId = targetId;
    document.getElementById('rfGeminiApiKeyInput').value = AppAI.getApiKey();
    document.getElementById('rfImportStatusBanner').classList.add('hidden');

    const targetBanner = document.getElementById('rfTargetUpdateBanner');
    const confirmBtn = document.getElementById('btnConfirmRfStaging');

    if (targetUpdateTitleId) {
      const target = state.rendaFixa.find(t => String(t.id) === String(targetUpdateTitleId));
      if (target) {
        targetBanner.classList.remove('hidden');
        document.getElementById('rfTargetUpdateName').textContent =
          `${target.tipoTitulo} — ${target.emissor} (${target.instituicao || ''})`;
        if (target.instituicao) {
          document.getElementById('rfImportInstHint').value = target.instituicao;
        }
        confirmBtn.textContent = '✅ Atualizar Título Vencido Selecionado';
      } else {
        targetUpdateTitleId = null;
        targetBanner.classList.add('hidden');
        confirmBtn.textContent = '✅ Confirmar e Salvar';
      }
    } else {
      targetBanner.classList.add('hidden');
      confirmBtn.textContent = '✅ Confirmar e Salvar';
    }

    const modal = document.getElementById('rfImportModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function clearTargetTitle() {
    targetUpdateTitleId = null;
    document.getElementById('rfTargetUpdateBanner').classList.add('hidden');
    document.getElementById('btnConfirmRfStaging').textContent = '✅ Confirmar e Salvar';
  }

  function closeImportModal() {
    const modal = document.getElementById('rfImportModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function saveGeminiKey() {
    const val = document.getElementById('rfGeminiApiKeyInput').value;
    const saved = AppAI.saveApiKey(val);
    showImportBanner(saved ? 'Chave API salva neste navegador.' : 'Chave API removida.', saved ? 'success' : 'info');
  }

  function showImportBanner(msg, type = 'info') {
    const el = document.getElementById('rfImportStatusBanner');
    el.classList.remove('hidden', 'bg-blue-50', 'text-blue-800', 'bg-emerald-50', 'text-emerald-800', 'bg-rose-50', 'text-rose-800');
    if (type === 'success') el.classList.add('bg-emerald-50', 'text-emerald-800');
    else if (type === 'error') el.classList.add('bg-rose-50', 'text-rose-800');
    else el.classList.add('bg-blue-50', 'text-blue-800');
    el.textContent = msg;
  }

  async function runAiExtraction() {
    const apiKey = document.getElementById('rfGeminiApiKeyInput').value.trim() || AppAI.getApiKey();
    if (!apiKey) {
      showImportBanner('Informe sua chave API gratuita do Google AI Studio antes de analisar.', 'error');
      return;
    }
    AppAI.saveApiKey(apiKey);

    const fileInput = document.getElementById('rfAiFileInput');
    const textPrompt = document.getElementById('rfAiTextPrompt').value.trim();
    const instHint = document.getElementById('rfImportInstHint').value.trim();
    const file = fileInput.files[0];

    if (!file && !textPrompt) {
      showImportBanner('Envie um arquivo (PDF/Excel/Print do extrato) ou cole os dados para a IA analisar.', 'error');
      return;
    }

    const targetObj = targetUpdateTitleId
      ? state.rendaFixa.find(t => String(t.id) === String(targetUpdateTitleId))
      : null;

    const btn = document.getElementById('btnRunRfAiExtract');
    btn.disabled = true;
    btn.innerHTML = '<span>⏳</span> A IA está procurando títulos, impostos e resgates no extrato...';
    showImportBanner('Analisando extrato para extrair valor bruto, impostos (IR/IOF) e valor líquido resgatado...', 'info');

    try {
      const todayIso = new Date().toISOString().split('T')[0];
      const targetContext = targetObj
        ? `\nATENÇÃO: O usuário está procurando especificamente o vencimento/resgate do título "${targetObj.tipoTitulo} - ${targetObj.emissor}" (Aplicado: R$ ${targetObj.valorAplicado}, Vencimento: ${targetObj.vencimento}). Priorize localizar essa operação no extrato com os impostos (IR/IOF) e o valor líquido resgatado.\n`
        : '';

      const systemInstruction = `Você é um especialista em Renda Fixa e extratos de corretoras/bancos no Brasil (XP, Tesouro Direto, Nubank, Itaú, Inter, BTG).
Analise o extrato, nota de resgate ou relatório de posição fornecido e extraia TODOS os títulos de Renda Fixa (tanto posições ativas quanto vencimentos/resgates liquidados).
${targetContext}
Regras obrigatórias:
1. Converta datas para YYYY-MM-DD. Se a data de aplicação não aparecer no extrato de resgate, use "${targetObj?.dataAplicacao || todayIso}".
2. Em "tipoTitulo", use preferencialmente: "Tesouro IPCA+", "Tesouro Selic", "Tesouro Prefixado", "CDB", "LCI", "LCA", "Debênture Incentivada", "CRI / CRA" ou "Outro".
3. Em "indexador", use estritamente: "IPCA", "CDI", "SELIC" ou "PRE".
4. Em "instituicao", identifique a corretora/banco${instHint ? ` (ou use "${instHint}")` : ''}.
5. Valores financeiros (muito importante):
   - "valorAplicado": valor principal originalmente aplicado.
   - "valorAtualBruto": saldo bruto atual ou valor bruto total do resgate/vencimento antes de impostos.
   - "impostos": soma exata de IR (Imposto de Renda) + IOF descontados no vencimento/resgate (se não houver ou for isento, retorne 0).
   - "valorLiquido": valor líquido creditado/resgatado (ou bruto menos impostos).
6. Em "resgateLiquidado": retorne true se o extrato indicar que o título já venceu/foi resgatado/liquidado em conta, ou false se ainda está ativo.
7. Retorne EXCLUSIVAMENTE um JSON válido com esta estrutura:
{
  "titulos": [
    {
      "dataAplicacao": "YYYY-MM-DD",
      "vencimento": "YYYY-MM-DD",
      "instituicao": "XP Investimentos",
      "emissor": "CDB Banco XYZ",
      "tipoTitulo": "CDB",
      "indexador": "CDI",
      "taxaContratada": "110% CDI",
      "valorAplicado": 5000.00,
      "valorAtualBruto": 5420.00,
      "impostos": 63.00,
      "valorLiquido": 5357.00,
      "resgateLiquidado": true,
      "liquidezDiaria": "NAO",
      "observacao": "Resgate no vencimento"
    }
  ]
}`;

      const parts = [{ text: systemInstruction }];
      if (textPrompt) parts.push({ text: `Texto do extrato informado:\n${textPrompt}` });
      if (file) {
        const filePart = await AppAI.buildFilePart(file);
        if (filePart) parts.push(filePart);
      }

      const parsed = await AppAI.callGeminiJson(apiKey, parts, (msg) => showImportBanner(msg, 'info'));

      rfStagingItems = (parsed.titulos || []).map((t, idx) => {
        const appVal = Number(t.valorAplicado) || Number(t.valorAtualBruto) || 0;
        const brutoVal = Number(t.valorAtualBruto) || appVal;
        let impVal = Math.max(0, Number(t.impostos) || 0);
        let liqVal = Number(t.valorLiquido) || 0;

        if (liqVal > 0 && impVal === 0 && brutoVal > liqVal) {
          impVal = Number((brutoVal - liqVal).toFixed(2));
        } else if (liqVal <= 0) {
          liqVal = Math.max(0, Number((brutoVal - impVal).toFixed(2)));
        }

        const vencIso = parseBrDate(t.vencimento) || '';
        const isResgatado = Boolean(t.resgateLiquidado) || (vencIso && vencIso <= todayIso && (impVal > 0 || liqVal > 0));

        return {
          _idx: idx,
          selected: targetObj ? idx === 0 : true,
          dataAplicacao: parseBrDate(t.dataAplicacao) || targetObj?.dataAplicacao || todayIso,
          vencimento: vencIso || targetObj?.vencimento || '',
          instituicao: normalizeBrokerName(t.instituicao || instHint),
          emissor: String(t.emissor || t.tipoTitulo || 'Título RF').trim(),
          tipoTitulo: String(t.tipoTitulo || 'CDB').trim(),
          indexador: ['IPCA', 'CDI', 'SELIC', 'PRE'].includes(String(t.indexador).toUpperCase())
            ? String(t.indexador).toUpperCase()
            : 'CDI',
          taxaContratada: String(t.taxaContratada || '').trim(),
          valorAplicado: appVal,
          valorAtualBruto: brutoVal,
          impostos: impVal,
          valorLiquido: liqVal,
          resgateLiquidado: isResgatado,
          liquidezDiaria: String(t.liquidezDiaria || 'NAO').toUpperCase() === 'SIM' ? 'SIM' : 'NAO',
          objetivo: targetObj?.objetivo || 'GERAL',
          observacao: String(t.observacao || 'Extraído do extrato via IA').trim()
        };
      }).filter(t => t.valorAplicado > 0 || t.valorAtualBruto > 0 || t.valorLiquido > 0);

      if (rfStagingItems.length === 0) {
        showImportBanner('A IA não encontrou operações ou títulos de Renda Fixa válidos neste arquivo.', 'error');
        return;
      }

      fileInput.value = '';
      showImportBanner(`IA localizou ${rfStagingItems.length} item(ns) no extrato. Confira Bruto, Impostos e Líquido antes de confirmar.`, 'success');
      document.getElementById('rfStagingSummaryText').textContent = `${rfStagingItems.length} item(ns) extraído(s).`;
      document.getElementById('rfStagingContainer').classList.remove('hidden');
      renderStagingRows();
    } catch (err) {
      showImportBanner('Falha ao consultar a IA: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<span>✨</span> Analisar Extrato (Títulos, Impostos e Resgates) com IA';
    }
  }

  function updateStagingField(idx, field, value) {
    const item = rfStagingItems[idx];
    if (!item) return;

    item[field] = value;

    if (field === 'valorAtualBruto' || field === 'impostos') {
      const bruto = Math.max(0, Number(item.valorAtualBruto) || 0);
      const imp = Math.max(0, Number(item.impostos) || 0);
      item.valorLiquido = Math.max(0, Number((bruto - imp).toFixed(2)));
      renderStagingRows();
    } else if (field === 'valorLiquido') {
      const bruto = Math.max(0, Number(item.valorAtualBruto) || 0);
      const liq = Math.max(0, Number(item.valorLiquido) || 0);
      item.impostos = Math.max(0, Number((bruto - liq).toFixed(2)));
      renderStagingRows();
    }
  }

  function renderStagingRows() {
    const tbody = document.getElementById('rfStagingTableBody');
    tbody.innerHTML = rfStagingItems.map((item, idx) => {
      const objOptions = window.CalcObjetivos
        ? CalcObjetivos.buildObjetivoOptionsHtml(item.objetivo || 'GERAL', '🏦 Carteira Geral')
        : `<option value="GERAL" selected>🏦 Carteira Geral</option>`;

      return `
        <tr class="hover:bg-slate-50">
          <td class="py-2 px-3 text-center">
            <input type="checkbox" ${item.selected ? 'checked' : ''} onchange="PageRF.updateStagingField(${idx}, 'selected', this.checked)" class="rounded border-slate-300 text-indigo-600" />
          </td>
          <td class="py-2 px-3">
            <div class="font-bold text-slate-800">${item.tipoTitulo}</div>
            <div class="text-[11px] text-slate-500">${item.emissor}</div>
          </td>
          <td class="py-2 px-3">${item.instituicao || '-'}</td>
          <td class="py-2 px-3 text-[11px]">
            <div>Aplic.: ${fmtDate(item.dataAplicacao)}</div>
            <div>Venc.: ${item.vencimento ? fmtDate(item.vencimento) : '-'}</div>
          </td>
          <td class="py-2 px-3 text-right">${fmtBRL(item.valorAplicado)}</td>
          <td class="py-2 px-3 text-right">
            <input type="number" step="0.01" value="${Number(item.valorAtualBruto).toFixed(2)}"
              onchange="PageRF.updateStagingField(${idx}, 'valorAtualBruto', Number(this.value) || 0)"
              class="w-24 text-right rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs font-bold text-slate-900" />
          </td>
          <td class="py-2 px-3 text-right">
            <input type="number" step="0.01" value="${Number(item.impostos).toFixed(2)}"
              onchange="PageRF.updateStagingField(${idx}, 'impostos', Number(this.value) || 0)"
              class="w-20 text-right rounded border border-rose-200 bg-rose-50/40 px-1.5 py-0.5 text-xs font-semibold text-rose-700" />
          </td>
          <td class="py-2 px-3 text-right">
            <input type="number" step="0.01" value="${Number(item.valorLiquido).toFixed(2)}"
              onchange="PageRF.updateStagingField(${idx}, 'valorLiquido', Number(this.value) || 0)"
              class="w-24 text-right rounded border border-emerald-200 bg-emerald-50/40 px-1.5 py-0.5 text-xs font-bold text-emerald-700" />
          </td>
          <td class="py-2 px-3 space-y-1">
            <select onchange="PageRF.updateStagingField(${idx}, 'resgateLiquidado', this.value === 'true')"
              class="w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold">
              <option value="false" ${!item.resgateLiquidado ? 'selected' : ''}>Ativo</option>
              <option value="true" ${item.resgateLiquidado ? 'selected' : ''}>✅ Vencido/Resgatado</option>
            </select>
            ${!targetUpdateTitleId ? `
              <select onchange="PageRF.updateStagingField(${idx}, 'objetivo', this.value)"
                class="w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px]">
                ${objOptions}
              </select>
            ` : ''}
          </td>
        </tr>
      `;
    }).join('');
  }

  function toggleAllStaging(checked) {
    rfStagingItems.forEach(i => { i.selected = checked; });
    renderStagingRows();
  }

  function confirmStagingImport() {
    const selected = rfStagingItems.filter(i => i.selected);
    if (selected.length === 0) {
      alert('Marque pelo menos um item para salvar.');
      return;
    }

    if (targetUpdateTitleId) {
      const target = state.rendaFixa.find(t => String(t.id) === String(targetUpdateTitleId));
      const chosen = selected[0];
      if (target && chosen) {
        target.valorAtualBruto = Number(chosen.valorAtualBruto) || target.valorAtualBruto;
        target.impostos = Math.max(0, Number(chosen.impostos) || 0);
        target.valorLiquido = Math.max(0, Number(chosen.valorLiquido) || (target.valorAtualBruto - target.impostos));
        target.resgateLiquidado = true;
        if (chosen.observacao) {
          target.observacao = chosen.observacao;
        }
      }
      targetUpdateTitleId = null;
    } else {
      selected.forEach(item => {
        state.rendaFixa.push({
          id: generateId('RF'),
          dataAplicacao: item.dataAplicacao,
          vencimento: item.vencimento || '',
          objetivo: item.objetivo || 'GERAL',
          instituicao: item.instituicao || '',
          emissor: item.emissor || '',
          tipoTitulo: item.tipoTitulo || 'CDB',
          indexador: item.indexador || 'CDI',
          taxaContratada: item.taxaContratada || '',
          valorAplicado: Number(item.valorAplicado) || 0,
          valorAtualBruto: Number(item.valorAtualBruto) || 0,
          impostos: Math.max(0, Number(item.impostos) || 0),
          valorLiquido: Math.max(0, Number(item.valorLiquido) || 0),
          resgateLiquidado: Boolean(item.resgateLiquidado),
          liquidezDiaria: item.liquidezDiaria || 'NAO',
          observacao: item.observacao || ''
        });
      });
    }

    rfStagingItems = [];
    document.getElementById('rfStagingContainer').classList.add('hidden');
    closeImportModal();

    saveState();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
    alert('Dados atualizados com sucesso!');
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    onFormVencimentoChange,
    syncFormValues,
    handleAddTitulo,
    changeTituloObjetivo,
    updateInlineField,
    deleteTitulo,
    openRedemptionModal,
    closeRedemptionModal,
    syncRedemptionCalc,
    saveRedemptionModal,
    openAiForCurrentRedemption,
    setDatePreset,
    clearFilters,
    renderAll,
    openImportModal,
    clearTargetTitle,
    closeImportModal,
    saveGeminiKey,
    runAiExtraction,
    updateStagingField,
    toggleAllStaging,
    confirmStagingImport
  };
})();