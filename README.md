<p align="center">
  <img src="extension/icons/icon.svg" width="112" height="112" alt="Rewebber logo">
</p>

<h1 align="center">Rewebber</h1>

<p align="center">A browser extension that makes cluttered websites easy to read</p>

Rewebber shows an article in a clean layout without ads, menus or pop-ups, removes ads and pop-ups from any page, and adds a dark theme. An experimental AI mode reworks the typography and spacing of the site itself while keeping its brand colors.

> **Status: early prototype.** Clean view, cleanup and dark theme work without a server. The AI mode runs locally with an open model through Ollama, and its quality is limited by the small model: see [Limitations](#limitations). The extension's interface is in Russian.

## Features

- **Clean view** (`Alt+Shift+R`). Shows only the article in Rewebber's own layout: title, author, date, reading time, text and photos, without ads, menus or pop-ups. Three themes (Light, Book, Night) and the text size are remembered. The site underneath stays untouched; `Esc` closes the view. Works instantly, with no AI and no server. On home pages and feeds it says there is no article instead of showing a fragment.
- **AI redesign (experiment).** The model picks fonts, text size, column width, density and corner rounding for the specific site. The site's colors stay as they are: only hard-to-read text is made darker or lighter, in the same hue. The design is saved on the device and applied instantly on the next visit, without the AI.
- **On-device redesign (experiment).** The same redesign, but the model (Qwen2.5-Coder-1.5B) runs in the browser through WebGPU, with no server.
- **Remove ads and pop-ups.** No AI, instant: ad networks (including Yandex Advertising Network and AdFox), cookie banners, newsletter prompts, overlays. Keeps watching for ads that load later.
- **Dark theme** for any site.
- **Undo everything**: the page goes back to how it was.

## How it works

### Clean view

[Mozilla Readability](https://github.com/mozilla/readability), the engine behind Firefox Reader View, extracts the article from a copy of the page. Rewebber cleans it up (scripts, styles, duplicated titles, author blocks and captions) and renders it in a shadow root on top of the site, so the site's CSS can't affect it. Fonts ship with the extension and are loaded through the FontFace API, so sites' Content Security Policy can't block them. A page counts as an article if its markup says so (`og:type` or schema.org `Article`), or if it has more paragraphs than headings.

### AI redesign

A small model can't write hundreds of lines of consistent CSS, but it can make design decisions. So the work is split:

```
Page ──► block outline ──► AI designer ──► decisions ──► renderer ──► new design
        (sizes, positions,   (Ollama or     (block roles,   (content.js:
         start of text,       in-browser     fonts,          CSS, contrast
         brand color)         model)         sizes...)       and role checks)
```

- **The model is the designer.** It finds block roles (main content, header, menu, sidebars, footer, junk) and chooses the design. The answer follows a strict JSON schema (`shared/design-prompt.js`).
- **The code is the renderer.** It turns the decisions into CSS and checks them: it never touches the site's colors, gradients, shadows or glows, makes unreadable text darker or lighter in the same hue, finds roles itself when the model gets them wrong, never hides forms, search or the article text, and never narrows the content.
- **The AI returns data, not code.** Chrome Web Store rules require this.

## Project structure

```
extension/          The extension (Manifest V3)
  manifest.json
  content.js        Page work: block outline, design renderer, cleanup, undo
  background.js     Runs the redesign, saved designs, server and local model messaging, clean view
  popup.html/js     Extension popup
  offscreen.html    Hidden page for the local model
  icons/
extension-src/      Sources built into extension/dist/
  reader.js/css     Clean view: article extraction (Mozilla Readability) and layout
  offscreen.js      Local model (WebLLM)
scripts/build.mjs   Build, and copying fonts into extension/fonts/
shared/
  design-prompt.js  AI designer prompt and JSON schema (shared by the server and the browser)
server/             Node.js server with no dependencies
  server.js         /redesign API and the landing page
  providers/        AI providers: ollama, mock
site/               Landing page
```

## Getting started

Requirements: Node.js 20+, Chromium or Chrome. [Ollama](https://ollama.com) is needed only for the AI mode.

**1. Extension:**

```bash
npm install
npm run build        # builds clean view and the local model into extension/dist/, copies the fonts
```

Then open `chrome://extensions`, turn on Developer mode, click "Load unpacked" and select the `extension` folder. Clean view, cleanup and dark theme work right away.

**2. Model (AI mode only):**

```bash
ollama pull qwen2.5-coder:3b      # faster
# ollama pull qwen2.5-coder:7b    # smarter, but about twice as slow
ollama pull qwen2.5vl:3b          # optional: lets the AI see a screenshot of the page
```

**3. Server (AI mode only):**

```bash
cd server
npm start                                   # with Ollama
OLLAMA_MODEL=qwen2.5-coder:7b npm start     # a different model
npm run mock                                # no AI, a stub for testing the extension
```

The server listens on `http://localhost:8787` and also serves the landing page there.

| Variable | Default | What it sets |
|---|---|---|
| `PORT` | `8787` | Server port |
| `AI_PROVIDER` | `ollama` | `ollama` or `mock` |
| `OLLAMA_URL` | `http://localhost:11434` | Ollama address |
| `OLLAMA_MODEL` | `qwen2.5-coder:3b` | Text model |
| `OLLAMA_VISION_MODEL` | `qwen2.5vl:3b` | Model that sees the screenshot; `off` turns it off |

**The local model (beta)** needs WebGPU. On Linux, enable the `#enable-unsafe-webgpu` and `#enable-vulkan` flags in `chrome://flags` and check the WebGPU line in `chrome://gpu`. About 1 GB is downloaded on first run.

## Limitations

- **Clean view** has been tested on BBC Russian, DW, Euronews, Wikipedia, The Verge and Ars Technica. It doesn't support shops or forums yet.
- **AI design quality is limited by the model.** A 3B model runs on the CPU and takes 20–60 seconds per site. The AI redesign has only been tested on test pages; complex sites (SPAs, infinite feeds) may break.
- Chrome, Chromium and Chromium-based browsers only. Firefox isn't supported yet.
- The local model's code is downloaded from GitHub at runtime. It has to be bundled into the extension before publishing to the Chrome Web Store.

## Roadmap

- [ ] Clean view: testing on Russian sites (Lenta, RIA, Habr, RBC)
- [ ] Clean view for shops (product pages) and forums
- [ ] Open clean view automatically on chosen sites
- [ ] Site exclusion list (banks, email, government services)
- [ ] Anonymous users and a limit on free redesigns
- [ ] Hosted server (VPS)
- [ ] Chrome Web Store release
- [ ] Firefox version

## License

[MIT](LICENSE)

Third-party components: [Mozilla Readability](https://github.com/mozilla/readability) (Apache-2.0), the [Literata](https://github.com/googlefonts/literata) and [Onest](https://github.com/simpals/onest) fonts (SIL Open Font License 1.1; the license texts are copied into `extension/fonts/` during the build).
