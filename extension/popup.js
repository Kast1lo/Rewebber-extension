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
  try { await handler(); } catch (e) { status('Failed: ' + e.message); }
};

document.getElementById('cleanup').onclick = safe(async () => {
  status(`Hidden elements: ${await run('cleanup')}`);
});

document.getElementById('dark').onclick = safe(async () => {
  status((await run('toggleDark')) ? 'Dark theme on' : 'Dark theme off');
});

document.getElementById('undo').onclick = safe(async () => {
  await run('undo');
  await chrome.scripting.executeScript({ target: { tabId: currentTab.id }, func: () => window.__rwReader?.close() });
  status('Everything is back as it was');
});

// ---------- Clean view ----------
document.getElementById('reader').onclick = safe(async () => {
  const tab = await activeTab();
  const res = await chrome.runtime.sendMessage({ type: 'toggle-reader', tabId: tab.id });
  if (res?.error) throw new Error(res.error);
  if (res?.ok) window.close(); // get out of the way of the article
  else status('No article here. Clean view works on article and news pages.');
});

// ---------- Redesign ----------
async function redesign(engine) {
  const tab = await activeTab();
  status('Starting... You can close this window, the design will apply on its own.');
  await chrome.runtime.sendMessage({
    type: 'redesign', engine, tabId: tab.id, url: tab.url, force: document.getElementById('force').checked,
  });
}

document.getElementById('fix').onclick = safe(() => redesign('server'));
document.getElementById('local').onclick = safe(() => redesign('local'));

const SITE_TYPES = { news: 'news', blog: 'blog', shop: 'shop', forum: 'forum', docs: 'docs', video: 'video', service: 'service', other: 'site' };

chrome.runtime.onMessage.addListener((msg) => {
  if (!currentTab || msg.tabId !== currentTab.id) return;
  if (msg.type === 'design-progress' || msg.type === 'local-progress') status(msg.text);
  if (msg.type === 'design-error') status(msg.error);
  if (msg.type === 'design-applied') {
    const s = msg.stats;
    const how = msg.cached ? 'saved design' : `in ${msg.seconds.toFixed(0)} s`;
    const main = s.mainFound ? '' : ' Main text not found, so the design was applied to the whole page.';
    status(`Done (${how}): ${SITE_TYPES[s.siteType] || 'site'}, ${s.hidden} hidden.${main}`);
  }
});

activeTab();
