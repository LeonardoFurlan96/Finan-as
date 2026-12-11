// js/engines/calc-objetivos.js
window.CalcObjetivos = (() => {
  function ensureStateStructures() {
    if (!window.AppCore || !window.AppCore.state) return;
    const st = window.AppCore.state;

    // Reidrata campos de objetivos caso o core.js ainda não os tenha carregado do localStorage
    if (!Array.isArray(st.objetivos) || !st.b3AtivoObjetivos) {
      try {
        const raw = window.AppCore.safeStorageGet
          ? window.AppCore.safeStorageGet(window.AppCore.STORAGE_KEY)
          : localStorage.getItem(window.AppCore.STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (!Array.isArray(st.objetivos) && Array.isArray(parsed.objetivos)) {
            st.objetivos = parsed.objetivos;
          }
          if (!st.b3AtivoObjetivos && parsed.b3AtivoObjetivos && typeof parsed.b3AtivoObjetivos === 'object') {
            st.b3AtivoObjetivos = parsed.b3AtivoObjetivos;
          }
          if (!Array.isArray(st.dolarAtivos) && Array.isArray(parsed.dolarAtivos)) {
            st.dolarAtivos = parsed.dolarAtivos;
          }
          if (!Number(st.cotacaoDolar) && Number(parsed.cotacaoDolar) > 0) {
            st.cotacaoDolar = Number(parsed.cotacaoDolar);
          }
        }
      } catch (e) {
        console.error('Erro ao reidratar objetivos:', e);
      }
    }

    if (!Array.isArray(st.objetivos)) st.objetivos = [];
    if (!st.b3AtivoObjetivos || typeof st.b3AtivoObjetivos !== 'object') {
      st.b3AtivoObjetivos = {};
    }
    if (!st.usdAtivoObjetivos || typeof st.usdAtivoObjetivos !== 'object') {
      st.usdAtivoObjetivos = {};
    }
    if (!Array.isArray(st.investimentosUsd)) st.investimentosUsd = [];
    if (!Array.isArray(st.usdProventos)) st.usdProventos = [];
    if (!Array.isArray(st.dolarAtivos)) st.dolarAtivos = [];
    if (!Number(st.cotacaoDolar)) {
      st.cotacaoDolar = window.AppCore.getUsdBrlRate ? window.AppCore.getUsdBrlRate() : 5.80;
    }

    // Migração automática de títulos legados marcados com objetivo = 'FACULDADE'
    const hasLegacyFaculdade = (st.rendaFixa || []).some(
      t => String(t.objetivo || '').toUpperCase() === 'FACULDADE'
    );
    if (hasLegacyFaculdade) {
      let facObj = st.objetivos.find(o => o.id === 'OBJ_FACULDADE');
      if (!facObj) {
        facObj = {
          id: 'OBJ_FACULDADE',
          icone: '🎓',
          nome: 'Reserva Faculdade',
          dataAlvo: '2042-01-01',
          valorAlvo: 150000,
          aporteMensal: 400,
          taxaAnualPct: 9.5,
          observacao: 'Migrado automaticamente'
        };
        st.objetivos.push(facObj);
      }
      st.rendaFixa.forEach(t => {
        if (String(t.objetivo || '').toUpperCase() === 'FACULDADE') {
          t.objetivo = facObj.id;
        }
      });
      if (typeof window.AppCore.saveState === 'function') {
        window.AppCore.saveState();
      }
    }
  }

  function getObjetivos() {
    ensureStateStructures();
    return (window.AppCore?.state?.objetivos || []).slice();
  }

  function getObjetivoById(id) {
    if (!id || id === 'GERAL') return null;
    return getObjetivos().find(o => String(o.id) === String(id)) || null;
  }

  function getObjetivoLabel(id) {
    const obj = getObjetivoById(id);
    if (!obj) return 'Carteira Geral';
    return `${obj.icone || '🎯'} ${obj.nome}`;
  }

  function getB3TickerObjetivo(ticker) {
    ensureStateStructures();
    const tk = String(ticker || '').toUpperCase().trim();
    if (!tk) return 'GERAL';
    const assigned = window.AppCore?.state?.b3AtivoObjetivos?.[tk] || 'GERAL';
    if (assigned === 'GERAL') return 'GERAL';
    return getObjetivoById(assigned) ? String(assigned) : 'GERAL';
  }

  function setB3TickerObjetivo(ticker, objetivoId) {
    ensureStateStructures();
    const st = window.AppCore.state;
    const tk = String(ticker || '').toUpperCase().trim();
    if (!tk) return;

    const cleanObj = String(objetivoId || 'GERAL').trim();
    if (!cleanObj || cleanObj === 'GERAL') {
      delete st.b3AtivoObjetivos[tk];
    } else {
      st.b3AtivoObjetivos[tk] = cleanObj;
    }
    window.AppCore.saveState();
  }

  function getUsdTickerObjetivo(ticker) {
    ensureStateStructures();
    const tk = String(ticker || '').toUpperCase().trim();
    if (!tk) return 'GERAL';
    const assigned = window.AppCore?.state?.usdAtivoObjetivos?.[tk] || 'GERAL';
    if (assigned === 'GERAL') return 'GERAL';
    return getObjetivoById(assigned) ? String(assigned) : 'GERAL';
  }

  function setUsdTickerObjetivo(ticker, objetivoId) {
    ensureStateStructures();
    const st = window.AppCore.state;
    const tk = String(ticker || '').toUpperCase().trim();
    if (!tk) return;

    const cleanObj = String(objetivoId || 'GERAL').trim();
    if (!cleanObj || cleanObj === 'GERAL') {
      delete st.usdAtivoObjetivos[tk];
    } else {
      st.usdAtivoObjetivos[tk] = cleanObj;
    }
    window.AppCore.saveState();
  }

  function buildObjetivoOptionsHtml(selectedId = 'GERAL', emptyLabel = '🏦 Carteira Geral (Sem objetivo)') {
    const objetivos = getObjetivos();
    const sel = String(selectedId || 'GERAL');
    const baseOpt = `<option value="GERAL" ${sel === 'GERAL' || !sel ? 'selected' : ''}>${emptyLabel}</option>`;
    const objOpts = objetivos.map(o => {
      const isSel = sel === String(o.id) ? 'selected' : '';
      const safeName = String(o.nome || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `<option value="${o.id}" ${isSel}>${o.icone || '🎯'} ${safeName}</option>`;
    }).join('');
    return baseOpt + objOpts;
  }

  function saveObjetivo(payload) {
    ensureStateStructures();
    const st = window.AppCore.state;
    const isEdit = Boolean(payload.id);

    if (isEdit) {
      const idx = st.objetivos.findIndex(o => String(o.id) === String(payload.id));
      if (idx !== -1) {
        st.objetivos[idx] = {
          ...st.objetivos[idx],
          icone: payload.icone || '🎯',
          nome: String(payload.nome || 'Objetivo').trim(),
          dataAlvo: payload.dataAlvo || '2030-12-31',
          valorAlvo: Math.max(0, Number(payload.valorAlvo) || 0),
          aporteMensal: Math.max(0, Number(payload.aporteMensal) || 0),
          taxaAnualPct: Math.max(0, Number(payload.taxaAnualPct) || 0),
          observacao: String(payload.observacao || '').trim()
        };
        window.AppCore.saveState();
        return st.objetivos[idx];
      }
    }

    const novo = {
      id: window.AppCore.generateId ? window.AppCore.generateId('OBJ') : `OBJ_${Date.now()}`,
      icone: payload.icone || '🎯',
      nome: String(payload.nome || 'Novo Objetivo').trim(),
      dataAlvo: payload.dataAlvo || '2030-12-31',
      valorAlvo: Math.max(0, Number(payload.valorAlvo) || 0),
      aporteMensal: Math.max(0, Number(payload.aporteMensal) || 0),
      taxaAnualPct: Math.max(0, Number(payload.taxaAnualPct) || 0),
      observacao: String(payload.observacao || '').trim()
    };

    st.objetivos.push(novo);
    window.AppCore.saveState();
    return novo;
  }

  function deleteObjetivo(id) {
    ensureStateStructures();
    const st = window.AppCore.state;
    const targetId = String(id);

    st.deletedIds = Array.from(new Set([...(st.deletedIds || []), targetId]));
    st.objetivos = st.objetivos.filter(o => String(o.id) !== targetId);

    // Desvincula investimentos que apontavam para o objetivo removido (voltam para GERAL)
    (st.rendaFixa || []).forEach(t => {
      if (String(t.objetivo) === targetId) t.objetivo = 'GERAL';
    });
    (st.dolarAtivos || []).forEach(d => {
      if (String(d.objetivo) === targetId) d.objetivo = 'GERAL';
    });
    Object.keys(st.b3AtivoObjetivos || {}).forEach(ticker => {
      if (String(st.b3AtivoObjetivos[ticker]) === targetId) {
        delete st.b3AtivoObjetivos[ticker];
      }
    });
    Object.keys(st.usdAtivoObjetivos || {}).forEach(ticker => {
      if (String(st.usdAtivoObjetivos[ticker]) === targetId) {
        delete st.usdAtivoObjetivos[ticker];
      }
    });

    window.AppCore.saveState();
  }

  /* =========================================================================
     CONSOLIDAÇÃO DE INVESTIMENTOS VINCULADOS (RENDA FIXA + AÇÕES B3 + DÓLAR)
     ========================================================================= */

  function computeB3PositionsByTicker() {
    const st = window.AppCore?.state || {};
    const ops = st.operacoes || st.b3Operacoes || st.operacoesB3 || [];
    const proventos = st.proventos || [];
    const quotes = st.cotacoes || st.b3Quotes || st.cotacoesB3 || {};

    const events = [];
    ops.forEach(op => {
      events.push({
        sortDate: op.data || '1900-01-01',
        order: String(op.tipo || '').toUpperCase() === 'COMPRA' ? 1 : 3,
        kind: 'OP',
        data: op
      });
    });
    proventos.forEach(pr => {
      if (String(pr.tipo || '').toUpperCase() === 'BONIFICACAO') {
        events.push({
          sortDate: pr.data || '1900-01-01',
          order: 2,
          kind: 'BONIF',
          data: pr
        });
      }
    });

    events.sort((a, b) => a.sortDate.localeCompare(b.sortDate) || a.order - b.order);

    const map = {};
    const ensureTicker = (tk) => {
      if (!map[tk]) map[tk] = { ticker: tk, qtd: 0, custoTotal: 0 };
      return map[tk];
    };

    events.forEach(ev => {
      if (ev.kind === 'OP') {
        const op = ev.data;
        const ticker = String(op.ticker || op.ativo || '').toUpperCase().trim();
        if (!ticker) return;
        const pos = ensureTicker(ticker);
        const tipo = String(op.tipo || op.operacao || 'COMPRA').toUpperCase();
        const qtd = Number(op.quantidade || op.qtd) || 0;
        const preco = Number(op.preco || op.valorUnitario) || 0;
        const taxas = Number(op.taxas) || 0;

        if (tipo.includes('VENDA')) {
          const qtdVendida = Math.min(qtd, pos.qtd);
          const pmAtual = pos.qtd > 0 ? pos.custoTotal / pos.qtd : 0;
          pos.qtd = Math.max(0, pos.qtd - qtdVendida);
          pos.custoTotal = Math.max(0, pos.custoTotal - qtdVendida * pmAtual);
          if (pos.qtd === 0) pos.custoTotal = 0;
        } else {
          pos.qtd += qtd;
          pos.custoTotal += qtd * preco + taxas;
        }
      } else if (ev.kind === 'BONIF') {
        const pr = ev.data;
        const ticker = String(pr.ticker || '').toUpperCase().trim();
        if (!ticker) return;
        const pos = ensureTicker(ticker);
        pos.qtd += Number(pr.qtdBonificada) || 0;
        pos.custoTotal += Number(pr.valorLiquido) || 0;
      }
    });

    Object.values(map).forEach(pos => {
      const qObj = quotes[pos.ticker];
      const livePrice = typeof qObj === 'number'
        ? qObj
        : Number(qObj?.cotacaoAtual || qObj?.price || qObj?.preco || 0);
      const pm = pos.qtd > 0 ? pos.custoTotal / pos.qtd : 0;
      const precoRef = livePrice > 0 ? livePrice : pm;
      pos.precoMedio = pm;
      pos.precoAtual = precoRef;
      pos.valorAtualBRL = pos.qtd * precoRef;
    });

    return map;
  }

  function computeUsdPositionsByTicker() {
    const st = window.AppCore?.state || {};
    const ops = st.investimentosUsd || [];
    const proventos = st.usdProventos || [];
    const quotes = st.cotacoes || {};

    const classLabels = {
      ACAO: 'Ação',
      ETF: 'ETF',
      REIT: 'REIT',
      RENDA_FIXA_USD: 'Renda Fixa USD'
    };

    const events = [];
    ops.forEach(op => {
      events.push({
        sortDate: op.data || '1900-01-01',
        order: String(op.tipo || '').toUpperCase() === 'COMPRA' ? 1 : 3,
        kind: 'OP',
        data: op
      });
    });
    proventos.forEach(pr => {
      if (String(pr.tipo || '').toUpperCase() === 'BONIFICACAO') {
        events.push({
          sortDate: pr.data || '1900-01-01',
          order: 2,
          kind: 'BONIF',
          data: pr
        });
      }
    });

    events.sort((a, b) => a.sortDate.localeCompare(b.sortDate) || a.order - b.order);

    const map = {};
    const ensureTicker = (tk, classeAtivo = 'ACAO', nomeAtivo = '') => {
      if (!map[tk]) {
        map[tk] = {
          ticker: tk,
          classeAtivo: classeAtivo || 'ACAO',
          classeLabel: classLabels[classeAtivo] || 'Ativo USD',
          nomeAtivo: nomeAtivo || tk,
          qtd: 0,
          custoTotalUSD: 0
        };
      } else {
        if (classeAtivo) {
          map[tk].classeAtivo = classeAtivo;
          map[tk].classeLabel = classLabels[classeAtivo] || map[tk].classeLabel;
        }
        if (nomeAtivo) map[tk].nomeAtivo = nomeAtivo;
      }
      return map[tk];
    };

    events.forEach(ev => {
      if (ev.kind === 'OP') {
        const op = ev.data;
        const ticker = String(op.ticker || '').toUpperCase().trim();
        if (!ticker) return;
        const pos = ensureTicker(ticker, op.classeAtivo, op.nomeAtivo);
        const tipo = String(op.tipo || 'COMPRA').toUpperCase();
        const qtd = Number(op.quantidade) || 0;
        const preco = Number(op.preco) || 0;
        const taxas = Number(op.taxas) || 0;

        if (tipo.includes('VENDA') || tipo.includes('RESGATE')) {
          const qtdVendida = Math.min(qtd, pos.qtd);
          const pmAtual = pos.qtd > 0 ? pos.custoTotalUSD / pos.qtd : 0;
          pos.qtd = Math.max(0, pos.qtd - qtdVendida);
          pos.custoTotalUSD = Math.max(0, pos.custoTotalUSD - qtdVendida * pmAtual);
          if (pos.qtd <= 1e-9) {
            pos.qtd = 0;
            pos.custoTotalUSD = 0;
          }
        } else {
          pos.qtd += qtd;
          pos.custoTotalUSD += qtd * preco + taxas;
        }
      } else if (ev.kind === 'BONIF') {
        const pr = ev.data;
        const ticker = String(pr.ticker || '').toUpperCase().trim();
        if (!ticker) return;
        const pos = ensureTicker(ticker);
        pos.qtd += Number(pr.qtdBonificada) || 0;
        pos.custoTotalUSD += Number(pr.valorLiquido) || 0;
      }
    });

    Object.values(map).forEach(pos => {
      const qObj = quotes[pos.ticker];
      const livePrice = typeof qObj === 'number'
        ? qObj
        : Number(qObj?.cotacaoAtual || qObj?.price || qObj?.preco || 0);
      const pm = pos.qtd > 0 ? pos.custoTotalUSD / pos.qtd : 0;
      const precoRef = livePrice > 0 ? livePrice : pm;
      pos.precoMedioUSD = pm;
      pos.precoAtualUSD = precoRef;
      pos.valorAtualUSD = pos.qtd * precoRef;
    });

    return map;
  }

  function getPortfolioForObjetivo(objetivoId) {
    ensureStateStructures();
    const st = window.AppCore?.state || {};
    const targetId = String(objetivoId);
    const cotacaoDolar = window.AppCore?.getUsdBrlRate
      ? window.AppCore.getUsdBrlRate()
      : (Number(st.cotacaoDolar) > 0 ? Number(st.cotacaoDolar) : 5.80);

    let totalRfBRL = 0;
    let totalB3BRL = 0;
    let totalDolarBRL = 0;
    let totalDolarUSD = 0;
    const items = [];

    // 1. Renda Fixa vinculada (exclui títulos já resgatados/liquidados para não duplicar reinvestimentos)
    (st.rendaFixa || []).forEach(rf => {
      if (String(rf.objetivo || 'GERAL') !== targetId) return;
      if (rf.resgateLiquidado) return;
      const evaluated = window.CalcRF && typeof window.CalcRF.evaluateTitle === 'function'
        ? window.CalcRF.evaluateTitle(rf)
        : {
            ...rf,
            valorLiquido: Number(rf.valorLiquido) || Number(rf.valorAtualBruto) || Number(rf.valorAplicado) || 0,
            valorAplicado: Number(rf.valorAplicado) || 0
          };

      const valBRL = Math.max(0, Number(evaluated.valorLiquido) || 0);
      totalRfBRL += valBRL;

      items.push({
        classe: 'RENDA_FIXA',
        classeLabel: '🏦 Renda Fixa',
        refId: rf.id,
        nome: `${rf.tipoTitulo || 'Título'} — ${rf.emissor || ''}`,
        subtitulo: `${rf.instituicao || ''} • ${rf.indexador || ''} ${rf.taxaContratada || ''}`,
        valorAplicadoBRL: Number(evaluated.valorAplicado) || 0,
        valorAtualBRL: valBRL,
        valorOriginalStr: ''
      });
    });

    // 2. Ações B3 vinculadas (por Ticker)
    const b3Map = computeB3PositionsByTicker();
    const tickerObjMap = st.b3AtivoObjetivos || {};
    Object.values(b3Map).forEach(pos => {
      if (String(tickerObjMap[pos.ticker] || 'GERAL') !== targetId) return;
      if (pos.qtd <= 0 && pos.valorAtualBRL <= 0) return;

      totalB3BRL += pos.valorAtualBRL;
      items.push({
        classe: 'B3',
        classeLabel: '📈 Ações B3',
        refId: pos.ticker,
        nome: pos.ticker,
        subtitulo: `${pos.qtd.toLocaleString('pt-BR')} cota(s)/ação(ões) • PM: R$ ${pos.precoMedio.toFixed(2).replace('.', ',')}`,
        valorAplicadoBRL: pos.custoTotal,
        valorAtualBRL: pos.valorAtualBRL,
        valorOriginalStr: ''
      });
    });

    // 3. Dólar / Investimentos Internacionais vinculados (Ações, ETFs, REITs e Renda Fixa USD)
    const usdMap = computeUsdPositionsByTicker();
    const usdObjMap = st.usdAtivoObjetivos || {};
    Object.values(usdMap).forEach(pos => {
      if (String(usdObjMap[pos.ticker] || 'GERAL') !== targetId) return;
      if (pos.qtd <= 0 && pos.valorAtualUSD <= 0) return;

      const valBRL = pos.valorAtualUSD * cotacaoDolar;
      const custoBRL = pos.custoTotalUSD * cotacaoDolar;
      totalDolarUSD += pos.valorAtualUSD;
      totalDolarBRL += valBRL;

      const qtdFmt = Number.isInteger(pos.qtd)
        ? pos.qtd.toLocaleString('pt-BR')
        : pos.qtd.toLocaleString('pt-BR', { maximumFractionDigits: 4 });

      items.push({
        classe: 'DOLAR',
        classeLabel: `💵 Dólar (${pos.classeLabel})`,
        refId: pos.ticker,
        nome: pos.nomeAtivo && pos.nomeAtivo !== pos.ticker ? `${pos.ticker} — ${pos.nomeAtivo}` : pos.ticker,
        subtitulo: `${qtdFmt} un. • US$ ${pos.valorAtualUSD.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Câmbio R$ ${cotacaoDolar.toFixed(2).replace('.', ',')})`,
        valorAplicadoBRL: custoBRL,
        valorAtualBRL: valBRL,
        valorOriginalStr: `US$ ${pos.valorAtualUSD.toFixed(2)}`
      });
    });

    // Compatibilidade retroativa com eventual lista legada st.dolarAtivos
    (st.dolarAtivos || []).forEach(d => {
      if (String(d.objetivo || 'GERAL') !== targetId) return;
      const fx = Number(d.cotacaoConversao) > 0 ? Number(d.cotacaoConversao) : cotacaoDolar;
      const usdAtual = Number(d.valorAtualUSD) || Number(d.valorAplicadoUSD) || 0;
      const usdApp = Number(d.valorAplicadoUSD) || 0;
      const valBRL = usdAtual * fx;

      totalDolarUSD += usdAtual;
      totalDolarBRL += valBRL;

      items.push({
        classe: 'DOLAR',
        classeLabel: '💵 Dólar',
        refId: d.id,
        nome: `${d.ticker || d.tipo || 'Ativo USD'} — ${d.nome || ''}`,
        subtitulo: `${d.instituicao || 'Conta Global'} • US$ ${usdAtual.toFixed(2)} (Câmbio R$ ${fx.toFixed(2)})`,
        valorAplicadoBRL: usdApp * fx,
        valorAtualBRL: valBRL,
        valorOriginalStr: `US$ ${usdAtual.toFixed(2)}`
      });
    });

    const totalAcumuladoBRL = totalRfBRL + totalB3BRL + totalDolarBRL;

    return {
      objetivoId: targetId,
      totalAcumuladoBRL,
      totalRfBRL,
      totalB3BRL,
      totalDolarBRL,
      totalDolarUSD,
      cotacaoDolar,
      items: items.sort((a, b) => b.valorAtualBRL - a.valorAtualBRL)
    };
  }

  function unlinkInvestment(classe, refId) {
    ensureStateStructures();
    const st = window.AppCore.state;

    if (classe === 'RENDA_FIXA') {
      const item = (st.rendaFixa || []).find(t => String(t.id) === String(refId));
      if (item) item.objetivo = 'GERAL';
    } else if (classe === 'B3') {
      const ticker = String(refId).toUpperCase();
      if (st.b3AtivoObjetivos) delete st.b3AtivoObjetivos[ticker];
    } else if (classe === 'DOLAR') {
      const ticker = String(refId).toUpperCase();
      if (st.usdAtivoObjetivos) delete st.usdAtivoObjetivos[ticker];
      const item = (st.dolarAtivos || []).find(d => String(d.id) === String(refId));
      if (item) item.objetivo = 'GERAL';
    }

    window.AppCore.saveState();
  }

  function monthsUntil(targetDateIso) {
    if (window.CalcRF && typeof window.CalcRF.monthsUntil === 'function') {
      return window.CalcRF.monthsUntil(targetDateIso);
    }
    const now = new Date();
    const target = new Date(`${targetDateIso}T12:00:00`);
    if (isNaN(target.getTime())) return 0;
    return Math.max(0, (target.getFullYear() - now.getFullYear()) * 12 + (target.getMonth() - now.getMonth()));
  }

  function simulateGrowth(saldoInicial, aporteMensal, taxaAnualPct, meses) {
    if (window.CalcRF && typeof window.CalcRF.simulateCompoundGrowth === 'function') {
      return window.CalcRF.simulateCompoundGrowth(saldoInicial, aporteMensal, taxaAnualPct, meses);
    }
    const n = Math.max(0, parseInt(meses, 10) || 0);
    const r = Math.pow(1 + Math.max(0, Number(taxaAnualPct) || 0) / 100, 1 / 12) - 1;
    let saldo = Number(saldoInicial) || 0;
    let aportado = saldo;
    const now = new Date();
    const timeline = [];

    for (let m = 0; m <= n; m++) {
      const dt = new Date(now.getFullYear(), now.getMonth() + m, 1);
      timeline.push({
        mes: m,
        label: `${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`,
        totalAportado: Number(aportado.toFixed(2)),
        saldoProjetado: Number(saldo.toFixed(2)),
        jurosAcumulados: Number(Math.max(0, saldo - aportado).toFixed(2))
      });
      if (m < n) {
        saldo = saldo * (1 + r) + (Number(aporteMensal) || 0);
        aportado += (Number(aporteMensal) || 0);
      }
    }
    const last = timeline[timeline.length - 1] || { saldoProjetado: saldo, totalAportado: aportado, jurosAcumulados: 0 };
    return {
      timeline,
      finalSaldo: last.saldoProjetado,
      finalAportado: last.totalAportado,
      finalJuros: last.jurosAcumulados
    };
  }

  function requiredMonthlyContribution(saldoInicial, valorAlvo, taxaAnualPct, meses) {
    if (window.CalcRF && typeof window.CalcRF.calculateRequiredMonthlyContribution === 'function') {
      return window.CalcRF.calculateRequiredMonthlyContribution(saldoInicial, valorAlvo, taxaAnualPct, meses);
    }
    const n = Math.max(1, parseInt(meses, 10) || 1);
    const pv = Number(saldoInicial) || 0;
    const fv = Number(valorAlvo) || 0;
    const r = Math.pow(1 + Math.max(0, Number(taxaAnualPct) || 0) / 100, 1 / 12) - 1;
    if (r <= 0) return Math.max(0, (fv - pv) / n);
    const fvInit = pv * Math.pow(1 + r, n);
    if (fvInit >= fv) return 0;
    return Math.max(0, (fv - fvInit) * r / (Math.pow(1 + r, n) - 1));
  }

  // Atualiza seletores automaticamente se outra aba salvar um novo objetivo
  window.addEventListener('storage', (e) => {
    if (e.key && typeof window.onPageDataUpdated === 'function') {
      window.onPageDataUpdated();
    }
  });

  return {
    ensureStateStructures,
    getObjetivos,
    getObjetivoById,
    getObjetivoLabel,
    getB3TickerObjetivo,
    setB3TickerObjetivo,
    getUsdTickerObjetivo,
    setUsdTickerObjetivo,
    buildObjetivoOptionsHtml,
    saveObjetivo,
    deleteObjetivo,
    getPortfolioForObjetivo,
    unlinkInvestment,
    monthsUntil,
    simulateGrowth,
    requiredMonthlyContribution
  };
})();