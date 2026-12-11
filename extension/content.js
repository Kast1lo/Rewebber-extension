// Script that is injected into the page and modifies it.
// It is injected on every button click, so guard against double injection.
if (!window.__siteFixer) {
  window.__siteFixer = (() => {
    const HIDDEN = 'data-sf-hidden';
    const ROLE = 'data-rw-role';
    const RW_ID = 'data-rw';
    const DESIGN_STYLE = 'rw-design';
    let idMap = new Map();
    let adObserver = null;

    // Shared styles: elements we hide + the simple modes.
    function ensureBaseStyle() {
      if (document.getElementById('sf-base')) return;
      const s = document.createElement('style');
      s.id = 'sf-base';
      s.textContent = `
        [${HIDDEN}] { display: none !important; }
        html.sf-unlock, html.sf-unlock body { overflow: auto !important; position: static !important; }
        html.sf-dark { filter: invert(0.92) hue-rotate(180deg); background: #fff; }
        html.sf-dark img, html.sf-dark video, html.sf-dark picture, html.sf-dark canvas,
        html.sf-dark iframe, html.sf-dark [style*="background-image"] { filter: invert(1) hue-rotate(180deg); }
      `;
      document.documentElement.appendChild(s);
    }

    const hide = (el) => el.setAttribute(HIDDEN, '');
    const pageTextLength = () => document.body.innerText.length || 1;

    // Never hide the main content: skip any element holding more than half of the page text.
    function isTooImportant(el, total) {
      return el === document.body || el === document.documentElement ||
        (el.innerText || '').length / total > 0.5;
    }

    // ---------- Free cleanup, no AI ----------
    const JUNK = /cookie|consent|gdpr|subscribe|newsletter|popup|modal|overlay|paywall|banner|promo/i;

    // Common ad networks, Russian ones included. Matched without AI, instantly.
    const AD_SELECTORS = [
      '[id^="yandex_rtb"]', '[id^="adfox_"]', '[class*="adfox"]', '[id^="yandex_ad"]',
      'ins.adsbygoogle', '[id^="google_ads"]', '[id^="div-gpt-ad"]', '[data-google-query-id]',
      'iframe[src*="doubleclick.net"]', 'iframe[src*="googlesyndication"]', 'iframe[src*="an.yandex.ru"]',
      'iframe[src*="ads.adfox.ru"]', '[data-ad]', '[data-ad-slot]', '[data-advertising]',
      '.ad', '.ads', '.adv', '.advert', '.advertisement', '.reklama', '[class*="reklama"]',
      '[class*="advert"]', '[id*="advert"]', '[class^="ad-"]', '[class*=" ad-"]', '[class*="-ad-"]',
      '[id^="ad_"]', '[id^="ads_"]', '[class*="sponsored"]', '[class*="adv-"]', '[class*="adv_"]',
      '[class*="ad-box"]', '[class*="ad_box"]', '[class*="ad-banner"]', '[class*="banner-ad"]',
    ].join(',');

    function hideAds(total = pageTextLength()) {
      let count = 0;
      for (const el of document.querySelectorAll(AD_SELECTORS)) {
        if (!el.hasAttribute(HIDDEN) && !isTooImportant(el, total)) { hide(el); count++; }
      }
      return count;
    }

    function hidePopups(total) {
      let count = 0;
      const vw = innerWidth, vh = innerHeight;
      for (const el of document.body.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
        if (el.matches('header, nav, [role="navigation"]') || el.hasAttribute(HIDDEN)) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const sig = `${el.id} ${el.className} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('role') || ''}`;
        const coversScreen = (r.width * r.height) / (vw * vh) > 0.3 && Number(cs.zIndex) >= 100;
        if ((JUNK.test(sig) || coversScreen || el.getAttribute('role') === 'dialog') && !isTooImportant(el, total)) {
          hide(el);
          count++;
        }
      }
      return count;
    }

    // Ads and popups often load later: keep cleaning new content for 30 seconds.
    function watchForLateJunk() {
      adObserver?.disconnect();
      let timer = null;
      adObserver = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(() => { const t = pageTextLength(); hideAds(t); hidePopups(t); }, 400);
      });
      adObserver.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => adObserver?.disconnect(), 30000);
    }

    function cleanup() {
      ensureBaseStyle();
      const total = pageTextLength();
      const count = hideAds(total) + hidePopups(total);
      document.documentElement.classList.add('sf-unlock'); // restore scrolling that popups lock
      watchForLateJunk();
      return count;
    }

    function toggleDark() {
      ensureBaseStyle();
      return document.documentElement.classList.toggle('sf-dark');
    }

    // ---------- Page outline for the AI designer ----------
    const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'PATH', 'META', 'LINK', 'BR', 'HR', 'TEMPLATE']);
    // Content-level tags: they are the content itself, not the page structure. Don't list or enter them.
    const CONTENT = new Set(['P', 'SPAN', 'A', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'IMG', 'PICTURE', 'BUTTON',
      'LABEL', 'INPUT', 'SELECT', 'TEXTAREA', 'LI', 'TD', 'TH', 'TR', 'TBODY', 'THEAD', 'STRONG', 'EM', 'B', 'I',
      'BLOCKQUOTE', 'PRE', 'CODE', 'VIDEO', 'CANVAS', 'TIME', 'SMALL']);
    const LANDMARK = /^(HEADER|NAV|MAIN|ASIDE|FOOTER|ARTICLE|IFRAME|FORM)$/;
    const looksRandom = (s) => s.length > 30 || /\d{3,}/.test(s) || /^[a-z]{1,3}-[a-zA-Z0-9]{5,}$/.test(s) || /^[a-zA-Z]+_[a-zA-Z0-9]{5,}$/.test(s);

    function selectorFor(el) {
      if (el.id && !looksRandom(el.id)) return `${el.tagName.toLowerCase()}#${el.id}`;
      const classes = [...el.classList].filter((c) => !looksRandom(c)).slice(0, 2);
      return el.tagName.toLowerCase() + classes.map((c) => `.${c}`).join('');
    }

    function toHex(rgb) {
      const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
      if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
      return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
    }

    // The site's brand color: the most saturated background among wide blocks near the top (header, menu).
    function brandColor() {
      let best = null, bestSat = 0.25;
      for (const el of document.body.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.top + scrollY > 400 || r.width < innerWidth * 0.5 || r.height < 20) continue;
        const hex = toHex(getComputedStyle(el).backgroundColor);
        if (!hex) continue;
        const [R, G, B] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
        const max = Math.max(R, G, B), min = Math.min(R, G, B);
        const sat = max === 0 ? 0 : (max - min) / max;
        if (sat > bestSat && max > 60) { best = hex; bestSat = sat; }
      }
      return best;
    }

    function box(el) {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) };
    }

    function buildOutline(limit = 7000) {
      document.querySelectorAll(`[${RW_ID}]`).forEach((e) => e.removeAttribute(RW_ID));
      idMap = new Map();
      const vw = innerWidth;
      const bodyStyle = getComputedStyle(document.body);
      const lines = [`0 page w${vw} h${document.documentElement.scrollHeight} title "${document.title.slice(0, 60)}" ` +
        `brand ${brandColor() || 'none'} font ${bodyStyle.fontFamily.split(',')[0]} ${bodyStyle.fontSize}`];
      let size = lines[0].length;
      let nextId = 1;
      const minArea = vw * 25; // smaller blocks are details, not structure

      const walk = (el, depth) => {
        if (size > limit || depth > 10 || SKIP.has(el.tagName) || CONTENT.has(el.tagName)) return;
        if (el.hasAttribute(HIDDEN)) return;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') return;
        const b = box(el);
        const kids = [...el.children].filter((c) => !SKIP.has(c.tagName));
        const landmark = LANDMARK.test(el.tagName) || el.hasAttribute('role');
        // A wrapper with a single same-size child adds nothing: describe the child instead.
        const wrapper = !landmark && kids.length === 1 && Math.abs(box(kids[0]).h - b.h) < 4;
        const include = el !== document.body && b.w > 1 && b.h > 1 && !wrapper && (landmark || b.w * b.h >= minArea);
        let childDepth = depth;
        if (include) {
          const id = nextId++;
          idMap.set(id, el);
          el.setAttribute(RW_ID, String(id));
          const text = (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 30);
          const line = `${'  '.repeat(depth)}${id} ${selectorFor(el)} x${b.x} y${b.y} w${b.w} h${b.h}${text ? ` "${text}"` : ''}`;
          lines.push(line);
          size += line.length + 1;
          childDepth = depth + 1;
          if (el.tagName === 'IFRAME') return;
        }
        for (const c of kids) walk(c, childDepth);
      };
      walk(document.body, 0);
      return lines.join('\n');
    }

    // A selector that finds the same element on the next visit (ids from the outline don't survive reloads).
    function uniqueSelector(el) {
      if (!el) return '';
      const parts = [];
      let cur = el;
      while (cur && cur !== document.body && parts.length < 8) {
        if (cur.id && !looksRandom(cur.id) && document.querySelectorAll(`#${CSS.escape(cur.id)}`).length === 1) {
          parts.unshift(`#${CSS.escape(cur.id)}`);
          return parts.join(' > ');
        }
        const parent = cur.parentElement;
        const tag = cur.tagName.toLowerCase();
        const stableClass = [...cur.classList].find((c) => !looksRandom(c) &&
          [...parent.children].filter((s) => s.classList.contains(c)).length === 1);
        if (stableClass) {
          parts.unshift(`${tag}.${CSS.escape(stableClass)}`);
        } else {
          const same = [...parent.children].filter((s) => s.tagName === cur.tagName);
          parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
        }
        cur = parent;
      }
      return ['body', ...parts].join(' > ');
    }

    // ---------- Turning the designer's decisions into CSS ----------
    const HEX = /^#[0-9a-f]{6}$/i;
    const LIGHT = { background: '#fbfbf9', surface: '#f1f0ec', text: '#1d1f23', muted: '#5d626a', accent: '#2f5fe0' };
    const SANS = 'Inter, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif';
    const SERIF = 'Literata, "PT Serif", Georgia, "Noto Serif", "Times New Roman", serif';
    const WIDTHS = { narrow: 760, medium: 980, wide: 1240 };
    // Comfortable line length for text: applied to paragraphs and headings, never to the whole block.
    const MEASURE = { narrow: '70ch', medium: '80ch', wide: 'none' };
    const DENSITY = {
      compact: { lh: 1.5, para: '0.8em', pad: 16 },
      normal: { lh: 1.65, para: '1.1em', pad: 24 },
      airy: { lh: 1.8, para: '1.4em', pad: 40 },
    };
    const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
    const clamp = (v, lo, hi, fallback) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback);

    function luminance(hex) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    function contrast(a, b) {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    }

    // Small models pick unreadable colors sometimes: fix contrast instead of trusting them.
    function normalizeDesign(spec) {
      const p = { ...LIGHT, accent: brandColor() || LIGHT.accent };
      for (const k of Object.keys(LIGHT)) if (HEX.test(spec.palette?.[k] || '')) p[k] = spec.palette[k];
      const dark = luminance(p.background) < 0.35;
      if (contrast(p.text, p.background) < 7) p.text = dark ? '#ececec' : '#1d1f23';
      if (contrast(p.muted, p.background) < 4.5) p.muted = dark ? '#a8adb5' : '#5d626a';
      if (contrast(p.accent, p.background) < 3.5) p.accent = dark ? '#7fa6ff' : '#2f5fe0';
      if (contrast(p.text, p.surface) < 4.5) p.surface = p.background;
      return {
        palette: p,
        font: pick(spec.font, ['sans', 'serif'], 'sans'),
        headingFont: pick(spec.headingFont, ['sans', 'serif'], 'sans'),
        baseSize: clamp(spec.baseSize, 15, 21, 17),
        width: pick(spec.width, Object.keys(WIDTHS), 'medium'),
        density: pick(spec.density, Object.keys(DENSITY), 'normal'),
        radius: clamp(spec.radius, 0, 16, 8),
        sidebarMode: pick(spec.sidebarMode, ['keep', 'hide'], 'keep'),
        headerStyle: pick(spec.headerStyle, ['minimal', 'solid', 'accent'], 'solid'),
        siteType: typeof spec.siteType === 'string' ? spec.siteType : 'other',
      };
    }

    function buildCss(d, layout) {
      const p = d.palette;
      const dn = DENSITY[d.density];
      const font = d.font === 'serif' ? SERIF : SANS;
      const hfont = d.headingFont === 'serif' ? SERIF : SANS;
      const onAccent = contrast('#ffffff', p.accent) >= 4.5 ? '#ffffff' : '#111111';
      const border = `color-mix(in srgb, ${p.text} 14%, ${p.background})`;
      const r = `${d.radius}px`;
      const header = {
        minimal: `background: ${p.background} !important; color: ${p.text} !important; border-bottom: 1px solid ${border} !important;`,
        solid: `background: ${p.surface} !important; color: ${p.text} !important;`,
        accent: `background: ${p.accent} !important; color: ${onAccent} !important;`,
      }[d.headerStyle];
      const R = (role) => `html.rw-on [${ROLE}="${role}"]`;
      return `
html.rw-on { background: ${p.background} !important; }
html.rw-on body { background: ${p.background} !important; color: ${p.text} !important; font-family: ${font} !important;
  font-size: ${d.baseSize}px !important; line-height: ${dn.lh} !important; }
html.rw-on :where(body *:not(i, code, pre, kbd, samp, [class*="icon"], [class*="fa-"], [class*="material"])) { font-family: inherit !important; }
html.rw-on :where(body *:not(button, input, select, textarea, mark, img, video, picture, canvas, iframe)) {
  background-color: transparent !important; color: inherit !important; border-color: ${border} !important; box-shadow: none !important; text-shadow: none !important; }
html.rw-on :where(a) { color: ${p.accent} !important; text-underline-offset: 0.18em; text-decoration-thickness: 1px; }
html.rw-on :where(h1, h2, h3, h4, h5, h6) { font-family: ${hfont} !important; line-height: 1.25 !important; letter-spacing: -0.01em !important; font-weight: 700 !important; }
html.rw-on :where(small, figcaption, time, [class*="date"], [class*="meta"], [class*="caption"]) { color: ${p.muted} !important; }
html.rw-on :where(img, video) { border-radius: ${r} !important; }
html.rw-on :where(table) { border-collapse: collapse !important; }
html.rw-on :where(th, td) { border-bottom: 1px solid ${border} !important; padding: 0.5em 0.75em !important; }
html.rw-on :where(input:not([type="checkbox"], [type="radio"], [type="submit"], [type="button"]), select, textarea) {
  background: ${p.surface} !important; color: ${p.text} !important; border: 1px solid ${border} !important; border-radius: ${r} !important; padding: 0.5em 0.7em !important; }
html.rw-on :where(button, input[type="submit"], input[type="button"]) { border-radius: ${r} !important; font-family: inherit !important; }
html.rw-on :where(button[type="submit"], input[type="submit"]) { background: ${p.accent} !important; color: ${onAccent} !important; border: none !important; padding: 0.55em 1.1em !important; font-weight: 600 !important; }
html.rw-on ::selection { background: ${p.accent}; color: ${onAccent}; }

${R('main')} { padding: clamp(12px, 2.5vw, ${dn.pad}px) !important; box-sizing: border-box !important; background: ${p.background} !important; }
${layout.freeMain
    // Nothing beside the main block: center it, never narrower than it was on the site.
    ? `${R('main')} { max-width: ${Math.max(layout.mainWidth, WIDTHS[d.width])}px !important; width: 100% !important;
  margin-left: auto !important; margin-right: auto !important; float: none !important; grid-column: 1 / -1 !important; flex: 1 1 auto !important; }`
    // Columns stay next to it: keep the site's own width, or the layout breaks.
    : ''}
${R('main')} :where(p, li, blockquote, h1, h2, h3, h4) { max-width: ${MEASURE[d.width]} !important; }
${R('main')} :where(p, li, dd, blockquote) { font-size: ${d.baseSize}px !important; }
${R('main')} :where(p) { margin: 0 0 ${dn.para} !important; }
${R('main')} :where(h1) { font-size: 2.1em !important; margin: 0.3em 0 0.6em !important; }
${R('main')} :where(h2) { font-size: 1.55em !important; margin: 1.5em 0 0.5em !important; }
${R('main')} :where(h3) { font-size: 1.25em !important; margin: 1.3em 0 0.4em !important; }
${R('main')} :where(img, video) { max-width: 100% !important; height: auto !important; }
${R('main')} :where(blockquote) { border-left: 3px solid ${p.accent} !important; margin: 1.2em 0 !important; padding: 0.2em 0 0.2em 1em !important; color: ${p.muted} !important; }

${R('header')} { ${header} padding-top: 12px !important; padding-bottom: 12px !important; }
${R('header')} a, ${R('nav')} a { color: inherit !important; text-decoration: none !important; }
${R('nav')} a { padding: 0.35em 0.7em !important; border-radius: ${r} !important; font-weight: 500 !important; }
${R('nav')} a:hover { background: color-mix(in srgb, ${p.accent} 14%, transparent) !important; }
${R('footer')} { background: ${p.surface} !important; color: ${p.muted} !important; font-size: 0.92em !important; padding: ${dn.pad}px !important; }
${d.sidebarMode === 'hide'
    ? `${R('sidebar')} { display: none !important; }`
    : `${R('sidebar')} { background: ${p.surface} !important; border-radius: ${r} !important; padding: 16px !important; box-sizing: border-box !important; }`}
`;
    }

    function clearDesign() {
      document.querySelectorAll(`[${ROLE}]`).forEach((el) => el.removeAttribute(ROLE));
      document.getElementById(DESIGN_STYLE)?.remove();
      document.documentElement.classList.remove('rw-on');
    }

    function safeQuery(sel) {
      try { return document.querySelector(sel); } catch { return null; }
    }

    // Roles come as outline ids (fresh answer from the model) or as selectors (saved design).
    function resolve(ref) {
      if (typeof ref === 'number') return ref > 0 ? idMap.get(ref) || document.querySelector(`[${RW_ID}="${ref}"]`) : null;
      if (typeof ref === 'string' && ref) return safeQuery(ref);
      return null;
    }

    // The model's "main" must really look like the main content: big, with real text.
    function looksLikeMain(el, total) {
      if (!el || el === document.body || el === document.documentElement) return false;
      const r = el.getBoundingClientRect();
      const text = (el.innerText || '').length;
      return r.width >= innerWidth * 0.35 && text / total >= 0.3 && el.querySelectorAll('p').length >= 2;
    }

    // Forms, search, inputs and headings are never junk, whatever the model says.
    function isFunctional(el) {
      return el.matches('form, nav, header, h1') || Boolean(el.querySelector('form, input:not([type="hidden"]), h1, nav')) ||
        el.querySelectorAll('p').length >= 3; // several paragraphs = real content
    }

    const pageBox = (el) => box(el);
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const isFixed = (el) => ['fixed', 'sticky'].includes(getComputedStyle(el).position);

    // Bottom of the real content (the page may be shorter than the window; fixed bars don't count).
    function contentBottom() {
      let bottom = 0;
      for (const el of document.body.children) {
        if (!visible(el) || isFixed(el) || el.hasAttribute(HIDDEN)) continue;
        const b = pageBox(el);
        bottom = Math.max(bottom, b.y + b.h);
      }
      return bottom || document.documentElement.scrollHeight;
    }

    const ROLE_CHECKS = {
      header: (el) => { const b = pageBox(el); return !el.matches('form') && b.y < 250 && b.w >= innerWidth * 0.6 && b.h < 260; },
      nav: (el) => { const b = pageBox(el); return el.querySelectorAll('a').length >= 3 && (el.matches('nav, [role="navigation"]') || (b.y < 450 && b.h < 200)); },
      footer: (el) => { const b = pageBox(el); return !isFixed(el) && b.y + b.h >= contentBottom() * 0.9 && b.w >= innerWidth * 0.5; },
    };

    // Topmost element (not nested in another match) that passes the test.
    function findRole(selector, test) {
      const explicit = [...document.querySelectorAll(selector)].find((el) => visible(el) && test(el));
      if (explicit) return explicit;
      const all = [...document.body.querySelectorAll('div, section')].filter((el) => visible(el) && !el.hasAttribute(HIDDEN) && test(el));
      return all.find((el) => !all.some((o) => o !== el && o.contains(el))) || null;
    }

    function guessRole(role, main) {
      const notMain = (el) => !(main && (el.contains(main) || main.contains(el)));
      if (role === 'header') return findRole('header, [role="banner"]', (el) => notMain(el) && ROLE_CHECKS.header(el));
      if (role === 'nav') return findRole('nav, [role="navigation"]', (el) => notMain(el) && ROLE_CHECKS.nav(el));
      if (role === 'footer') {
        const cands = [...document.querySelectorAll('footer, [role="contentinfo"], body > div, body > * > div')]
          .filter((el) => visible(el) && notMain(el) && ROLE_CHECKS.footer(el));
        return cands.sort((a, b) => pageBox(b).y - pageBox(a).y)[0] || null;
      }
      return null;
    }

    // Side columns: narrow tall blocks next to the main content, at the same height.
    function guessSidebars(main) {
      if (!main) return [];
      const m = pageBox(main);
      const cands = [...document.body.querySelectorAll('aside, div, section')].filter((el) => {
        if (!visible(el) || el.contains(main) || main.contains(el) || el.hasAttribute(HIDDEN)) return false;
        const b = pageBox(el);
        const beside = b.x + b.w <= m.x + 4 || b.x >= m.x + m.w - 4;
        const sameRow = b.y < m.y + m.h && b.y + b.h > m.y;
        return beside && sameRow && b.w < innerWidth * 0.4 && b.h >= 150;
      });
      return cands.filter((el) => !cands.some((o) => o !== el && o.contains(el)));
    }

    // If the model didn't find the main content, guess it ourselves.
    function guessMain() {
      const explicit = document.querySelector('main, [role="main"], article');
      if (explicit) return explicit;
      let best = null, bestScore = 0;
      for (const el of document.body.querySelectorAll('div, section')) {
        const w = el.getBoundingClientRect().width;
        if (w < innerWidth * 0.4) continue;
        const score = el.querySelectorAll(':scope > p, :scope > * > p').length;
        if (score > bestScore) { best = el; bestScore = score; }
      }
      return best;
    }

    function applyDesign(spec) {
      ensureBaseStyle();
      clearDesign();
      const total = pageTextLength();
      const design = normalizeDesign(spec);

      let main = resolve(spec.main);
      if (!looksLikeMain(main, total)) main = guessMain();
      const usable = (el) => el && el !== document.body && el !== document.documentElement && !(main && el.contains(main));
      const outsideMain = (el) => usable(el) && !(main && main.contains(el));

      const roles = { main: main ? [main] : [] };
      for (const role of ['header', 'nav', 'footer']) {
        let el = resolve(spec[role]);
        if (!(outsideMain(el) && ROLE_CHECKS[role](el))) el = guessRole(role, main);
        roles[role] = el ? [el] : [];
      }
      const isSidebar = (el) => outsideMain(el) && guessSidebars(main).includes(el);
      roles.sidebar = (Array.isArray(spec.sidebar) ? spec.sidebar : []).map(resolve).filter(isSidebar);
      if (!roles.sidebar.length) roles.sidebar = guessSidebars(main);

      for (const [role, els] of Object.entries(roles)) els.forEach((el) => el.setAttribute(ROLE, role));

      const junk = (Array.isArray(spec.junk) ? spec.junk : []).map(resolve)
        .filter((el) => usable(el) && el !== main && !el.hasAttribute(ROLE) && !isTooImportant(el, total) && !isFunctional(el));
      junk.forEach(hide);
      const ads = hideAds(total) + hidePopups(total);

      const style = document.createElement('style');
      style.id = DESIGN_STYLE;
      // Measure before our styles apply: the main block must never end up narrower than on the original site.
      const layout = {
        mainWidth: main ? Math.round(main.getBoundingClientRect().width) : 0,
        freeMain: design.sidebarMode === 'hide' || roles.sidebar.length === 0,
      };
      style.textContent = buildCss(design, layout);
      document.documentElement.appendChild(style);
      document.documentElement.classList.add('rw-on', 'sf-unlock');
      watchForLateJunk();

      // Selector form of the design, saved so the next visit applies it without the AI.
      const portable = {
        ...design,
        main: uniqueSelector(main),
        header: uniqueSelector(roles.header[0]),
        nav: uniqueSelector(roles.nav[0]),
        footer: uniqueSelector(roles.footer[0]),
        sidebar: roles.sidebar.map(uniqueSelector),
        junk: junk.map(uniqueSelector),
      };
      return {
        portable,
        stats: { siteType: design.siteType, hidden: junk.length + ads, mainFound: Boolean(main), accent: design.palette.accent },
      };
    }

    function undo() {
      adObserver?.disconnect();
      clearDesign();
      document.querySelectorAll(`[${HIDDEN}]`).forEach((el) => el.removeAttribute(HIDDEN));
      document.querySelectorAll(`[${RW_ID}]`).forEach((el) => el.removeAttribute(RW_ID));
      document.documentElement.classList.remove('sf-unlock', 'sf-dark');
    }

    return { cleanup, toggleDark, buildOutline, applyDesign, undo };
  })();
}
