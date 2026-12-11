const status = (t) => (document.getElementById('status').textContent = t);
let currentTab = null;

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab;
  return tab;
}

// Injects content.js into the active tab and calls one of its functions.
async function run(fn, ...args) {
  const tab = await activeTab();
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  const [res] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: (name, a) => window.__siteFixer[name](...a),
    args: [fn, args],
  });
  return res.result;
}

const safe = (handler) => async () => {
  try { await handler(); } catch (e) { status('Не получилось: ' + e.message); }
};

document.getElementById('cleanup').onclick = safe(async () => {
  status(`Скрыто элементов: ${await run('cleanup')}`);
});

document.getElementById('dark').onclick = safe(async () => {
  status((await run('toggleDark')) ? 'Тёмная тема включена' : 'Тёмная тема выключена');
});

document.getElementById('undo').onclick = safe(async () => {
  await run('undo');
  await chrome.scripting.executeScript({ target: { tabId: currentTab.id }, func: () => window.__rwReader?.close() });
  status('Всё вернули как было');
});

// ---------- Clean view ----------
document.getElementById('reader').onclick = safe(async () => {
  const tab = await activeTab();
  const res = await chrome.runtime.sendMessage({ type: 'toggle-reader', tabId: tab.id });
  if (res?.error) throw new Error(res.error);
  if (res?.ok) window.close(); // get out of the way of the article
  else status('Здесь нет статьи. Чистый вид работает на страницах со статьями и новостями.');
});

// ---------- Redesign ----------
async function redesign(engine) {
  const tab = await activeTab();
  status('Начинаю... Окно можно закрыть, дизайн применится сам.');
  await chrome.runtime.sendMessage({
    type: 'redesign', engine, tabId: tab.id, url: tab.url, force: document.getElementById('force').checked,
  });
}

document.getElementById('fix').onclick = safe(() => redesign('server'));
document.getElementById('local').onclick = safe(() => redesign('local'));

const SITE_TYPES = { news: 'новости', blog: 'блог', shop: 'магазин', forum: 'форум', docs: 'документация', video: 'видео', service: 'сервис', other: 'сайт' };

chrome.runtime.onMessage.addListener((msg) => {
  if (!currentTab || msg.tabId !== currentTab.id) return;
  if (msg.type === 'design-progress' || msg.type === 'local-progress') status(msg.text);
  if (msg.type === 'design-error') status(msg.error);
  if (msg.type === 'design-applied') {
    const s = msg.stats;
    const how = msg.cached ? 'сохранённый дизайн' : `за ${msg.seconds.toFixed(0)} с`;
    const main = s.mainFound ? '' : ' Основной текст не найден, дизайн применён ко всей странице.';
    status(`Готово (${how}): ${SITE_TYPES[s.siteType] || 'сайт'}, скрыто ${s.hidden}.${main}`);
  }
});

activeTab();
