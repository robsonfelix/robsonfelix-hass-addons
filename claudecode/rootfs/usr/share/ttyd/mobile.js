// Phone and tablet support for the web terminal (e.g. the Home Assistant iOS
// and Android apps). Appended to ttyd's inlined web client at build time.
//
// 1. Touch scrolling. xterm.js 5.5 ignores touch input entirely while the
//    running program has mouse tracking on (Terminal.ts returns early from its
//    touchstart/touchmove handlers when areMouseEventsActive), and that is
//    always the case here: tmux runs with `mouse on` and Claude Code enables
//    mouse tracking itself. One-finger vertical swipes are turned into the
//    wheel events xterm.js already forwards, with a momentum glide after a
//    flick. The browser's own pan is suppressed from the first move, or iOS
//    claims the gesture for the page (pull-to-refresh in the HA app).
//
// 2. A key bar, on touch-only devices, with the keys a phone keyboard lacks:
//    Esc, Tab, Shift+Tab, arrows, Ctrl+C, Enter. Typing still goes straight
//    into the terminal, as before. xterm.js reads keys from a hidden textarea
//    with autocorrect off, though, so autocorrect, predictive text, dictation
//    and paste do not work there; the keyboard button opens an optional text
//    field (a native textarea, where all of those work) whose text is sent to
//    the terminal on Send. While it is open a tap on the terminal opens or
//    closes the keyboard on the field instead of the terminal.
//
// 3. Copy. Selecting text on the terminal is impossible while mouse tracking
//    is on, so Copy opens the text on screen in a panel with native selection
//    and a Copy all button. Scroll to what you want first.
//
// The ttyd client exposes the xterm.js instance as `window.term` (and
// `window.term.fit()`); it is created after the websocket connects, so it is
// looked up lazily. Desktop browsers are unaffected: the touch handlers never
// fire there and the bar is only built for (hover: none) and (pointer: coarse).
(function () {
  'use strict';
  if (window.__ttydMobile) return;
  window.__ttydMobile = true;

  var MIN_SPEED = 0.03;     // px/ms below which a glide stops
  var DECAY = 0.004;        // glide speed decay rate, per ms (exp(-DECAY * dt))
  var MAX_SAMPLE_AGE = 100; // ms of movement history used for the flick speed
  var TAP_SLOP = 8;         // px a finger may move and still count as a tap
  var TAP_MAX_MS = 500;
  var STORE_KEY = 'ttyd-mobile-textfield';

  var touchOnly = !!(window.matchMedia &&
    window.matchMedia('(hover: none) and (pointer: coarse)').matches);

  var bar = null;      // compose bar API, once built
  var gesture = null;  // in-progress touch on the terminal
  var glide = 0;       // requestAnimationFrame id of the momentum glide
  var scrolledUp = 0;  // net wheel-up notches sent, to return to the bottom

  function getTerm() {
    var t = window.term;
    return t && t.element ? t : null;
  }

  function tracking(term) {
    return !!(term.modes && term.modes.mouseTrackingMode !== 'none');
  }

  function screenOf(term) {
    return term.element.querySelector('.xterm-screen') || term.element;
  }

  function rowHeight(term) {
    var h = term.rows ? screenOf(term).getBoundingClientRect().height / term.rows : 0;
    return h > 0 ? h : 16;
  }

  function wheel(term, dir, x, y) {
    screenOf(term).dispatchEvent(new WheelEvent('wheel', {
      deltaY: dir,
      deltaMode: WheelEvent.DOM_DELTA_LINE,
      clientX: x, // xterm.js clamps these to the screen itself
      clientY: y,
      bubbles: true,
      cancelable: true
    }));
  }

  // Count every wheel notch the program sees (ours and a real mouse's), so
  // sending a message can first scroll back down. In tmux, scrolling up enters
  // copy mode, where typed text would be taken as copy-mode commands; scrolling
  // back to the bottom leaves it (the binding uses `copy-mode -e`).
  document.addEventListener('wheel', function (ev) {
    var term = getTerm();
    if (!term || !term.element.contains(ev.target) || !tracking(term) || !ev.deltaY) return;
    scrolledUp = Math.max(0, scrolledUp + (ev.deltaY < 0 ? 1 : -1));
  }, { capture: true, passive: true });

  function scrollToBottom(term) {
    if (!tracking(term) || !scrolledUp) { scrolledUp = 0; return; }
    var r = screenOf(term).getBoundingClientRect();
    var x = r.left + r.width / 2, y = r.top + r.height / 2;
    for (var n = scrolledUp + 2; n > 0; n--) wheel(term, 1, x, y);
    scrolledUp = 0;
  }

  // ---------------------------------------------------------------- scrolling

  // One wheel notch per row of finger travel accumulated in g.acc. Finger down
  // (positive) reveals older output, i.e. wheel up (deltaY < 0).
  function flush(g) {
    var step = rowHeight(g.term);
    while (Math.abs(g.acc) >= step) {
      var dir = g.acc > 0 ? -1 : 1;
      g.acc += dir * step;
      wheel(g.term, dir, g.x, g.y);
    }
  }

  function stopGlide() {
    if (glide) cancelAnimationFrame(glide);
    glide = 0;
  }

  document.addEventListener('touchstart', function (ev) {
    var gliding = !!glide;
    stopGlide();
    gesture = null;
    var term = getTerm();
    if (!term || ev.touches.length !== 1 || !term.element.contains(ev.target)) return;
    var t = ev.touches[0];
    gesture = {
      term: term,
      tracking: tracking(term),
      stoppedGlide: gliding,
      x: t.clientX,
      y: t.clientY,
      lastY: t.clientY,
      start: ev.timeStamp,
      acc: 0,
      moved: false,
      samples: [{ y: t.clientY, t: ev.timeStamp }]
    };
  }, { capture: true, passive: true });

  document.addEventListener('touchmove', function (ev) {
    var g = gesture;
    if (!g) return;
    if (ev.touches.length !== 1) { gesture = null; return; }
    var t = ev.touches[0];
    if (!g.moved && (Math.abs(t.clientY - g.y) > TAP_SLOP || Math.abs(t.clientX - g.x) > TAP_SLOP)) {
      g.moved = true;
    }
    // Without mouse tracking xterm.js scrolls its own viewport on touch.
    if (!g.tracking) return;
    // Claim every move, not just those past the tap slop: iOS hands the whole
    // gesture to the page (and the app's pull-to-refresh) on the first
    // touchmove that is not cancelled.
    if (ev.cancelable) ev.preventDefault();
    if (!g.moved) return;
    g.acc += t.clientY - g.lastY;
    g.lastY = t.clientY;
    g.samples.push({ y: t.clientY, t: ev.timeStamp });
    while (g.samples.length > 2 && ev.timeStamp - g.samples[0].t > MAX_SAMPLE_AGE) {
      g.samples.shift();
    }
    flush(g);
  }, { capture: true, passive: false });

  function startGlide(g, ev) {
    var first = g.samples[0], last = g.samples[g.samples.length - 1];
    var dt = last.t - first.t;
    // A finger that stopped before lifting should not glide.
    if (dt <= 0 || ev.timeStamp - last.t > MAX_SAMPLE_AGE) return;
    var v = (last.y - first.y) / dt; // px/ms
    if (Math.abs(v) < MIN_SPEED) return;
    var prev = performance.now();
    function frame(now) {
      var elapsed = Math.min(now - prev, 64);
      prev = now;
      g.acc += v * elapsed;
      v *= Math.exp(-DECAY * elapsed);
      flush(g);
      glide = Math.abs(v) >= MIN_SPEED ? requestAnimationFrame(frame) : 0;
    }
    glide = requestAnimationFrame(frame);
  }

  document.addEventListener('touchend', function (ev) {
    var g = gesture;
    gesture = null;
    if (!g) return;
    if (g.moved) {
      if (g.tracking) startGlide(g, ev);
      return;
    }
    // A tap that stopped a glide only stops it, as in native scroll views.
    if (g.stoppedGlide) {
      if (ev.cancelable) ev.preventDefault();
      return;
    }
    // With the text field open, a tap on the terminal toggles the keyboard on
    // the field. The default is cancelled so iOS sends no compatibility mouse
    // events: those would focus xterm's own textarea and click into tmux.
    // Otherwise taps are left to xterm.js, which focuses the terminal.
    if (bar && bar.composing() && ev.timeStamp - g.start < TAP_MAX_MS) {
      if (ev.cancelable) ev.preventDefault();
      bar.toggleFocus();
    }
  }, { capture: true, passive: false });

  document.addEventListener('touchcancel', function () {
    gesture = null;
  }, { capture: true, passive: true });

  // ----------------------------------------------------------------- key bar

  // Everywhere: no browser pan, zoom or overscroll on the terminal; the touch
  // handlers above do the scrolling.
  var BASE_CSS = 'html,body{overscroll-behavior:none}.xterm{touch-action:none}';

  var CSS = [
    'html.tm-bar #terminal-container{height:calc(100% - var(--tm-bar-h,0px))}',
    '#tm-bar{position:fixed;left:0;right:0;bottom:0;z-index:20;box-sizing:border-box;',
    'padding:4px 4px calc(4px + env(safe-area-inset-bottom));background:var(--tm-bg);',
    'border-top:1px solid var(--tm-line);font:14px -apple-system,system-ui,sans-serif;color:var(--tm-fg)}',
    '#tm-bar .tm-keys{display:flex;gap:4px;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none}',
    '#tm-bar .tm-keys::-webkit-scrollbar{display:none}',
    '#tm-bar button{flex:0 0 auto;min-width:40px;height:34px;padding:0 10px;border:1px solid var(--tm-line);',
    'border-radius:6px;background:var(--tm-key);color:var(--tm-fg);font:inherit;-webkit-user-select:none;user-select:none}',
    '#tm-bar button:active{background:var(--tm-line)}',
    '#tm-bar button.tm-on{border-color:var(--tm-fg)}',
    '#tm-bar .tm-compose{display:flex;gap:4px;margin-top:4px;align-items:flex-end}',
    '#tm-bar.tm-raw .tm-compose{display:none}',
    '#tm-bar textarea{flex:1 1 auto;min-width:0;box-sizing:border-box;height:36px;max-height:120px;',
    'padding:7px 8px;border:1px solid var(--tm-line);border-radius:6px;resize:none;background:var(--tm-key);',
    'color:var(--tm-fg);font:16px -apple-system,system-ui,sans-serif}', // 16px: iOS zooms smaller inputs
    '#tm-bar .tm-send{height:36px;font-weight:600}',
    '#tm-copy{position:fixed;inset:0;z-index:30;display:flex;flex-direction:column;background:var(--tm-bg);',
    'color:var(--tm-fg);font:14px -apple-system,system-ui,sans-serif}',
    '#tm-copy .tm-head{display:flex;gap:8px;align-items:center;padding:8px;border-bottom:1px solid var(--tm-line)}',
    '#tm-copy .tm-head span{flex:1 1 auto;opacity:.7}',
    '#tm-copy button{height:34px;padding:0 12px;border:1px solid var(--tm-line);border-radius:6px;',
    'background:var(--tm-key);color:var(--tm-fg);font:inherit}',
    '#tm-copy pre{flex:1 1 auto;margin:0;padding:8px;overflow:auto;-webkit-overflow-scrolling:touch;',
    'white-space:pre-wrap;word-break:break-word;font:13px ui-monospace,Menlo,monospace;',
    '-webkit-user-select:text;user-select:text}'
  ].join('');

  function rgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }

  function mix(fg, bg, p) {
    var a = rgb(fg), b = rgb(bg);
    if (!a || !b) return 'rgba(128,128,128,' + p + ')';
    return 'rgb(' + [0, 1, 2].map(function (i) { return Math.round(a[i] * p + b[i] * (1 - p)); }).join(',') + ')';
  }

  // The bar follows the terminal theme (terminal_theme: dark/light).
  function themeColors(term) {
    var th = (term.options && term.options.theme) || {};
    var bg = th.background || '#2b2b2b';
    var fg = th.foreground || '#d2d2d2';
    var root = document.documentElement.style;
    root.setProperty('--tm-bg', bg);
    root.setProperty('--tm-fg', fg);
    root.setProperty('--tm-key', mix(fg, bg, 0.1));
    root.setProperty('--tm-line', mix(fg, bg, 0.25));
  }

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text) e.textContent = text;
    return e;
  }

  function refit() {
    requestAnimationFrame(function () {
      var term = getTerm();
      if (term && typeof term.fit === 'function') term.fit();
    });
  }

  function arrow(letter) {
    return function (term) {
      return (term.modes && term.modes.applicationCursorKeysMode ? '\x1bO' : '\x1b[') + letter;
    };
  }

  var KEYS = [
    ['Esc', '\x1b'], ['Tab', '\t'], ['\u21e7Tab', '\x1b[Z'],
    ['\u2191', arrow('A')], ['\u2193', arrow('B')], ['\u2190', arrow('D')], ['\u2192', arrow('C')],
    ['^C', '\x03'], ['\u23ce', '\r']
  ];

  // Buttons must not take focus, or the keyboard closes on every key. iOS
  // moves focus on the compatibility mousedown, so cancelling it is enough.
  function button(label, title, onTap) {
    var b = el('button', { type: 'button', tabindex: '-1', 'aria-label': title }, label);
    b.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
    b.addEventListener('click', function (ev) { ev.preventDefault(); onTap(); });
    return b;
  }

  function buildBar(term) {
    var style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    themeColors(term);
    // ttyd applies the add-on's theme from the server's first message.
    var themed = term.onWriteParsed(function () {
      themed.dispose();
      themeColors(term);
    });

    var root = el('div', { id: 'tm-bar' });
    var keys = el('div', { class: 'tm-keys' });
    var compose = el('div', { class: 'tm-compose' });
    var ta = el('textarea', {
      rows: '1', placeholder: 'Message', enterkeyhint: 'send',
      autocapitalize: 'sentences', autocomplete: 'on', autocorrect: 'on', spellcheck: 'true'
    });

    function input(data) {
      var t = getTerm();
      if (t) t.input(data, true);
    }

    KEYS.forEach(function (k) {
      keys.appendChild(button(k[0], k[0], function () {
        var t = getTerm();
        if (t) input(typeof k[1] === 'function' ? k[1](t) : k[1]);
      }));
    });
    keys.appendChild(button('Copy', 'Copy the text on screen', openCopy));
    var kb = button('\u2328', 'Text field with autocorrect', function () { setComposing(!composing); });
    keys.appendChild(kb);

    function autosize() {
      ta.style.height = '';
      ta.style.height = Math.min(ta.scrollHeight + 2, 120) + 'px';
    }

    function submit() {
      var t = getTerm();
      if (!t) return;
      var text = ta.value;
      ta.value = '';
      autosize();
      scrollToBottom(t);
      if (text) {
        // Multi-line text goes as a bracketed paste, so the newlines do not
        // submit it line by line; Enter follows once the paste has landed.
        if (/\n/.test(text)) t.paste(text); else input(text);
        setTimeout(function () { input('\r'); }, 60);
      } else {
        input('\r');
      }
    }

    ta.addEventListener('input', autosize);
    ta.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        submit();
      }
    });
    var send = button('Send', 'Send', submit);
    send.classList.add('tm-send');
    compose.appendChild(ta);
    compose.appendChild(send);

    root.appendChild(keys);
    root.appendChild(compose);

    function layout() {
      document.documentElement.style.setProperty('--tm-bar-h', root.offsetHeight + 'px');
      refit();
    }

    // The text field is opt-in: typing straight into the terminal is the
    // default, and the choice is remembered per device.
    var composing = false;
    try { composing = window.localStorage.getItem(STORE_KEY) === 'on'; } catch (e) { /* private mode */ }
    function showComposing() {
      root.classList.toggle('tm-raw', !composing);
      kb.classList.toggle('tm-on', composing);
      kb.setAttribute('aria-pressed', String(composing));
    }
    function setComposing(on) {
      composing = on;
      showComposing();
      try { window.localStorage.setItem(STORE_KEY, on ? 'on' : 'off'); } catch (e) { /* private mode */ }
      if (on) {
        ta.focus();
      } else {
        ta.blur();
        var t = getTerm();
        if (t) t.focus();
      }
      layout();
    }
    showComposing();

    document.body.appendChild(root);
    document.documentElement.classList.add('tm-bar');
    if (window.ResizeObserver) new ResizeObserver(layout).observe(root);
    layout();

    return {
      composing: function () { return composing; },
      toggleFocus: function () {
        if (document.activeElement === ta) ta.blur(); else ta.focus();
      },
      textarea: ta,
      submit: submit
    };
  }

  // -------------------------------------------------------------------- copy

  function screenText(term) {
    var buf = term.buffer.active;
    var lines = [];
    for (var i = 0; i < term.rows; i++) {
      var line = buf.getLine(buf.viewportY + i);
      if (!line) continue;
      var s = line.translateToString(true);
      if (line.isWrapped && lines.length) lines[lines.length - 1] += s; else lines.push(s);
    }
    return lines.join('\n').replace(/\s+$/, '');
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () {
        return legacyCopy(text);
      });
    }
    return Promise.resolve(legacyCopy(text));
  }

  // Plain-HTTP fallback; iOS needs an editable, selected field.
  function legacyCopy(text) {
    var t = el('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';
    document.body.appendChild(t);
    t.focus();
    t.select();
    t.setSelectionRange(0, text.length);
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(t);
    return ok;
  }

  function openCopy() {
    var term = getTerm();
    if (!term || document.getElementById('tm-copy')) return;
    var text = screenText(term);
    // Close the keyboard, whether it was on the text field or the terminal.
    var focused = document.activeElement;
    if (focused && focused !== document.body && focused.blur) focused.blur();
    var panel = el('div', { id: 'tm-copy' });
    var head = el('div', { class: 'tm-head' });
    var hint = el('span', {}, 'Select text, or copy it all');
    var all = el('button', { type: 'button' }, 'Copy all');
    var close = el('button', { type: 'button' }, 'Close');
    var pre = el('pre', {}, text);
    all.addEventListener('click', function () {
      copyToClipboard(text).then(function (ok) {
        hint.textContent = ok ? 'Copied' : 'Copy failed: select the text instead';
      });
    });
    close.addEventListener('click', function () { panel.parentNode.removeChild(panel); });
    head.appendChild(hint);
    head.appendChild(all);
    head.appendChild(close);
    panel.appendChild(head);
    panel.appendChild(pre);
    document.body.appendChild(panel);
  }

  // ------------------------------------------------------------------- start

  var base = document.createElement('style');
  base.textContent = BASE_CSS;
  document.head.appendChild(base);

  if (touchOnly) {
    var wait = setInterval(function () {
      var term = getTerm();
      if (!term) return;
      clearInterval(wait);
      bar = buildBar(term);
    }, 200);
  }
})();
