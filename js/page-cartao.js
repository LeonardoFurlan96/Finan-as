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
      if (total <= 0 || !/^\d{4}-\d{2}$/.test(startYm)) return;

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

    if (total <= 0) {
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

    if (!isFinite(valorTotal) || valorTotal <= 0) {
      alert('Informe um valor total maior que zero.');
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
    const tag = `[Baixa antecipada — orig: ${payoffTarget.origParcelas}x / total: ${pay
