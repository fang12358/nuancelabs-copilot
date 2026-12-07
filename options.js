const PRESETS = {
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    asrModel: 'whisper-1'
  },
  siliconflow: {
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
    asrModel: 'FunAudioLLM/SenseVoiceSmall'
  },
  groq: {
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.1-8b-instant',
    asrModel: 'whisper-large-v3-turbo'
  },
  deepseek: {
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    asrModel: 'whisper-1'
  },
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
    asrModel: 'whisper-1'
  }
};

const fields = {
  baseUrl: document.getElementById('baseUrl'),
  apiKey: document.getElementById('apiKey'),
  model: document.getElementById('model'),
  level: document.getElementById('level'),
  debounceMs: document.getElementById('debounceMs')
};

const statusEl = document.getElementById('status');
const btnSave = document.getElementById('btn-save');
const btnTest = document.getElementById('btn-test');

function setStatus(text, type = '') {
  statusEl.textContent = text;
  statusEl.className = `status ${type}`;
}

async function load() {
  const { settings } = await chrome.storage.local.get('settings');
  const s = settings || {};
  fields.baseUrl.value = s.baseUrl || 'https://api.openai.com/v1';
  fields.apiKey.value = s.apiKey || '';
  fields.model.value = s.model || 'gpt-4o-mini';
  fields.level.value = s.level || 'beginner';
  fields.debounceMs.value = s.debounceMs || 700;
}

function collectSettings() {
  return {
    baseUrl: fields.baseUrl.value.trim(),
    apiKey: fields.apiKey.value.trim(),
    model: fields.model.value.trim() || 'gpt-4o-mini',
    level: fields.level.value,
    debounceMs: Math.max(300, Number(fields.debounceMs.value) || 650)
  };
}

document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = PRESETS[btn.dataset.preset];
    if (!preset) return;
    fields.baseUrl.value = preset.baseUrl;
    fields.model.value = preset.model;
    setStatus(`已填入 ${btn.textContent} 默认配置，请填写 API Key 后保存。`);
  });
});

btnSave.addEventListener('click', async () => {
  const settings = collectSettings();
  await chrome.storage.local.set({ settings });
  setStatus('✅ 设置已保存！回到 NuanceLabs 页面刷新即可生效。', 'ok');
});

btnTest.addEventListener('click', async () => {
  const settings = collectSettings();
  setStatus('正在测试连接...');
  const res = await chrome.runtime.sendMessage({
    type: 'TEST_CONNECTION',
    payload: settings
  });
  if (res?.ok) {
    setStatus(`✅ 连接成功！响应耗时 ${res.data.latencyMs}ms（返回：${res.data.reply}）`, 'ok');
  } else {
    setStatus(`❌ ${res?.error || '连接失败'}`, 'err');
  }
});

load();
