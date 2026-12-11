// Prompt and answer schema for the AI designer.
// Shared by the server (Ollama) and the in-browser model (WebLLM).
//
// The model does NOT write CSS: small models can't produce hundreds of coherent rules.
// It makes the design decisions (roles, palette, fonts, sizes, layout), and the
// extension's renderer (content.js) turns them into robust CSS.

export const SYSTEM_PROMPT = `You are a senior web designer. You redesign cluttered, outdated websites so they look modern, clean and easy to read.

You get a page outline. Each line is one block:
  <id> <tag.classes> x<left> y<top> w<width> h<height> "<start of its text>"
Sizes are in pixels. The first line describes the whole page, including its brand color (from the header or menu).

Do two things.

1. Find the roles of blocks by their id (use -1 if there is no such block):
   - main: the block with the main content (article, product, post list). Usually large, centered, lots of text.
   - header: the top bar with the logo. nav: the main menu.
   - sidebar: side columns next to the main content. footer: the bottom block.
   - junk: ads, banners, popups, cookie notices, newsletter prompts, social widgets, "recommended" blocks.
   Never put main, header, nav, forms, search or buy buttons into junk.

2. Choose a new design that fits this kind of site:
   - palette: background, surface (cards, header), text, muted (secondary text), accent (links, buttons). Hex colors.
     Invent a palette for THIS site. Base the accent on the site's brand color so the site stays recognizable
     (make it calmer or darker if it is too bright). Background is usually very light or very dark. Text must be very readable.
   - font and headingFont: "sans" or "serif" (serif suits long reads, news, literature).
   - baseSize: body text size in px, 15 to 21.
   - width: content column "narrow" (long reading), "medium" or "wide" (shops, catalogs, forums).
   - density: "compact", "normal" or "airy". radius: corner rounding in px, 0 to 16.
   - sidebarMode: "keep" if the sidebar is useful (filters, categories), "hide" if it is clutter.
   - headerStyle: "minimal" (blends with background), "solid" (surface color) or "accent" (accent color).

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
    palette: {
      type: 'object',
      properties: {
        background: { type: 'string' },
        surface: { type: 'string' },
        text: { type: 'string' },
        muted: { type: 'string' },
        accent: { type: 'string' },
      },
      required: ['background', 'surface', 'text', 'muted', 'accent'],
    },
    font: { type: 'string', enum: ['sans', 'serif'] },
    headingFont: { type: 'string', enum: ['sans', 'serif'] },
    baseSize: { type: 'integer' },
    width: { type: 'string', enum: ['narrow', 'medium', 'wide'] },
    density: { type: 'string', enum: ['compact', 'normal', 'airy'] },
    radius: { type: 'integer' },
    sidebarMode: { type: 'string', enum: ['keep', 'hide'] },
    headerStyle: { type: 'string', enum: ['minimal', 'solid', 'accent'] },
  },
  required: ['siteType', 'main', 'header', 'nav', 'sidebar', 'footer', 'junk', 'palette',
    'font', 'headingFont', 'baseSize', 'width', 'density', 'radius', 'sidebarMode', 'headerStyle'],
};

export const userMessage = (url, outline) => `Site: ${url}\n\nPage outline:\n${outline}`;
