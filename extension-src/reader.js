// "Clean view": the article from the current page, shown in Rewebber's own design on top of the site.
// The site stays untouched underneath; closing the view brings it back exactly as it was.
// Extraction uses Mozilla Readability (the engine of Firefox Reader View): fast, no AI, no server.
import { Readability, isProbablyReaderable } from '@mozilla/readability';
import READER_CSS from './reader.css';

if (!window.__rwReader) {
  window.__rwReader = (() => {
    const HOST_ID = 'rewebber-reader';
    const DOC_STYLE_ID = 'rewebber-reader-doc';
    const THEMES = {
      clear: { name: 'Светлая', bg: '#ffffff', scheme: 'light' },
      book: { name: 'Книга', bg: '#f4f3ee', scheme: 'light' },
      night: { name: 'Ночь', bg: '#1d1b18', scheme: 'dark' },
    };
    const SIZES = [15, 16, 17, 18, 19, 20, 22, 24, 26];
    const PREFS_KEY = 'reader:prefs';

    let host = null;
    let ui = null;          // elements inside the shadow root
    let prefs = null;
    let savedScroll = 0;
    let hadDarkMode = false;

    // ---------- Settings, remembered between pages ----------
    async function loadPrefs() {
      const fallback = {
        theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'clear',
        size: 19,
      };
      try {
        const saved = (await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY];
        return { ...fallback, ...saved };
      } catch {
        return fallback;
      }
    }
    const savePrefs = () => chrome.storage.local.set({ [PREFS_KEY]: prefs }).catch(() => {});

    // ---------- Extraction ----------
    const DROP = 'script, style, link, meta, noscript, form, input, button, select, textarea, object, embed, ' +
      'frame, frameset, template, dialog, animate, set, foreignObject';
    const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|rutube\.ru|vk\.com|vkvideo\.ru|player\.vimeo\.com|dzen\.ru)$/;
    const PRESENTATION = new Set(['align', 'bgcolor', 'color', 'face', 'size', 'border', 'cellpadding', 'cellspacing', 'background', 'valign']);

    function wrap(el, className) {
      const box = el.ownerDocument.createElement('div');
      box.className = className;
      el.replaceWith(box);
      box.appendChild(el);
    }

    // The article comes from the site: drop its scripts, styles and decorations, keep text and media.
    function sanitize(root) {
      root.querySelectorAll(DROP).forEach((el) => el.remove());
      root.querySelectorAll('iframe').forEach((frame) => {
        let ok = false;
        try { ok = VIDEO_HOSTS.test(new URL(frame.src, location.href).hostname); } catch { /* bad URL */ }
        if (ok) wrap(frame, 'video'); else frame.remove();
      });
      for (const el of [root, ...root.querySelectorAll('*')]) {
        for (const { name, value } of [...el.attributes]) {
          const n = name.toLowerCase();
          if (n.startsWith('on') || n === 'style' || PRESENTATION.has(n) ||
              (n === 'class' && !['video', 'table'].includes(value))) {
            el.removeAttribute(name);
          } else if (/^(href|src|xlink:href|action|formaction|poster)$/.test(n) && /^\s*(javascript|vbscript|data:text\/html)/i.test(value)) {
            el.removeAttribute(name);
          }
        }
      }
      root.querySelectorAll('img').forEach((img) => {
        img.setAttribute('loading', 'lazy');
        img.setAttribute('decoding', 'async');
      });
      root.querySelectorAll('table').forEach((t) => wrap(t, 'table'));
      return root;
    }

    const norm = (text) => (text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const MEDIA = 'img, picture, video, iframe, svg, table';

    // Leftovers that article pages repeat around the text.
    function tidy(root, title, byline) {
      // The title again at the top of the text.
      const t = norm(title);
      for (const h of [...root.querySelectorAll('h1, h2')].slice(0, 2)) {
        const ht = norm(h.textContent);
        if (ht && (ht === t || (ht.length > 20 && (t.includes(ht) || ht.includes(t))))) h.remove();
      }
      // Author and date blocks before the text starts: they are already shown above it.
      const by = norm(byline);
      for (const el of root.querySelectorAll('p, ul, ol, div, section, header, address')) {
        const text = norm(el.textContent);
        if (el.matches('p') && text.length > 200) break; // the text has started
        if (by.length >= 4 && text.length < 200 && text.includes(by) && !el.querySelector(MEDIA)) el.remove();
      }
      // The same short block twice (photo captions often are).
      const seen = new Set();
      for (const el of root.querySelectorAll('p, figcaption, div, span')) {
        if (!root.contains(el) || el.querySelector('p, div, figure, ul, ol, table')) continue; // already removed with a parent
        const text = norm(el.textContent);
        if (text.length < 20 || text.length > 400) continue;
        if (seen.has(text)) el.remove(); else seen.add(text);
      }
      // Empty leftovers of removed widgets, and lone "Реклама" labels.
      root.querySelectorAll('p, div, span, section, ul, ol, li').forEach((el) => {
        const text = el.textContent.trim();
        if (!el.querySelector(MEDIA) && (!text || /^(реклама|advertisement)$/i.test(text))) el.remove();
      });
      return root;
    }

    // Types the page declares about itself (schema.org), top level only: home pages list articles inside.
    function declaredTypes() {
      const types = [];
      for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
        try {
          for (const item of [].concat(JSON.parse(script.textContent))) {
            for (const node of [item, ...[].concat(item?.['@graph'] || [])]) types.push(...[].concat(node?.['@type'] || []).map(String));
          }
        } catch { /* broken JSON on the site */ }
      }
      return types;
    }
    // Articles say so in their markup. Without that, a page with more headings than paragraphs
    // is a home page or a feed: a list of headlines, not something to read.
    function isArticle(content) {
      const ogType = (document.querySelector('meta[property="og:type"]')?.content || '').toLowerCase();
      if (ogType === 'article' || declaredTypes().some((t) => /(Article|Posting)$/.test(t))) return true;
      const paragraphs = [...content.querySelectorAll('p')].filter((p) => p.textContent.trim().length > 80).length;
      const headings = content.querySelectorAll('h2, h3').length;
      return paragraphs >= 3 && headings < paragraphs && location.pathname.replace(/\/$/, '') !== '';
    }

    // Many sites keep the main photo outside the article text: take it from the page's share image.
    function leadImage(content) {
      const og = document.querySelector('meta[property="og:image"], meta[name="og:image"]')?.content;
      if (!og || /logo|placeholder|default/i.test(og)) return null;
      let url;
      try { url = new URL(og, location.href); } catch { return null; }
      if (!/^https?:$/.test(url.protocol)) return null;
      const first = [...content.children].slice(0, 3);
      if (first.some((el) => el.matches('img, picture, figure') || el.querySelector('img'))) return null;
      const name = url.pathname.split('/').pop();
      if (name && [...content.querySelectorAll('img')].some((img) => (img.currentSrc || img.src || '').includes(name))) return null;
      const img = document.createElement('img');
      img.src = url.href;
      img.alt = '';
      img.decoding = 'async';
      img.addEventListener('error', () => img.remove());
      return img;
    }

    function extract() {
      const clone = document.cloneNode(true);
      clone.getElementById(HOST_ID)?.remove();
      const readerable = isProbablyReaderable(document);
      const article = new Readability(clone, { serializer: (el) => el, charThreshold: 400 }).parse();
      if (!article || !article.content) return null;
      const length = (article.textContent || '').trim().length;
      // Shops, home pages and feeds have no single article: better say so than show a fragment.
      if (length < (readerable ? 500 : 1500)) return null;
      if (!isArticle(article.content)) return null;
      return article;
    }

    // ---------- Text helpers ----------
    function plural(n, one, few, many) {
      const m10 = n % 10, m100 = n % 100;
      if (m10 === 1 && m100 !== 11) return one;
      if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
      return many;
    }
    function readingTime(text) {
      const words = (text || '').trim().split(/\s+/).length;
      const min = Math.max(1, Math.round(words / 180));
      return `${min} ${plural(min, 'минута', 'минуты', 'минут')} чтения`;
    }
    function formatDate(value) {
      const d = value ? new Date(value) : null;
      if (!d || Number.isNaN(d.getTime())) return '';
      return new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
    }
    const siteName = (article) => (article.siteName || location.hostname.replace(/^www\./, '')).trim().slice(0, 60);

    // ---------- The view ----------
    const TEMPLATE = `
      <div class="rw" lang="ru">
        <header class="bar">
          <button class="back" type="button">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span>Вернуться на сайт</span>
          </button>
          <span class="site"></span>
          <div class="tools">
            <div class="themes" role="group" aria-label="Оформление">
              <button class="theme" type="button" data-t="clear">Аа</button>
              <button class="theme" type="button" data-t="book">Аа</button>
              <button class="theme" type="button" data-t="night">Аа</button>
            </div>
            <span class="sep" aria-hidden="true"></span>
            <button class="size smaller" type="button" aria-label="Мельче">А</button>
            <button class="size larger" type="button" aria-label="Крупнее">А</button>
          </div>
          <span class="progress" aria-hidden="true"></span>
        </header>
        <article>
          <h1 class="title"></h1>
          <div class="meta"></div>
          <div class="content"></div>
          <p class="source"><a target="_blank" rel="noopener"></a></p>
        </article>
      </div>`;

    function docCss(theme) {
      return `
        html.rw-reading { overflow: auto !important; position: static !important; height: auto !important;
          margin: 0 !important; padding: 0 !important; background: ${THEMES[theme].bg} !important;
          color-scheme: ${THEMES[theme].scheme} !important; filter: none !important; }
        html.rw-reading > body { display: none !important; }
        #${HOST_ID} { all: initial !important; display: block !important; min-height: 100vh !important; }`;
    }

    // Fonts ship with the extension: nothing is downloaded from third parties. They are loaded as bytes
    // through the FontFace API, because many sites' security policy (CSP) blocks font URLs of extensions.
    const CYR = 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116';
    const LAT = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
    const FONTS = [
      ['RW Literata', 'literata-cyrillic-opsz-normal.woff2', 'normal', CYR],
      ['RW Literata', 'literata-latin-opsz-normal.woff2', 'normal', LAT],
      ['RW Literata', 'literata-cyrillic-wght-italic.woff2', 'italic', CYR],
      ['RW Literata', 'literata-latin-wght-italic.woff2', 'italic', LAT],
      ['RW Onest', 'onest-cyrillic-wght-normal.woff2', 'normal', CYR],
      ['RW Onest', 'onest-latin-wght-normal.woff2', 'normal', LAT],
    ];
    let fontsLoading = null;
    function loadFonts() {
      fontsLoading ??= Promise.all(FONTS.map(async ([family, file, style, unicodeRange]) => {
        const bytes = await (await fetch(chrome.runtime.getURL(`fonts/${file}`))).arrayBuffer();
        const face = new FontFace(family, bytes, { style, weight: '100 900', unicodeRange, display: 'swap' });
        await face.load();
        document.fonts.add(face);
      })).catch((e) => console.warn('Rewebber: fonts not loaded', e));
      return fontsLoading;
    }

    function applyPrefs() {
      ui.rw.dataset.theme = prefs.theme;
      ui.rw.style.setProperty('--fs', `${prefs.size}px`);
      ui.themes.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === prefs.theme)));
      ui.smaller.disabled = prefs.size <= SIZES[0];
      ui.larger.disabled = prefs.size >= SIZES[SIZES.length - 1];
      document.getElementById(DOC_STYLE_ID).textContent = docCss(prefs.theme);
    }

    function stepSize(dir) {
      const i = SIZES.findIndex((s) => s >= prefs.size);
      prefs.size = SIZES[Math.min(SIZES.length - 1, Math.max(0, (i === -1 ? SIZES.length - 1 : i) + dir))];
      applyPrefs();
      savePrefs();
    }

    function onScroll() {
      const max = document.documentElement.scrollHeight - innerHeight;
      ui.progress.style.width = `${max > 0 ? Math.min(100, (scrollY / max) * 100) : 0}%`;
    }
    function onKey(e) {
      if (e.key === 'Escape') close();
    }

    // Links to a footnote or a heading in the same article: the browser can't scroll into a shadow root by itself.
    function onContentClick(e) {
      const a = e.target.closest('a[href]');
      if (!a) return;
      const url = new URL(a.getAttribute('href'), location.href);
      if (url.hash && url.origin + url.pathname + url.search === location.origin + location.pathname + location.search) {
        const id = decodeURIComponent(url.hash.slice(1));
        const target = ui.content.querySelector(`[id="${CSS.escape(id)}"], [name="${CSS.escape(id)}"]`);
        if (target) {
          e.preventDefault();
          target.scrollIntoView({ block: 'start' });
        }
      }
    }

    async function open() {
      if (host) return { ok: true, open: true };
      const article = extract();
      if (!article) return { ok: false, reason: 'not-article' };
      prefs = await loadPrefs();
      // Wait a moment for the fonts so the text doesn't jump; show the view anyway if they are slow.
      await Promise.race([loadFonts(), new Promise((r) => setTimeout(r, 500))]);

      host = document.createElement('div');
      host.id = HOST_ID;
      const root = host.attachShadow({ mode: 'closed' });
      root.innerHTML = `<style>${READER_CSS}</style>${TEMPLATE}`;
      const $ = (s) => root.querySelector(s);
      ui = {
        rw: $('.rw'), content: $('.content'), progress: $('.progress'),
        smaller: $('.smaller'), larger: $('.larger'), themes: [...root.querySelectorAll('.theme')],
      };
      for (const b of ui.themes) b.setAttribute('aria-label', THEMES[b.dataset.t].name);

      // Text from the site goes in as text, never as markup.
      const site = siteName(article);
      $('.site').textContent = site;
      $('.title').textContent = (article.title || document.title).trim();
      const meta = $('.meta');
      const byline = (article.byline || '').trim().slice(0, 120);
      for (const [cls, text] of [['byline', byline], ['date', formatDate(article.publishedTime)], ['time', readingTime(article.textContent)]]) {
        if (!text) continue;
        const span = document.createElement('span');
        span.className = cls;
        span.textContent = text;
        meta.appendChild(span);
      }
      const content = tidy(sanitize(article.content), $('.title').textContent, byline);
      const lead = leadImage(content);
      if (lead) {
        lead.className = 'lead';
        ui.content.appendChild(lead);
      }
      ui.content.append(...content.childNodes);
      ui.content.lang = article.lang || document.documentElement.lang || 'ru';
      ui.content.addEventListener('click', onContentClick);
      const source = $('.source a');
      source.href = location.href;
      source.textContent = `Открыть статью на сайте ${site}`;

      $('.back').addEventListener('click', close);
      ui.themes.forEach((b) => b.addEventListener('click', () => { prefs.theme = b.dataset.t; applyPrefs(); savePrefs(); }));
      ui.smaller.addEventListener('click', () => stepSize(-1));
      ui.larger.addEventListener('click', () => stepSize(1));

      // Show it: the site's page is hidden, not changed.
      const style = document.createElement('style');
      style.id = DOC_STYLE_ID;
      document.documentElement.appendChild(style);
      document.documentElement.appendChild(host);
      applyPrefs();
      savedScroll = scrollY;
      hadDarkMode = document.documentElement.classList.contains('sf-dark');
      document.documentElement.classList.remove('sf-dark');
      document.documentElement.classList.add('rw-reading');
      document.querySelectorAll('video, audio').forEach((m) => { if (!m.paused) m.pause(); });
      scrollTo(0, 0);
      addEventListener('scroll', onScroll, { passive: true });
      addEventListener('keydown', onKey, true);
      addEventListener('popstate', close);
      onScroll();
      $('.back').focus({ preventScroll: true });
      return { ok: true, open: true, title: article.title, site };
    }

    function close() {
      if (!host) return { ok: true, open: false };
      removeEventListener('scroll', onScroll);
      removeEventListener('keydown', onKey, true);
      removeEventListener('popstate', close);
      host.remove();
      document.getElementById(DOC_STYLE_ID)?.remove();
      document.documentElement.classList.remove('rw-reading');
      if (hadDarkMode) document.documentElement.classList.add('sf-dark');
      host = null;
      ui = null;
      scrollTo(0, savedScroll);
      return { ok: true, open: false };
    }

    const toggle = () => (host ? close() : open());
    const isOpen = () => Boolean(host);

    return { open, close, toggle, isOpen };
  })();
}
