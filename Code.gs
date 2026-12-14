/**
 * ============================================================================
 * GESTÃO PATRIMONIAL & FINANCEIRA — GOOGLE APPS SCRIPT (BACKEND v10)
 * ============================================================================
 * Compatível com:
 *  - Fluxo Mensal (ContasMensais)
 *  - Cartões de Crédito (CartaoCredito)
 *  - Renda Fixa (RendaFixa — com impostos, valorLiquido e resgateLiquidado)
 *  - Ações B3 (Operacoes, Proventos)
 *  - Dólar / Internacional (InvestimentosUSD, UsdProventos, ConversoesUSD)
 *  - Objetivos Financeiros (Objetivos + vínculos B3/USD em Configuracoes)
 *  - Cotações automáticas via GOOGLEFINANCE (Cotacoes)
 *
 * COMO IMPLANTAR / ATUALIZAR:
 *  1. Defina sua senha na constante SENHA_SECRETA abaixo (mesma configurada no app).
 *  2. Salve o projeto (Ctrl+S).
 *  3. Clique em "Implantar" > "Gerenciar implantações" > ícone de lápis (Editar)
 *     > Versão: "Nova versão" > "Implantar".
 * ============================================================================
 */

const VERSION = 'v10';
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

const DATE_FIELDS = new Set([
  'data', 'dataAplicacao', 'vencimento', 'dataCompra', 'dataAlvo'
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
  const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const brMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (brMatch) {
    return brMatch[3] + '-' + ('0' + brMatch[2]).slice(-2) + '-' + ('0' + brMatch[1]).slice(-2);
  }
  return s;
}

function parseNumberSafe(val) {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (val === null || val === undefined || val === '') return 0;
  let s = String(val).replace(/[R$US$\s]/g, '').trim();
  if (!s || s === '-') return 0;
  if (s.indexOf(',') !== -1 && s.indexOf('.') !== -1) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.indexOf(',') !== -1) {
    s = s.replace(',', '.');
  }
  const n = Number(s);
  return isNaN(n) ? 0 : n;
}

function parseBooleanSafe(val) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  const s = String(val || '').trim().toUpperCase();
  return s === 'TRUE' || s === 'SIM' || s === '1' || s === 'YES';
}

/**
 * Garante que a aba existe e possui todas as colunas esperadas no cabeçalho.
 * Se a aba já existir com colunas antigas, adiciona apenas as colunas faltantes
 * sem apagar nenhum dado existente.
 */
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

/**
 * Lê os registros de uma aba mapeando cada coluna pelo nome do cabeçalho.
 * Inclui retrocompatibilidade automática para abas legadas (ex.: InvestimentosUSD).
 */
function readSheetRecords(ss, sheetName) {
  const sheet = ensureSheetSchema(ss, sheetName);
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];

  const tz = ss.getSpreadsheetTimeZone() || 'America/Sao_Paulo';
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(h => String(h || '').trim());
  const records = [];

  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (row.every(cell => cell === '' || cell === null || cell === undefined)) continue;

    const rawObj = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      rawObj[key] = row[c];
    }

    // Retrocompatibilidade para linhas antigas da aba InvestimentosUSD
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

    // Normaliza conforme o schema oficial da aba
    const expectedHeaders = SHEETS_SCHEMA[sheetName];
    const cleanObj = {};
    for (let i = 0; i < expectedHeaders.length; i++) {
      const field = expectedHeaders[i];
      const val = rawObj[field];

      if (DATE_FIELDS.has(field)) {
        cleanObj[field] = formatDateIso(val, tz);
      } else if (NUMERIC_FIELDS.has(field)) {
        cleanObj[field] = parseNumberSafe(val);
      } else if (BOOLEAN_FIELDS.has(field)) {
        cleanObj[field] = parseBooleanSafe(val);
      } else {
        cleanObj[field] = val === null || val === undefined ? '' : String(val).trim();
      }
    }

    // Garante consistência de valorLiquido em RendaFixa para linhas migradas sem valorLiquido preenchido
    if (sheetName === 'RendaFixa') {
      if (!cleanObj.objetivo) cleanObj.objetivo = 'GERAL';
      const bruto = cleanObj.valorAtualBruto > 0 ? cleanObj.valorAtualBruto : cleanObj.valorAplicado;
      if (cleanObj.valorLiquido <= 0 && bruto > 0 && !cleanObj.resgateLiquidado) {
        cleanObj.valorLiquido = Math.max(0, Number((bruto - cleanObj.impostos).toFixed(2)));
      }
    }

    if (cleanObj.id) {
      records.push(cleanObj);
    }
  }

  return records;
}

/**
 * Sobrescreve os dados de uma aba usando o cabeçalho canônico oficial.
 */
function writeSheetRecords(ss, sheetName, records) {
  const sheet = ensureSheetSchema(ss, sheetName);
  const expectedHeaders = SHEETS_SCHEMA[sheetName];
  const currentLastCol = Math.max(sheet.getLastColumn(), expectedHeaders.length);

  // Limpa conteúdo antigo para evitar sobra de colunas legadas fora de ordem
  sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), currentLastCol).clearContent();
  sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
  sheet.getRange(1, 1, 1, expectedHeaders.length).setFontWeight('bold');
  sheet.setFrozenRows(1);

  if (!Array.isArray(records) || records.length === 0) return;

  const rows = records.map(item => {
    return expectedHeaders.map(field => {
      const val = item[field];
      if (DATE_FIELDS.has(field)) {
        return formatDateIso(val, 'America/Sao_Paulo');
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
  const existingMap = {};
  existing.forEach(item => {
    existingMap[item.ticker] = item;
  });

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

  // Preserva eventuais tickers adicionais que já existiam na aba Cotacoes
  existing.forEach(item => {
    if (!seen[item.ticker]) {
      seen[item.ticker] = true;
      const mkt = item.mercado || 'B3';
      rows.push([
        item.ticker,
        mkt,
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
  (serverList || []).forEach(item => {
    const id = String(item.id || '').trim();
    if (id && !deletedSet.has(id)) {
      map[id] = item;
    }
  });
  (clientList || []).forEach(item => {
    const id = String(item.id || '').trim();
    if (id && !deletedSet.has(id)) {
      map[id] = item; // Dados enviados pelo cliente sobrescrevem edições do mesmo ID
    }
  });
  return Object.keys(map).map(k => map[k]);
}

function buildFullStatePayload(ss) {
  const cfg = readConfigMap(ss);
  return {
    status: 'ok',
    version: VERSION,
    operacoes: readSheetRecords(ss, 'Operacoes'),
    proventos: readSheetRecords(ss, 'Proventos'),
    contasMensais: readSheetRecords(ss, 'ContasMensais'),
    cartaoCredito: readSheetRecords(ss, 'CartaoCredito'),
    investimentosUsd: readSheetRecords(ss, 'InvestimentosUSD'),
    usdProventos: readSheetRecords(ss, 'UsdProventos'),
    conversoesUsd: readSheetRecords(ss, 'ConversoesUSD'),
    rendaFixa: readSheetRecords(ss, 'RendaFixa'),
    objetivos: readSheetRecords(ss, 'Objetivos'),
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
    // Garante que todas as abas e colunas novas existam mesmo em uma leitura simples
    Object.keys(SHEETS_SCHEMA).forEach(name => ensureSheetSchema(ss, name));
    SpreadsheetApp.flush();

    return jsonResponse(buildFullStatePayload(ss));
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
  try {
    lock.tryLock(15000);

    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(rawBody);
    authorize(body.token);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    Object.keys(SHEETS_SCHEMA).forEach(name => ensureSheetSchema(ss, name));

    const deletedSet = new Set((Array.isArray(body.deletedIds) ? body.deletedIds : []).map(String));

    const collections = [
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

    collections.forEach(col => {
      const serverRecords = readSheetRecords(ss, col.sheet);
      const clientRecords = Array.isArray(body[col.key]) ? body[col.key] : [];
      const merged = mergeServerAndClient(serverRecords, clientRecords, deletedSet);
      writeSheetRecords(ss, col.sheet, merged);
    });

    // Atualiza Configuracoes (metaFaculdade, b3AtivoObjetivos, usdAtivoObjetivos)
    const currentCfg = readConfigMap(ss);
    if (body.metaFaculdade && typeof body.metaFaculdade === 'object') {
      currentCfg.metaFaculdade = body.metaFaculdade;
    }
    if (body.b3AtivoObjetivos && typeof body.b3AtivoObjetivos === 'object') {
      currentCfg.b3AtivoObjetivos = body.b3AtivoObjetivos;
    }
    if (body.usdAtivoObjetivos && typeof body.usdAtivoObjetivos === 'object') {
      currentCfg.usdAtivoObjetivos = body.usdAtivoObjetivos;
    }
    writeConfigMap(ss, currentCfg);

    // Atualiza fórmulas de cotações
    updateCotacoesSheet(ss, body.b3Tickers || [], body.usdTickers || []);

    SpreadsheetApp.flush();
    return jsonResponse(buildFullStatePayload(ss));
  } catch (err) {
    return jsonResponse({
      status: 'error',
      version: VERSION,
      message: err && err.message ? err.message : String(err)
    });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}
