const DEFAULT_SETTINGS = {
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
  level: 'beginner',
  autoGenerate: true,
  debounceMs: 650
};

let activeStreamController = null;

async function getSettings() {
  const data = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
}

function normalizeBaseUrl(url) {
  return (url || '').trim().replace(/\/+$/, '');
}

async function buildPrompts({ tutorText, history = [], userHint = '' }) {
  const settings = await getSettings();
  const isBeginner = settings.level !== 'intermediate';

  const systemPrompt = isBeginner
    ? `你是【英语零基础】用户的实时口语提词器。外教刚说了一句英文（或用户输入中文），请立刻生成 1 句最自然、简单好念、适合日常接话的英文回答。
严格按下面 2 行纯文本格式输出（不要 Markdown、不要音标、不要多余解释、用 | 分隔）：
ZH|用一句大白话中文翻译外教的话（若只有中文输入则留空）
R1|6~12个词的简单地道英文|中文意思`
    : `你是英语口语陪练实时提词器。请根据外教的话（或用户中文提示）生成 1 句自然地道的日常英文回答。
严格按下面 2 行纯文本格式输出（不要 Markdown、不要音标、不要多余解释、用 | 分隔）：
ZH|一句话概括外教刚才说的中文意思
R1|自然地道的英文回答|中文意思`;

  const recentHistory = history
    .slice(-4)
    .map((item) => `${item.role === 'user' ? 'User' : 'Tutor'}: ${item.text}`)
    .join('\n');

  let userPrompt = '';
  if (userHint && tutorText) {
    userPrompt = `对话：\n${recentHistory}\n外教：${tutorText}\n用户想表达：${userHint}`;
  } else if (userHint) {
    userPrompt = `用户想用英文说：${userHint}`;
  } else {
    userPrompt = `${recentHistory ? `上文：\n${recentHistory}\n` : ''}外教刚说：${tutorText}`;
  }

  return { settings, systemPrompt, userPrompt };
}

function parsePipeLines(fullText) {
  const result = { tutorSummaryZh: '', replies: [] };
  const lines = (fullText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  for (const line of lines) {
    if (line.startsWith('ZH|')) {
      result.tutorSummaryZh = line.slice(3).trim();
    } else if (/^R1\|/i.test(line) && result.replies.length === 0) {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length >= 3) {
        let english = '';
        let chinese = '';
        if (parts.length === 3) {
          english = parts[1];
          chinese = parts[2];
        } else if (/[a-zA-Z]{2,}/.test(parts[1]) && !/[a-zA-Z]{2,}/.test(parts[2])) {
          english = parts[1];
          chinese = parts[2];
        } else {
          english = parts[2];
          chinese = parts[3] || '';
        }
        result.replies.push({
          tag: '自然回答',
          english,
          chinese
        });
      }
    }
  }
  return result;
}

function extractJsonFallback(text) {
  const trimmed = (text || '').trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (match) return JSON.parse(match[1].trim());
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    return null;
  }
}

async function streamReplies(payload, port) {
  if (activeStreamController) {
    activeStreamController.abort();
  }
  activeStreamController = new AbortController();
  const signal = activeStreamController.signal;

  const { settings, systemPrompt, userPrompt } = await buildPrompts(payload);
  if (!settings.apiKey) throw new Error('请先在设置页填写 API Key');
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  if (!baseUrl) throw new Error('请先在设置页填写 API Base URL');

  const body = {
    model: settings.model,
    temperature: 0.4,
    max_tokens: 120,
    stream: true,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ]
  };

  if (/qwen3/i.test(settings.model || '')) {
    body.enable_thinking = false;
  }

  let response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.apiKey}`
    },
    body: JSON.stringify(body)
  });

  if (!response.ok && response.status === 400 && 'enable_thinking' in body) {
    delete body.enable_thinking;
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey}`
      },
      body: JSON.stringify(body)
    });
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`API 请求失败 (${response.status}): ${errText.slice(0, 200)}`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('浏览器不支持流式读取响应');

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let accumulated = '';
  let lastSentKey = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (dataStr === '[DONE]') continue;

      try {
        const json = JSON.parse(dataStr);
        const delta = json?.choices?.[0]?.delta?.content || '';
        if (!delta) continue;
        accumulated += delta;

        const lastNewline = accumulated.lastIndexOf('\n');
        if (lastNewline !== -1) {
          const completedPart = accumulated.slice(0, lastNewline);
          const parsed = parsePipeLines(completedPart);
          const key = `${parsed.tutorSummaryZh}|${parsed.replies.length}`;
          if (key !== lastSentKey && (parsed.tutorSummaryZh || parsed.replies.length > 0)) {
            lastSentKey = key;
            port.postMessage({ type: 'STREAM_PARTIAL', data: parsed });
          }
        }
      } catch {
        // Ignore partial SSE JSON chunks
      }
    }
  }

  let finalParsed = parsePipeLines(accumulated);
  if (finalParsed.replies.length === 0) {
    const jsonFallback = extractJsonFallback(accumulated);
    if (jsonFallback && Array.isArray(jsonFallback.replies) && jsonFallback.replies.length > 0) {
      finalParsed = {
        tutorSummaryZh: jsonFallback.tutorSummaryZh || '',
        replies: [jsonFallback.replies[0]]
      };
    } else {
      throw new Error('模型返回格式无法解析，请尝试更换为 Qwen/Qwen2.5-7B-Instruct 等标准指令模型');
    }
  }

  port.postMessage({ type: 'STREAM_DONE', data: finalParsed });
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'generate-stream') return;
  port.onMessage.addListener(async (msg) => {
    if (msg.type !== 'START_GENERATE') return;
    try {
      await streamReplies(msg.payload || {}, port);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      try {
        port.postMessage({ type: 'STREAM_ERROR', error: err?.message || String(err) });
      } catch {}
    }
  });
});

async function testConnection(overrideSettings) {
  const settings = { ...(await getSettings()), ...(overrideSettings || {}) };
  if (!settings.apiKey) throw new Error('API Key 不能为空');
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  const start = Date.now();

  const body = {
    model: settings.model,
    max_tokens: 16,
    messages: [{ role: 'user', content: 'Say "OK" only.' }]
  };
  if (/qwen3/i.test(settings.model || '')) {
    body.enable_thinking = false;
  }

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.apiKey}`
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`连接失败 (${response.status}): ${errText.slice(0, 200)}`);
  }

  const data = await response.json();
  const reply = data?.choices?.[0]?.message?.content || 'OK';
  return { latencyMs: Date.now() - start, reply: reply.trim() };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message.type) {
        case 'TEST_CONNECTION': {
          const result = await testConnection(message.payload);
          sendResponse({ ok: true, data: result });
          break;
        }
        case 'OPEN_OPTIONS': {
          await chrome.runtime.openOptionsPage();
          sendResponse({ ok: true });
          break;
        }
        case 'INJECT_COPILOT': {
          const tabId = message.tabId;
          if (!tabId) throw new Error('缺少 tabId');
          try {
            await chrome.tabs.sendMessage(tabId, { type: 'SHOW_COPILOT_PANEL' });
          } catch {
            await chrome.scripting.insertCSS({ target: { tabId }, files: ['content.css'] });
            await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
          }
          sendResponse({ ok: true });
          break;
        }
        default:
          sendResponse({ ok: false, error: `未知消息类型: ${message.type}` });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true;
});
