// Ollama provider: local models, free.
// To switch to another model later (Claude etc.), write a file exporting
// the same generate() function and select it in providers/index.js.

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const MODEL = process.env.OLLAMA_MODEL || 'qwen2.5-coder:3b';
// Used when the request carries a screenshot. Set OLLAMA_VISION_MODEL=off to always use the text model.
const VISION_MODEL = process.env.OLLAMA_VISION_MODEL || 'qwen2.5vl:3b';
const visionEnabled = VISION_MODEL !== 'off';

async function chat(model, messages, schema) {
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      format: schema, // forces the model to reply with JSON matching the schema
      options: { temperature: 0.3, num_ctx: 8192 },
      messages,
    }),
  });
  if (!res.ok) {
    const error = new Error(`Ollama (${model}) responded with ${res.status}: ${await res.text()}`);
    error.status = res.status;
    throw error;
  }
  const data = await res.json();
  return JSON.parse(data.message.content);
}

export async function generate({ system, visionNote = '', user, schema, image }) {
  if (image && visionEnabled) {
    try {
      const spec = await chat(VISION_MODEL, [
        { role: 'system', content: system + visionNote },
        { role: 'user', content: user, images: [image] },
      ], schema);
      console.log(`[AI] vision model: ${VISION_MODEL}`);
      return spec;
    } catch (err) {
      if (err.status !== 404) throw err;
      console.warn(`[AI] model ${VISION_MODEL} is not pulled (ollama pull ${VISION_MODEL}), working without the screenshot`);
    }
  }
  return chat(MODEL, [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ], schema);
}

export const name = visionEnabled ? `ollama:${MODEL} + vision ${VISION_MODEL}` : `ollama:${MODEL}`;
