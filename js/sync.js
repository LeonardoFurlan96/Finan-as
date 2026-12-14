// js/sync.js
window.AppSync = (() => {
  function mergeRecordsById(sheetList, localList, deletedSet) {
    const map = new Map();
    (sheetList || []).forEach(item => {
      const id = String(item.id || '').trim();
      if (id && !deletedSet.has(id)) map.set(id, item);
    });
    (localList || []).forEach(item => {
      const id = String(item.id || '').trim();
      if (id && !deletedSet.has(id)) map.set(id, item);
    });
    return Array.from(map.values());
  }

  function mergeCotacoesFromServer(serverQuotes) {
    const { state, parseBrNumber } = window.AppCore;
    (serverQuotes || []).forEach(q => {
      const ticker = String(q.ticker || '').trim().toUpperCase();
      if (!ticker) return;
      const currentLocal = state.cotacoes[ticker] || {};
      const googlePrice = parseBrNumber(q.cotacaoAtual);
      const varPct = parseBrNumber(q.variacaoDiaPct);

      state.cotacoes[ticker] = {
        mercado: q.mercado || currentLocal.mercado || 'B3',
        cotacaoAtual: googlePrice > 0 ? googlePrice : (Number(currentLocal.cotacaoAtual) || 0),
        variacaoDiaPct: googlePrice > 0 ? varPct : (Number(currentLocal.variacaoDiaPct) || 0),
        nomeAtivo: (q.nomeAtivo && !String(q.nomeAtivo).startsWith('#')) ? q.nomeAtivo : (currentLocal.nomeAtivo || ticker),
        manual: googlePrice <= 0 && (Number(currentLocal.cotacaoAtual) || 0) > 0
      };
    });
  }

  function canonicalRecordSignature(item) {
    if (!item || typeof item !== 'object') return '';
    const keys = Object.keys(item).sort();
    const norm = {};
    keys.forEach(k => {
      const v = item[k];
      if (v === null || v === undefined || v === '') return;
      if (typeof v === 'number') {
        norm[k] = Number(v.toFixed(6));
      } else if (typeof v === 'boolean') {
        norm[k] = v;
      } else {
        const s = String(v).trim();
        if (s !== '') norm[k] = s;
      }
    });
    return JSON.stringify(norm);
  }

  /**
   * Verifica se há registros novos OU registros existentes modificados localmente
   * em relação ao que veio do Google Sheets.
   */
  function hasLocalChanges(localList, sheetList) {
    const sheetMap = new Map();
    (sheetList || []).forEach(item => {
      const id = String(item.id || '').trim();
      if (id) sheetMap.set(id, canonicalRecordSignature(item));
    });

    return (localList || []).some(item => {
      const id = String(item.id || '').trim();
      if (!id) return false;
      if (!sheetMap.has(id)) return true;
      return sheetMap.get(id) !== canonicalRecordSignature(item);
    });
  }

  function hasObjectMapChanges(localMap, sheetMap) {
    const loc = localMap && typeof localMap === 'object' ? localMap : {};
    const sht = sheetMap && typeof sheetMap === 'object' ? sheetMap : {};
    return Object.entries(loc).some(([k, v]) => {
      const cleanLocal = String(v || '').trim();
      const cleanSheet = String(sht[k] || '').trim();
      return cleanLocal !== '' && cleanLocal !== cleanSheet;
    });
  }

  async function syncWithGoogleSheets(mode = 'merge', forcePushMeta = false) {
    const { URL_KEY, TOKEN_KEY, state, saveState, safeStorageGet } = window.AppCore;
    const url = safeStorageGet(URL_KEY);
    const token = safeStorageGet(TOKEN_KEY);

    if (!url || !token) {
      if (window.AppQuotes) {
        await AppQuotes.refreshAllQuotes({ silent: true });
      }
      if (mode !== 'auto' && window.AppLayout) AppLayout.openConfigModal();
      return;
    }

    const btn = document.getElementById('btnSyncNow');
    if (btn) btn.disabled = true;
    if (window.AppLayout) AppLayout.updateSyncBadge('syncing', 'Sincronizando dados e cotações...');

    try {
      const getUrl = new URL(url);
      getUrl.searchParams.set('token', token);
      getUrl.searchParams.set('_t', Date.now());

      const getRes = await fetch(getUrl.toString(), { method: 'GET', redirect: 'follow' });
      const getData = await getRes.json();
      if (getData.status !== 'ok') throw new Error(getData.message || 'Erro ao ler dados do Google Sheets');

      if (getData.version !== 'v10') {
        alert(
          'Aviso: Seu Google Apps Script ainda está na versão ' + (getData.version || 'anterior') +
          '.\n\nAtualize o Code.gs para v10 e publique uma Nova versão (Implantar > Gerenciar implantações) para sincronizar Objetivos, Renda Fixa (resgates/impostos) e Dólar.'
        );
      }

      const deletedSet = new Set((state.deletedIds || []).map(String));

      const sheetOp     = Array.isArray(getData.operacoes)        ? getData.operacoes        : [];
      const sheetPr     = Array.isArray(getData.proventos)        ? getData.proventos        : [];
      const sheetCt     = Array.isArray(getData.contasMensais)    ? getData.contasMensais    : [];
      const sheetCc     = Array.isArray(getData.cartaoCredito)    ? getData.cartaoCredito    : [];
      const sheetUsd    = Array.isArray(getData.investimentosUsd) ? getData.investimentosUsd : [];
      const sheetUsdPr  = Array.isArray(getData.usdProventos)     ? getData.usdProventos     : [];
      const sheetConv   = Array.isArray(getData.conversoesUsd)    ? getData.conversoesUsd    : [];
      const sheetRf     = Array.isArray(getData.rendaFixa)        ? getData.rendaFixa        : [];
      const sheetObj    = Array.isArray(getData.objetivos)        ? getData.objetivos        : [];
      const sheetB3Obj  = getData.b3AtivoObjetivos && typeof getData.b3AtivoObjetivos === 'object'
        ? getData.b3AtivoObjetivos
        : {};
      const sheetUsdObj = getData.usdAtivoObjetivos && typeof getData.usdAtivoObjetivos === 'object'
        ? getData.usdAtivoObjetivos
        : {};

      const needsPush =
        forcePushMeta ||
        deletedSet.size > 0 ||
        hasLocalChanges(state.operacoes, sheetOp) ||
        hasLocalChanges(state.proventos, sheetPr) ||
        hasLocalChanges(state.contasMensais, sheetCt) ||
        hasLocalChanges(state.cartaoCredito, sheetCc) ||
        hasLocalChanges(state.investimentosUsd, sheetUsd) ||
        hasLocalChanges(state.usdProventos, sheetUsdPr) ||
        hasLocalChanges(state.conversoesUsd, sheetConv) ||
        hasLocalChanges(state.rendaFixa, sheetRf) ||
        hasLocalChanges(state.objetivos, sheetObj) ||
        hasObjectMapChanges(state.b3AtivoObjetivos, sheetB3Obj) ||
        hasObjectMapChanges(state.usdAtivoObjetivos, sheetUsdObj);

      state.operacoes         = mergeRecordsById(sheetOp,    state.operacoes,        deletedSet);
      state.proventos         = mergeRecordsById(sheetPr,    state.proventos,        deletedSet);
      state.contasMensais     = mergeRecordsById(sheetCt,    state.contasMensais,    deletedSet);
      state.cartaoCredito     = mergeRecordsById(sheetCc,    state.cartaoCredito,    deletedSet);
      state.investimentosUsd  = mergeRecordsById(sheetUsd,   state.investimentosUsd, deletedSet);
      state.usdProventos      = mergeRecordsById(sheetUsdPr, state.usdProventos,     deletedSet);
      state.conversoesUsd     = mergeRecordsById(sheetConv,  state.conversoesUsd,    deletedSet);
      state.rendaFixa         = mergeRecordsById(sheetRf,    state.rendaFixa,        deletedSet);
      state.objetivos         = mergeRecordsById(sheetObj,   state.objetivos,        deletedSet);
      state.b3AtivoObjetivos  = { ...sheetB3Obj,  ...(state.b3AtivoObjetivos  || {}) };
      state.usdAtivoObjetivos = { ...sheetUsdObj, ...(state.usdAtivoObjetivos || {}) };

      if (!forcePushMeta && getData.metaFaculdade && typeof getData.metaFaculdade === 'object') {
        state.metaFaculdade = { ...state.metaFaculdade, ...getData.metaFaculdade };
      }

      let latestQuotes = getData.cotacoes || [];
      mergeCotacoesFromServer(latestQuotes);

      if (needsPush) {
        const b3Tickers = Array.from(new Set([
          ...state.operacoes.map(o => o.ticker),
          ...state.proventos.map(p => p.ticker)
        ].filter(Boolean)));

        const usdTickers = Array.from(new Set(
          state.investimentosUsd
            .filter(u => u.classeAtivo !== 'RENDA_FIXA_USD')
            .map(u => u.ticker)
            .filter(Boolean)
        ));

        const postRes = await fetch(url, {
          method: 'POST',
          redirect: 'follow',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            token,
            operacoes: state.operacoes,
            proventos: state.proventos,
            contasMensais: state.contasMensais,
            cartaoCredito: state.cartaoCredito,
            investimentosUsd: state.investimentosUsd,
            usdProventos: state.usdProventos,
            conversoesUsd: state.conversoesUsd,
            rendaFixa: state.rendaFixa,
            objetivos: state.objetivos,
            b3AtivoObjetivos: state.b3AtivoObjetivos,
            usdAtivoObjetivos: state.usdAtivoObjetivos,
            metaFaculdade: state.metaFaculdade,
            deletedIds: Array.from(deletedSet),
            b3Tickers,
            usdTickers
          })
        });

        const postData = await postRes.json();
        if (postData.status !== 'ok') throw new Error(postData.message || 'Erro ao gravar no Sheets');

        if (Array.isArray(postData.operacoes))        state.operacoes        = postData.operacoes;
        if (Array.isArray(postData.proventos))        state.proventos        = postData.proventos;
        if (Array.isArray(postData.contasMensais))    state.contasMensais    = postData.contasMensais;
        if (Array.isArray(postData.cartaoCredito))    state.cartaoCredito    = postData.cartaoCredito;
        if (Array.isArray(postData.investimentosUsd)) state.investimentosUsd = postData.investimentosUsd;
        if (Array.isArray(postData.usdProventos))     state.usdProventos     = postData.usdProventos;
        if (Array.isArray(postData.conversoesUsd))    state.conversoesUsd    = postData.conversoesUsd;
        if (Array.isArray(postData.rendaFixa))        state.rendaFixa        = postData.rendaFixa;
        if (Array.isArray(postData.objetivos))        state.objetivos        = postData.objetivos;
        if (postData.b3AtivoObjetivos && typeof postData.b3AtivoObjetivos === 'object') {
          state.b3AtivoObjetivos = postData.b3AtivoObjetivos;
        }
        if (postData.usdAtivoObjetivos && typeof postData.usdAtivoObjetivos === 'object') {
          state.usdAtivoObjetivos = postData.usdAtivoObjetivos;
        }
        if (Array.isArray(postData.cotacoes)) {
          latestQuotes = postData.cotacoes;
          mergeCotacoesFromServer(latestQuotes);
        }
        state.deletedIds = [];
      }

      if (window.AppQuotes) {
        await AppQuotes.refreshAllQuotes({ silent: true });
      }

      state.lastSync = new Date().toISOString();
      saveState();

      const allCotEntries = Object.entries(state.cotacoes).filter(([k]) => k !== 'USDBRL');
      const validQuotes = allCotEntries.filter(([, q]) => Number(q.cotacaoAtual) > 0).length;
      const usdRate = AppCore.getUsdBrlRate().toFixed(2).replace('.', ',');

      if (window.AppLayout) {
        AppLayout.updateSyncBadge('connected', `Conectado • USD R$ ${usdRate} • ${validQuotes}/${allCotEntries.length} cotações`);
        AppLayout.setLastSyncText(`Sincronizado em ${new Date().toLocaleString('pt-BR')}`);
      }

      if (typeof window.onPageDataUpdated === 'function') {
        window.onPageDataUpdated();
      }
    } catch (err) {
      console.error('Erro na sincronização:', err);
      if (window.AppQuotes) {
        await AppQuotes.refreshAllQuotes({ silent: true });
      }
      if (window.AppLayout) AppLayout.updateSyncBadge('error', 'Falha na sincronização');
      if (mode !== 'auto') {
        alert('Falha ao sincronizar com o Google Sheets.\n\nMotivo: ' + err.message);
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const { URL_KEY, TOKEN_KEY, safeStorageGet } = window.AppCore;
    if (safeStorageGet(URL_KEY) && safeStorageGet(TOKEN_KEY)) {
      syncWithGoogleSheets('auto');
    } else if (window.AppQuotes) {
      AppQuotes.refreshAllQuotes({ silent: true });
    }
  });

  return {
    syncWithGoogleSheets
  };
})();
