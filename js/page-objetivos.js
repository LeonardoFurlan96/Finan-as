// js/page-objetivos.js
window.PageObjetivos = (() => {
  const { fmtBRL, fmtDate, escapeHtmlAttr, parseBrNumber } = window.AppCore;

  let selectedGoalId = null;
  let charts = {
    projecao: null,
    classes: null
  };

  function parseFlexibleAmount(rawVal) {
    if (typeof rawVal === 'number') return isFinite(rawVal) ? rawVal : 0;
    const cleaned = String(rawVal || '').replace(/[R$US$\s]/g, '').trim();
    if (!cleaned) return 0;
    // Trata números digitados apenas com ponto de milhar brasileiro (ex: "60.000" ou "1.250.000")
    if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      return Number(cleaned.replace(/\./g, '')) || 0;
    }
    return parseBrNumber(cleaned);
  }

  function formatDecimalInput(val, decimals = 2) {
    const num = Number(val);
    if (!isFinite(num)) return '';
    return num.toLocaleString('pt-BR', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function formatFieldOnBlur(inputEl, decimals = 2) {
    if (!inputEl) return;
    const raw = String(inputEl.value || '').trim();
    if (!raw) return;
    const parsed = parseFlexibleAmount(raw);
    if (isFinite(parsed) && parsed >= 0) {
      inputEl.value = formatDecimalInput(parsed, decimals);
    }
  }

  function init() {
    AppLayout.init('objetivos');
    CalcObjetivos.ensureStateStructures();

    window.onPageDataUpdated = () => renderAll();
    renderAll();
  }

  function selectGoal(id) {
    selectedGoalId = String(id);
    renderAll();
  }

  function openGoalModal(goalToEdit = null) {
    document.getElementById('goalEditId').value = goalToEdit ? goalToEdit.id : '';
    document.getElementById('goalModalTitle').textContent = goalToEdit
      ? `✏️ Editar Objetivo: ${goalToEdit.nome}`
      : '🎯 Cadastrar Novo Objetivo';

    document.getElementById('goalIcone').value = goalToEdit?.icone || '🎯';
    document.getElementById('goalNome').value = goalToEdit?.nome || '';
    document.getElementById('goalDataAlvo').value = goalToEdit?.dataAlvo || '2030-12-31';
    document.getElementById('goalValorAlvo').value = goalToEdit ? formatDecimalInput(goalToEdit.valorAlvo, 2) : '';
    document.getElementById('goalAporteMensal').value = goalToEdit ? formatDecimalInput(goalToEdit.aporteMensal, 2) : '500,00';
    document.getElementById('goalTaxaAnual').value = goalToEdit ? formatDecimalInput(goalToEdit.taxaAnualPct, 2) : '10,00';
    document.getElementById('goalObs').value = goalToEdit?.observacao || '';

    const modal = document.getElementById('goalFormModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeGoalModal() {
    const modal = document.getElementById('goalFormModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function handleSaveGoal(e) {
    e.preventDefault();

    const valorAlvo = parseFlexibleAmount(document.getElementById('goalValorAlvo').value);
    const aporteMensal = Math.max(0, parseFlexibleAmount(document.getElementById('goalAporteMensal').value));
    const taxaAnualPct = Math.max(0, parseFlexibleAmount(document.getElementById('goalTaxaAnual').value));

    if (valorAlvo <= 0) {
      alert('Informe um Valor da Meta válido maior que zero.');
      document.getElementById('goalValorAlvo').focus();
      return;
    }

    const saved = CalcObjetivos.saveObjetivo({
      id: document.getElementById('goalEditId').value || null,
      icone: document.getElementById('goalIcone').value,
      nome: document.getElementById('goalNome').value,
      dataAlvo: document.getElementById('goalDataAlvo').value,
      valorAlvo,
      aporteMensal,
      taxaAnualPct,
      observacao: document.getElementById('goalObs').value
    });

    selectedGoalId = saved.id;
    closeGoalModal();
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function editSelectedGoal() {
    const goal = CalcObjetivos.getObjetivoById(selectedGoalId);
    if (goal) openGoalModal(goal);
  }

  function deleteSelectedGoal() {
    const goal = CalcObjetivos.getObjetivoById(selectedGoalId);
    if (!goal) return;
    if (!confirm(`Excluir o objetivo "${goal.nome}"? Os investimentos vinculados voltarão para a Carteira Geral.`)) {
      return;
    }
    CalcObjetivos.deleteObjetivo(goal.id);
    selectedGoalId = null;
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function handleUnlink(classe, refId) {
    if (!confirm('Desvincular este investimento do objetivo? Ele voltará para a Carteira Geral.')) return;
    CalcObjetivos.unlinkInvestment(classe, refId);
    renderAll();
    if (window.AppSync) AppSync.syncWithGoogleSheets('merge');
  }

  function renderAll() {
    const objetivos = CalcObjetivos.getObjetivos();
    const gridEl = document.getElementById('objCardsGrid');
    const detailEl = document.getElementById('objDetailSection');

    if (objetivos.length === 0) {
      gridEl.innerHTML = `
        <div class="col-span-full bg-white border-2 border-dashed border-slate-300 rounded-2xl p-10 text-center space-y-3">
          <div class="text-4xl">🎯</div>
          <h3 class="text-base font-bold text-slate-800">Nenhum objetivo cadastrado ainda</h3>
          <p class="text-xs text-slate-500 max-w-md mx-auto">
            Crie seu primeiro objetivo (ex: Faculdade, Viagem, Troca de Carro, Reserva). Depois, ele aparecerá automaticamente nas abas Renda Fixa, Ações B3 e Dólar para você vincular seus investimentos.
          </p>
          <button type="button" onclick="PageObjetivos.openGoalModal()"
            class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm">
            + Cadastrar Primeiro Objetivo
          </button>
        </div>
      `;
      detailEl.classList.add('hidden');
      return;
    }

    if (!selectedGoalId || !objetivos.some(o => String(o.id) === String(selectedGoalId))) {
      selectedGoalId = String(objetivos[0].id);
    }

    gridEl.innerHTML = objetivos.map(obj => {
      const pf = CalcObjetivos.getPortfolioForObjetivo(obj.id);
      const pct = obj.valorAlvo > 0 ? (pf.totalAcumuladoBRL / obj.valorAlvo) * 100 : 0;
      const isSelected = String(obj.id) === String(selectedGoalId);
      const safeId = escapeHtmlAttr(obj.id);
      const safeNome = escapeHtmlAttr(obj.nome);

      return `
        <div onclick="PageObjetivos.selectGoal('${safeId}')"
          class="cursor-pointer rounded-xl p-4 border-2 transition shadow-sm ${
            isSelected
              ? 'bg-blue-50/40 border-blue-600 ring-2 ring-blue-100'
              : 'bg-white border-slate-200 hover:border-blue-300'
          }">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2.5">
              <span class="text-2xl">${obj.icone || '🎯'}</span>
              <div>
                <h3 class="text-sm font-bold text-slate-900">${safeNome}</h3>
                <p class="text-[11px] text-slate-500">Alvo: ${fmtDate(obj.dataAlvo)}</p>
              </div>
            </div>
            <span class="text-xs font-bold px-2 py-0.5 rounded-full ${
              pct >= 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
            }">${pct.toFixed(1).replace('.', ',')}%</span>
          </div>

          <div class="mt-3">
            <div class="flex justify-between text-xs mb-1">
              <span class="font-bold text-emerald-700">${fmtBRL(pf.totalAcumuladoBRL)}</span>
              <span class="text-slate-500">de ${fmtBRL(obj.valorAlvo)}</span>
            </div>
            <div class="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
              <div class="bg-emerald-500 h-2 rounded-full transition-all" style="width: ${Math.min(100, Math.max(0, pct))}%"></div>
            </div>
          </div>

          <div class="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>${pf.items.length} ativo(s) vinculado(s)</span>
            <span class="font-semibold text-blue-600">${isSelected ? 'Visualizando &bull;' : 'Ver detalhes &rarr;'}</span>
          </div>
        </div>
      `;
    }).join('');

    renderSelectedGoalDetails();
  }

  function renderSelectedGoalDetails() {
    const goal = CalcObjetivos.getObjetivoById(selectedGoalId);
    const detailEl = document.getElementById('objDetailSection');
    if (!goal) {
      detailEl.classList.add('hidden');
      return;
    }

    detailEl.classList.remove('hidden');

    const pf = CalcObjetivos.getPortfolioForObjetivo(goal.id);
    const meses = CalcObjetivos.monthsUntil(goal.dataAlvo);
    const sim = CalcObjetivos.simulateGrowth(pf.totalAcumuladoBRL, goal.aporteMensal, goal.taxaAnualPct, meses);
    const aporteIdeal = CalcObjetivos.requiredMonthlyContribution(
      pf.totalAcumuladoBRL,
      goal.valorAlvo,
      goal.taxaAnualPct,
      Math.max(1, meses)
    );

    document.getElementById('detObjIcone').textContent = goal.icone || '🎯';
    document.getElementById('detObjNome').textContent = goal.nome;
    document.getElementById('detObjSub').textContent =
      `Data-alvo: ${fmtDate(goal.dataAlvo)} (${meses} meses) • Meta: ${fmtBRL(goal.valorAlvo)}${goal.observacao ? ` • ${goal.observacao}` : ''}`;

    document.getElementById('detKpiAcumulado').textContent = fmtBRL(pf.totalAcumuladoBRL);
    document.getElementById('detKpiBreakdown').textContent =
      `RF: ${fmtBRL(pf.totalRfBRL)} • B3: ${fmtBRL(pf.totalB3BRL)} • Dólar: ${fmtBRL(pf.totalDolarBRL)}`;

    const pctMeta = goal.valorAlvo > 0 ? (pf.totalAcumuladoBRL / goal.valorAlvo) * 100 : 0;
    document.getElementById('detKpiProgressoPct').textContent = `${pctMeta.toFixed(1).replace('.', ',')}%`;
    document.getElementById('detKpiProgressBar').style.width = `${Math.min(100, Math.max(0, pctMeta))}%`;

    document.getElementById('detKpiProjetado').textContent = fmtBRL(sim.finalSaldo);
    document.getElementById('detKpiProjetadoSub').textContent =
      `Aporte de ${fmtBRL(goal.aporteMensal)}/mês a ${String(goal.taxaAnualPct).replace('.', ',')}% a.a.`;

    document.getElementById('detKpiAporteIdeal').textContent = fmtBRL(aporteIdeal);
    const diff = goal.aporteMensal - aporteIdeal;
    const badgeEl = document.getElementById('detObjStatusBadge');

    if (pctMeta >= 100) {
      document.getElementById('detKpiAporteIdealSub').textContent = 'Meta já atingida!';
      badgeEl.textContent = '🏆 Meta Concluída';
      badgeEl.className = 'text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800';
    } else if (diff >= 0) {
      document.getElementById('detKpiAporteIdealSub').textContent = `Folga de +${fmtBRL(diff)}/mês`;
      badgeEl.textContent = '✅ No ritmo da meta';
      badgeEl.className = 'text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800';
    } else {
      document.getElementById('detKpiAporteIdealSub').textContent = `Faltam ${fmtBRL(Math.abs(diff))}/mês`;
      badgeEl.textContent = '⚠️ Abaixo do aporte ideal';
      badgeEl.className = 'text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900';
    }

    document.getElementById('detChartSummary').textContent =
      `Total Aportado: ${fmtBRL(sim.finalAportado)} • Juros Compostos: ${fmtBRL(sim.finalJuros)}`;

    renderCharts(pf, sim, goal);
    renderLinkedTable(pf.items);
  }

  function renderCharts(pf, sim, goal) {
    if (typeof Chart === 'undefined') return;

    const rawTimeline = sim.timeline || [];
    const step = rawTimeline.length > 48 ? 12 : (rawTimeline.length > 24 ? 6 : 1);
    const sampled = rawTimeline.filter((_, idx) => idx === 0 || idx === rawTimeline.length - 1 || idx % step === 0);

    if (charts.projecao) charts.projecao.destroy();
    charts.projecao = new Chart(document.getElementById('chartObjProjecao'), {
      type: 'line',
      data: {
        labels: sampled.map(p => p.label),
        datasets: [
          {
            label: 'Saldo Projetado (R$)',
            data: sampled.map(p => p.saldoProjetado),
            borderColor: '#10b981',
            backgroundColor: 'rgba(16, 185, 129, 0.12)',
            fill: true,
            tension: 0.25,
            borderWidth: 2.5
          },
          {
            label: 'Total Aportado (R$)',
            data: sampled.map(p => p.totalAportado),
            borderColor: '#2563eb',
            backgroundColor: 'transparent',
            tension: 0.1,
            borderWidth: 2
          },
          {
            label: 'Meta (R$)',
            data: sampled.map(() => goal.valorAlvo),
            borderColor: '#f59e0b',
            borderDash: [6, 4],
            pointRadius: 0,
            fill: false,
            borderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false }
      }
    });

    if (charts.classes) charts.classes.destroy();
    charts.classes = new Chart(document.getElementById('chartObjClasses'), {
      type: 'doughnut',
      data: {
        labels: ['Renda Fixa', 'Ações B3', 'Dólar'],
        datasets: [{
          data: [
            Number(pf.totalRfBRL.toFixed(2)),
            Number(pf.totalB3BRL.toFixed(2)),
            Number(pf.totalDolarBRL.toFixed(2))
          ],
          backgroundColor: ['#2563eb', '#10b981', '#f59e0b']
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom' } }
      }
    });
  }

  function renderLinkedTable(items) {
    document.getElementById('detLinkedCount').textContent = `${items.length} ativo(s)`;
    const tbody = document.getElementById('detLinkedTableBody');

    if (items.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="py-8 text-center text-slate-400">
            Nenhum ativo vinculado a este objetivo ainda. Vá até Renda Fixa, Ações B3 ou Dólar e selecione este objetivo.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = items.map(item => `
      <tr class="hover:bg-slate-50 transition">
        <td class="py-3 px-4 text-xs font-bold text-slate-700">${escapeHtmlAttr(item.classeLabel)}</td>
        <td class="py-3 px-4 font-bold text-slate-900">${escapeHtmlAttr(item.nome)}</td>
        <td class="py-3 px-4 text-xs text-slate-500">${escapeHtmlAttr(item.subtitulo)}</td>
        <td class="py-3 px-4 text-right text-slate-600">${fmtBRL(item.valorAplicadoBRL)}</td>
        <td class="py-3 px-4 text-right font-bold text-emerald-700">${fmtBRL(item.valorAtualBRL)}</td>
        <td class="py-3 px-4 text-center">
          <button type="button" onclick="PageObjetivos.handleUnlink('${escapeHtmlAttr(item.classe)}', '${escapeHtmlAttr(item.refId)}')"
            class="text-xs font-semibold text-rose-600 hover:underline">
            Desvincular
          </button>
        </td>
      </tr>
    `).join('');
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    selectGoal,
    openGoalModal,
    closeGoalModal,
    handleSaveGoal,
    editSelectedGoal,
    deleteSelectedGoal,
    handleUnlink,
    formatFieldOnBlur
  };
})();