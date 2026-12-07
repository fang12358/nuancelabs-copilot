const statusCard = document.getElementById('status-card');
const btnOpenPanel = document.getElementById('btn-open-panel');
const btnOptions = document.getElementById('btn-options');
const msg = document.getElementById('msg');

async function loadStatus() {
  const { settings } = await chrome.storage.local.get('settings');
  if (settings?.apiKey) {
    const levelLabel = settings.level === 'intermediate' ? '自然对话级' : '零基础保姆级';
    statusCard.innerHTML = `<span class="ok">● API 已配置</span><br>模型：${settings.model || 'gpt-4o-mini'}<br>模式：${levelLabel}`;
  } else {
    statusCard.innerHTML = `<span class="warn">● 尚未填写 API Key</span><br>请先点击下方设置按钮填入你的 OpenAI / 兼容接口 Key。`;
  }
}

btnOpenPanel.addEventListener('click', async () => {
  msg.textContent = '';
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    msg.textContent = '无法获取当前标签页';
    return;
  }
  const res = await chrome.runtime.sendMessage({
    type: 'INJECT_COPILOT',
    tabId: tab.id
  });
  if (res?.ok) {
    window.close();
  } else {
    msg.textContent = res?.error || '当前页面无法注入（如浏览器内部页面）';
  }
});

btnOptions.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

loadStatus();
