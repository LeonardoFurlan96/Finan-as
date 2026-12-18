// js/layout.js
window.AppLayout = (() => {
  const NAV_ITEMS = [
    { key: 'mensal', icon: '📅', label: 'Fluxo Mensal', href: 'mensal.html' },
    { key: 'cartao', icon: '💳', label: 'Cartões', href: 'cartao.html' },
    { key: 'renda-fixa', icon: '🏦', label: 'Renda Fixa', href: 'renda-fixa.html' },
    { key: 'b3', icon: '📈', label: 'Ações B3', href: 'b3.html' },
    { key: 'dolar', icon: '💵', label: 'Dólar (USD)', href: 'dolar.html' },
    { key: 'objetivos', icon: '🎯', label: 'Objetivos', href: 'objetivos.html' }
  ];

  function detectActivePage() {
    const path = window.location.pathname.split('/').pop() || 'mensal.html';
    const found = NAV_ITEMS.find(item => item.href === path);
    return found ? found.key : 'mensal';
  }

  function init(activeKey) {
    const currentKey = activeKey || detectActivePage();
    renderHeader(currentKey);
    renderConfigModal();

    const { URL_KEY, TOKEN_KEY, state } = window.AppCore;
    const hasConfig = Boolean(AppCore.safeStorageGet(URL_KEY) && AppCore.safeStorageGet(TOKEN_KEY));
    const hasPending = Boolean(window.AppSync && typeof AppSync.hasPendingLocalChanges === 'function' && AppSync.hasPendingLocalChanges());

    if (!hasConfig) {
      updateSyncBadge('disconnected', 'Não conectado ao Sheets');
    } else if (hasPending) {
      updateSyncBadge('pending', 'Alterações pendentes (manual)');
    } else {
      updateSyncBadge('connected', 'Conectado (sincronismo manual)');
    }

    if (hasPending) {
      setLastSyncText('Há alterações locais não enviadas. Clique em "Sincronizar Agora" para validar e gravar na planilha.');
    } else if (state.lastSync) {
      setLastSyncText(`Última sincronização: ${new Date(state.lastSync).toLocaleString('pt-BR')} (modo manual)`);
    }
  }

  function renderHeader(currentKey) {
    const container = document.getElementById('app-header');
    if (!container) return;

    const navLinksHtml = NAV_ITEMS.map(item => {
      const isActive = item.key === currentKey;
      const cls = isActive
        ? 'border-b-2 border-blue-600 text-blue-600 font-semibold'
        : 'text-slate-600 hover:text-slate-900 border-b-2 border-transparent font-medium';
      return `
        <a href="${item.href}" class="py-3.5 px-1 text-sm whitespace-nowrap transition flex items-center gap-1.5 ${cls}">
          <span>${item.icon}</span>
          <span>${item.label}</span>
        </a>
      `;
    }).join('');

    container.innerHTML = `
      <header class="bg-slate-900 text-white shadow-md">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div class="flex flex-wrap items-center gap-2.5">
              <a href="mensal.html" class="text-xl font-bold tracking-tight hover:text-blue-300 transition">
                Gestão Patrimonial &amp; Financeira
              </a>
              <span id="syncStatusBadge" class="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                Verificando...
              </span>
            </div>
            <p id="lastSyncText" class="text-xs text-slate-400 mt-1">
              Dados salvos localmente no navegador. Sincronismo manual com Google Sheets.
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button type="button" onclick="window.AppSync && AppSync.syncWithGoogleSheets('manual')" id="btnSyncNow"
              class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold transition flex items-center gap-1.5 shadow-sm">
              <span>🔄</span> Sincronizar Agora
            </button>
            <button type="button" onclick="AppCore.exportFullExcelBackup()"
              class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium transition">
              📥 Backup Excel
            </button>
            <button type="button" onclick="AppLayout.openConfigModal()"
              class="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold transition">
              ⚙️ Configurar Sheets
            </button>
          </div>
        </div>
      </header>

      <nav class="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex space-x-6 overflow-x-auto">
          ${navLinksHtml}
        </div>
      </nav>
    `;
  }

  function renderConfigModal() {
    if (document.getElementById('configModal')) return;
    const modalWrapper = document.createElement('div');
    modalWrapper.innerHTML = `
      <div id="configModal" class="fixed inset-0 bg-slate-900/60 hidden items-center justify-center z-50 p-4">
        <div class="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
          <div class="flex items-center justify-between">
            <h3 class="text-lg font-bold text-slate-900">Conectar ao Google Planilhas (v11)</h3>
            <button type="button" onclick="AppLayout.closeConfigModal()" class="text-slate-400 hover:text-slate-600 text-xl font-bold">&times;</button>
          </div>

          <p class="text-xs text-slate-600 leading-relaxed">
            Informe a <strong>URL do app da Web</strong> (termina em <code>/exec</code>) e a <strong>Senha / Token</strong> configurada na variável <code>SENHA_SECRETA</code> do seu Google Apps Script (v11). A sincronização ocorrerá somente ao clicar em <strong>Sincronizar Agora</strong>.
          </p>

          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">URL do Web App (Apps Script)</label>
            <input type="url" id="sheetsWebAppUrlInput" placeholder="https://script.google.com/macros/s/AKfycb.../exec"
              class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>

          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Senha / Token de Segurança</label>
            <div class="flex gap-2">
              <input type="password" id="sheetsSecretTokenInput" placeholder="Digite a senha definida no script"
                class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
              <button type="button" onclick="AppLayout.toggleTokenVisibility()" id="btnToggleToken"
                class="px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50">Mostrar</button>
            </div>
          </div>

          <div class="flex items-center justify-between pt-2 gap-2">
            <button type="button" onclick="AppLayout.disconnectGoogleSheets()"
              class="px-3 py-2 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50">Desconectar</button>
            <div class="flex gap-2">
              <button type="button" onclick="AppLayout.closeConfigModal()"
                class="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50">Cancelar</button>
              <button type="button" onclick="AppLayout.saveConfigAndSync()"
                class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Salvar e Sincronizar</button>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modalWrapper.firstElementChild);
  }

  function updateSyncBadge(status, text) {
    const badge = document.getElementById('syncStatusBadge');
    if (!badge) return;
    badge.textContent = text;
    badge.className = 'text-xs px-2.5 py-0.5 rounded-full border ';
    if (status === 'connected') badge.className += 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
    else if (status === 'syncing') badge.className += 'bg-blue-500/20 text-blue-300 border-blue-500/30';
    else if (status === 'error') badge.className += 'bg-rose-500/20 text-rose-300 border-rose-500/30';
    else if (status === 'pending') badge.className += 'bg-amber-500/25 text-amber-200 border-amber-400/50';
    else badge.className += 'bg-amber-500/20 text-amber-300 border-amber-500/30';
  }

  function setLastSyncText(text) {
    const el = document.getElementById('lastSyncText');
    if (el) el.textContent = text;
  }

  function openConfigModal() {
    const { URL_KEY, TOKEN_KEY, safeStorageGet } = window.AppCore;
    document.getElementById('sheetsWebAppUrlInput').value = safeStorageGet(URL_KEY) || '';
    const tokenInput = document.getElementById('sheetsSecretTokenInput');
    tokenInput.value = safeStorageGet(TOKEN_KEY) || '';
    tokenInput.type = 'password';
    document.getElementById('btnToggleToken').textContent = 'Mostrar';
    const modal = document.getElementById('configModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeConfigModal() {
    const modal = document.getElementById('configModal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function toggleTokenVisibility() {
    const input = document.getElementById('sheetsSecretTokenInput');
    const btn = document.getElementById('btnToggleToken');
    if (input.type === 'password') {
      input.type = 'text';
      btn.textContent = 'Ocultar';
    } else {
      input.type = 'password';
      btn.textContent = 'Mostrar';
    }
  }

  function saveConfigAndSync() {
    const { URL_KEY, TOKEN_KEY, safeStorageSet } = window.AppCore;
    const url = document.getElementById('sheetsWebAppUrlInput').value.trim().replace(/\s+/g, '');
    const token = document.getElementById('sheetsSecretTokenInput').value.trim();

    if (!url || !url.startsWith('https://script.google.com/')) {
      alert('Insira uma URL válida do Google Apps Script iniciando com https://script.google.com/');
      return;
    }
    if (!token) {
      alert('Informe a Senha / Token definida na variável SENHA_SECRETA do Apps Script.');
      return;
    }

    safeStorageSet(URL_KEY, url);
    safeStorageSet(TOKEN_KEY, token);
    closeConfigModal();
    if (window.AppSync) AppSync.syncWithGoogleSheets('manual');
  }

  function disconnectGoogleSheets() {
    const { URL_KEY, TOKEN_KEY, safeStorageRemove } = window.AppCore;
    safeStorageRemove(URL_KEY);
    safeStorageRemove(TOKEN_KEY);
    updateSyncBadge('disconnected', 'Não conectado ao Sheets');
    setLastSyncText('Operando apenas em cache local do navegador.');
    closeConfigModal();
  }

  return {
    init,
    updateSyncBadge,
    setLastSyncText,
    openConfigModal,
    closeConfigModal,
    toggleTokenVisibility,
    saveConfigAndSync,
    disconnectGoogleSheets
  };
})();
