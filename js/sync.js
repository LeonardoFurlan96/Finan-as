// js/sync.js
window.AppSync = (() => {
  const EXPECTED_BACKEND_VERSION = 'v11';
  const SYNC_BASE_KEY = 'financas_sync_base_snapshot_v2';
  const DIRTY_KEY = 'financas_sync_dirty_flag_v2';

  const COLLECTIONS = [
    { key: 'operacoes',        label: 'Ações B3 (Operações)' },
    { key: 'proventos',        label: 'Ações B3 (Proventos)' },
    { key: 'contasMensais',    label: 'Fluxo Mensal' },
    { key: 'cartaoCredito',    label: 'Cartão de Crédito' },
    { key: 'investimentosUsd', label: 'Dólar (Operações)' },
    { key: 'usdProventos',     label: 'Dólar (Proventos)' },
    { key: 'conversoesUsd',    label: 'Dólar (Conversões)' },
    { key: 'rendaFixa',        label: 'Renda Fixa' },
    { key: 'objetivos',        label: 'Objetivos' }
  ];

  const NUMERIC_KEYS = new Set([
    'quantidade', 'preco', 'taxas', 'valorLiquido', 'qtdBonificada', 'valor',
    'valorTotal', 'parcelas', 'valorBruto', 'impostoRetido', 'valorBRL',
    'cotacaoComercial', 'iofBRL', 'spreadBRL', 'valorUSD', 'cambioEfetivo',
    'valorAplicado', 'valorAtualBruto', 'impostos', 'valorAlvo', 'aporteMensal', 'taxaAnualPct'
  ]);

  let isSyncing = false;

  function getStorage() {
    const core = window.AppCore || {};
    return {
      safeGet: typeof core.safeStorageGet === 'function'
        ? core.safeStorageGet
        : (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } },
      safeSet: typeof core.safeStorageSet === 'function'
        ? core.safeStorageSet
        : (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} },
      safeRemove: typeof core.safeStorageRemove === 'function'
        ? core.safeStorageRemove
        : (k) => { try { localStorage.removeItem(k); } catch (_) {} }
    };
  }

  function loadDirtyState() {
    const { safeGet } = getStorage();
    try {
      const raw = safeGet(DIRTY_KEY);
      if (!raw) return { pending: false, tabs: [] };
      const parsed = JSON.parse(raw);
      return {
        pending: Boolean(parsed && parsed.pending),
        tabs: Array.isArray(parsed && parsed.tabs) ? parsed.tabs : []
      };
    } catch (_) {
      return { pending: false, tabs: [] };
    }
  }

  function saveDirtyState(dirtyObj) {
    const { safeSet } = getStorage();
    try {
      safeSet(DIRTY_KEY, JSON.stringify({
        pending: Boolean(dirtyObj && dirtyObj.pending),
        tabs: Array.from(new Set(Array.isArray(dirtyObj && dirtyObj.tabs) ? dirtyObj.tabs : [])),
        updatedAt: new Date().toISOString()
      }));
    } catch (_) {}
  }

  function clearDirtyState() {
    const { safeRemove } = getStorage();
    safeRemove(DIRTY_KEY);
  }

  function markDirty(collectionKey = null) {
    const cur = loadDirtyState();
    const tabs = new Set(cur.tabs);
    if (collectionKey) tabs.add(String(collectionKey));
    saveDirtyState({ pending: true, tabs: Array.from(tabs) });

    if (window.AppLayout) {
      AppLayout.updateSyncBadge('pending', 'Alterações pendentes (manual)');
      AppLayout.setLastSyncText('Alteração salva localmente. Clique em "Sincronizar Agora" para validar todas as abas e gravar na planilha.');
    }
  }

  function hasPendingLocalChanges() {
    const cur = loadDirtyState();
    const deleted = window.AppCore && Array.isArray(AppCore.state.deletedIds) ? AppCore.state.deletedIds : [];
    return Boolean(cur.pending || deleted.length > 0);
  }

  function normalizeRecordForKey(colKey, item) {
    if (!item || typeof item !== 'object') return item;
    const { normalizeYearMonth, parseBrDate, parseBrNumber } = window.AppCore;
    const copy = { ...item };

    if (colKey === 'cartaoCredito') {
      if (copy.dataCompra) copy.dataCompra = parseBrDate(copy.dataCompra) || String(copy.dataCompra).trim();
      const ym = normalizeYearMonth(copy.mesPrimeiraFatura) || normalizeYearMonth(copy.dataCompra);
      copy.mesPrimeiraFatura = ym;
      copy.valorTotal = parseBrNumber(copy.valorTotal);
      copy.parcelas = Math.max(1, parseInt(copy.parcelas, 10) || 1);
    } else if (colKey === 'contasMensais' || colKey === 'operacoes' || colKey === 'proventos' || colKey === 'usdProventos' || colKey === 'conversoesUsd') {
      if (copy.data) copy.data = parseBrDate(copy.data) || String(copy.data).trim();
    } else if (colKey === 'investimentosUsd') {
      if (copy.data) copy.data = parseBrDate(copy.data) || String(copy.data).trim();
      if (copy.vencimento) copy.vencimento = parseBrDate(copy.vencimento) || String(copy.vencimento).trim();
    } else if (colKey === 'rendaFixa') {
      if (copy.dataAplicacao) copy.dataAplicacao = parseBrDate(copy.dataAplicacao) || String(copy.dataAplicacao).trim();
      if (copy.vencimento) copy.vencimento = parseBrDate(copy.vencimento) || String(copy.vencimento).trim();
      if (!copy.objetivo) copy.objetivo = 'GERAL';
    } else if (colKey === 'objetivos') {
      if (copy.dataAlvo) copy.dataAlvo = parseBrDate(copy.dataAlvo) || String(copy.dataAlvo).trim();
    }

    return copy;
  }

  function canonicalRecordSignature(item) {
    if (!item || typeof item !== 'object') return '';
    const { parseBrNumber } = window.AppCore;
    const keys = Object.keys(item).sort();
    const norm = {};

    keys.forEach(k => {
      if (k === '_updatedAt' || k === 'syncUpdatedAt') return;
      const v = item[k];
      if (v === null || v === undefined || v === '' || v === false) return;

      if (NUMERIC_KEYS.has(k)) {
        const n = parseBrNumber(v);
        if (!isFinite(n) || n === 0) return;
        norm[k] = Number(n.toFixed(6));
      } else if (typeof v === 'boolean') {
        norm[k] = v;
      } else {
        const s = String(v).trim();
        if (s !== '' && s !== 'false') {
          norm[k] = s;
        }
      }
    });

    return JSON.stringify(norm);
  }

  function loadSyncBaseSnapshot() {
    const { safeGet } = getStorage();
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
    const { safeSet } = getStorage();
    const snapshot = {
      savedAt: new Date().toISOString(),
      version: EXPECTED_BACKEND_VERSION,
      collections: {},
      metaFaculdade: state.metaFaculdade || null,
      b3AtivoObjetivos: normalizeObjectMap(state.b3AtivoObjetivos),
      usdAtivoObjetivos: normalizeObjectMap(state.usdAtivoObjetivos)
    };

    COLLECTIONS.forEach(({ key }) => {
      const mapObj = {};
      (Array.isArray(state[key]) ? state[key] : []).forEach(rawItem => {
        const item = normalizeRecordForKey(key, rawItem);
        const id = String(item && item.id ? item.id : '').trim();
        if (id) mapObj[id] = canonicalRecordSignature(item);
      });
      snapshot.collections[key] = mapObj;
    });

    try {
      safeSet(SYNC_BASE_KEY, JSON.stringify(snapshot));
    } catch (err) {
      console.warn('[AppSync] Não foi possível salvar snapshot base:', err);
    }
  }

  function validateCollectionRecords(colKey, label, list) {
    const errors = [];
    const warnings = [];
    if (!Array.isArray(list)) {
      errors.push(`${label}: estrutura inválida (esperado lista).`);
      return { errors, warnings, normalized: [] };
    }

    const seenIds = new Set();
    const normalized = [];

    list.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') {
        errors.push(`${label}: registro #${idx + 1} inválido.`);
        return;
      }
      const item = normalizeRecordForKey(colKey, raw);
      const id = String(item.id || '').trim();
      if (!id) {
        warnings.push(`${label}: registro #${idx + 1} sem ID.`);
        return;
      }
      if (seenIds.has(id)) {
        warnings.push(`${label}: ID duplicado (${id}) mantido apenas uma vez.`);
        return;
      }
      seenIds.add(id);

      if (colKey === 'cartaoCredito') {
        if (!/^\d{4}-\d{2}$/.test(String(item.mesPrimeiraFatura || ''))) {
          errors.push(`${label}: compra "${item.descricao || id}" com mês da 1ª fatura inválido ("${item.mesPrimeiraFatura || ''}").`);
        }
        if (!isFinite(item.valorTotal) || item.valorTotal < 0) {
          errors.push(`${label}: compra "${item.descricao || id}" com valorTotal inválido.`);
        }
      }

      normalized.push(item);
    });

    return { errors, warnings, normalized };
  }

  function validateStateAllTabs(sourceObj, labelPrefix) {
    const errors = [];
    const warnings = [];
    const normalizedCollections = {};

    COLLECTIONS.forEach(({ key, label }) => {
      const res = validateCollectionRecords(key, `${labelPrefix} > ${label}`, sourceObj[key]);
      normalizedCollections[key] = res.normalized;
      res.errors.forEach(e => errors.push(e));
      res.warnings.forEach(w => warnings.push(w));
    });

    return { errors, warnings, normalizedCollections };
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

  function mergeCollectionThreeWay(sheetList, localList, baseColObj, deletedSet, hasBaseSnapshot) {
    const sheetMap = new Map();
    (sheetList || []).forEach(item => {
      const id = String(item && item.id ? item.id : '').trim();
      if (id && !deletedSet.has(id)) sheetMap.set(id, item);
    });

    const localMap = new Map();
    (localList || []).forEach(item => {
      const id = String(item && item.id ? item.id : '').trim();
      if (id && !deletedSet.has(id)) localMap.set(id, item);
    });

    const baseMap = new Map(Object.entries(baseColObj || {}));
    const allIds = new Set([...sheetMap.keys(), ...localMap.keys()]);

    const mergedList = [];
    const deltaToPush = [];
    let readNewCount = 0;
    let readUpdatedCount = 0;
    let readRemovedCount = 0;
    let pushNewCount = 0;
    let pushUpdatedCount = 0;
    let deleteCount = 0;

    deletedSet.forEach(delId => {
      const existedInSheet = (sheetList || []).some(item => String(item && item.id ? item.id : '').trim() === delId);
      if (existedInSheet) deleteCount++;
    });

    allIds.forEach(id => {
      if (deletedSet.has(id)) return;

      const inSheet = sheetMap.has(id);
      const inLocal = localMap.has(id);
      const inBase = hasBaseSnapshot && baseMap.has(id);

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
          mergedList.push(localItem);
          deltaToPush.push(localItem);
          pushUpdatedCount++;
        } else {
          mergedList.push(sheetItem);
          readUpdatedCount++;
        }
        return;
      }

      if (inSheet && !inLocal) {
        mergedList.push(sheetItem);
        readNewCount++;
        return;
      }

      if (!inSheet && inLocal) {
        const localModified = inBase && (localSig !== baseSig);
        if (inBase && !localModified) {
          // Estava sincronizado, não foi editado aqui e foi removido em outro dispositivo
          readRemovedCount++;
        } else {
          // Criado localmente (ou editado offline) -> envia para a planilha
          mergedList.push(localItem);
          deltaToPush.push(localItem);
          pushNewCount++;
        }
      }
    });

    return {
      mergedList,
      deltaToPush,
      stats: {
        localCount: (localList || []).length,
        sheetCount: (sheetList || []).length,
        mergedCount: mergedList.length,
        pushNewCount,
        pushUpdatedCount,
        deleteCount,
        readNewCount,
        readUpdatedCount,
        readRemovedCount
      }
    };
  }

  function mergeObjectMapThreeWay(sheetObj, localObj, baseObj, hasBaseSnapshot) {
    const cleanSheet = normalizeObjectMap(sheetObj);
    const cleanLocal = normalizeObjectMap(localObj);
    const cleanBase = normalizeObjectMap(baseObj);

    const sheetJson = JSON.stringify(cleanSheet);
    const localJson = JSON.stringify(cleanLocal);
    const baseJson = JSON.stringify(cleanBase);

    if (hasBaseSnapshot && localJson !== baseJson) {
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

  async function fetchWithTimeout(resource, options = {}, timeoutMs = 30000) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      return await fetch(resource, {
        ...options,
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'follow',
        signal: controller ? controller.signal : undefined
      });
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
        '4. Se bloqueadores do navegador não estão impedindo script.googleusercontent.com.'
      );
    }
    return raw;
  }

  function buildReportSummary(tabStatsList, configChanges) {
    const lines = [];
    tabStatsList.forEach(({ label, stats }) => {
      const actions = [];
      if (stats.pushNewCount > 0) actions.push(`+${stats.pushNewCount} enviar`);
      if (stats.pushUpdatedCount > 0) actions.push(`~${stats.pushUpdatedCount} atualizar`);
      if (stats.deleteCount > 0) actions.push(`-${stats.deleteCount} excluir`);
      if (stats.readNewCount > 0) actions.push(`+${stats.readNewCount} ler`);
      if (stats.readUpdatedCount > 0) actions.push(`↓${stats.readUpdatedCount} ler atualização`);
      if (stats.readRemovedCount > 0) actions.push(`×${stats.readRemovedCount} removido na planilha`);
      const actText = actions.length > 0 ? actions.join(', ') : 'ok (igual)';
      lines.push(`• ${label}: Local ${stats.localCount} | Planilha ${stats.sheetCount} → ${actText}`);
    });
    if (configChanges.length > 0) {
      lines.push(`• Configurações alteradas para gravar: ${configChanges.join(', ')}`);
    }
    return lines.join('\n');
  }

  async function syncWithGoogleSheets(mode = 'manual') {
    // Qualquer chamada não-manual disparada pelos page-*.js apenas sinaliza alteração local
    if (mode !== 'manual') {
      markDirty();
      return;
    }

    if (isSyncing) return;

    const { URL_KEY, TOKEN_KEY, state, saveState, safeStorageGet } = window.AppCore;
    const url = String(safeStorageGet(URL_KEY) || '').trim().replace(/\s+/g, '');
    const token = String(safeStorageGet(TOKEN_KEY) || '').trim();

    if (!url || !token) {
      if (window.AppLayout) AppLayout.openConfigModal();
      return;
    }

    if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec/i.test(url)) {
      if (window.AppLayout) AppLayout.updateSyncBadge('error', 'URL inválida');
      alert('URL do Google Apps Script inválida. Ela deve começar com https://script.google.com/macros/s/... e terminar em /exec');
      return;
    }

    isSyncing = true;
    const btn = document.getElementById('btnSyncNow');
    if (btn) btn.disabled = true;
    if (window.AppLayout) AppLayout.updateSyncBadge('syncing', 'Conferindo todas as abas...');

    try {
      // 1. VALIDAÇÃO PRÉVIA LOCAL DE TODAS AS 9 ABAS
      const localCheck = validateStateAllTabs(state, 'Local');
      if (localCheck.errors.length > 0) {
        throw new Error(
          'Inconsistência encontrada nos dados locais antes de sincronizar:\n\n' +
          localCheck.errors.join('\n')
        );
      }

      // 2. LEITURA SOMENTE-LEITURA DO GOOGLE SHEETS (GET)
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

      if (getData.version && getData.version !== EXPECTED_BACKEND_VERSION) {
        throw new Error(
          `Seu Google Apps Script está na versão "${getData.version}", mas esta atualização exige "${EXPECTED_BACKEND_VERSION}".\n\n` +
          'Atualize o Code.gs e clique em Implantar > Gerenciar implantações > Nova versão para evitar corrupção no Cartão de Crédito.'
        );
      }

      // 3. VALIDAÇÃO PRÉVIA REMOTA DE TODAS AS 9 ABAS
      const remoteCheck = validateStateAllTabs(getData, 'Planilha');
      if (remoteCheck.errors.length > 0) {
        throw new Error(
          'Inconsistência encontrada na planilha antes de aplicar os dados:\n\n' +
          remoteCheck.errors.join('\n')
        );
      }

      // 4. COMPARAÇÃO EM 3 VIAS (Base vs Local vs Planilha)
      const baseSnapshot = loadSyncBaseSnapshot();
      const hasBaseSnapshot = Boolean(baseSnapshot && baseSnapshot.collections);
      const deletedSet = new Set((state.deletedIds || []).map(String));

      const mergedCollections = {};
      const deltasByCollection = {};
      const dirtyCollections = [];
      const tabStatsList = [];
      let totalPushItems = 0;
      let totalDeletes = 0;

      COLLECTIONS.forEach(({ key, label }) => {
        const sheetList = remoteCheck.normalizedCollections[key];
        const localList = localCheck.normalizedCollections[key];
        const baseColObj = hasBaseSnapshot ? (baseSnapshot.collections[key] || {}) : {};

        const { mergedList, deltaToPush, stats } = mergeCollectionThreeWay(
          sheetList,
          localList,
          baseColObj,
          deletedSet,
          hasBaseSnapshot
        );

        mergedCollections[key] = mergedList;
        deltasByCollection[key] = deltaToPush;
        tabStatsList.push({ key, label, stats });

        if (deltaToPush.length > 0 || stats.deleteCount > 0) {
          dirtyCollections.push(key);
        }
        totalPushItems += deltaToPush.length;
        totalDeletes += stats.deleteCount;
      });

      const b3ObjMerge = mergeObjectMapThreeWay(
        getData.b3AtivoObjetivos,
        state.b3AtivoObjetivos,
        hasBaseSnapshot ? baseSnapshot.b3AtivoObjetivos : null,
        hasBaseSnapshot
      );
      const usdObjMerge = mergeObjectMapThreeWay(
        getData.usdAtivoObjetivos,
        state.usdAtivoObjetivos,
        hasBaseSnapshot ? baseSnapshot.usdAtivoObjetivos : null,
        hasBaseSnapshot
      );

      let metaChangedLocally = false;
      let mergedMeta = state.metaFaculdade;
      const localMetaJson = JSON.stringify(state.metaFaculdade || null);
      const baseMetaJson = hasBaseSnapshot ? JSON.stringify(baseSnapshot.metaFaculdade || null) : null;
      const sheetMetaJson = JSON.stringify(getData.metaFaculdade || null);
      if (hasBaseSnapshot && localMetaJson !== baseMetaJson && localMetaJson !== sheetMetaJson) {
        metaChangedLocally = Boolean(state.metaFaculdade && typeof state.metaFaculdade === 'object');
      } else if (getData.metaFaculdade && typeof getData.metaFaculdade === 'object') {
        mergedMeta = { ...(state.metaFaculdade || {}), ...getData.metaFaculdade };
      }

      const configChanges = [];
      if (b3ObjMerge.changedLocally) configChanges.push('Vínculos B3');
      if (usdObjMerge.changedLocally) configChanges.push('Vínculos Dólar');
      if (metaChangedLocally) configChanges.push('Meta Faculdade');

      const needsPush =
        totalPushItems > 0 ||
        totalDeletes > 0 ||
        configChanges.length > 0;

      const summaryText = buildReportSummary(tabStatsList, configChanges);

      // 5A. MODO SOMENTE LEITURA (nada foi atualizado localmente)
      if (!needsPush) {
        COLLECTIONS.forEach(({ key }) => {
          state[key] = mergedCollections[key];
        });
        state.b3AtivoObjetivos = b3ObjMerge.merged;
        state.usdAtivoObjetivos = usdObjMerge.merged;
        state.metaFaculdade = mergedMeta;
        state.deletedIds = [];
        mergeCotacoesFromServer(getData.cotacoes || []);

        state.lastSync = new Date().toISOString();
        saveState();
        saveSyncBaseSnapshot(state);
        clearDirtyState();

        if (window.AppLayout) {
          AppLayout.updateSyncBadge('connected', 'Leitura OK (sem alterações locais)');
          AppLayout.setLastSyncText(`Última verificação (somente leitura): ${new Date(state.lastSync).toLocaleString('pt-BR')}`);
        }
        if (typeof window.onPageDataUpdated === 'function') window.onPageDataUpdated();

        alert(
          'Conferência concluída — MODO SOMENTE LEITURA.\n' +
          'Nenhuma aba tinha alterações locais para gravar.\n\n' +
          summaryText
        );
        return;
      }

      // 5B. MODO ESCRITA (somente abas alteradas, com confirmação após conferência de todas)
      const confirmed = confirm(
        'Conferência de todas as abas concluída — MODO ESCRITA.\n' +
        'Somente as abas com alterações serão gravadas na planilha:\n\n' +
        summaryText +
        '\n\nDeseja prosseguir com o envio e leitura?'
      );

      if (!confirmed) {
        if (window.AppLayout) {
          AppLayout.updateSyncBadge('pending', 'Sincronização cancelada');
          AppLayout.setLastSyncText('Envio cancelado pelo usuário. Nenhum dado foi alterado.');
        }
        return;
      }

      if (window.AppLayout) AppLayout.updateSyncBadge('syncing', 'Gravando abas alteradas...');

      const payload = {
        token,
        deletedIds: Array.from(deletedSet),
        dirtyCollections
      };

      dirtyCollections.forEach(colKey => {
        payload[colKey] = deltasByCollection[colKey];
      });
      if (metaChangedLocally) payload.metaFaculdade = state.metaFaculdade;
      if (b3ObjMerge.changedLocally) payload.b3AtivoObjetivos = b3ObjMerge.merged;
      if (usdObjMerge.changedLocally) payload.usdAtivoObjetivos = usdObjMerge.merged;

      const touchedTickers = ['operacoes', 'proventos', 'investimentosUsd', 'usdProventos'].some(k => dirtyCollections.includes(k));
      if (touchedTickers) {
        payload.updateCotacoes = true;
        payload.b3Tickers = Array.from(new Set([
          ...(mergedCollections.operacoes || []).map(o => o.ticker),
          ...(mergedCollections.proventos || []).map(p => p.ticker)
        ].filter(Boolean)));
        payload.usdTickers = Array.from(new Set([
          ...(mergedCollections.investimentosUsd || []).filter(o => o.classeAtivo !== 'RENDA_FIXA_USD').map(o => o.ticker),
          ...(mergedCollections.usdProventos || []).map(p => p.ticker)
        ].filter(Boolean)));
      }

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

      // 6. VALIDAÇÃO PÓS-ESCRITA (trava contra zeramento inesperado)
      const postCheck = validateStateAllTabs(postData, 'Retorno pós-gravação');
      if (postCheck.errors.length > 0) {
        throw new Error(
          'A planilha retornou dados inválidos após a gravação. Seus dados locais foram preservados!\n\n' +
          postCheck.errors.join('\n')
        );
      }

      COLLECTIONS.forEach(({ key, label }) => {
        const expectedMin = mergedCollections[key].length;
        const returnedLen = postCheck.normalizedCollections[key].length;
        if (expectedMin > 0 && returnedLen === 0) {
          throw new Error(`Trava pós-gravação na aba "${label}": esperado >= ${expectedMin}, retornou 0. Dados locais mantidos intactos.`);
        }
      });

      COLLECTIONS.forEach(({ key }) => {
        state[key] = postCheck.normalizedCollections[key];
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

      state.lastSync = new Date().toISOString();
      saveState();
      saveSyncBaseSnapshot(state);
      clearDirtyState();

      const writtenList = Array.isArray(postData.writtenSheets) && postData.writtenSheets.length > 0
        ? postData.writtenSheets.join(', ')
        : 'nenhuma';

      if (window.AppLayout) {
        AppLayout.updateSyncBadge('connected', 'Sincronizado com Sheets');
        AppLayout.setLastSyncText(`Última sincronização (escrita: ${writtenList}): ${new Date(state.lastSync).toLocaleString('pt-BR')}`);
      }
      if (typeof window.onPageDataUpdated === 'function') window.onPageDataUpdated();

      alert(
        'Sincronização concluída e validada com sucesso!\n\n' +
        `Abas gravadas: ${writtenList}\n\n` +
        summaryText
      );
    } catch (err) {
      console.error('[AppSync] Erro de sincronização:', err);
      const friendlyMsg = formatSyncErrorMessage(err);
      if (window.AppLayout) {
        AppLayout.updateSyncBadge('error', 'Falha na sincronização');
        AppLayout.setLastSyncText(`Erro: ${friendlyMsg.split('\n')[0]}`);
      }
      alert('Erro ao sincronizar com Google Sheets:\n\n' + friendlyMsg);
    } finally {
      isSyncing = false;
      if (btn) btn.disabled = false;
    }
  }

  return {
    syncWithGoogleSheets,
    markDirty,
    hasPendingLocalChanges,
    getPendingStatus: loadDirtyState
  };
})();
