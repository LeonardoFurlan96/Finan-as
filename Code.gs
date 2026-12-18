/**
 * ============================================================================
 * GESTÃO PATRIMONIAL & FINANCEIRA — GOOGLE APPS SCRIPT (BACKEND v11)
 * ============================================================================
 * Correções v11:
 *  - Protege colunas de data, mês/ano (mesPrimeiraFatura) e taxas como TEXTO ('@'),
 *    impedindo o Google Sheets de converter "2026-12" em objeto Date.
 *  - Recupera automaticamente registros já corrompidos ("Tue Dec 01 2026...").
 *  - Verifica retorno de lock.tryLock() evitando sobrescrita simultânea.
 *  - Somente reescreve abas e configurações que realmente tiveram alterações
 *    (dirtyCollections / deltas / deletedIds) — nunca zera abas intactas.
 *  - Retorna relatório de integridade de todas as abas em leitura e escrita.
 *
 * COMO IMPLANTAR / ATUALIZAR:
 *  1. Defina sua senha na constante SENHA_SECRETA abaixo (mesma configurada no app).
 *  2. Salve o projeto (Ctrl+S).
 *  3. Clique em "Implantar" > "Gerenciar implantações" > ícone de lápis (Editar)
 *     > Versão: "Nova versão" > "Implantar".
 * ============================================================================
 */

const VERSION = 'v11';
const SENHA_SECRETA = 'SUA_SENHA_AQUI'; // <-- Substitua pela mesma senha configurada no painel do sistema

const SHEETS_SCHEMA = {
  Operacoes: [
    'id', 'data', 'tipo', 'ticker', 'corretora', 'quantidade', 'preco', 'taxas', 'observacao'
  ],
  Proventos: [
    'id', 'data', 'tipo', 'ticker', 'valorLiquido', 'qtdBonificada', 'observacao'
  ],
  ContasMensais: [
    'id', 'data', 'tipo', 'categoria', 'descricao', 'contaCartao', 'valor', 'status', 'observacao'
  ],
  CartaoCredito: [
    'id', 'dataCompra', 'cartao', 'categoria', 'descricao', 'valorTotal', 'parcelas', 'mesPrimeiraFatura', 'observacao'
  ],
  InvestimentosUSD: [
    'id', 'data', 'tipo', 'classeAtivo', 'ticker', 'nomeAtivo', 'corretora',
    'quantidade', 'preco', 'taxas', 'taxaRendimento', 'vencimento', 'observacao'
  ],
  UsdProventos: [
    'id', 'data', 'tipo', 'ticker', 'valorBruto', 'impostoRetido', 'valorLiquido', 'qtdBonificada', 'observacao'
  ],
  ConversoesUSD: [
    'id', 'data', 'tipo', 'corretora', 'valorBRL', 'cotacaoComercial',
    'iofBRL', 'spreadBRL', 'valorUSD', 'cambioEfetivo', 'observacao'
  ],
  RendaFixa: [
    'id', 'dataAplicacao', 'vencimento', 'objetivo', 'instituicao', 'emissor',
    'tipoTitulo', 'indexador', 'taxaContratada', 'valorAplicado', 'valorAtualBruto',
    'impostos', 'valorLiquido', 'resgateLiquidado', 'liquidezDiaria', 'observacao'
  ],
  Objetivos: [
    'id', 'icone', 'nome', 'dataAlvo', 'valorAlvo', 'aporteMensal', 'taxaAnualPct', 'observacao'
  ],
  Configuracoes: [
    'chave', 'valor'
  ],
  Cotacoes: [
    'ticker', 'mercado', 'cotacaoAtual', 'variacaoDiaPct', 'nomeAtivo'
  ]
};

const COLLECTIONS_DEF = [
  { key: 'operacoes',        sheet: 'Operacoes' },
  { key: 'proventos',        sheet: 'Proventos' },
  { key: 'contasMensais',    sheet: 'ContasMensais' },
  { key: 'cartaoCredito',    sheet: 'CartaoCredito' },
  { key: 'investimentosUsd', sheet: 'InvestimentosUSD' },
  { key: 'usdProventos',     sheet: 'UsdProventos' },
  { key: 'conversoesUsd',    sheet: 'ConversoesUSD' },
  { key: 'rendaFixa',        sheet: 'RendaFixa' },
  { key: 'objetivos',        sheet: 'Objetivos' }
];

const DATE_FIELDS = new Set([
  'data', 'dataAplicacao', 'vencimento', 'dataCompra', 'dataAlvo'
]);

const YEAR_MONTH_FIELDS = new Set([
  'mesPrimeiraFatura'
]);

const TEXT_FIELDS = new Set([
  'id', 'mesPrimeiraFatura', 'taxaContratada', 'taxaRendimento'
]);

const NUMERIC_FIELDS = new Set([
  'quantidade', 'preco', 'taxas', 'valorLiquido', 'qtdBonificada', 'valor',
  'valorTotal', 'parcelas', 'valorBruto', 'impostoRetido', 'valorBRL',
  'cotacaoComercial', 'iofBRL', 'spreadBRL', 'valorUSD', 'cambioEfetivo',
  'valorAplicado', 'valorAtualBruto', 'impostos', 'valorAlvo', 'aporteMensal', 'taxaAnualPct'
]);

const BOOLEAN_FIELDS = new Set([
  'resgateLiquidado'
]);

const MONTH_NAME_MAP = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
};

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function authorize(token) {
  if (!SENHA_SECRETA || SENHA_SECRETA === 'SUA_SENHA_AQUI') {
    throw new Error('Configure a variável SENHA_SECRETA no Code.gs antes de sincronizar.');
  }
  if (String(token || '').trim() !== String(SENHA_SECRETA).trim()) {
    throw new Error('Token / Senha de segurança inválido.');
  }
}

function formatDateIso(val, tz) {
  if (val === null || val === undefined || val === '') return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, tz || 'America/Sao_Paulo', 'yyyy-MM-dd');
  }
  const s = String(val).trim();
  if (!s) return '';
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return isoMatch[1] + '-' + isoMatch[2] + '-' + isoMatch[3];
  const brMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (brMatch) {
    return brMatch[3] + '-' + ('0' + brMatch[2]).slice(-2) + '-' + ('0' + brMatch[1]).slice(-2);
  }
  const jsDate = s.match(/^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})/);
  if (jsDate) {
    const mm = MONTH_NAME_MAP[jsDate[1].toLowerCase()];
    if (mm) return jsDate[3] + '-' + mm + '-' + ('0' + jsDate[2]).slice(-2);
  }
  return s;
}

function formatYearMonth(val, tz) {
  if (val === null || val === undefined || val === '') return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, tz || 'America/Sao_Paulo', 'yyyy-MM');
  }
  const s = String(val).trim();
  if (!s) return '';
  const ymMatch = s.match(/^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?(?:[T\s].*)?$/);
  if (ymMatch) {
    return ymMatch[1] + '-' + ('0' + ymMatch[2]).slice(-2);
  }
  const brFull = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (brFull) {
    return brFull[3] + '-' + ('0' + brFull[2]).slice(-2);
  }
  const brYm = s.match(/^(\d{1,2})\/(\d{4})$/);
  if (brYm) {
    return brYm[2] + '-' + ('0' + brYm[1]).slice(-2);
  }
  const jsDate = s.match(/^[A-Za-z]{3}\s+([A-Za-z]{3})\s+\d{1,2}\s+(\d{4})/);
  if (jsDate) {
    const mm = MONTH_NAME_MAP[jsDate[1].toLowerCase()];
    if (mm) return jsDate[2] + '-' + mm;
  }
  return s;
}

function parseNumberSafe(val) {
  if (typeof val === 'number') return isFinite(val) ? val : 0;
  if (val === null || val === undefined || val === '') return 0;
  let s = String(val).replace(/[R$US$\s]/g, '').trim();
  if (!s || s === '-') return 0;

  const hasComma = s.indexOf(',') !== -1;
  const hasDot = s.indexOf('.') !== -1;
  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    s = s.replace(',', '.');
  }

  const n = Number(s);
  return isFinite(n) ? n : 0;
}

function parseBooleanSafe(val) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  const s = String(val || '').trim().toUpperCase();
  return s === 'TRUE' || s === 'SIM' || s === '1' || s === 'YES';
}

function ensureSheetSchema(ss, sheetName) {
  const expectedHeaders = SHEETS_SCHEMA[sheetName];
  let sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
    sheet.getRange(1, 1, 1, expectedHeaders.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    return sheet;
  }

  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const currentHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || '').trim());

  if (currentHeaders.every(h => !h)) {
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
    sheet.getRange(1, 1, 1, expectedHeaders.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    return sheet;
  }

  const missingHeaders = expectedHeaders.filter(h => currentHeaders.indexOf(h) === -1);
  if (missingHeaders.length > 0) {
    const startCol = currentHeaders.length + 1;
    sheet.getRange(1, startCol, 1, missingHeaders.length).setValues([missingHeaders]);
    sheet.getRange(1, startCol, 1, missingHeaders.length).setFontWeight('bold');
  }

  return sheet;
}

function readSheetRecordsWithReport(ss, sheetName) {
  const sheet = ensureSheetSchema(ss, sheetName);
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) {
    return { records: [], warnings: [], rawRowCount: 0, skippedWithoutId: 0 };
  }

  const tz = ss.getSpreadsheetTimeZone() || 'America/Sao_Paulo';
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(h => String(h || '').trim());
  const expectedHeaders = SHEETS_SCHEMA[sheetName];
  const records = [];
  const warnings = [];
  let rawRowCount = 0;
  let skippedWithoutId = 0;

  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (row.every(cell => cell === '' || cell === null || cell === undefined)) continue;
    rawRowCount++;

    const rawObj = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      rawObj[key] = row[c];
    }

    if (sheetName === 'InvestimentosUSD') {
      if ((rawObj.preco === '' || rawObj.preco === undefined || rawObj.preco === null) && rawObj.precoUsd !== undefined) {
        rawObj.preco = rawObj.precoUsd;
      }
      if ((rawObj.taxas === '' || rawObj.taxas === undefined || rawObj.taxas === null) && rawObj.taxasUsd !== undefined) {
        rawObj.taxas = rawObj.taxasUsd;
      }
      if (!rawObj.classeAtivo) rawObj.classeAtivo = 'ACAO';
      if (!rawObj.nomeAtivo && rawObj.ticker) rawObj.nomeAtivo = String(rawObj.ticker).trim();
    }

    const cleanObj = {};
    for (let i = 0; i < expectedHeaders.length; i++) {
      const field = expectedHeaders[i];
      const val = rawObj[field];

      if (YEAR_MONTH_FIELDS.has(field)) {
        cleanObj[field] = formatYearMonth(val, tz);
      } else if (DATE_FIELDS.has(field)) {
        cleanObj[field] = formatDateIso(val, tz);
      } else if (NUMERIC_FIELDS.has(field)) {
        cleanObj[field] = parseNumberSafe(val);
      } else if (BOOLEAN_FIELDS.has(field)) {
        cleanObj[field] = parseBooleanSafe(val);
      } else {
        cleanObj[field] = val === null || val === undefined ? '' : String(val).trim();
      }
    }

    if (sheetName === 'CartaoCredito') {
      if (cleanObj.mesPrimeiraFatura && !/^\d{4}-\d{2}$/.test(cleanObj.mesPrimeiraFatura)) {
        warnings.push('CartaoCredito linha ' + (r + 1) + ': mesPrimeiraFatura inválido (' + cleanObj.mesPrimeiraFatura + ').');
      }
      if (cleanObj.parcelas < 1) cleanObj.parcelas = 1;
    }

    if (sheetName === 'RendaFixa') {
      if (!cleanObj.objetivo) cleanObj.objetivo = 'GERAL';
      const bruto = cleanObj.valorAtualBruto > 0 ? cleanObj.valorAtualBruto : cleanObj.valorAplicado;
      if (cleanObj.valorLiquido <= 0 && bruto > 0 && !cleanObj.resgateLiquidado) {
        cleanObj.valorLiquido = Math.max(0, Number((bruto - cleanObj.impostos).toFixed(2)));
      }
    }

    if (cleanObj.id) {
      records.push(cleanObj);
    } else {
      skippedWithoutId++;
    }
  }

  if (skippedWithoutId > 0) {
    warnings.push(sheetName + ': ' + skippedWithoutId + ' linha(s) ignorada(s) por falta de ID.');
  }

  return { records, warnings, rawRowCount, skippedWithoutId };
}

function readSheetRecords(ss, sheetName) {
  return readSheetRecordsWithReport(ss, sheetName).records;
}

function writeSheetRecords(ss, sheetName, records) {
  const sheet = ensureSheetSchema(ss, sheetName);
  const expectedHeaders = SHEETS_SCHEMA[sheetName];
  const tz = ss.getSpreadsheetTimeZone() || 'America/Sao_Paulo';
  const prevLastRow = sheet.getLastRow();
  const prevLastCol = Math.max(sheet.getLastColumn(), expectedHeaders.length);

  sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
  sheet.getRange(1, 1, 1, expectedHeaders.length).setFontWeight('bold');
  sheet.setFrozenRows(1);

  if (prevLastRow > 1) {
    sheet.getRange(2, 1, prevLastRow - 1, prevLastCol).clearContent();
  }
  if (prevLastCol > expectedHeaders.length) {
    sheet.getRange(1, expectedHeaders.length + 1, 1, prevLastCol - expectedHeaders.length).clearContent();
  }

  if (!Array.isArray(records) || records.length === 0) return;

  const rows = records.map(item => {
    return expectedHeaders.map(field => {
      const val = item[field];
      if (YEAR_MONTH_FIELDS.has(field)) {
        return formatYearMonth(val, tz);
      }
      if (DATE_FIELDS.has(field)) {
        return formatDateIso(val, tz);
      }
      if (NUMERIC_FIELDS.has(field)) {
        return parseNumberSafe(val);
      }
      if (BOOLEAN_FIELDS.has(field)) {
        return Boolean(parseBooleanSafe(val));
      }
      return val === null || val === undefined ? '' : String(val);
    });
  });

  // Força formato de texto simples ANTES de setValues() para impedir conversão automática em Date/%
  expectedHeaders.forEach((field, idx) => {
    if (TEXT_FIELDS.has(field) || DATE_FIELDS.has(field) || YEAR_MONTH_FIELDS.has(field)) {
      sheet.getRange(2, idx + 1, rows.length, 1).setNumberFormat('@');
    }
  });

  sheet.getRange(2, 1, rows.length, expectedHeaders.length).setValues(rows);
}

function readConfigMap(ss) {
  const sheet = ensureSheetSchema(ss, 'Configuracoes');
  const lastRow = sheet.getLastRow();
  const map = {};
  if (lastRow < 2) return map;

  const values = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  for (let i = 0; i < values.length; i++) {
    const key = String(values[i][0] || '').trim();
    const rawVal = values[i][1];
    if (!key) continue;
    try {
      map[key] = JSON.parse(String(rawVal));
    } catch (_) {
      map[key] = rawVal;
    }
  }
  return map;
}

function writeConfigMap(ss, configObj) {
  const sheet = ensureSheetSchema(ss, 'Configuracoes');
  const entries = Object.entries(configObj || {});
  const lastRow = Math.max(sheet.getLastRow(), 1);
  sheet.getRange(1, 1, lastRow, 2).clearContent();
  sheet.getRange(1, 1, 1, 2).setValues([['chave', 'valor']]);
  sheet.getRange(1, 1, 1, 2).setFontWeight('bold');
  sheet.setFrozenRows(1);

  if (entries.length === 0) return;
  const rows = entries.map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]);
  sheet.getRange(2, 1, rows.length, 2).setNumberFormat('@');
  sheet.getRange(2, 1, rows.length, 2).setValues(rows);
}

function readCotacoes(ss) {
  const sheet = ensureSheetSchema(ss, 'Cotacoes');
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
  const list = [];
  for (let i = 0; i < values.length; i++) {
    const ticker = String(values[i][0] || '').trim().toUpperCase();
    if (!ticker) continue;
    list.push({
      ticker: ticker,
      mercado: String(values[i][1] || 'B3').trim(),
      cotacaoAtual: parseNumberSafe(values[i][2]),
      variacaoDiaPct: parseNumberSafe(values[i][3]),
      nomeAtivo: String(values[i][4] || ticker).trim()
    });
  }
  return list;
}

function updateCotacoesSheet(ss, b3Tickers, usdTickers) {
  const sheet = ensureSheetSchema(ss, 'Cotacoes');
  const existing = readCotacoes(ss);

  const rows = [
    [
      'USDBRL',
      'CAMBIO',
      '=IFERROR(GOOGLEFINANCE("CURRENCY:USDBRL"), 0)',
      '=IFERROR(GOOGLEFINANCE("CURRENCY:USDBRL", "changepct"), 0)',
      'Dólar Comercial (USD/BRL)'
    ]
  ];

  const seen = { USDBRL: true };

  (b3Tickers || []).forEach(rawTk => {
    const tk = String(rawTk || '').trim().toUpperCase();
    if (!tk || seen[tk]) return;
    seen[tk] = true;
    rows.push([
      tk,
      'B3',
      '=IFERROR(GOOGLEFINANCE("' + tk + '"), 0)',
      '=IFERROR(GOOGLEFINANCE("' + tk + '", "changepct"), 0)',
      '=IFERROR(GOOGLEFINANCE("' + tk + '", "name"), "' + tk + '")'
    ]);
  });

  (usdTickers || []).forEach(rawTk => {
    const tk = String(rawTk || '').trim().toUpperCase();
    if (!tk || seen[tk]) return;
    seen[tk] = true;
    rows.push([
      tk,
      'USD',
      '=IFERROR(GOOGLEFINANCE("' + tk + '"), 0)',
      '=IFERROR(GOOGLEFINANCE("' + tk + '", "changepct"), 0)',
      '=IFERROR(GOOGLEFINANCE("' + tk + '", "name"), "' + tk + '")'
    ]);
  });

  existing.forEach(item => {
    if (!seen[item.ticker]) {
      seen[item.ticker] = true;
      rows.push([
        item.ticker,
        item.mercado || 'B3',
        '=IFERROR(GOOGLEFINANCE("' + item.ticker + '"), 0)',
        '=IFERROR(GOOGLEFINANCE("' + item.ticker + '", "changepct"), 0)',
        '=IFERROR(GOOGLEFINANCE("' + item.ticker + '", "name"), "' + item.ticker + '")'
      ]);
    }
  });

  const lastRow = Math.max(sheet.getLastRow(), 1);
  sheet.getRange(1, 1, lastRow, 5).clearContent();
  sheet.getRange(1, 1, 1, 5).setValues([SHEETS_SCHEMA.Cotacoes]);
  sheet.getRange(1, 1, 1, 5).setFontWeight('bold');
  sheet.setFrozenRows(1);

  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, 5).setValues(rows);
  }
}

function mergeServerAndClient(serverList, clientList, deletedSet) {
  const map = {};
  let removedCount = 0;

  (serverList || []).forEach(item => {
    const id = String(item.id || '').trim();
    if (!id) return;
    if (deletedSet.has(id)) {
      removedCount++;
      return;
    }
    map[id] = item;
  });

  (clientList || []).forEach(item => {
    const id = String(item.id || '').trim();
    if (!id || deletedSet.has(id)) return;
    map[id] = item;
  });

  return {
    merged: Object.keys(map).map(k => map[k]),
    removedCount: removedCount
  };
}

function buildFullStatePayload(ss, extraMeta) {
  const cfg = readConfigMap(ss);
  const counts = {};
  const warnings = [];
  const data = {};

  COLLECTIONS_DEF.forEach(col => {
    const rep = readSheetRecordsWithReport(ss, col.sheet);
    data[col.key] = rep.records;
    counts[col.key] = rep.records.length;
    rep.warnings.forEach(w => warnings.push(w));
  });

  return {
    status: 'ok',
    version: VERSION,
    mode: (extraMeta && extraMeta.mode) ? extraMeta.mode : 'read',
    writtenSheets: (extraMeta && Array.isArray(extraMeta.writtenSheets)) ? extraMeta.writtenSheets : [],
    integrityReport: {
      counts: counts,
      warnings: warnings,
      checkedAt: new Date().toISOString()
    },
    operacoes: data.operacoes,
    proventos: data.proventos,
    contasMensais: data.contasMensais,
    cartaoCredito: data.cartaoCredito,
    investimentosUsd: data.investimentosUsd,
    usdProventos: data.usdProventos,
    conversoesUsd: data.conversoesUsd,
    rendaFixa: data.rendaFixa,
    objetivos: data.objetivos,
    metaFaculdade: cfg.metaFaculdade || null,
    b3AtivoObjetivos: cfg.b3AtivoObjetivos || {},
    usdAtivoObjetivos: cfg.usdAtivoObjetivos || {},
    cotacoes: readCotacoes(ss)
  };
}

function doGet(e) {
  try {
    const token = e && e.parameter ? e.parameter.token : '';
    authorize(token);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    Object.keys(SHEETS_SCHEMA).forEach(name => ensureSheetSchema(ss, name));
    SpreadsheetApp.flush();

    return jsonResponse(buildFullStatePayload(ss, { mode: 'read', writtenSheets: [] }));
  } catch (err) {
    return jsonResponse({
      status: 'error',
      version: VERSION,
      message: err && err.message ? err.message : String(err)
    });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  let hasLock = false;
  try {
    hasLock = lock.tryLock(25000);
    if (!hasLock) {
      throw new Error('Planilha ocupada por outra operação. Aguarde alguns segundos e clique em Sincronizar novamente.');
    }

    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(rawBody);
    authorize(body.token);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    Object.keys(SHEETS_SCHEMA).forEach(name => ensureSheetSchema(ss, name));

    const deletedSet = new Set((Array.isArray(body.deletedIds) ? body.deletedIds : []).map(String));
    const dirtySet = new Set((Array.isArray(body.dirtyCollections) ? body.dirtyCollections : []).map(String));
    const writtenSheets = [];

    // Escreve SOMENTE nas abas com registros enviados, exclusões reais ou marcadas como alteradas
    COLLECTIONS_DEF.forEach(col => {
      const clientRecords = Array.isArray(body[col.key]) ? body[col.key] : [];
      const serverRecords = readSheetRecords(ss, col.sheet);
      const { merged, removedCount } = mergeServerAndClient(serverRecords, clientRecords, deletedSet);

      const shouldWrite = clientRecords.length > 0 || removedCount > 0 || dirtySet.has(col.key);
      if (!shouldWrite) return;

      // Trava anti-perda acidental: impede zerar aba populada se não houver exclusão explícita
      if (serverRecords.length > 0 && merged.length === 0 && removedCount === 0) {
        throw new Error('Trava de segurança acionada na aba ' + col.sheet + ': tentativa de apagar todos os registros sem exclusão explícita.');
      }

      writeSheetRecords(ss, col.sheet, merged);
      writtenSheets.push(col.sheet);
    });

    // Atualiza Configuracoes somente para as chaves efetivamente enviadas pelo cliente
    const hasMeta = Object.prototype.hasOwnProperty.call(body, 'metaFaculdade') && body.metaFaculdade && typeof body.metaFaculdade === 'object';
    const hasB3Obj = Object.prototype.hasOwnProperty.call(body, 'b3AtivoObjetivos') && body.b3AtivoObjetivos && typeof body.b3AtivoObjetivos === 'object';
    const hasUsdObj = Object.prototype.hasOwnProperty.call(body, 'usdAtivoObjetivos') && body.usdAtivoObjetivos && typeof body.usdAtivoObjetivos === 'object';

    if (hasMeta || hasB3Obj || hasUsdObj) {
      const currentCfg = readConfigMap(ss);
      if (hasMeta) currentCfg.metaFaculdade = body.metaFaculdade;
      if (hasB3Obj) currentCfg.b3AtivoObjetivos = body.b3AtivoObjetivos;
      if (hasUsdObj) currentCfg.usdAtivoObjetivos = body.usdAtivoObjetivos;
      writeConfigMap(ss, currentCfg);
      writtenSheets.push('Configuracoes');
    }

    // Atualiza fórmulas de cotações somente se abas de renda variável foram alteradas ou solicitado explicitamente
    const touchedTickers =
      writtenSheets.indexOf('Operacoes') !== -1 ||
      writtenSheets.indexOf('Proventos') !== -1 ||
      writtenSheets.indexOf('InvestimentosUSD') !== -1 ||
      writtenSheets.indexOf('UsdProventos') !== -1 ||
      body.updateCotacoes === true;

    if (touchedTickers && (Array.isArray(body.b3Tickers) || Array.isArray(body.usdTickers))) {
      updateCotacoesSheet(ss, body.b3Tickers || [], body.usdTickers || []);
      writtenSheets.push('Cotacoes');
    }

    SpreadsheetApp.flush();
    return jsonResponse(buildFullStatePayload(ss, { mode: writtenSheets.length > 0 ? 'write' : 'read', writtenSheets: writtenSheets }));
  } catch (err) {
    return jsonResponse({
      status: 'error',
      version: VERSION,
      message: err && err.message ? err.message : String(err)
    });
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (_) {}
    }
  }
}
