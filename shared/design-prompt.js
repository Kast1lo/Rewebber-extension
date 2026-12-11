// Prompt and answer schema for the AI designer.
// Shared by the server (Ollama) and the in-browser model (WebLLM).
//
// The model does NOT write CSS: small models can't produce hundreds of coherent rules.
// It makes the design decisions (roles, fonts, sizes, spacing, layout), and the
// extension's renderer (content.js) applies them. The site's own colors are never changed.

export const SYSTEM_PROMPT = `You are a senior web designer. You make cluttered, outdated websites modern, clean and easy to read.
The site keeps its identity: its colors, gradients, glows, images and layout stay exactly as they are.
You choose the typography, spacing and shapes.

You get a page outline. Each line is one block:
  <id> <tag.classes> x<left> y<top> w<width> h<height> "<start of its text>"
Sizes are in pixels. The first line describes the whole page, including its brand color (from the header or menu).

Do two things.

1. Find the roles of blocks by their id (use -1 if there is no such block):
   - main: the block with the main content (article, product, post list). Usually large, centered, lots of text.
   - header: the top bar with the logo. nav: the main menu.
   - sidebar: side columns next to the main content. footer: the bottom block.
   - junk: only ads, popups and cookie notices.
   Never put main, header, nav, forms, search or buy buttons into junk.

2. Choose the typography and spacing that fit this kind of site:
   - font and headingFont: "sans" or "serif" (serif suits long reads, news, literature).
   - baseSize: body text size in px, 15 to 21.
   - width: content column "narrow" (long reading), "medium" or "wide" (shops, catalogs, forums).
   - density: "compact", "normal" or "airy". radius: corner rounding in px, 0 to 16.

Answer with JSON only. Use only ids that exist in the outline.`;

export const SCHEMA = {
  type: 'object',
  properties: {
    siteType: { type: 'string', enum: ['news', 'blog', 'shop', 'forum', 'docs', 'video', 'service', 'other'] },
    main: { type: 'integer' },
    header: { type: 'integer' },
    nav: { type: 'integer' },
    sidebar: { type: 'array', items: { type: 'integer' } },
    footer: { type: 'integer' },
    junk: { type: 'array', items: { type: 'integer' } },
    font: { type: 'string', enum: ['sans', 'serif'] },
    headingFont: { type: 'string', enum: ['sans', 'serif'] },
    baseSize: { type: 'integer' },
    width: { type: 'string', enum: ['narrow', 'medium', 'wide'] },
    density: { type: 'string', enum: ['compact', 'normal', 'airy'] },
    radius: { type: 'integer' },
  },
  required: ['siteType', 'main', 'header', 'nav', 'sidebar', 'footer', 'junk',
    'font', 'headingFont', 'baseSize', 'width', 'density', 'radius'],
};

// Added to the system prompt when a screenshot is attached (vision models).
export const VISION_NOTE = `

You also get a screenshot of the visible part of the page as it looks now.
Pink frames with numbers on it mark blocks; the numbers are the same ids as in the outline.
Use the screenshot to see which block is which and what is hard to read right now
(tiny text, cramped blocks, ad banners), then choose typography and spacing that make it clearly better.`;

export const userMessage = (url, outline) => `Site: ${url}\n\nPage outline:\n${outline}`;
