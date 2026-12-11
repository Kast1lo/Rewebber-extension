// Ollama provider: local model, free.
// To switch to another model later (Claude etc.), write a file exporting
// the same generate() function and select it in providers/index.js.

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const MODEL = process.env.OLLAMA_MODEL || 'qwen2.5-coder:3b';

export async function generate({ system, user, schema }) {
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      stream: false,
      format: schema, // forces the model to reply with JSON matching the schema
      options: { temperature: 0.2, num_ctx: 8192 },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`Ollama ответила ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  return JSON.parse(data.message.content);
}

export const name = `ollama:${MODEL}`;
