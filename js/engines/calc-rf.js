// js/engines/calc-rf.js
window.CalcRF = (() => {
  const EXEMPT_TYPES = ['LCI', 'LCA', 'CRI', 'CRA', 'DEBENTURE_INCENTIVADA'];

  function normalizeIsoDate(rawDate) {
    if (!rawDate) return '';
    if (window.AppCore && typeof window.AppCore.parseBrDate === 'function') {
      const parsed = window.AppCore.parseBrDate(rawDate);
      if (parsed) return parsed;
    }
    const str = String(rawDate).trim();
    const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    const brMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (brMatch) {
      return `${brMatch[3]}-${brMatch[2].padStart(2, '0')}-${brMatch[1].padStart(2, '0')}`;
    }
    return '';
  }

  function parseNum(rawVal) {
    if (typeof rawVal === 'number') return isFinite(rawVal) ? rawVal : 0;
    if (window.AppCore && typeof window.AppCore.parseBrNumber === 'function') {
      return window.AppCore.parseBrNumber(rawVal);
    }
    const cleaned = String(rawVal || '')
      .replace(/[R$\s]/g, '')
      .replace(/\.(?=\d{3}(?:,|$))/g, '')
      .replace(',', '.');
    const num = Number(cleaned);
    return isFinite(num) ? num : 0;
  }

  function diffDays(startRaw, endRaw) {
    const startIso = normalizeIsoDate(startRaw);
    const endIso = normalizeIsoDate(endRaw);
    if (!startIso || !endIso) return 0;
    const d1 = new Date(`${startIso}T12:00:00`);
    const d2 = new Date(`${endIso}T12:00:00`);
    if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return 0;
    return Math.floor((d2.getTime() - d1.getTime()) / 86400000);
  }

  function isTaxExempt(tipoTitulo) {
    const norm = String(tipoTitulo || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_');
    return EXEMPT_TYPES.some(ex => norm.includes(ex));
  }

  function evaluateTitle(item, refDateIso = new Date().toISOString().split('T')[0]) {
    const dataAplicacao = normalizeIsoDate(item.dataAplicacao) || item.dataAplicacao || '';
    const vencimento = normalizeIsoDate(item.vencimento) || '';

    const valorAplicado = parseNum(item.valorAplicado);
    const rawBruto = parseNum(item.valorAtualBruto);
    const valorAtualBruto = rawBruto > 0 ? rawBruto : valorAplicado;

    let impostos = Math.max(0, parseNum(item.impostos));
    const rawLiquido = item.valorLiquido !== undefined && item.valorLiquido !== null && item.valorLiquido !== ''
      ? parseNum(item.valorLiquido)
      : null;

    let valorLiquido;
    if (rawLiquido !== null && rawLiquido > 0) {
      valorLiquido = rawLiquido;
      if (impostos === 0 && valorAtualBruto > valorLiquido) {
        impostos = Number((valorAtualBruto - valorLiquido).toFixed(2));
      }
    } else {
      valorLiquido = Math.max(0, Number((valorAtualBruto - impostos).toFixed(2)));
    }

    const rendimentoBruto   = valorAtualBruto - valorAplicado;
    const rendimentoLiquido = valorLiquido - valorAplicado;

    const rentabilidadeBrutaPct   = valorAplicado > 0 ? (rendimentoBruto / valorAplicado) * 100 : 0;
    const rentabilidadeLiquidaPct = valorAplicado > 0 ? (rendimentoLiquido / valorAplicado) * 100 : 0;

    const diasCorridos = Math.max(0, diffDays(dataAplicacao, refDateIso));
    const diasParaVencimento = vencimento ? diffDays(refDateIso, vencimento) : null;

    const isento = isTaxExempt(item.tipoTitulo);
    const liquidezSim = String(item.liquidezDiaria || 'NAO').toUpperCase() === 'SIM';

    const isVencido = Boolean(vencimento && diasParaVencimento !== null && diasParaVencimento <= 0);
    const resgateLiquidado = Boolean(item.resgateLiquidado);
    const vencidoPendente = isVencido && !resgateLiquidado;

    return {
      ...item,
      dataAplicacao,
      vencimento,
      objetivo: String(item.objetivo || 'GERAL').toUpperCase(),
      valorAplicado,
      valorAtualBruto,
      impostos,
      valorLiquido,
      valorLiquidoEstimado: valorLiquido, // compatibilidade com outros módulos
      rendimentoBruto,
      rentabilidadeBrutaPct,
      rendimentoLiquido,
      rentabilidadeLiquidaPct,
      diasCorridos,
      diasParaVencimento,
      isento,
      liquidezSim,
      isVencido,
      resgateLiquidado,
      vencidoPendente
    };
  }

  function analyzePortfolio(rendaFixaList, objetivoFilter = 'ALL', options = {}) {
    const todayIso = new Date().toISOString().split('T')[0];
    const includeRedeemedInTotals = Boolean(options.includeRedeemedInTotals);

    const filtered = (rendaFixaList || [])
      .filter(item => {
        const obj = String(item.objetivo || 'GERAL').toUpperCase();
        if (objetivoFilter === 'ALL') return true;
        return obj === objetivoFilter.toUpperCase();
      })
      .map(item => evaluateTitle(item, todayIso));

    let totalAplicado = 0;
    let totalBruto = 0;
    let totalLiquido = 0;
    let totalImpostos = 0;
    let liquidezImediata = 0;
    let vencidosPendentesCount = 0;
    let activeCount = 0;

    let resgatadosCount = 0;
    let resgatadoAplicado = 0;
    let resgatadoBruto = 0;
    let resgatadoLiquido = 0;
    let resgatadoImpostos = 0;

    const byIndexador = {};
    const byTipoTitulo = {};
    const byInstituicao = {};
    const byVencimentoYear = {};

    filtered.forEach(t => {
      if (t.vencidoPendente) {
        vencidosPendentesCount += 1;
      }

      if (t.resgateLiquidado) {
        resgatadosCount += 1;
        resgatadoAplicado += t.valorAplicado;
        resgatadoBruto += t.valorAtualBruto;
        resgatadoLiquido += t.valorLiquido;
        resgatadoImpostos += t.impostos;
      } else {
        activeCount += 1;
      }

      // Títulos já resgatados/liquidados não entram na soma patrimonial ativa para evitar dupla contagem no reinvestimento
      const countInPortfolio = includeRedeemedInTotals || !t.resgateLiquidado;
      if (!countInPortfolio) return;

      totalAplicado += t.valorAplicado;
      totalBruto    += t.valorAtualBruto;
      totalLiquido  += t.valorLiquido;
      totalImpostos += t.impostos;

      if (t.liquidezSim && !t.resgateLiquidado) {
        liquidezImediata += t.valorAtualBruto;
      }

      const idxKey = String(t.indexador || 'OUTRO').toUpperCase();
      byIndexador[idxKey] = (byIndexador[idxKey] || 0) + t.valorAtualBruto;

      const tipoKey = String(t.tipoTitulo || 'Outros').trim();
      byTipoTitulo[tipoKey] = (byTipoTitulo[tipoKey] || 0) + t.valorAtualBruto;

      const instKey = String(t.instituicao || 'Não informada').trim();
      byInstituicao[instKey] = (byInstituicao[instKey] || 0) + t.valorAtualBruto;

      const vencYear = (t.vencimento && /^\d{4}/.test(t.vencimento))
        ? String(t.vencimento).slice(0, 4)
        : 'Sem vencimento';
      byVencimentoYear[vencYear] = (byVencimentoYear[vencYear] || 0) + t.valorAtualBruto;
    });

    const lucroBruto   = totalBruto - totalAplicado;
    const lucroLiquido = totalLiquido - totalAplicado;

    const lucroRealizadoBruto   = resgatadoBruto - resgatadoAplicado;
    const lucroRealizadoLiquido = resgatadoLiquido - resgatadoAplicado;

    // Ordena deixando os vencidos pendentes no topo, depois ativos e por último os já resgatados
    const sortedItems = filtered.sort((a, b) => {
      if (a.vencidoPendente !== b.vencidoPendente) {
        return a.vencidoPendente ? -1 : 1;
      }
      if (a.resgateLiquidado !== b.resgateLiquidado) {
        return a.resgateLiquidado ? 1 : -1;
      }
      return b.valorAtualBruto - a.valorAtualBruto;
    });

    return {
      items: sortedItems,
      activeCount,
      resgatadosCount,
      includeRedeemedInTotals,
      totalAplicado,
      totalBruto,
      totalLiquido,
      totalImpostos,
      lucroBruto,
      lucroBrutoPct: totalAplicado > 0 ? (lucroBruto / totalAplicado) * 100 : 0,
      lucroLiquido,
      lucroLiquidoPct: totalAplicado > 0 ? (lucroLiquido / totalAplicado) * 100 : 0,
      resgatadoAplicado,
      resgatadoBruto,
      resgatadoLiquido,
      resgatadoImpostos,
      lucroRealizadoBruto,
      lucroRealizadoLiquido,
      lucroRealizadoLiquidoPct: resgatadoAplicado > 0 ? (lucroRealizadoLiquido / resgatadoAplicado) * 100 : 0,
      liquidezImediata,
      vencidosPendentesCount,
      byIndexador,
      byTipoTitulo,
      byInstituicao,
      byVencimentoYear
    };
  }

  function monthsUntil(targetDateIso, startDateIso = new Date().toISOString().split('T')[0]) {
    const d1 = new Date(`${normalizeIsoDate(startDateIso)}T12:00:00`);
    const d2 = new Date(`${normalizeIsoDate(targetDateIso)}T12:00:00`);
    if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return 0;
    const diff = (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth());
    return Math.max(0, diff);
  }

  function simulateCompoundGrowth(saldoInicial, aporteMensal, taxaAnualPct, meses) {
    const n = Math.max(0, parseInt(meses, 10) || 0);
    const annualRate = Math.max(0, Number(taxaAnualPct) || 0) / 100;
    const monthlyRate = Math.pow(1 + annualRate, 1 / 12) - 1;

    let saldo = Number(saldoInicial) || 0;
    let totalAportado = saldo;
    const now = new Date();
    const timeline = [];

    for (let m = 0; m <= n; m++) {
      const dt = new Date(now.getFullYear(), now.getMonth() + m, 1);
      const label = `${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
      timeline.push({
        mes: m,
        label,
        totalAportado: Number(totalAportado.toFixed(2)),
        saldoProjetado: Number(saldo.toFixed(2)),
        jurosAcumulados: Number(Math.max(0, saldo - totalAportado).toFixed(2))
      });

      if (m < n) {
        saldo = saldo * (1 + monthlyRate) + (Number(aporteMensal) || 0);
        totalAportado += (Number(aporteMensal) || 0);
      }
    }

    const finalPoint = timeline[timeline.length - 1] || {
      totalAportado: saldo,
      saldoProjetado: saldo,
      jurosAcumulados: 0
    };

    return {
      monthlyRate,
      timeline,
      finalSaldo: finalPoint.saldoProjetado,
      finalAportado: finalPoint.totalAportado,
      finalJuros: finalPoint.jurosAcumulados
    };
  }

  function calculateRequiredMonthlyContribution(saldoInicial, valorAlvo, taxaAnualPct, meses) {
    const n = Math.max(1, parseInt(meses, 10) || 1);
    const pv = Number(saldoInicial) || 0;
    const fv = Number(valorAlvo) || 0;
    const annualRate = Math.max(0, Number(taxaAnualPct) || 0) / 100;
    const r = Math.pow(1 + annualRate, 1 / 12) - 1;

    if (r <= 0) {
      return Math.max(0, (fv - pv) / n);
    }

    const futureValueOfInitial = pv * Math.pow(1 + r, n);
    if (futureValueOfInitial >= fv) return 0;

    const pmt = (fv - futureValueOfInitial) * r / (Math.pow(1 + r, n) - 1);
    return Math.max(0, pmt);
  }

  return {
    isTaxExempt,
    evaluateTitle,
    analyzePortfolio,
    monthsUntil,
    simulateCompoundGrowth,
    calculateRequiredMonthlyContribution
  };
})();