// Picks the AI provider via the AI_PROVIDER environment variable.
// Currently: ollama (default) or mock. Claude will be added here later.
import * as ollama from './ollama.js';
import * as mock from './mock.js';

const providers = { ollama, mock };
const chosen = process.env.AI_PROVIDER || 'ollama';

if (!providers[chosen]) {
  throw new Error(`Неизвестный AI_PROVIDER: ${chosen}`);
}

export default providers[chosen];
