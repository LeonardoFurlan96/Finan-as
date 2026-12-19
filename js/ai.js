// js/ai.js
window.AppAI = (() => {
  function getApiKey() {
    const { GEMINI_KEY_STORAGE, safeStorageGet } = window.AppCore;
    return safeStorageGet(GEMINI_KEY_STORAGE) || '';
  }

  function saveApiKey(key) {
    const { GEMINI_KEY_STORAGE, safeStorageSet, safeStorageRemove } = window.AppCore;
    const clean = String(key || '').trim();
    if (!clean) {
      safeStorageRemove(GEMINI_KEY_STORAGE);
      return '';
    }
    safeStorageSet(GEMINI_KEY_STORAGE, clean);
    return clean;
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        resolve(res.split(',')[1] || '');
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function buildFilePart(file) {
    if (!file) return null;
    const ext = file.name.split('.').pop().toLowerCase();

    if (ext === 'pdf') {
      const base64Data = await fileToBase64(file);
      return {
        inline_data: {
          mime_type: 'application/pdf',
          data: base64Data
        }
      };
    }

    if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
      const base64Data = await fileToBase64(file);
      const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
      return {
        inline_data: {
          mime_type: mime,
          data: base64Data
        }
      };
    }

    if (['xlsx', 'xlsm', 'xls'].includes(ext) && typeof XLSX !== 'undefined') {
      const ab = await file.arrayBuffer();
      const wb = XLSX.read(new Uint8Array(ab), { type: 'array' });
      let combinedCsv = '';
      wb.SheetNames.forEach(name => {
        const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name]);
        if (csv && csv.trim()) {
          combinedCsv += `\n=== ABA: ${name} ===\n${csv}`;
        }
      });
      return { text: `Conteúdo da planilha (${file.name}):\n${combinedCsv}` };
    }

    const txt = await file.text();
    return { text: `Conteúdo do arquivo (${file.name}):\n${txt}` };
  }

  async function callGeminiJson(apiKey, parts, onProgress) {
    const models = [
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite'
    ];
    let lastError = null;

    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      if (onProgress && i > 0) {
        onProgress(`Alternando automaticamente para ${model}...`);
      }

      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify({
              contents: [{ parts }],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.1
              }
            })
          }
        );

        let data = {};
        try {
          data = await response.json();
        } catch (_) {
          data = {};
        }

        if (response.ok) {
          let rawText = (data.candidates?.[0]?.content?.parts || [])
            .filter(p => typeof p.text === 'string' && !p.thought)
            .map(p => p.text)
            .join('');
          if (!rawText) {
            throw new Error(`Resposta vazia retornada pelo modelo ${model}.`);
          }
          rawText = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
          try {
            return JSON.parse(rawText);
          } catch (parseErr) {
            throw new Error(`Resposta do modelo ${model} não é um JSON válido.`);
          }
        }

        const errMsg = data.error?.message || `Erro HTTP ${response.status}`;
        lastError = new Error(errMsg);

        if (/api key not valid|api_key_invalid/i.test(errMsg)) {
          throw lastError;
        }

        console.warn(`[AppAI] Modelo ${model} falhou (${errMsg}). Tentando próxima versão...`);
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (/api key not valid|api_key_invalid/i.test(lastError.message)) {
          throw lastError;
        }
        console.warn(`[AppAI] Erro ao consultar ${model}:`, lastError.message);
      }
    }

    throw lastError || new Error('Não foi possível obter resposta da API Gemini.');
  }

  return {
    getApiKey,
    saveApiKey,
    fileToBase64,
    buildFilePart,
    callGeminiJson
  };
})();
