// js/sync.js
window.AppSync = (() => {
  const SYNC_BASE_KEY = 'financas_sync_base_snapshot_v1';
  const COLLECTIONS = [
    'operacoes',
    'proventos',
    'contasMensais',
    'cartaoCredito',
    'investimentosUsd',
    'usdProventos',
    'conversoesUsd',
    'rendaFixa',
    'objetivos'
  ];

  let isSyncing = false;
  let queuedSync = null;
  let lastAutoPullAt = 0;

  function getStorageHelpers() {
    const core = window.AppCore || {};
    return {
      safeGet: typeof core.safeStorageGet === 'function'
        ? core.safeStorageGet
        : (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } },
      safeSet: typeof core.safeStorageSet === 'function'
        ? core.safeStorageSet
        : (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} }
    };
  }

  function canonicalRecordSignature(item) {
    if (!item || typeof item !== 'object') return '';
    const keys = Object.keys(item).sort();
    const norm = {};
    keys.forEach(k => {
      if (k === '_updatedAt' || k === 'syncUpdatedAt') return;
      const v = item[k];
      if (v === null || v === undefined || v === '' || v === false) return;
      if (typeof v === 'number') {
        if (!Number.isFinite(v) || v === 0) return;
        norm[k] = Number(v.toFixed(6));
      } else if (typeof v === 'boolean') {
        norm[k] = v;
      } else {
        const s = String(v).trim();
        if (s !== '' && s !== '0' && s !== 'false') {
          norm[k] = s;
        }
      }
    });
    return JSON.stringify(norm);
  }

  function loadSyncBaseSnapshot() {
    const { safeGet } = getStorageHelpers();
    try {
      const raw = safeGet(SYNC_BASE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function saveSyncBaseSnapshot(state) {
    const { safeSet } = getStorageHelpers();
    const snapshot = {
      savedAt: new Date().toISOString(),
      collections: {},
      metaFaculdade: state.metaFaculdade || null,
      b3AtivoObjetivos: state.b3AtivoObjetivos || {},
      usdAtivoObjetivos: state.usdAtivoObjetivos || {}
    };

    COLLECTIONS.forEach(col => {
      const mapObj = {};
      (Array.isArray(state[col]) ? state[col] : []).forEach(item => {
        const id = String(item && item.id ? item.id : '').trim();
        if (id) {
          mapObj[id] = canonicalRecordSignature(item);
        }
      });
      snapshot.collections[col] = mapObj;
    });

    try {
      safeSet(SYNC_BASE_KEY, JSON.stringify(snapshot));
    } catch (err) {
      console.warn('[AppSync] Não foi possível salvar snapshot base de sincronização:', err);
    }
  }

  /**
   * Mesclagem em 3 vias (Base da Última Sincronização vs. Local vs. Google Sheets):
   * - Se um registro não foi alterado localmente desde a última sincronização,
   *   a versão do Google Sheets sempre vence (evita que celular/outro navegador
   *   sobrescreva edições mais recentes feitas no desktop).
   * - Se um registro já sincronizado foi removido no Google Sheets e não foi
   *   editado localmente, ele também é removido localmente (não ressuscita).
   * - Apenas registros criados ou editados localmente são enviados no POST.
   */
  function mergeCollectionThreeWay(sheetList, localList, baseColObj, deletedSet) {
    const sheetMap = new Map();
    (sheetList || []).forEach(item => {
      const id = String(item && item.id ? item.id : '').trim();
      if (id && !deletedSet.has(id)) {
        sheetMap.set(id, item);
      }
    });

    const localMap = new Map();
    (localList || []).forEach(item => {
      const id = String(item && item.id ? item.id : '').trim();
      if (id && !deletedSet.has(id)) {
        localMap.set(id, item);
      }
    });

    const baseMap = new Map(Object.entries(baseColObj || {}));
    const allIds = new Set([...sheetMap.keys(), ...localMap.keys()]);

    const mergedList = [];
    const deltaToPush = [];
    let hadRemoteChanges = false;

    allIds.forEach(id => {
      if (deletedSet.has(id)) return;

      const inSheet = sheetMap.has(id);
      const inLocal = localMap.has(id);
      const inBase = baseMap.has(id);

      const sheetItem = sheetMap.get(id);
      const localItem = localMap.get(id);

      const sheetSig = inSheet ? canonicalRecordSignature(sheetItem) : '';
      const localSig = inLocal ? canonicalRecordSignature(localItem) : '';
      const baseSig = inBase ? String(baseMap.get(id) || '') : '';

      if (inSheet && inLocal) {
        if (localSig === sheetSig) {
          mergedList.push(sheetItem);
          return;
        }

        const localModified = inBase && (localSig !== baseSig);
        if (localModified) {
          // Editado localmente neste dispositivo após a última sincronização
          mergedList.push(localItem);
          deltaToPush.push(localItem);
        } else {
          // Não editado localmente (ou primeira sincronização deste navegador):
          // prevalece o dado atualizado do Google Sheets
          mergedList.push(sheetItem);
          hadRemoteChanges = true;
        }
        return;
      }

      if (inSheet && !inLocal) {
        // Novo registro vindo de outro dispositivo / Google Sheets
        mergedList.push(sheetItem);
        hadRemoteChanges = true;
        return;
      }

      if (!inSheet && inLocal) {
        const localModified = inBase && (localSig !== baseSig);
        if (inBase && !localModified) {
          // Estava na base sincronizada, não foi editado aqui e sumiu da planilha:
          // foi excluído em outro dispositivo -> remove localmente sem ressuscitar
          hadRemoteChanges = true;
        } else {
          // Criado localmente neste dispositivo (ou editado offline) -> envia para planilha
          mergedList.push(localItem);
          deltaToPush.push(localItem);
        }
      }
    });

    return { mergedList, deltaToPush, hadRemoteChanges };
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
        nomeAtivo: (q.nomeAtivo && !String(q.nomeAtivo).startsWith('#'))
          ? q.nomeAtivo
          : (currentLocal.nomeAtivo || ticker),
        manual: googlePrice <= 0 && (Number(currentLocal.cotacaoAtual) || 0) > 0
      };
    });
  }

  function normalizeObjectMap(obj) {
    const clean = {};
    if (!obj || typeof obj !== 'object') return clean;
    Object.keys(obj).sort().forEach(k => {
      const val = String(obj[k] || '').trim();
      if (val) clean[k] = val;
    });
    return clean;
  }

  function mergeObjectMapThreeWay(sheetObj, localObj, baseObj, hasBaseSnapshot, forcePushMeta) {
    const cleanSheet = normalizeObjectMap(sheetObj);
    const cleanLocal = normalizeObjectMap(localObj);
    const cleanBase = normalizeObjectMap(baseObj);

    const sheetJson = JSON.stringify(cleanSheet);
    const localJson = JSON.stringify(cleanLocal);
    const baseJson = JSON.stringify(cleanBase);

    if (forcePushMeta || (hasBaseSnapshot && localJson !== baseJson)) {
      return {
        merged: cleanLocal,
        changedLocally: localJson !== sheetJson,
        changedRemotely: false
      };
    }

    return {
      merged: cleanSheet,
      changedLocally: false,
      changedRemotely: localJson !== sheetJson
    };
  }

  async function fetchWithTimeout(resource, options = {}, timeoutMs = 30000) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const response = await fetch(resource, {
        ...options,
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'follow',
        signal: controller ? controller.signal : undefined
      });
      return response;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function formatSyncErrorMessage(err) {
    const raw = err && err.message ? String(err.message) : String(err || 'Erro desconhecido');
    if (err && err.name === 'AbortError') {
      return 'Tempo limite esgotado (30s) ao conectar com o Google Sheets. Verifique sua internet.';
    }
    if (/failed to fetch|load failed|networkerror|network request failed/i.test(raw)) {
      return (
        'Falha de conexão (Failed to fetch) com o Google Apps Script.\n\n' +
        'Verifique:\n' +
        '1. Se há conexão com a internet no dispositivo;\n' +
        '2. Se a URL termina exatamente em /exec (sem espaços);\n' +
        '3. Se na implantação do Apps Script "Quem pode acessar" está como "Qualquer pessoa";\n' +
        '4. Se o navegador mobile (ex.: Brave/AdGuard ou aba anônima) não está bloqueando redirecionamentos de script.googleusercontent.com.'
      );
    }
    return raw;
  }

  async function syncWithGoogleSheets(mode = 'merge', forcePushMeta = false) {
    if (isSyncing) {
      queuedSync = {
        mode: mode === 'manual' || (queuedSync && queuedSync.mode === 'manual') ? 'manual' : mode,
        forcePushMeta: Boolean(forcePushMeta || (queuedSync && queuedSync.forcePushMeta))
      };
      return;
    }

    const { URL_KEY, TOKEN_KEY, state, saveState, safeStorageGet } = window.AppCore;
    const url = String(safeStorageGet(URL_KEY) || '').trim().replace(/\s+/g, '');
    const token = String(safeStorageGet(TOKEN_KEY) || '').trim();

    if (!url || !token) {
      if (window.AppQuotes) {
        await AppQuotes.refreshAllQuotes({ silent: true });
      }
      if (mode !== 'auto' && window.AppLayout) {
        AppLayout.openConfigModal();
      }
      return;
    }

    if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec/i.test(url)) {
      const invalidMsg = 'URL do Google Apps Script inválida. Ela deve começar com https://script.google.com/macros/s/... e terminar em /exec';
      if (window.AppLayout) AppLayout.updateSyncBadge('error', 'URL inválida');
      if (mode !== 'auto') alert(invalidMsg);
      return;
    }

    isSyncing = true;
    const btn = document.getElementById('btnSyncNow');
    if (btn) btn.disabled = true;
    if (window.AppLayout) AppLayout.updateSyncBadge('syncing', 'Sincronizando dados e cotações...');

    try {
      // 1. PULL: Busca sempre o estado mais atual do Google Sheets antes de decidir qualquer envio
      const getUrl = new URL(url);
      getUrl.searchParams.set('token', token);
      getUrl.searchParams.set('_t', String(Date.now()));

      const getRes = await fetchWithTimeout(getUrl.toString(), { method: 'GET' }, 30000);
      if (!getRes.ok) {
        throw new Error(`Erro HTTP ${getRes.status} ao ler dados do Google Sheets.`);
      }

      const getData = await getRes.json();
      if (getData.status !== 'ok') {
        throw new Error(getData.message || 'Erro ao ler dados do Google Sheets.');
      }

      if (getData.version && getData.version !== 'v10') {
        alert(
          'Aviso: Seu Google Apps Script ainda está na versão ' + getData.version + '.\n\n' +
          'Atualize o Code.gs para v10 e publique uma Nova versão (Implantar > Gerenciar implantações) para sincronizar todas as abas.'
        );
      }

      const baseSnapshot = loadSyncBaseSnapshot();
      const hasBaseSnapshot = Boolean(baseSnapshot && baseSnapshot.collections);
      const deletedSet = new Set((state.deletedIds || []).map(String));

      const deltasByCollection = {};
      let totalLocalItemsToPush = 0;
      let anyRemoteChanges = false;

      COLLECTIONS.forEach(col => {
        const sheetList = Array.isArray(getData[col]) ? getData[col] : [];
        const localList = Array.isArray(state[col]) ? state[col] : [];
        const baseColObj = hasBaseSnapshot ? (baseSnapshot.collections[col] || {}) : {};

        const { mergedList, deltaToPush, hadRemoteChanges } = mergeCollectionThreeWay(
          sheetList,
          localList,
          baseColObj,
          deletedSet
        );

        state[col] = mergedList;
        deltasByCollection[col] = deltaToPush;
        totalLocalItemsToPush += deltaToPush.length;
        if (hadRemoteChanges) anyRemoteChanges = true;
      });

      // Mesclagem em 3 vias para vínculos de objetivos e metaFaculdade
      const b3ObjMerge = mergeObjectMapThreeWay(
        getData.b3AtivoObjetivos,
        state.b3AtivoObjetivos,
        hasBaseSnapshot ? baseSnapshot.b3AtivoObjetivos : null,
        hasBaseSnapshot,
        forcePushMeta
      );
      state.b3AtivoObjetivos = b3ObjMerge.merged;

      const usdObjMerge = mergeObjectMapThreeWay(
        getData.usdAtivoObjetivos,
        state.usdAtivoObjetivos,
        hasBaseSnapshot ? baseSnapshot.usdAtivoObjetivos : null,
        hasBaseSnapshot,
        forcePushMeta
      );
      state.usdAtivoObjetivos = usdObjMerge.merged;

      let metaChangedLocally = false;
      const localMetaJson = JSON.stringify(state.metaFaculdade || null);
      const baseMetaJson = hasBaseSnapshot ? JSON.stringify(baseSnapshot.metaFaculdade || null) : null;
      if (forcePushMeta || (hasBaseSnapshot && localMetaJson !== baseMetaJson)) {
        metaChangedLocally = Boolean(state.metaFaculdade && typeof state.metaFaculdade === 'object');
      } else if (getData.metaFaculdade && typeof getData.metaFaculdade === 'object') {
        if (JSON.stringify(getData.metaFaculdade) !== localMetaJson) {
          anyRemoteChanges = true;
        }
        state.metaFaculdade = { ...(state.metaFaculdade || {}), ...getData.metaFaculdade };
      }

      mergeCotacoesFromServer(getData.cotacoes || []);

      const needsPush =
        forcePushMeta ||
        deletedSet.size > 0 ||
        totalLocalItemsToPush > 0 ||
        b3ObjMerge.changedLocally ||
        usdObjMerge.changedLocally ||
        metaChangedLocally;

      // 2. PUSH (apenas se houver alterações reais originadas neste dispositivo)
      if (needsPush) {
        const b3Tickers = Array.from(new Set([
          ...(state.operacoes || []).map(o => o.ticker),
          ...(state.proventos || []).map(p => p.ticker)
        ].filter(Boolean)));

        const usdTickers = Array.from(new Set([
          ...(state.investimentosUsd || []).filter(o => o.classeAtivo !== 'RENDA_FIXA_USD').map(o => o.ticker),
          ...(state.usdProventos || []).map(p => p.ticker)
        ].filter(Boolean)));

        const payload = {
          token,
          deletedIds: Array.from(deletedSet),
          operacoes: deltasByCollection.operacoes,
          proventos: deltasByCollection.proventos,
          contasMensais: deltasByCollection.contasMensais,
          cartaoCredito: deltasByCollection.cartaoCredito,
          investimentosUsd: deltasByCollection.investimentosUsd,
          usdProventos: deltasByCollection.usdProventos,
          conversoesUsd: deltasByCollection.conversoesUsd,
          rendaFixa: deltasByCollection.rendaFixa,
          objetivos: deltasByCollection.objetivos,
          metaFaculdade: state.metaFaculdade,
          b3AtivoObjetivos: state.b3AtivoObjetivos,
          usdAtivoObjetivos: state.usdAtivoObjetivos,
          b3Tickers,
          usdTickers
        };

        const postRes = await fetchWithTimeout(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload)
        }, 30000);

        if (!postRes.ok) {
          throw new Error(`Erro HTTP ${postRes.status} ao enviar dados para o Google Sheets.`);
        }

        const postData = await postRes.json();
        if (postData.status !== 'ok') {
          throw new Error(postData.message || 'Erro ao gravar dados no Google Sheets.');
        }

        // Atualiza com o retrato consolidado retornado pelo servidor após o merge
        COLLECTIONS.forEach(col => {
          if (Array.isArray(postData[col])) {
            state[col] = postData[col];
          }
        });
        if (postData.b3AtivoObjetivos && typeof postData.b3AtivoObjetivos === 'object') {
          state.b3AtivoObjetivos = postData.b3AtivoObjetivos;
        }
        if (postData.usdAtivoObjetivos && typeof postData.usdAtivoObjetivos === 'object') {
          state.usdAtivoObjetivos = postData.usdAtivoObjetivos;
        }
        if (postData.metaFaculdade && typeof postData.metaFaculdade === 'object') {
          state.metaFaculdade = { ...(state.metaFaculdade || {}), ...postData.metaFaculdade };
        }
        mergeCotacoesFromServer(postData.cotacoes || []);
        state.deletedIds = [];
      }

      if (window.AppQuotes) {
        await AppQuotes.refreshAllQuotes({ silent: true });
      }

      state.lastSync = new Date().toISOString();
      saveState();
      saveSyncBaseSnapshot(state);
      lastAutoPullAt = Date.now();

      if (window.AppLayout) {
        AppLayout.updateSyncBadge('connected', 'Sincronizado com Sheets');
        AppLayout.setLastSyncText(`Última sincronização: ${new Date(state.lastSync).toLocaleString('pt-BR')}`);
      }

      if (typeof window.onPageDataUpdated === 'function') {
        window.onPageDataUpdated();
      }
    } catch (err) {
      console.error('[AppSync] Erro de sincronização:', err);
      const friendlyMsg = formatSyncErrorMessage(err);
      if (window.AppLayout) {
        AppLayout.updateSyncBadge('error', 'Falha na sincronização');
        AppLayout.setLastSyncText(`Erro: ${friendlyMsg.split('\n')[0]}`);
      }
      if (mode !== 'auto') {
        alert('Erro ao sincronizar com Google Sheets:\n\n' + friendlyMsg);
      }
    } finally {
      isSyncing = false;
      if (btn) btn.disabled = false;

      if (queuedSync) {
        const next = queuedSync;
        queuedSync = null;
        setTimeout(() => {
          syncWithGoogleSheets(next.mode, next.forcePushMeta);
        }, 150);
      }
    }
  }

  function triggerAutoPullIfConfigured(force = false) {
    if (!window.AppCore) return;
    const { URL_KEY, TOKEN_KEY, safeStorageGet } = window.AppCore;
    const url = String(safeStorageGet(URL_KEY) || '').trim();
    const token = String(safeStorageGet(TOKEN_KEY) || '').trim();
    if (!url || !token) return;

    const now = Date.now();
    if (!force && now - lastAutoPullAt < 25000) return;
    lastAutoPullAt = now;
    syncWithGoogleSheets('auto');
  }

  // Pull automático ao abrir a página e ao voltar para a aba/app no celular ou desktop
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => triggerAutoPullIfConfigured(true), 200);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      triggerAutoPullIfConfigured(false);
    }
  });

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      triggerAutoPullIfConfigured(false);
    }
  });

  return { syncWithGoogleSheets };
})();
