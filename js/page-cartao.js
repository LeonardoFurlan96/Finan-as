// js/page-cartao.js
window.PageCartao = (() => {
  const {
    CARTAO_CATEGORIAS,
    state,
    saveState,
    generateId,
    escapeHtmlAttr,
    parseBrNumber,
    parseBrDate,
    normalizeYearMonth,
    fmtBRL,
    fmtDate
  } = window.AppCore;

  const PAYOFF_TAG_RE = /\s*\[Baixa antecipada\s*—\s*orig:\s*(\d+)x\s*\/\s*total:\s*([\d.]+)\]/i;

  let tableMode = 'fatura'; // 'fatura' | 'compras'
  let ccStagingItems = [];
  let ccStagingExpectedTotal = null; // total da fatura lido pela IA (para conferência)
  let payoffTarget = null; // { id, origParcelas, origTotal, startYm }
  let charts = {
    projecao: null,
    categorias: null
  };

  function esc(str) {
    return escapeHtmlAttr(str).replace(/'/g, '&#39;');
  }

  function getCurrentLocalIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function getCurrentLocalYm() {
    return getCurrentLocalIso().slice(0, 7);
  }

  function parsePayoffMeta(cc) {
    const obs = String((cc && cc.observacao) || '');
    const m = obs.match(PAYOFF_TAG_RE);
    if (!m) return null;
    const origParcelas = Math.max(1, parseInt(m[1], 10) || 1);
    const origTotal = Number(m[2]) || 0;
    if (!isFinite(origTotal) || origTotal <= 0) return null;
    const currentTotal = parseBrNumber(cc.valorTotal);
    const currentParcelas = Math.max(1, parseInt(cc.parcelas, 10) || 1);
    const keptParcelas = currentTotal <= 0 ? 0 : currentParcelas;
    return { origParcelas, origTotal, keptParcelas };
  }

  function stripPayoffTag(obs) {
    return String(obs || '').replace(PAYOFF_TAG_RE, '').trim();
  }

  function monthsDiff(ymStart, ymEnd) {
    const a = normalizeYearMonth(ymStart).match(/^(\d{4})-(\d{2})$/);
    const b = normalizeYearMonth(ymEnd).match(/^(\d{4})-(\d{2})$/);
    if (!a || !b) return 0;
    return (Number(b[1]) - Number(a[1])) * 12 + (Number(b[2]) - Number(a[2]));
  }

  function init() {
    AppLayout.init('cartao');

    const todayIso = getCurrentLocalIso();
    const currentYm = todayIso.slice(0, 7);

    document.getElementById('ccFilterMonth').value = currentYm;
    document.getElementById('ccDataCompra').value = todayIso;
    document.getElementById('ccMesPrimeiraFatura').value = currentYm;

    const searchEl = document.getElementById('ccFilterSearch');
    if (searchEl) searchEl.value = '';

    populateCategoriaSelects();
    updateInstallmentPreview();

    window.onPageDataUpdated = () => renderAll();
    renderAll();
  }

  function populateCategoriaSelects() {
    const formSel = document.getElementById('ccCategoria');
    const filterSel = document.getElementById('ccFilterCategoria');

    if (formSel) {
      formSel.innerHTML = CARTAO_CATEGORIAS
        .map(cat => `<option value="${esc(cat)}">${esc(cat)}</option>`)
        .join('');
    }
    if (filterSel) {
      filterSel.innerHTML = `<option value="ALL">Todas</option>` +
        CARTAO_CATEGORIAS.map(cat => `<option value="${esc(cat)}">${esc(cat)}</option>`).join('');
    }
  }

  function normalizeCardCategoria(rawCat) {
    const clean = String(rawCat || '').trim();
    if (!clean) return 'Outros';
    const exact = CARTAO_CATEGORIAS.find(c => c.toLowerCase() === clean.toLowerCase());
    if (exact) return exact;

    const norm = clean.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const accentMatch = CARTAO_CATEGORIAS.find(
      c => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() === norm
    );
    if (accentMatch) return accentMatch;

    if (norm.includes('supermercad') || norm.includes('mercad') || norm.includes('acougue') || norm.includes('hortifruti') || norm.includes('atacad')) return 'Supermercado';
    if (norm.includes('aliment') || norm.includes('refeic') || norm.includes('restaur') || norm.includes('ifood') || norm.includes('lanche') || norm.includes('padaria') || norm.includes('almoc') || norm.includes('jantar') || norm.includes('marmita') || norm.includes('cafe')) return 'Alimentação';
    if (norm.includes('trabalh') || norm.includes('escritor') || norm.includes('ferrament') || norm.includes('curso') || norm.includes('capacit') || norm.includes('uniform') || norm.includes('cowork') || norm.includes('reembols') || norm.includes('certific') || norm.includes('corporat')) return 'Trabalho';
    if (norm.includes('saude') || norm.includes('farmac') || norm.includes('medic') || norm.includes('clinic') || norm.includes('odonto')) return 'Saúde / Farmácia';
    if (norm.includes('assinat') || norm.includes('stream') || norm.includes('netflix') || norm.includes('spotify') || norm.includes('internet') || norm.includes('celular')) return 'Assinaturas / Serviços';
    if (norm.includes('transp') || norm.includes('combust') || norm.includes('posto') || norm.includes('uber') || norm.includes('estacion') || norm.includes('pedag')) return 'Transporte';
    if (norm.includes('lazer') || norm.includes('cinema') || norm.includes('viag') || norm.includes('show') || norm.includes('passeio') || norm.includes('hotel') || norm.includes('entreten') || norm.includes('jogo')) return 'Lazer';
    if (norm.includes('morad') || norm.includes('casa') || norm.includes('energia') || norm.includes('agua') || norm.includes('condom')) return 'Moradia';
    if (norm.includes('compr') || norm.includes('loja') || norm.includes('vestuar') || norm.includes('amazon') || norm.includes('mercado livre')) return 'Compras';
    return 'Outros';
  }

  function addMonthsToYm(ymStr, monthsToAdd) {
    const clean = normalizeYearMonth(ymStr);
    const match = clean.match(/^(\d{4})-(\d{2})$/);
    if (!match) return '';
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const totalMonths = year * 12 + month + monthsToAdd;
    const outYear = Math.floor(totalMonths / 12);
    const outMonth = String((totalMonths % 12) + 1).padStart(2, '0');
    return `${outYear}-${outMonth}`;
  }

  function formatYmLabel(ymStr) {
    const clean = normalizeYearMonth(ymStr);
    const match = clean.match(/^(\d{4})-(\d{2})$/);
    if (!match) return ymStr || '';
    const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const idx = Math.max(0, Math.min(11, Number(match[2]) - 1));
    return `${meses[idx]}/${match[1]}`;
  }

  function expandAllInstallments() {
    const all = [];
    (state.cartaoCredito || []).forEach(cc => {
      if (!cc || typeof cc !== 'object') return;
      const total = parseBrNumber(cc.valorTotal);
      const numParcelas = Math.max(1, parseInt(cc.parcelas, 10) || 1);
      const startYm = normalizeYearMonth(cc.mesPrimeiraFatura) || normalizeYearMonth(cc.dataCompra);
      if (total === 0 || !/^\d{4}-\d{2}$/.test(startYm)) return;

      const valorParcela = total / numParcelas;
      const payoffMeta = parsePayoffMeta(cc);
      const cleanObs = stripPayoffTag(cc.observacao);

      for (let i = 0; i < numParcelas; i++) {
        const ym = addMonthsToYm(startYm, i);
        if (!ym) continue;
        all.push({
          parentId: String(cc.id || ''),
          dataCompra: parseBrDate(cc.dataCompra) || String(cc.dataCompra || ''),
          cartao: String(cc.cartao || 'Cartão').trim(),
          categoria: normalizeCardCategoria(cc.categoria),
          descricao: String(cc.descricao || 'Compra no Cartão').trim(),
          observacao: cleanObs,
          ym,
          parcelaAtual: i + 1,
          totalParcelas: numParcelas,
          valorParcela,
          valorTotalCompra: total,
          payoffMeta
        });
      }
    });
    return all;
  }

  function shiftFilterMonth(delta) {
    const el = document.getElementById('ccFilterMonth');
    const cur = el.value || getCurrentLocalYm();
    el.value = addMonthsToYm(cur, delta);
    renderAll();
  }

  function setFilterCurrentMonth() {
    document.getElementById('ccFilterMonth').value = getCurrentLocalYm();
    renderAll();
  }

  function selectSpecificMonth(ym) {
    document.getElementById('ccFilterMonth').value = ym;
    switchTableMode('fatura');
  }

  function clearSearchFilter() {
    const el = document.getElementById('ccFilterSearch');
    if (el) el.value = '';
    renderAll();
  }

  function syncDefaultFirstInvoice() {
    const dt = document.getElementById('ccDataCompra').value;
    const ym = normalizeYearMonth(dt);
    if (ym) document.getElementById('ccMesPrimeiraFatura').value = ym;
  }

  function updateInstallmentPreview() {
    const total = parseBrNumber(document.getElementById('ccValorTotal').value);
    const parc = Math.max(1, parseInt(document.getElementById('ccParcelas').value, 10) || 1);
    const el = document.getElementById('ccParcelaPreview');
    if (!el) return;

    if (total === 0) {
      el.textContent = parc === 1 ? '1x à vista' : `${parc}x sem valor`;
      return;
    }
    const unit = total / parc;
    el.textContent = parc === 1 ? `1x de ${fmtBRL(total)}` : `${parc}x de ${fmtBRL(unit)}`;
  }

  function applyTableModeVisibility() {
    const btnFat = document.getElementById('ccSubBtnFatura');
    const btnCmp = document.getElementById('ccSubBtnCompras');
    const divFat = document.getElementById('ccSubFatura');
    const divCmp = document.getElementById('ccSubCompras');
    if (!btnFat || !btnCmp || !divFat || !divCmp) return;

    const isFat = tableMode === 'fatura';
    divFat.classList.toggle('hidden', !isFat);
    divCmp.classList.toggle('hidden', isFat);

    btnFat.className = isFat
      ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white transition'
      : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition';
    btnCmp.className = !isFat
      ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white transition'
      : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition';
  }

  function switchTableMode(mode) {
    tableMode = mode === 'compras' ? 'compras' : 'fatura';
    applyTableModeVisibility();
    renderAll();
  }

  function handleAddCompra(e) {
    e.preventDefault();
    const valorTotal = parseBrNumber(document.getElementById('ccValorTotal').value);
    const mesPrimeiraFatura = normalizeYearMonth(document.getElementById('ccMesPrimeiraFatura').value);

    if (!isFinite(valorTotal) || valorTotal === 0) {
      alert('Informe um valor diferente de zero. Use valor negativo (ex: -50,00) para descontos, estornos ou créditos na fatura.');
      return;
    }
    if (!/^\d{4}-\d{2}$/.test(mesPrimeiraFatura)) {
      alert('Informe um mês válido para a 1ª fatura.');
      return;
    }

    const item = {
      id: generateId('CC'),
      dataCompra: document.getElementById('ccDataCompra').value,
      cartao: document.getElementById('ccCartao').value.trim(),
      categoria: normalizeCardCategoria(document.getElementById('ccCategoria').value),
      descricao: document.getElementById('ccDescricao').value.trim(),
      valorTotal: Number(valorTotal.toFixed(2)),
      parcelas: Math.max(1, parseInt(document.getElementById('ccParcelas').value, 10) || 1),
      mesPrimeiraFatura,
      observacao: document.getElementById('ccObs').value.trim()
    };

    state.cartaoCredito.push(item);

    document.getElementById('ccDescricao').value = '';
    document.getElementById('ccValorTotal').value = '';
    document.getElementById('ccParcelas').value = '1';
    document.getElementById('ccObs').value = '';
    updateInstallmentPreview();

    saveState();
    if (window.AppSync && typeof AppSync.markDirty === 'function') AppSync.markDirty('cartaoCredito');
    renderAll();
  }

  function deleteCompra(id) {
    if (!confirm('Remover esta compra e todas as suas parcelas?')) return;
    state.deletedIds = Array.from(new Set([...(state.deletedIds || []), String(id)]));
    state.cartaoCredito = state.cartaoCredito.filter(c => String(c.id) !== String(id));
    saveState();
    if (window.AppSync && typeof AppSync.markDirty === 'function') AppSync.markDirty('cartaoCredito');
    renderAll();
  }

  /* =========================================================================
     BAIXA ANTECIPADA / QUITAÇÃO DE COMPRA PARCELADA
     ========================================================================= */

  function openPayoffModal(parentId, referenceYm = '') {
    const cc = (state.cartaoCredito || []).find(c => String(c.id) === String(parentId));
    if (!cc) return;

    const meta = parsePayoffMeta(cc);
    const origParcelas = meta ? meta.origParcelas : Math.max(1, parseInt(cc.parcelas, 10) || 1);
    const origTotal = meta ? meta.origTotal : parseBrNumber(cc.valorTotal);
    const startYm = normalizeYearMonth(cc.mesPrimeiraFatura) || normalizeYearMonth(cc.dataCompra);

    if (origParcelas <= 1 || origTotal <= 0) {
      alert('Esta compra não possui múltiplas parcelas para dar baixa antecipada.');
      return;
    }

    payoffTarget = {
      id: String(cc.id),
      origParcelas,
      origTotal,
      startYm
    };

    const ref = normalizeYearMonth(referenceYm) || document.getElementById('ccFilterMonth')?.value || getCurrentLocalYm();
    let defaultKeep = 0;
    if (/^\d{4}-\d{2}$/.test(startYm) && /^\d{4}-\d{2}$/.test(ref)) {
      const diff = monthsDiff(startYm, ref);
      if (diff < 0) {
        defaultKeep = 0;
      } else if (diff + 1 >= origParcelas) {
        defaultKeep = origParcelas - 1;
      } else {
        defaultKeep = diff + 1;
      }
    } else {
      defaultKeep = meta ? Math.max(0, Math.min(origParcelas - 1, meta.keptParcelas - 1)) : 1;
    }

    const unit = origTotal / origParcelas;
    const infoEl = document.getElementById('ccPayoffInfo');
    infoEl.innerHTML = `
      <div class="font-bold text-slate-900 text-sm">${esc(cc.descricao || 'Compra no Cartão')}</div>
      <div><strong>Cartão:</strong> ${esc(cc.cartao || '-')} &nbsp;|&nbsp; <strong>Categoria:</strong> ${esc(normalizeCardCategoria(cc.categoria))}</div>
      <div><strong>Plano original:</strong> ${origParcelas}x de ${fmtBRL(unit)} (${fmtBRL(origTotal)}) &nbsp;|&nbsp; <strong>1ª Fatura:</strong> ${formatYmLabel(startYm)}</div>
      ${meta ? `<div class="text-emerald-700 font-semibold">Já possui baixa anterior (${meta.keptParcelas}/${origParcelas} mantida(s)).</div>` : ''}
    `;

    const sel = document.getElementById('ccPayoffKeepCount');
    const options = [
      `<option value="0">0 — Baixa total (remover TODAS as parcelas das faturas)</option>`
    ];
    for (let k = 1; k < origParcelas; k++) {
      const lastYm = addMonthsToYm(startYm, k - 1);
      const removed = origParcelas - k;
      options.push(
        `<option value="${k}">Manter até ${k}/${origParcelas} (${formatYmLabel(lastYm)}) — remover ${removed} futura(s)</option>`
      );
    }
    sel.innerHTML = options.join('');
    sel.value = String(Math.max(0, Math.min(origParcelas - 1, defaultKeep)));

    updatePayoffPreview();

    const modal = document.getElementById('ccPayoffModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closePayoffModal() {
    payoffTarget = null;
    const modal = document.getElementById('ccPayoffModal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function updatePayoffPreview() {
    if (!payoffTarget) return;
    const sel = document.getElementById('ccPayoffKeepCount');
    const prevEl = document.getElementById('ccPayoffPreview');
    if (!sel || !prevEl) return;

    const keepCount = Math.max(0, Math.min(payoffTarget.origParcelas - 1, parseInt(sel.value, 10) || 0));
    const unit = payoffTarget.origTotal / payoffTarget.origParcelas;
    const keptVal = unit * keepCount;
    const removedCount = payoffTarget.origParcelas - keepCount;
    const removedVal = unit * removedCount;

    if (keepCount === 0) {
      prevEl.innerHTML = `
        <div><strong>Resultado:</strong> baixa total — todas as <strong>${removedCount} parcela(s) (${fmtBRL(removedVal)})</strong> sairão dos lançamentos futuros automáticos.</div>
        <div class="text-[11px] text-emerald-800">A compra permanecerá registrada em "Todas as Compras Lançadas" com opção de reativar.</div>
      `;
    } else {
      const lastYm = addMonthsToYm(payoffTarget.startYm, keepCount - 1);
      const nextRemovedYm = addMonthsToYm(payoffTarget.startYm, keepCount);
      prevEl.innerHTML = `
        <div><strong>Mantidas nas faturas:</strong> ${keepCount}x (${fmtBRL(keptVal)}) — até ${formatYmLabel(lastYm)}.</div>
        <div><strong>Removidas dos lançamentos futuros:</strong> ${removedCount}x (${fmtBRL(removedVal)}) — a partir de ${formatYmLabel(nextRemovedYm)}.</div>
      `;
    }
  }

  function confirmPayoff() {
    if (!payoffTarget) return;
    const cc = (state.cartaoCredito || []).find(c => String(c.id) === payoffTarget.id);
    if (!cc) {
      closePayoffModal();
      return;
    }

    const sel = document.getElementById('ccPayoffKeepCount');
    const keepCount = Math.max(0, Math.min(payoffTarget.origParcelas - 1, parseInt(sel?.value, 10) || 0));
    const unit = payoffTarget.origTotal / payoffTarget.origParcelas;

    cc.valorTotal = keepCount === 0 ? 0 : Number((unit * keepCount).toFixed(2));
    cc.parcelas = keepCount === 0 ? 1 : keepCount;

    const cleanObs = stripPayoffTag(cc.observacao);
    const tag = `[Baixa antecipada — orig: ${payoffTarget.origParcelas}x / total: ${payoffTarget.origTotal.toFixed(2)}]`;
    cc.observacao = cleanObs ? `${cleanObs} ${tag}` : tag;

    closePayoffModal();
    saveState();
    if (window.AppSync && typeof AppSync.markDirty === 'function') AppSync.markDirty('cartaoCredito');
    renderAll();
  }

  function revertPayoff(parentId) {
    const cc = (state.cartaoCredito || []).find(c => String(c.id) === String(parentId));
    if (!cc) return;
    const meta = parsePayoffMeta(cc);
    if (!meta) return;

    if (!confirm(`Reativar as ${meta.origParcelas} parcelas originais (${fmtBRL(meta.origTotal)}) de "${cc.descricao || 'esta compra'}"?`)) {
      return;
    }

    cc.parcelas = meta.origParcelas;
    cc.valorTotal = Number(meta.origTotal.toFixed(2));
    cc.observacao = stripPayoffTag(cc.observacao);

    saveState();
    if (window.AppSync && typeof AppSync.markDirty === 'function') AppSync.markDirty('cartaoCredito');
    renderAll();
  }

  function populateCardOptions() {
    const sel = document.getElementById('ccFilterCard');
    if (!sel) return;
    const prev = sel.value;
    const cards = new Set();

    (state.cartaoCredito || []).forEach(c => {
      if (c && c.cartao) cards.add(String(c.cartao).trim());
    });

    const sorted = Array.from(cards).sort((a, b) => a.localeCompare(b));
    sel.innerHTML = `<option value="ALL">Todos os Cartões</option>` +
      sorted.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (prev && (prev === 'ALL' || cards.has(prev))) sel.value = prev;
  }

  function renderAll() {
    populateCardOptions();
    applyTableModeVisibility();

    const selYm    = document.getElementById('ccFilterMonth')?.value || getCurrentLocalYm();
    const nextYm   = addMonthsToYm(selYm, 1);
    const selCard  = document.getElementById('ccFilterCard')?.value || 'ALL';
    const selCat   = document.getElementById('ccFilterCategoria')?.value || 'ALL';
    const searchQ  = String(document.getElementById('ccFilterSearch')?.value || '').trim().toLowerCase();

    const clearBtn = document.getElementById('ccClearSearchBtn');
    if (clearBtn) clearBtn.classList.toggle('hidden', !searchQ);

    const allInstallments = expandAllInstallments().filter(inst => {
      if (selCard !== 'ALL' && inst.cartao !== selCard) return false;
      if (selCat !== 'ALL' && inst.categoria !== selCat) return false;
      return true;
    });

    const currentMonthItems = allInstallments.filter(inst => inst.ym === selYm);
    const nextMonthItems    = allInstallments.filter(inst => inst.ym === nextYm);
    const futureItems       = allInstallments.filter(inst => inst.ym >= selYm);

    const totalAtual   = currentMonthItems.reduce((a, b) => a + b.valorParcela, 0);
    const totalProximo = nextMonthItems.reduce((a, b) => a + b.valorParcela, 0);
    const totalFuturo  = futureItems.reduce((a, b) => a + b.valorParcela, 0);

    const catTotals = {};
    currentMonthItems.forEach(inst => {
      catTotals[inst.categoria] = (catTotals[inst.categoria] || 0) + inst.valorParcela;
    });
    const topCatEntry = Object.entries(catTotals).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])[0];
    const grossAtual = Object.values(catTotals).reduce((a, v) => a + Math.max(0, v), 0);
    const descontosAtual = currentMonthItems.reduce((a, b) => a + (b.valorParcela < 0 ? b.valorParcela : 0), 0);

    document.getElementById('ccKpiFaturaAtual').textContent = fmtBRL(totalAtual);
    document.getElementById('ccKpiFaturaAtualSub').textContent = `${formatYmLabel(selYm)} • ${currentMonthItems.length} item(ns)` +
      (descontosAtual < 0 ? ` • já com ${fmtBRL(descontosAtual)} de descontos` : '');

    document.getElementById('ccKpiProximaFatura').textContent = fmtBRL(totalProximo);
    document.getElementById('ccKpiProximaFaturaSub').textContent = `${formatYmLabel(nextYm)} • ${nextMonthItems.length} parcela(s)`;

    document.getElementById('ccKpiTotalFuturo').textContent = fmtBRL(totalFuturo);
    document.getElementById('ccKpiTotalFuturoSub').textContent = `A partir de ${formatYmLabel(selYm)} (${futureItems.length} parcelas)`;

    if (topCatEntry && grossAtual > 0) {
      const pct = (topCatEntry[1] / grossAtual) * 100;
      document.getElementById('ccKpiTopCategoria').textContent = topCatEntry[0];
      document.getElementById('ccKpiTopCategoriaSub').textContent = `${fmtBRL(topCatEntry[1])} (${pct.toFixed(1).replace('.', ',')}%)`;
    } else {
      document.getElementById('ccKpiTopCategoria').textContent = '-';
      document.getElementById('ccKpiTopCategoriaSub').textContent = 'Sem gastos nesta fatura';
    }

    const next6Months = [0, 1, 2, 3, 4, 5].map(offset => addMonthsToYm(selYm, offset));

    try {
      renderProjectionTable(allInstallments, next6Months, selYm);
    } catch (err) {
      console.error('[PageCartao] Erro ao renderizar tabela de projeção:', err);
    }

    try {
      renderCharts(allInstallments, next6Months, catTotals);
    } catch (err) {
      console.error('[PageCartao] Erro ao renderizar gráficos:', err);
    }

    if (tableMode === 'fatura') {
      renderFaturaTable(currentMonthItems, searchQ, selYm, allInstallments);
    } else {
      renderComprasTable(selCard, selCat, searchQ);
    }
  }

  function renderProjectionTable(allInstallments, monthsList, activeYm) {
    const cards = Array.from(new Set(allInstallments.map(i => i.cartao))).sort((a, b) => a.localeCompare(b));

    document.getElementById('ccProjectionHead').innerHTML = `
      <tr class="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
        <th class="py-3 px-4">Cartão</th>
        ${monthsList.map(ym => `
          <th onclick="PageCartao.selectSpecificMonth('${ym}')"
            class="py-3 px-4 text-right cursor-pointer hover:bg-blue-50 hover:text-blue-700 transition ${ym === activeYm ? 'bg-blue-50 text-blue-700 font-bold' : ''}">
            ${formatYmLabel(ym)}
          </th>
        `).join('')}
        <th class="py-3 px-4 text-right">Total 6 Meses</th>
      </tr>
    `;

    if (cards.length === 0) {
      document.getElementById('ccProjectionBody').innerHTML =
        `<tr><td colspan="${monthsList.length + 2}" class="py-6 text-center text-slate-400">Nenhuma compra lançada no cartão ainda.</td></tr>`;
      document.getElementById('ccProjectionFoot').innerHTML = '';
      return;
    }

    const colTotals = monthsList.map(() => 0);

    document.getElementById('ccProjectionBody').innerHTML = cards.map(cardName => {
      let rowSum = 0;
      const colsHtml = monthsList.map((ym, idx) => {
        const val = allInstallments
          .filter(i => i.cartao === cardName && i.ym === ym)
          .reduce((a, b) => a + b.valorParcela, 0);
        rowSum += val;
        colTotals[idx] += val;
        return `
          <td onclick="PageCartao.selectSpecificMonth('${ym}')"
            class="py-2.5 px-4 text-right cursor-pointer hover:bg-slate-50 ${ym === activeYm ? 'bg-blue-50/40 font-semibold text-slate-900' : 'text-slate-700'}">
            ${Math.abs(val) >= 0.005 ? `<span class="${val < 0 ? 'text-emerald-700' : ''}">${fmtBRL(val)}</span>` : '<span class="text-slate-300">-</span>'}
          </td>
        `;
      }).join('');

      return `
        <tr class="hover:bg-slate-50 transition">
          <td class="py-2.5 px-4 font-bold text-slate-800">${esc(cardName)}</td>
          ${colsHtml}
          <td class="py-2.5 px-4 text-right font-bold text-slate-900">${fmtBRL(rowSum)}</td>
        </tr>
      `;
    }).join('');

    const grandTotal = colTotals.reduce((a, b) => a + b, 0);
    document.getElementById('ccProjectionFoot').innerHTML = `
      <tr>
        <td class="py-3 px-4 uppercase text-xs">Total Consolidado</td>
        ${colTotals.map((t, idx) => `
          <td class="py-3 px-4 text-right text-rose-700 ${monthsList[idx] === activeYm ? 'bg-blue-100/60' : ''}">
            ${fmtBRL(t)}
          </td>
        `).join('')}
        <td class="py-3 px-4 text-right text-rose-800">${fmtBRL(grandTotal)}</td>
      </tr>
    `;
  }

  function renderFaturaTable(items, searchQ, selYm, allInstallments) {
    const filtered = (items || [])
      .filter(i => !searchQ || `${i.descricao} ${i.cartao} ${i.categoria} ${i.observacao}`.toLowerCase().includes(searchQ))
      .sort((a, b) => String(b.dataCompra || '').localeCompare(String(a.dataCompra || '')));

    const badge = document.getElementById('ccTableBadge');
    if (badge) badge.textContent = `${filtered.length} item(ns) na fatura`;
    const tbody = document.getElementById('ccFaturaTableBody');
    if (!tbody) return;

    if (filtered.length === 0) {
      if (searchQ && items && items.length > 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="8" class="py-8 px-4 text-center text-slate-500">
              Nenhum lançamento em <strong>${formatYmLabel(selYm)}</strong> corresponde à busca "<strong>${esc(searchQ)}</strong>".
              <button type="button" onclick="PageCartao.clearSearchFilter()" class="ml-2 text-blue-600 font-semibold hover:underline">Limpar busca</button>
            </td>
          </tr>
        `;
        return;
      }

      const otherMonths = Array.from(new Set((allInstallments || []).map(i => i.ym)))
        .filter(ym => ym && ym !== selYm)
        .sort();

      if (otherMonths.length > 0) {
        const btns = otherMonths.slice(0, 6).map(ym =>
          `<button type="button" onclick="PageCartao.selectSpecificMonth('${ym}')" class="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition">${formatYmLabel(ym)}</button>`
        ).join(' ');
        tbody.innerHTML = `
          <tr>
            <td colspan="8" class="py-8 px-4 text-center text-slate-500 space-y-2">
              <div>Nenhum lançamento na fatura de <strong>${formatYmLabel(selYm)}</strong>.</div>
              <div class="flex flex-wrap items-center justify-center gap-1.5">
                <span class="text-xs text-slate-400">Ver faturas com lançamentos:</span>
                ${btns}
                <button type="button" onclick="PageCartao.switchTableMode('compras')" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition">Todas as compras</button>
              </div>
            </td>
          </tr>
        `;
        return;
      }

      if ((state.cartaoCredito || []).length > 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="8" class="py-8 px-4 text-center text-slate-500">
              Nenhum lançamento nesta fatura para os filtros selecionados.
              <button type="button" onclick="PageCartao.switchTableMode('compras')" class="ml-2 text-blue-600 font-semibold hover:underline">Ver todas as compras</button>
            </td>
          </tr>
        `;
        return;
      }

      tbody.innerHTML = `<tr><td colspan="8" class="py-8 text-center text-slate-400">Nenhum lançamento nesta fatura para os filtros selecionados.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(item => {
      let parcBadge;
      if (item.valorParcela < 0 && item.totalParcelas === 1) {
        parcBadge = `<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-xs font-semibold">Desconto / Crédito</span>`;
      } else if (item.payoffMeta) {
        parcBadge = `<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-xs font-semibold" title="Orig: ${item.payoffMeta.origParcelas}x de ${fmtBRL(item.payoffMeta.origTotal / item.payoffMeta.origParcelas)}">${item.parcelaAtual}/${item.totalParcelas} • Baixada (orig. ${item.payoffMeta.origParcelas}x)</span>`;
      } else if (item.totalParcelas > 1) {
        parcBadge = `<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-xs font-semibold">${item.parcelaAtual}/${item.totalParcelas}</span>`;
      } else {
        parcBadge = `<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-xs font-medium">À vista</span>`;
      }

      const actions = [];
      if (item.totalParcelas > 1 && item.valorParcela > 0) {
        actions.push(`<button type="button" onclick="PageCartao.openPayoffModal('${esc(item.parentId)}', '${esc(item.ym)}')" class="text-emerald-700 hover:underline text-xs font-semibold">Baixa</button>`);
      }
      if (item.payoffMeta) {
        actions.push(`<button type="button" onclick="PageCartao.revertPayoff('${esc(item.parentId)}')" class="text-blue-600 hover:underline text-xs font-semibold">Reativar</button>`);
      }
      actions.push(`<button type="button" onclick="PageCartao.deleteCompra('${esc(item.parentId)}')" class="text-rose-600 hover:underline text-xs font-medium">Excluir</button>`);

      return `
        <tr class="hover:bg-slate-50 transition">
          <td class="py-2.5 px-4 whitespace-nowrap text-slate-600">${esc(fmtDate(item.dataCompra))}</td>
          <td class="py-2.5 px-4 font-semibold text-slate-800">${esc(item.cartao)}</td>
          <td class="py-2.5 px-4 text-xs text-slate-600">${esc(item.categoria)}</td>
          <td class="py-2.5 px-4">
            <div class="font-medium text-slate-900">${esc(item.descricao)}</div>
            ${item.observacao ? `<div class="text-[11px] text-slate-400">${esc(item.observacao)}</div>` : ''}
          </td>
          <td class="py-2.5 px-4 text-center whitespace-nowrap">${parcBadge}</td>
          <td class="py-2.5 px-4 text-right font-bold ${item.valorParcela < 0 ? 'text-emerald-700' : 'text-rose-700'}">${fmtBRL(item.valorParcela)}</td>
          <td class="py-2.5 px-4 text-right text-xs ${item.valorTotalCompra < 0 ? 'text-emerald-700' : 'text-slate-500'}">${fmtBRL(item.valorTotalCompra)}</td>
          <td class="py-2.5 px-4 text-center whitespace-nowrap">
            <div class="flex items-center justify-center gap-2.5">${actions.join('')}</div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderComprasTable(selCard, selCat, searchQ) {
    const filtered = [...(state.cartaoCredito || [])]
      .filter(cc => {
        if (!cc || typeof cc !== 'object') return false;
        if (selCard !== 'ALL' && String(cc.cartao || '').trim() !== selCard) return false;
        if (selCat !== 'ALL' && normalizeCardCategoria(cc.categoria) !== selCat) return false;
        if (searchQ) {
          const hay = `${cc.descricao || ''} ${cc.cartao || ''} ${cc.categoria || ''} ${cc.observacao || ''}`.toLowerCase();
          if (!hay.includes(searchQ)) return false;
        }
        return true;
      })
      .sort((a, b) => String(b.dataCompra || '').localeCompare(String(a.dataCompra || '')));

    const badge = document.getElementById('ccTableBadge');
    if (badge) badge.textContent = `${filtered.length} compra(s) registrada(s)`;
    const tbody = document.getElementById('ccComprasTableBody');
    if (!tbody) return;

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="py-8 text-center text-slate-400">Nenhuma compra registrada para os filtros atuais.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(cc => {
      const parc = Math.max(1, parseInt(cc.parcelas, 10) || 1);
      const total = parseBrNumber(cc.valorTotal);
      const unit = parc > 0 ? total / parc : 0;
      const ym = normalizeYearMonth(cc.mesPrimeiraFatura) || normalizeYearMonth(cc.dataCompra);
      const meta = parsePayoffMeta(cc);
      const cleanObs = stripPayoffTag(cc.observacao);

      let planoHtml;
      if (meta) {
        const origUnit = meta.origTotal / meta.origParcelas;
        planoHtml = meta.keptParcelas === 0
          ? `<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-semibold">Quitada (0/${meta.origParcelas})</span><div class="text-[11px] text-slate-400 mt-0.5">Orig: ${meta.origParcelas}x de ${fmtBRL(origUnit)}</div>`
          : `<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-semibold">Baixada (${meta.keptParcelas}/${meta.origParcelas})</span><div class="text-[11px] text-slate-400 mt-0.5">${meta.keptParcelas}x de ${fmtBRL(origUnit)} mantidas</div>`;
      } else {
        planoHtml = `${parc}x de ${fmtBRL(unit)}`;
      }

      const actions = [];
      if (meta) {
        if (meta.keptParcelas > 1) {
          actions.push(`<button type="button" onclick="PageCartao.openPayoffModal('${esc(cc.id)}')" class="text-emerald-700 hover:underline text-xs font-semibold">Baixa</button>`);
        }
        actions.push(`<button type="button" onclick="PageCartao.revertPayoff('${esc(cc.id)}')" class="text-blue-600 hover:underline text-xs font-semibold">Reativar</button>`);
      } else if (parc > 1 && total > 0) {
        actions.push(`<button type="button" onclick="PageCartao.openPayoffModal('${esc(cc.id)}')" class="text-emerald-700 hover:underline text-xs font-semibold">Baixa</button>`);
      }
      actions.push(`<button type="button" onclick="PageCartao.deleteCompra('${esc(cc.id)}')" class="text-rose-600 hover:underline text-xs font-medium">Excluir</button>`);

      return `
        <tr class="hover:bg-slate-50 transition ${meta && meta.keptParcelas === 0 ? 'opacity-70' : ''}">
          <td class="py-2.5 px-4 whitespace-nowrap text-slate-600">${esc(fmtDate(cc.dataCompra))}</td>
          <td class="py-2.5 px-4 font-semibold text-slate-800">${esc(cc.cartao)}</td>
          <td class="py-2.5 px-4 text-xs text-slate-600">${esc(normalizeCardCategoria(cc.categoria))}</td>
          <td class="py-2.5 px-4">
            <div class="font-medium text-slate-900">${esc(cc.descricao)}</div>
            ${cleanObs ? `<div class="text-[11px] text-slate-400">${esc(cleanObs)}</div>` : ''}
          </td>
          <td class="py-2.5 px-4 text-center text-xs font-semibold text-blue-700">${formatYmLabel(ym)}</td>
          <td class="py-2.5 px-4 text-center text-xs text-slate-600">${planoHtml}</td>
          <td class="py-2.5 px-4 text-right font-bold ${total < 0 ? 'text-emerald-700' : 'text-slate-900'}">
            ${fmtBRL(total)}
            ${meta ? `<div class="text-[11px] font-normal text-slate-400 line-through">${fmtBRL(meta.origTotal)}</div>` : ''}
          </td>
          <td class="py-2.5 px-4 text-center whitespace-nowrap">
            <div class="flex items-center justify-center gap-2.5">${actions.join('')}</div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderCharts(allInstallments, monthsList, catTotals) {
    if (typeof Chart === 'undefined') return;
    const palette = ['#2563eb', '#f43f5e', '#f59e0b', '#10b981', '#8b5cf6', '#06b6d4', '#ec4899', '#6366f1', '#14b8a6', '#64748b'];
    const cards = Array.from(new Set(allInstallments.map(i => i.cartao))).sort();

    if (charts.projecao) charts.projecao.destroy();
    charts.projecao = new Chart(document.getElementById('chartCcProjecao'), {
      type: 'bar',
      data: {
        labels: monthsList.map(formatYmLabel),
        datasets: cards.map((cardName, idx) => ({
          label: cardName,
          data: monthsList.map(ym =>
            Number(
              allInstallments
                .filter(i => i.cartao === cardName && i.ym === ym)
                .reduce((a, b) => a + b.valorParcela, 0)
                .toFixed(2)
            )
          ),
          backgroundColor: palette[idx % palette.length]
        }))
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { x: { stacked: true }, y: { stacked: true } }
      }
    });

    const sortedCats = Object.entries(catTotals).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    if (charts.categorias) charts.categorias.destroy();
    charts.categorias = new Chart(document.getElementById('chartCcCategorias'), {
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
  }

  function openImportModal() {
    document.getElementById('ccGeminiApiKeyInput').value = AppAI.getApiKey();
    const activeYm = document.getElementById('ccFilterMonth').value || getCurrentLocalYm();
    document.getElementById('ccImportFirstMonth').value = activeYm;

    const selCard = document.getElementById('ccFilterCard').value;
    if (selCard && selCard !== 'ALL') {
      document.getElementById('ccImportCardHint').value = selCard;
    }

    document.getElementById('ccImportStatusBanner').classList.add('hidden');
    const modal = document.getElementById('ccImportModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeImportModal() {
    const modal = document.getElementById('ccImportModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function saveGeminiKey() {
    const val = document.getElementById('ccGeminiApiKeyInput').value;
    const saved = AppAI.saveApiKey(val);
    showImportBanner(saved ? 'Chave API salva neste navegador.' : 'Chave API removida.', saved ? 'success' : 'info');
  }

  function showImportBanner(msg, type = 'info') {
    const el = document.getElementById('ccImportStatusBanner');
    el.classList.remove('hidden', 'bg-blue-50', 'text-blue-800', 'bg-emerald-50', 'text-emerald-800', 'bg-rose-50', 'text-rose-800');
    if (type === 'success') el.classList.add('bg-emerald-50', 'text-emerald-800');
    else if (type === 'error') el.classList.add('bg-rose-50', 'text-rose-800');
    else el.classList.add('bg-blue-50', 'text-blue-800');
    el.textContent = msg;
  }

  function parseInstallmentFromDesc(desc) {
    const m = String(desc || '').match(/(?:parcela\s*)?(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\b/i);
    if (!m) return { current: 1, total: 1, remaining: 1 };
    const cur = parseInt(m[1], 10);
    const tot = parseInt(m[2], 10);
    if (cur >= 1 && tot >= cur && tot <= 48) {
      return { current: cur, total: tot, remaining: tot - cur + 1 };
    }
    return { current: 1, total: 1, remaining: 1 };
  }

  // Ignora apenas linhas de pagamento da fatura anterior / saldos e valores zerados.
  // Estornos, descontos, cashback e créditos (valores NEGATIVOS) são mantidos.
  function isIgnoredBillCredit(desc, amount) {
    const norm = String(desc || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const isPaymentLine = [
      'pagamento recebido',
      'pagamento efetuado',
      'pagamento de fatura',
      'pagamento da fatura',
      'pagamento on line',
      'pagamento online',
      'pgto fatura',
      'pgto. fatura',
      'saldo anterior',
      'fatura anterior',
      'total da fatura',
      'total a pagar'
    ].some(term => norm.includes(term));
    if (isPaymentLine) return true;
    return !isFinite(amount) || Math.abs(amount) < 0.005;
  }

  function isDuplicateCardEntry(item) {
    const totalCalculado = Number((item.valorParcela * item.parcelasRestantes).toFixed(2));
    return (state.cartaoCredito || []).some(existing =>
      existing.dataCompra === item.dataCompra &&
      String(existing.cartao || '').toLowerCase() === String(item.cartao || '').toLowerCase() &&
      normalizeYearMonth(existing.mesPrimeiraFatura) === normalizeYearMonth(item.mesPrimeiraFatura) &&
      Math.abs(parseBrNumber(existing.valorTotal) - totalCalculado) < 0.05 &&
      String(existing.descricao || '').toLowerCase().trim() === String(item.descricao || '').toLowerCase().trim()
    );
  }

  function handleDirectCsvUpload(event) {
    if (typeof XLSX === 'undefined') {
      showImportBanner('Biblioteca de planilhas indisponível. Verifique sua conexão.', 'error');
      return;
    }
    const file = event.target.files[0];
    if (!file) return;

    const defaultCard = document.getElementById('ccImportCardHint').value.trim() || 'Nubank';
    const defaultYm   = normalizeYearMonth(document.getElementById('ccImportFirstMonth').value) || getCurrentLocalYm();

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        const extracted = [];
        ccStagingExpectedTotal = null;

        wb.SheetNames.forEach(sheetName => {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' });
          rows.forEach(r => {
            const findCol = (terms) => {
              const k = Object.keys(r).find(key => terms.some(t => key.toLowerCase().includes(t)));
              return k ? r[k] : '';
            };

            const dt = parseBrDate(findCol(['date', 'data']));
            const desc = String(findCol(['title', 'descri', 'estabelecimento', 'lancamento', 'lançamento'])).trim();
            const val = parseBrNumber(findCol(['amount', 'valor', 'total']));
            const rawCat = String(findCol(['category', 'categoria'])).trim();

            if (!dt || !desc || isIgnoredBillCredit(desc, val)) return;

            const parcInfo = parseInstallmentFromDesc(desc);
            extracted.push({
              dataCompra: dt,
              cartao: defaultCard,
              categoria: normalizeCardCategoria(rawCat),
              descricao: desc,
              valorParcela: Number(val.toFixed(2)),
              parcelasRestantes: parcInfo.remaining,
              mesPrimeiraFatura: defaultYm,
              observacao: parcInfo.total > 1 ? `Importado na parc. ${parcInfo.current}/${parcInfo.total}` : (val < 0 ? 'Desconto/crédito via CSV' : 'Fatura CSV')
            });
          });
        });

        if (extracted.length === 0) {
          showImportBanner('Nenhuma compra válida encontrada neste CSV. Tente enviar o PDF ou arquivo pela IA ao lado.', 'error');
          return;
        }

        populateStagingTable(extracted, `Leitura direta concluída: ${extracted.length} compra(s) identificada(s).`);
      } catch (err) {
        showImportBanner('Erro ao processar CSV/Excel: ' + err.message, 'error');
      }
    };
    reader.readAsArrayBuffer(file);
    event.target.value = '';
  }

  async function runAiExtraction() {
    const apiKey = document.getElementById('ccGeminiApiKeyInput').value.trim() || AppAI.getApiKey();
    if (!apiKey) {
      showImportBanner('Informe sua chave API gratuita do Google AI Studio antes de analisar.', 'error');
      return;
    }
    AppAI.saveApiKey(apiKey);

    const fileInput = document.getElementById('ccAiFileInput');
    const textPrompt = document.getElementById('ccAiTextPrompt').value.trim();
    const cardHint = document.getElementById('ccImportCardHint').value.trim() || 'Cartão de Crédito';
    const invoiceYm = normalizeYearMonth(document.getElementById('ccImportFirstMonth').value) || getCurrentLocalYm();
    const file = fileInput.files[0];

    if (!file && !textPrompt) {
      showImportBanner('Envie o PDF/imagem da fatura ou cole os lançamentos para a IA analisar.', 'error');
      return;
    }

    const btn = document.getElementById('btnRunCcAiExtract');
    btn.disabled = true;
    btn.innerHTML = '<span>⏳</span> A IA está lendo a fatura...';
    showImportBanner('Extraindo compras, categorias e parcelas da fatura...', 'info');

    try {
      const systemInstruction = `Você é um especialista em leitura de faturas de cartão de crédito no Brasil (Nubank, Itaú, Inter, XP, Banco do Brasil).
Analise a fatura fornecida e extraia TODAS as compras e cobranças do período.

Regras obrigatórias:
1. Ignore SOMENTE linhas de "Pagamento recebido", "Pagamento efetuado", "Saldo anterior" ou o pagamento da fatura anterior.
   NÃO ignore descontos, estornos, cancelamentos, reembolsos, cashback, créditos promocionais ou ajustes a favor do cliente: eles ABATEM o valor da fatura e devem ser retornados com "valorParcela" NEGATIVO (ex: -35.90).
   Compras e cobranças (inclusive juros, IOF, multa, anuidade e seguros) continuam POSITIVAS.
2. Converta todas as datas de compra para o formato ISO YYYY-MM-DD.
3. Para "categoria", use EXCLUSIVAMENTE uma destas opções exatas:
   "Supermercado", "Alimentação", "Trabalho", "Compras", "Lazer", "Transporte", "Moradia", "Saúde / Farmácia", "Assinaturas / Serviços", "Outros".
   - Restaurantes, lanches, padarias, cafés e delivery de comida = "Alimentação".
   - Ferramentas, cursos, materiais, despesas profissionais e reembolsáveis = "Trabalho".
4. Parcelamentos:
   - Se a compra for à vista, retorne "parcelaAtual": 1 e "totalParcelas": 1.
   - Se a descrição indicar parcela (ex: "LOJA XYZ 03/10" ou "Parcela 3 de 10"), retorne "parcelaAtual": 3 e "totalParcelas": 10, e em "valorParcela" coloque o valor DESTA parcela cobrada na fatura.
5. Em "cartao", identifique o emissor do cartão (ou use "${cardHint}").
6. Use número JSON com sinal (ex: -35.90), sem símbolo de moeda e com ponto decimal. Se houver, informe também "totalFatura": o valor total a pagar impresso na fatura (já com os descontos), para conferência. Sem esse dado, use null.
7. Retorne EXCLUSIVAMENTE um JSON válido com esta estrutura exata:
{
  "totalFatura": 1234.56,
  "compras": [
    {
      "dataCompra": "YYYY-MM-DD",
      "cartao": "${cardHint}",
      "categoria": "Supermercado",
      "descricao": "Supermercado Angeloni",
      "valorParcela": 185.40,
      "parcelaAtual": 1,
      "totalParcelas": 1
    },
    {
      "dataCompra": "YYYY-MM-DD",
      "cartao": "${cardHint}",
      "categoria": "Compras",
      "descricao": "Estorno Loja XYZ",
      "valorParcela": -35.90,
      "parcelaAtual": 1,
      "totalParcelas": 1
    }
  ]
}`;

      const parts = [{ text: systemInstruction }];
      if (textPrompt) parts.push({ text: `Texto da fatura informado:\n${textPrompt}` });
      if (file) {
        const filePart = await AppAI.buildFilePart(file);
        if (filePart) parts.push(filePart);
      }

      const parsed = await AppAI.callGeminiJson(apiKey, parts, (msg) => showImportBanner(msg, 'info'));

      const extracted = [];
      (parsed.compras || []).forEach(c => {
        const dt = parseBrDate(c.dataCompra);
        const valParc = parseBrNumber(c.valorParcela);
        const desc = String(c.descricao || '').trim();
        if (!dt || !desc || isIgnoredBillCredit(desc, valParc)) return;

        const cur = Math.max(1, parseInt(c.parcelaAtual, 10) || 1);
        const tot = Math.max(cur, parseInt(c.totalParcelas, 10) || 1);
        const remaining = tot - cur + 1;

        extracted.push({
          dataCompra: dt,
          cartao: String(c.cartao || cardHint).trim(),
          categoria: normalizeCardCategoria(c.categoria),
          descricao: desc,
          valorParcela: Number(valParc.toFixed(2)),
          parcelasRestantes: remaining,
          mesPrimeiraFatura: invoiceYm,
          observacao: tot > 1 ? `Importado na parc. ${cur}/${tot}` : (valParc < 0 ? 'Desconto/crédito via IA' : 'Fatura via IA')
        });
      });

      const totalFaturaLido = parsed.totalFatura === null || parsed.totalFatura === undefined || parsed.totalFatura === ''
        ? null
        : parseBrNumber(parsed.totalFatura);
      ccStagingExpectedTotal = totalFaturaLido && totalFaturaLido !== 0 ? totalFaturaLido : null;

      if (extracted.length === 0) {
        showImportBanner('A IA leu o documento, mas não encontrou compras válidas.', 'error');
        return;
      }

      fileInput.value = '';
      populateStagingTable(extracted, `IA extraiu ${extracted.length} compra(s) da fatura. Revise os campos abaixo antes de confirmar.`);
    } catch (err) {
      showImportBanner('Falha ao consultar a IA: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<span>✨</span> Extrair Compras e Parcelas da Fatura com IA';
    }
  }

  function populateStagingTable(items, bannerMsg) {
    ccStagingItems = items.map((item, idx) => {
      const isDup = isDuplicateCardEntry(item);
      return { ...item, _idx: idx, isDuplicate: isDup, selected: !isDup };
    });

    showImportBanner(bannerMsg, 'success');
    document.getElementById('ccStagingContainer').classList.remove('hidden');

    renderStagingRows();
    updateStagingSummary();
  }

  function updateStagingSummary() {
    const el = document.getElementById('ccStagingSummaryText');
    if (!el) return;
    const novos = ccStagingItems.filter(i => !i.isDuplicate).length;
    const dups  = ccStagingItems.filter(i => i.isDuplicate).length;
    const sel   = ccStagingItems.filter(i => i.selected);
    const liquido = sel.reduce((a, i) => a + parseBrNumber(i.valorParcela), 0);
    const descontos = sel.reduce((a, i) => a + Math.min(0, parseBrNumber(i.valorParcela)), 0);

    let txt = `${novos} nova(s) • ${dups} já existente(s) desmarcado(s) automaticamente. ` +
      `Selecionadas: ${sel.length} • Total líquido da fatura: ${fmtBRL(liquido)}`;
    if (descontos < 0) txt += ` (já abatendo ${fmtBRL(Math.abs(descontos))} em descontos/estornos)`;

    if (ccStagingExpectedTotal !== null) {
      const diff = Number((liquido - ccStagingExpectedTotal).toFixed(2));
      txt += Math.abs(diff) < 0.05
        ? ` • ✓ Confere com o total lido na fatura (${fmtBRL(ccStagingExpectedTotal)}).`
        : ` • ⚠ Total lido na fatura: ${fmtBRL(ccStagingExpectedTotal)} (diferença de ${fmtBRL(diff)} — confira descontos e linhas faltantes).`;
    }
    el.textContent = txt;
  }

  function updateStagingField(idx, field, value) {
    if (!ccStagingItems[idx]) return;
    ccStagingItems[idx][field] = value;
    if (field === 'selected' || field === 'valorParcela') updateStagingSummary();
  }

  function renderStagingRows() {
    const tbody = document.getElementById('ccStagingTableBody');
    tbody.innerHTML = ccStagingItems.map((item, idx) => {
      const catOptions = CARTAO_CATEGORIAS
        .map(cat => `<option value="${esc(cat)}" ${cat === item.categoria ? 'selected' : ''}>${esc(cat)}</option>`)
        .join('');

      return `
        <tr class="${item.isDuplicate ? 'bg-amber-50/40 text-slate-400' : 'hover:bg-slate-50'}">
          <td class="py-2 px-3 text-center">
            <input type="checkbox" ${item.selected ? 'checked' : ''} onchange="PageCartao.updateStagingField(${idx}, 'selected', this.checked)" class="rounded border-slate-300 text-indigo-600" />
          </td>
          <td class="py-2 px-3 whitespace-nowrap">${esc(fmtDate(item.dataCompra))}</td>
          <td class="py-2 px-3">
            <input type="text" value="${esc(item.cartao)}" onchange="PageCartao.updateStagingField(${idx}, 'cartao', this.value)"
              class="w-24 rounded border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-800" />
          </td>
          <td class="py-2 px-3">
            <select onchange="PageCartao.updateStagingField(${idx}, 'categoria', this.value)"
              class="w-40 rounded border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-800">
              ${catOptions}
            </select>
          </td>
          <td class="py-2 px-3">
            <input type="text" value="${esc(item.descricao)}" oninput="PageCartao.updateStagingField(${idx}, 'descricao', this.value)"
              class="w-full min-w-[170px] rounded border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-800" />
          </td>
          <td class="py-2 px-3 text-right">
            <input type="number" step="0.01" value="${Number(item.valorParcela).toFixed(2)}"
              title="Use valor negativo para desconto, estorno ou crédito"
              onchange="PageCartao.updateStagingField(${idx}, 'valorParcela', Number(this.value) || 0); this.classList.toggle('text-emerald-700', Number(this.value) < 0); this.classList.toggle('text-rose-700', Number(this.value) >= 0)"
              class="w-24 text-right rounded border border-slate-200 bg-white px-2 py-0.5 text-xs font-bold ${Number(item.valorParcela) < 0 ? 'text-emerald-700' : 'text-rose-700'}" />
          </td>
          <td class="py-2 px-3 text-center">
            <input type="number" step="1" min="1" max="48" value="${item.parcelasRestantes}"
              onchange="PageCartao.updateStagingField(${idx}, 'parcelasRestantes', Math.max(1, parseInt(this.value, 10) || 1))"
              class="w-16 text-center rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs font-semibold text-slate-800" />
          </td>
          <td class="py-2 px-3 text-center">
            <input type="month" value="${normalizeYearMonth(item.mesPrimeiraFatura)}"
              onchange="PageCartao.updateStagingField(${idx}, 'mesPrimeiraFatura', this.value)"
              class="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs text-slate-800" />
          </td>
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
    ccStagingItems.forEach(i => { i.selected = checked; });
    renderStagingRows();
    updateStagingSummary();
  }

  function confirmStagingImport() {
    const selected = ccStagingItems.filter(i => i.selected);
    if (selected.length === 0) {
      alert('Marque pelo menos uma compra para importar.');
      return;
    }

    const fallbackYm = normalizeYearMonth(document.getElementById('ccFilterMonth')?.value) || getCurrentLocalYm();
    let added = 0;
    let skippedZero = 0;

    selected.forEach(item => {
      const parcRestantes = Math.max(1, parseInt(item.parcelasRestantes, 10) || 1);
      const valParcela = parseBrNumber(item.valorParcela);
      if (valParcela === 0) { skippedZero++; return; }
      const valorTotal = Number((valParcela * parcRestantes).toFixed(2));
      const mesYm = normalizeYearMonth(item.mesPrimeiraFatura) || normalizeYearMonth(item.dataCompra) || fallbackYm;

      state.cartaoCredito.push({
        id: generateId('CC'),
        dataCompra: parseBrDate(item.dataCompra) || item.dataCompra,
        cartao: String(item.cartao || 'Cartão').trim(),
        categoria: normalizeCardCategoria(item.categoria),
        descricao: String(item.descricao || '').trim() || 'Compra no Cartão',
        valorTotal,
        parcelas: parcRestantes,
        mesPrimeiraFatura: mesYm,
        observacao: item.observacao || ''
      });
      added++;
    });

    ccStagingItems = [];
    ccStagingExpectedTotal = null;
    document.getElementById('ccStagingContainer').classList.add('hidden');
    closeImportModal();

    saveState();
    if (window.AppSync && typeof AppSync.markDirty === 'function') AppSync.markDirty('cartaoCredito');
    renderAll();
    alert(`${added} lançamento(s) incluído(s) localmente!` +
      (skippedZero ? ` (${skippedZero} com valor zero foram ignorados.)` : '') +
      ` Clique em "Sincronizar Agora" quando quiser gravar na planilha.`);
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    shiftFilterMonth,
    setFilterCurrentMonth,
    selectSpecificMonth,
    clearSearchFilter,
    syncDefaultFirstInvoice,
    updateInstallmentPreview,
    switchTableMode,
    handleAddCompra,
    deleteCompra,
    openPayoffModal,
    closePayoffModal,
    updatePayoffPreview,
    confirmPayoff,
    revertPayoff,
    renderAll,
    openImportModal,
    closeImportModal,
    saveGeminiKey,
    handleDirectCsvUpload,
    runAiExtraction,
    updateStagingField,
    toggleAllStaging,
    confirmStagingImport
  };
})();
