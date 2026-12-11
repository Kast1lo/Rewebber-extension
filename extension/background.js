// Background script: runs the redesign flow so it finishes even if the popup is closed.
// Two engines: the server (Ollama) or the small model inside the browser (offscreen document).
const SERVER = 'http://localhost:8787';

const notify = (msg) => chrome.runtime.sendMessage(msg).catch(() => {});

// Saved designs are per device and per page type (hostname + first path segment).
// They never go to a shared cache: otherwise anyone could push harmful rules for other people's sites.
function pageKey(url) {
  const u = new URL(url);
  const first = u.pathname.split('/').filter(Boolean)[0] || '';
  return `design:${u.hostname}/${first}`;
}

// Injects content.js into the tab and calls one of its functions.
async function runInTab(tabId, fn, ...args) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (name, a) => window.__siteFixer[name](...a),
    args: [fn, args],
  });
  return res.result;
}

// ---------- Clean view ----------
async function toggleReader(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['dist/reader.js'] });
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: () => window.__rwReader.toggle() });
  return res.result;
}

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'toggle-reader' || !tab?.id) return;
  try {
    await toggleReader(tab.id);
  } catch (e) {
    console.warn('Clean view failed:', e); // e.g. browser pages where extensions can't run
  }
});

async function applyAndSave(tabId, url, spec, seconds) {
  const { portable, stats } = await runInTab(tabId, 'applyDesign', spec);
  await chrome.storage.local.set({ [pageKey(url)]: portable });
  notify({ type: 'design-applied', tabId, seconds, stats });
}

// ---------- Screenshot for the vision model ----------
// Captures the visible part of the tab with numbered block marks, downscaled to keep the model fast.
async function captureMarked(tabId) {
  const tab = await chrome.tabs.get(tabId);
  await runInTab(tabId, 'showMarks');
  let dataUrl;
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 80 });
  } finally {
    await runInTab(tabId, 'hideMarks');
  }
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const scale = Math.min(1, 1024 / bitmap.width);
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.75 })).arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// ---------- Server engine ----------
async function designOnServer(tabId, url, outline) {
  let image = null;
  try {
    image = await captureMarked(tabId);
  } catch (e) {
    console.warn('Screenshot failed, the model will work from the outline only:', e);
  }
  notify({ type: 'design-progress', tabId, text: 'The AI designer is looking at the page... On a CPU this can take a couple of minutes.' });
  // A long fetch alone doesn't keep the service worker alive; any extension API call does.
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  try {
    let r;
    try {
      r = await fetch(`${SERVER}/redesign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, outline, image }),
      });
    } catch {
      throw new Error('The server is not running (run npm start in the server folder)');
    }
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || `The server responded with ${r.status}`);
    await applyAndSave(tabId, url, data.spec, data.seconds);
  } finally {
    clearInterval(keepAlive);
  }
}

// ---------- Local engine (model in the browser) ----------
let creating = null;
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['WORKERS'],
    justification: 'Runs a local AI model with WebGPU to redesign the current page',
  }).finally(() => { creating = null; });
  await creating;
}

// The offscreen script may need a moment to register its listener after the page is created.
async function sendToOffscreen(msg) {
  for (let i = 0; i < 20; i++) {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'offscreen-ping' });
      if (res?.ok) return chrome.runtime.sendMessage(msg);
    } catch { /* not ready yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Could not start the local model');
}

// ---------- Main flow ----------
async function redesign({ tabId, url, engine, force }) {
  if (!force) {
    const saved = (await chrome.storage.local.get(pageKey(url)))[pageKey(url)];
    if (saved) {
      const { stats } = await runInTab(tabId, 'applyDesign', saved);
      notify({ type: 'design-applied', tabId, cached: true, stats });
      return;
    }
  }
  notify({ type: 'design-progress', tabId, text: 'Reading the page...' });
  // The local model has a 4096-token context window, so it gets a shorter outline.
  const outline = await runInTab(tabId, 'buildOutline', engine === 'local' ? 3500 : 7000);
  if (engine === 'local') {
    await ensureOffscreen();
    await sendToOffscreen({ type: 'local-run', tabId, url, outline }); // answer arrives as 'local-result'
  } else {
    await designOnServer(tabId, url, outline);
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'toggle-reader') {
    toggleReader(msg.tabId).then(sendResponse, (e) => sendResponse({ error: e.message }));
    return true; // the answer is sent asynchronously
  }
  if (msg.type === 'redesign') {
    sendResponse({ ok: true }); // progress and the result are reported with separate messages
    redesign(msg).catch((e) => notify({ type: 'design-error', tabId: msg.tabId, error: e.message }));
  } else if (msg.type === 'local-result') {
    if (msg.error) {
      notify({ type: 'design-error', tabId: msg.tabId, error: msg.error });
    } else {
      applyAndSave(msg.tabId, msg.url, msg.spec, msg.seconds)
        .catch((e) => notify({ type: 'design-error', tabId: msg.tabId, error: e.message }));
    }
  }
});
