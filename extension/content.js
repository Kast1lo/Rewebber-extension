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

    // ---------- Numbered marks for the screenshot ----------
    // Before the screenshot, every outlined block in view gets a frame and its id, so the vision model
    // can match what it sees with the outline ("set-of-marks"). Removed right after the capture.
    function showMarks() {
      hideMarks();
      const layer = document.createElement('div');
      layer.id = 'rw-marks';
      layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
      let shown = 0;
      for (const [id, el] of idMap) {
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight || r.width < 2 || r.height < 2) continue;
        const frame = document.createElement('div');
        frame.style.cssText = `position:absolute;left:${r.left + scrollX}px;top:${r.top + scrollY}px;width:${r.width}px;height:${r.height}px;` +
          'box-sizing:border-box;border:2px solid #ff00aa;';
        const label = document.createElement('div');
        label.textContent = id;
        label.style.cssText = 'position:absolute;left:0;top:0;background:#ff00aa;color:#fff;font:bold 13px/1 Arial,sans-serif;padding:2px 4px;';
        frame.appendChild(label);
        layer.appendChild(frame);
        shown++;
      }
      document.body.appendChild(layer);
      return shown;
    }

    function hideMarks() {
      document.getElementById('rw-marks')?.remove();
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

    // ---------- Turning the designer's decisions into a redesign ----------
    // The site's own colors, gradients, shadows and glows are its identity: they are never replaced.
    // The redesign changes typography, spacing and shapes, and only darkens or lightens text that is hard to read.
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

    // ---------- Color helpers ----------
    function luminance(hex) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    function contrast(a, b) {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    }
    // Background is light: black text reads better on it than white.
    const isLight = (hex) => luminance(hex) > 0.18;
    function parseColor(str) {
      const m = String(str).match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
      return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
    }
    const hexOf = (c) => '#' + [c.r, c.g, c.b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');
    const rgbOf = (hex) => ({ r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) });
    function saturation(c) {
      const max = Math.max(c.r, c.g, c.b) / 255, min = Math.min(c.r, c.g, c.b) / 255;
      const l = (max + min) / 2;
      return max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
    }
    // t = share of b in the mix
    function mix(a, b, t) {
      const x = rgbOf(a), y = rgbOf(b);
      return hexOf({ r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t });
    }
    // Same hue, only darker or lighter, until the text is readable on its background.
    function readable(color, bg, min) {
      if (contrast(color, bg) >= min) return color;
      const toward = isLight(bg) ? '#000000' : '#ffffff';
      for (let t = 0.1; t < 1; t += 0.1) {
        const c = mix(color, toward, t);
        if (contrast(c, bg) >= min) return c;
      }
      return toward;
    }
    // Colors of a gradient's stops.
    const gradientStops = (image) => (String(image).match(/rgba?\([^)]+\)/g) || [])
      .map(parseColor).filter((c) => c && c.a >= 0.5).map(hexOf);
    function average(hexes) {
      const cs = hexes.map(rgbOf);
      const avg = (k) => cs.reduce((sum, c) => sum + c[k], 0) / cs.length;
      return hexOf({ r: avg('r'), g: avg('g'), b: avg('b') });
    }

    // The model only decides typography, spacing and shapes. Anything else in its answer is ignored.
    function normalizeDesign(spec) {
      return {
        font: pick(spec.font, ['sans', 'serif'], 'sans'),
        headingFont: pick(spec.headingFont, ['sans', 'serif'], 'sans'),
        baseSize: clamp(spec.baseSize, 15, 21, 17),
        width: pick(spec.width, Object.keys(WIDTHS), 'medium'),
        density: pick(spec.density, Object.keys(DENSITY), 'normal'),
        radius: clamp(spec.radius, 0, 16, 8),
        siteType: typeof spec.siteType === 'string' ? spec.siteType : 'other',
      };
    }

    // The site's own colors, used only for the few things we add (text selection, quote line).
    function siteColors({ records, pageBg }) {
      const background = hexOf(pageBg);
      const links = new Map();
      for (const r of records) {
        if (!r.isLink || !r.textLen || !r.color || saturation(r.color) < 0.3) continue;
        const hex = hexOf(r.color);
        links.set(hex, (links.get(hex) || 0) + r.textLen);
      }
      const topLink = [...links].sort((a, b) => b[1] - a[1])[0]?.[0];
      const accent = brandColor() || topLink || (isLight(background) ? '#2f5fe0' : '#7fa6ff');
      return { background, accent };
    }

    function buildCss(d, layout, colors) {
      const dn = DENSITY[d.density];
      const font = d.font === 'serif' ? SERIF : SANS;
      const hfont = d.headingFont === 'serif' ? SERIF : SANS;
      const onAccent = contrast('#ffffff', colors.accent) >= 4.5 ? '#ffffff' : '#111111';
      // Lines we add take the color of the text around them, so they fit any background.
      const line = 'color-mix(in srgb, currentColor 18%, transparent)';
      const r = `${d.radius}px`;
      const R = (role) => `html.rw-on [${ROLE}="${role}"]`;
      return `
html.rw-on body { font-family: ${font} !important; }
html.rw-on :where(body *:not(i, code, pre, kbd, samp, [class*="icon"], [class*="fa-"], [class*="material"], [class*="mdi"])) { font-family: inherit !important; }
html.rw-on :where(a) { text-underline-offset: 0.18em; text-decoration-thickness: 1px; }
html.rw-on :where(h1, h2, h3, h4, h5, h6) { font-family: ${hfont} !important; line-height: 1.25 !important; letter-spacing: -0.01em !important; }
html.rw-on :where(img, video) { border-radius: ${r} !important; }
html.rw-on :where(table) { border-collapse: collapse !important; }
html.rw-on :where(th, td) { border-bottom: 1px solid ${line} !important; padding: 0.5em 0.75em !important; }
html.rw-on :where(input:not([type="checkbox"], [type="radio"], [type="submit"], [type="button"]), select, textarea) {
  border-radius: ${r} !important; padding: 0.5em 0.7em !important; }
html.rw-on :where(button, input[type="submit"], input[type="button"]) { border-radius: ${r} !important; font-family: inherit !important; }
html.rw-on :where(button[type="submit"], input[type="submit"]) { padding: 0.55em 1.1em !important; font-weight: 600 !important; }
html.rw-on ::selection { background: ${colors.accent}; color: ${onAccent}; }

${R('main')} { padding: clamp(12px, 2.5vw, ${dn.pad}px) !important; box-sizing: border-box !important; }
${layout.freeMain
    // Nothing beside the main block: center it, never narrower than it was on the site.
    ? `${R('main')} { max-width: ${Math.max(layout.mainWidth, WIDTHS[d.width])}px !important; width: 100% !important;
  margin-left: auto !important; margin-right: auto !important; float: none !important; grid-column: 1 / -1 !important; flex: 1 1 auto !important; }`
    // Columns stay next to it: keep the site's own width, or the layout breaks.
    : ''}
${R('main')} :where(p, li, blockquote, h1, h2, h3, h4) { max-width: ${MEASURE[d.width]} !important; }
${R('main')} :where(p) { margin: 0 0 ${dn.para} !important; }
${R('main')} :where(h1) { margin: 0.3em 0 0.6em !important; }
${R('main')} :where(h2) { margin: 1.5em 0 0.5em !important; }
${R('main')} :where(h3) { margin: 1.3em 0 0.4em !important; }
${R('main')} :where(img, video) { max-width: 100% !important; height: auto !important; }
${R('main')} :where(blockquote) { border-left: 3px solid ${colors.accent} !important; margin: 1.2em 0 !important; padding: 0.2em 0 0.2em 1em !important; }

${R('header')} { padding-top: 12px !important; padding-bottom: 12px !important; }
${R('header')} a, ${R('nav')} a { text-decoration: none !important; }
${R('nav')} a { padding: 0.35em 0.7em !important; border-radius: ${r} !important; font-weight: 500 !important; }
${R('nav')} a:hover { background: color-mix(in srgb, currentColor 12%, transparent) !important; }
${R('footer')} { font-size: 0.92em !important; padding: ${dn.pad}px !important; }
${R('sidebar')} { border-radius: ${r} !important; }
`;
    }

    // ---------- Improving the existing design instead of wiping it ----------
    // All changes go into inline styles and the originals are kept for undo.
    const styleBackup = new Map();
    function setStyle(el, prop, value) {
      if (!styleBackup.has(el)) styleBackup.set(el, el.getAttribute('style'));
      el.style.setProperty(prop, value, 'important');
    }
    function restoreStyles() {
      for (const [el, original] of styleBackup) {
        if (original === null) el.removeAttribute('style'); else el.setAttribute('style', original);
      }
      styleBackup.clear();
    }

    const NO_PAINT = new Set(['IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'IFRAME', 'SVG', 'svg', 'OBJECT', 'EMBED']);
    const FORM_FIELD = /^(INPUT|SELECT|TEXTAREA|BUTTON)$/;

    // Read everything before writing anything: our changes would distort later measurements.
    function readPage() {
      const records = [];
      for (const el of document.body.querySelectorAll('*')) {
        if (records.length > 15000) break;
        if (SKIP.has(el.tagName) || NO_PAINT.has(el.tagName) || el.closest('svg') || el.hasAttribute(HIDDEN) || el.id === 'rw-marks') continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none') continue;
        let textLen = 0;
        for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE) textLen += n.textContent.trim().length;
        const r = el.getBoundingClientRect();
        const sides = ['Top', 'Right', 'Bottom', 'Left'].map((s) => parseFloat(cs[`border${s}Width`]) || 0);
        records.push({
          el,
          bg: parseColor(cs.backgroundColor), bgImage: cs.backgroundImage,
          color: parseColor(cs.color), fontSize: parseFloat(cs.fontSize), lineHeight: parseFloat(cs.lineHeight),
          fontWeight: parseInt(cs.fontWeight, 10) || 400,
          border: sides.some((w) => w > 0), borderThin: Math.max(...sides) <= 1,
          borderColor: parseColor(cs[`border${['Top', 'Right', 'Bottom', 'Left'][sides.findIndex((w) => w > 0)]}Color`]),
          radius: cs.borderTopLeftRadius, w: r.width, h: r.height, textLen,
          isLink: Boolean(el.closest('a')), overflowVisible: cs.overflowY === 'visible',
          // Text shadows are inherited, so this also covers text inside glowing blocks.
          glow: cs.textShadow !== 'none',
        });
      }
      const bodyCs = getComputedStyle(document.body);
      const page = parseColor(bodyCs.backgroundColor);
      const htmlBg = parseColor(getComputedStyle(document.documentElement).backgroundColor);
      return {
        records,
        pageBg: page && page.a > 0.5 ? page : htmlBg && htmlBg.a > 0.5 ? htmlBg : { r: 255, g: 255, b: 255, a: 1 },
        pageImage: /url\(/.test(bodyCs.backgroundImage),
      };
    }

    // Cards and panels get the designer's rounding; full-width bars (header, menu strips) stay square.
    function roundCorners(r, d) {
      if (d.radius > 0 && r.radius === '0px' && r.w * r.h >= 3000 && r.w < innerWidth * 0.95) {
        setStyle(r.el, 'border-radius', `${Math.min(d.radius, r.h / 2)}px`);
      }
    }

    function polish(d, colors, { records, pageImage }) {
      const byEl = new Map(records.map((r) => [r.el, r]));
      // The colors behind an element (several for a gradient), or null when it is a picture:
      // text over pictures is left as designed.
      const behindAll = (el) => {
        for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
          const r = byEl.get(e);
          if (!r) continue;
          if (/url\(/.test(r.bgImage)) return null;
          if (/gradient/.test(r.bgImage)) { const stops = gradientStops(r.bgImage); if (stops.length) return stops; }
          if (r.bg && r.bg.a >= 0.5) return [hexOf(r.bg)];
        }
        return pageImage ? null : [colors.background];
      };
      const behind = (el) => { const all = behindAll(el); return all && average(all); };

      for (const r of records) {
        // Blocks that stand out (own background, gradient or frame) get the designer's rounding.
        const own = r.bg && r.bg.a >= 0.5 ? hexOf(r.bg) : null;
        if ((own && own !== behind(r.el.parentElement)) || r.border || /gradient/.test(r.bgImage)) roundCorners(r, d);

        // Harsh thin gray frames become soft. Colored or thick frames are part of the design and stay.
        if (r.border && r.borderThin && r.borderColor && r.borderColor.a >= 0.5 &&
            saturation(r.borderColor) < 0.15 && !FORM_FIELD.test(r.el.tagName)) {
          const bg = own || behind(r.el.parentElement);
          if (bg) setStyle(r.el, 'border-color', mix(bg, isLight(bg) ? '#000000' : '#ffffff', 0.13));
        }

        // Text: same color, only darker or lighter if it is hard to read. Glowing text is left as designed.
        if (!r.textLen || !r.color || r.glow) continue;
        const bgs = behindAll(r.el);
        if (!bgs) continue;
        const bg = average(bgs);
        const shown = r.color.a < 1 ? mix(bg, hexOf(r.color), r.color.a) : hexOf(r.color);
        // Colored buttons, badges and banners are brand elements: their text only has to be legible.
        // Gray text on a plain background is the classic unreadable case and must meet the full norm.
        const branded = bgs.some((h) => saturation(rgbOf(h)) >= 0.35);
        const large = r.fontSize >= 24 || (r.fontSize >= 18.5 && r.fontWeight >= 700);
        const min = branded || large ? 3 : 4.5;
        if (Math.max(...bgs.map((h) => contrast(shown, h))) >= min) continue;
        setStyle(r.el, 'color', readable(shown, bg, min));
      }
    }

    // Small text grows to the designer's size; headings grow less. Never shrinks anything.
    function retype(d, { records }) {
      const weight = new Map();
      for (const r of records) if (r.textLen) weight.set(Math.round(r.fontSize), (weight.get(Math.round(r.fontSize)) || 0) + r.textLen);
      if (!weight.size) return;
      const dominant = [...weight.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const factor = Math.min(1.6, Math.max(1, d.baseSize / dominant));
      const lh = DENSITY[d.density].lh;
      for (const r of records) {
        if (!r.textLen) continue;
        const size = r.fontSize <= dominant * 1.25 ? r.fontSize * factor : r.fontSize * (1 + (factor - 1) * 0.5);
        if (size - r.fontSize >= 0.5) setStyle(r.el, 'font-size', `${size.toFixed(1)}px`);
        if (r.textLen > 60 && !/^H[1-6]$/.test(r.el.tagName) && !(r.lineHeight >= size * 1.4)) setStyle(r.el, 'line-height', String(lh));
      }
      // Fixed-height boxes would now overflow: let them grow with their text.
      const overflowing = records.filter((r) => r.overflowVisible && r.h > 0 && r.el.scrollHeight > r.el.clientHeight + 2);
      for (const r of overflowing) {
        setStyle(r.el, 'height', 'auto');
        setStyle(r.el, 'min-height', `${Math.round(r.h)}px`);
      }
    }

    function clearDesign() {
      restoreStyles();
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

      // Only real ads go away. Everything else stays and gets redesigned.
      const adLike = (el) => el.matches(AD_SELECTORS) || el.tagName === 'IFRAME' ||
        ((el.innerText || '').length < 300 && /реклам|advert|sponsor|партн[её]рск/i.test(el.innerText || ''));
      const junk = (Array.isArray(spec.junk) ? spec.junk : []).map(resolve)
        .filter((el) => usable(el) && el !== main && !el.hasAttribute(ROLE) && !isTooImportant(el, total) && !isFunctional(el) && adLike(el));
      junk.forEach(hide);
      const ads = hideAds(total) + hidePopups(total);

      const snapshot = readPage(); // before any of our styles apply
      const style = document.createElement('style');
      style.id = DESIGN_STYLE;
      // Measure before our styles apply: the main block must never end up narrower than on the original site.
      const layout = {
        mainWidth: main ? Math.round(main.getBoundingClientRect().width) : 0,
        freeMain: roles.sidebar.length === 0,
      };
      const colors = siteColors(snapshot);
      style.textContent = buildCss(design, layout, colors);
      document.documentElement.appendChild(style);
      document.documentElement.classList.add('rw-on', 'sf-unlock');
      polish(design, colors, snapshot);
      retype(design, snapshot);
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
        stats: { siteType: design.siteType, hidden: junk.length + ads, mainFound: Boolean(main), accent: colors.accent },
      };
    }

    function undo() {
      adObserver?.disconnect();
      clearDesign();
      document.querySelectorAll(`[${HIDDEN}]`).forEach((el) => el.removeAttribute(HIDDEN));
      document.querySelectorAll(`[${RW_ID}]`).forEach((el) => el.removeAttribute(RW_ID));
      document.documentElement.classList.remove('sf-unlock', 'sf-dark');
    }

    return { cleanup, toggleDark, buildOutline, showMarks, hideMarks, applyDesign, undo };
  })();
}
