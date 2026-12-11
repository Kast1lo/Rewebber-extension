// Runs a small AI model right in the browser via WebGPU (WebLLM).
// Lives in a hidden offscreen document so it survives the popup closing.
// Talks to the background script only through chrome.runtime messages.
import { CreateMLCEngine } from '@mlc-ai/web-llm';
import { SYSTEM_PROMPT, SCHEMA, userMessage } from '../shared/design-prompt.js';

// q4f16 is faster but needs the GPU "shader-f16" feature; q4f32 works everywhere WebGPU does.
const MODEL_F16 = 'Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC';
const MODEL_F32 = 'Qwen2.5-Coder-1.5B-Instruct-q4f32_1-MLC';

let enginePromise = null;
let currentTabId = null;
let queue = Promise.resolve(); // one request at a time: the GPU can't run two in parallel

const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => {});
const progress = (text) => send({ type: 'local-progress', tabId: currentTabId, text });

async function pickModel() {
  if (!navigator.gpu) throw new Error('NO_WEBGPU');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('NO_WEBGPU');
  return adapter.features.has('shader-f16') ? MODEL_F16 : MODEL_F32;
}

function getEngine() {
  if (!enginePromise) {
    enginePromise = (async () => {
      const model = await pickModel();
      return CreateMLCEngine(model, {
        initProgressCallback: (r) => progress(`Загрузка модели: ${Math.round(r.progress * 100)}%`),
      });
    })();
    enginePromise.catch(() => { enginePromise = null; }); // allow a retry after a failure
  }
  return enginePromise;
}

async function run({ tabId, url, outline }) {
  currentTabId = tabId;
  const started = performance.now();
  try {
    const engine = await getEngine();
    progress('ИИ-дизайнер читает страницу...');
    const stream = await engine.chat.completions.create({
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userMessage(url, outline) },
      ],
      response_format: { type: 'json_object', schema: JSON.stringify(SCHEMA) },
      temperature: 0.3,
      max_tokens: 400,
      stream: true,
    });
    let text = '';
    let tokens = 0;
    for await (const chunk of stream) {
      text += chunk.choices[0]?.delta?.content || '';
      // Progress messages also keep the background service worker awake.
      if (++tokens % 15 === 0) progress(`ИИ-дизайнер выбирает дизайн... ${tokens} токенов`);
    }
    send({ type: 'local-result', tabId, url, spec: JSON.parse(text), seconds: (performance.now() - started) / 1000 });
  } catch (err) {
    const error = err.message === 'NO_WEBGPU'
      ? 'Браузер не поддерживает WebGPU, локальная модель недоступна. Используйте кнопку с ИИ на сервере.'
      : `Локальная модель: ${err.message}`;
    send({ type: 'local-result', tabId, error });
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'offscreen-ping') {
    sendResponse({ ok: true });
  } else if (msg.type === 'local-run') {
    queue = queue.then(() => run(msg));
    sendResponse({ ok: true });
  }
});
