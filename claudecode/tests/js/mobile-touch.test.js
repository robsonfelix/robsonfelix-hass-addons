// mobile.js on a phone: touch scrolling, the key bar, the optional text field
// and Copy. The tests share one terminal and run in order.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv, sleep, WHEEL_UP, WHEEL_DOWN } = require('./harness');

const env = createEnv({ touchOnly: true });
const { document, term } = env;

test('the key bar is built once window.term exists', async () => {
  await sleep(300); // the script polls for window.term every 200 ms
  assert.ok(env.bar());
  assert.ok(document.documentElement.classList.contains('tm-bar'));
  assert.ok(env.fits > 0, 'terminal refitted to make room for the bar');
  assert.equal(document.documentElement.style.getPropertyValue('--tm-bg'), '#000000', 'bar follows the terminal theme');
  for (const label of ['Esc', 'Tab', '⇧Tab', '↑', '↓', '←', '→', '^C', '⏎', 'Copy', '⌨']) {
    assert.ok(env.button(label), `button ${label}`);
  }
});

test('typing goes straight into the terminal by default', () => {
  assert.ok(env.bar().classList.contains('tm-raw'), 'text field hidden');
  assert.equal(env.button('⌨').getAttribute('aria-pressed'), 'false');
  env.now = 500;
  const end = env.tap();
  assert.equal(end.defaultPrevented, false, 'tap left to xterm.js, which focuses the terminal');
});

test('without mouse tracking the script leaves touch to xterm.js', () => {
  assert.equal(term.modes.mouseTrackingMode, 'none');
  env.now = 1000;
  env.swipe(100, 200);
  assert.deepEqual(env.take(), [], 'no wheel reports');
});

test('a swipe scrolls once mouse tracking is on (tmux mouse on, Claude Code)', async () => {
  await env.write('\x1b[?1000h\x1b[?1006h'); // as tmux and Claude Code enable it
  assert.notEqual(term.modes.mouseTrackingMode, 'none');

  env.now = 2000;
  const down = env.swipe(100, 200); // finger down 5 rows
  const reports = env.take();
  assert.equal(reports.length, 5, JSON.stringify(reports));
  assert.ok(reports.every(r => WHEEL_UP.test(r)), 'finger down reveals older output: wheel up');
  assert.ok(down.moves.every(e => e.defaultPrevented), 'every move cancelled');

  env.now = 5000;
  env.swipe(300, 240); // finger up 3 rows
  const back = env.take();
  assert.equal(back.length, 3, JSON.stringify(back));
  assert.ok(back.every(r => WHEEL_DOWN.test(r)));
});

test('the first move is cancelled even inside the tap slop (no pull-to-refresh)', () => {
  env.now = 8000;
  env.touch('touchstart', 100);
  env.now += 16;
  const tiny = env.touch('touchmove', 103);
  assert.ok(tiny.defaultPrevented, 'iOS gives the gesture to the page on the first uncancelled move');
  env.now += 300;
  env.touch('touchend', 103);
  assert.deepEqual(env.take(), []);
});

test('horizontal drags and two-finger gestures do not scroll', () => {
  env.now = 9000;
  env.touch('touchstart', 200, 100);
  env.now += 16;
  env.touch('touchmove', 205, 300);
  env.now += 300;
  env.touch('touchend', 205);
  assert.deepEqual(env.take(), []);

  env.now = 9500;
  env.touch('touchstart', 100);
  const two = new env.window.Event('touchmove', { bubbles: true, cancelable: true });
  Object.defineProperty(two, 'touches', { value: [{ clientX: 1, clientY: 200 }, { clientX: 2, clientY: 300 }] });
  env.screen().dispatchEvent(two);
  assert.deepEqual(env.take(), []);
  env.touch('touchend', 300);
});

test('a flick glides on, then stops', async () => {
  env.now = 20000;
  env.flick();
  const during = env.out.length;
  await sleep(1500);
  const after = env.out.length;
  assert.ok(after > during, `glide sent more: ${during} -> ${after}`);
  await sleep(300);
  assert.equal(env.out.length, after, 'glide stopped');
  env.take();
});

test('a tap during a glide stops it and does nothing else', async () => {
  env.now = 30000;
  env.flick();
  await sleep(50);
  env.now += 100;
  env.touch('touchstart', 300);
  const stopped = env.out.length;
  env.now += 80;
  const end = env.touch('touchend', 300);
  assert.ok(end.defaultPrevented, 'not passed on to xterm.js as a tap');
  await sleep(300);
  assert.equal(env.out.length, stopped, 'glide stopped');
  env.take();
});

test('keys send what a keyboard would', async () => {
  const sent = label => { env.press(env.button(label)); return env.take(); };
  assert.deepEqual(sent('Esc'), ['\x1b']);
  assert.deepEqual(sent('Tab'), ['\t']);
  assert.deepEqual(sent('⇧Tab'), ['\x1b[Z']);
  assert.deepEqual(sent('↑'), ['\x1b[A']);
  assert.deepEqual(sent('←'), ['\x1b[D']);
  assert.deepEqual(sent('^C'), ['\x03']);
  assert.deepEqual(sent('⏎'), ['\r']);
  await env.write('\x1b[?1h'); // application cursor keys
  assert.deepEqual(sent('↓'), ['\x1bOB']);
  assert.deepEqual(sent('→'), ['\x1bOC']);
  await env.write('\x1b[?1l');
});

test('key buttons do not take focus (the keyboard stays open)', () => {
  const md = new env.window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
  env.button('Esc').dispatchEvent(md);
  assert.ok(md.defaultPrevented);
});

test('the keyboard button opens the text field, with autocorrect', () => {
  env.press(env.button('⌨'));
  const ta = env.bar().querySelector('textarea');
  assert.equal(env.bar().classList.contains('tm-raw'), false);
  assert.equal(env.button('⌨').getAttribute('aria-pressed'), 'true');
  assert.equal(document.activeElement, ta, 'focused, so the keyboard opens');
  assert.equal(env.window.localStorage.getItem('ttyd-mobile-textfield'), 'on', 'choice remembered');
  assert.equal(ta.getAttribute('autocorrect'), 'on');
  assert.equal(ta.getAttribute('spellcheck'), 'true');
  assert.equal(ta.getAttribute('autocapitalize'), 'sentences');
});

test('Send returns to the bottom first, after scrolling up', async () => {
  const ta = env.bar().querySelector('textarea');
  ta.value = '';
  env.button('Send').click();
  await sleep(100);
  const out = env.take();
  assert.equal(out[out.length - 1], '\r', 'empty Send is Enter');
  assert.ok(out.slice(0, -1).length > 2 && out.slice(0, -1).every(r => WHEEL_DOWN.test(r)),
    'wheel-downs first, leaving tmux copy mode');

  env.now = 40000;
  env.swipe(100, 180); // up 4 rows
  env.take();
  ta.value = 'dopo lo scroll';
  env.button('Send').click();
  await sleep(100);
  const sent = env.take();
  assert.equal(sent.length, 8, JSON.stringify(sent));
  assert.ok(sent.slice(0, 6).every(r => WHEEL_DOWN.test(r)), '4 + 2 wheel-downs');
  assert.deepEqual(sent.slice(6), ['dopo lo scroll', '\r']);
});

test('Send without scrolling sends just the text and Enter', async () => {
  const ta = env.bar().querySelector('textarea');
  ta.value = 'ciao Claude';
  env.button('Send').click();
  assert.equal(ta.value, '', 'field cleared');
  await sleep(100);
  assert.deepEqual(env.take(), ['ciao Claude', '\r']);
});

test('Return sends; multi-line text goes as one bracketed paste', async () => {
  await env.write('\x1b[?2004h');
  const ta = env.bar().querySelector('textarea');
  ta.value = 'riga uno\nriga due';
  const ev = new env.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  ta.dispatchEvent(ev);
  assert.ok(ev.defaultPrevented, 'no newline in the field');
  await sleep(100);
  assert.deepEqual(env.take(), ['\x1b[200~riga uno\rriga due\x1b[201~', '\r']);
});

test('with the text field open a tap toggles its keyboard', () => {
  const ta = env.bar().querySelector('textarea');
  ta.blur();
  env.now = 50000;
  const first = env.tap();
  assert.ok(first.defaultPrevented, 'no click into tmux, no focus on the terminal');
  assert.equal(document.activeElement, ta);
  env.now += 1000;
  env.tap();
  assert.notEqual(document.activeElement, ta, 'second tap closes the keyboard');
  assert.deepEqual(env.take(), []);
});

test('Copy shows the screen text in a selectable panel', async () => {
  await env.write('\x1b[2J\x1b[Hprima riga\r\nseconda riga');
  env.press(env.button('Copy'));
  const panel = document.getElementById('tm-copy');
  assert.ok(panel);
  assert.equal(panel.querySelector('pre').textContent, 'prima riga\nseconda riga');
  env.press(env.button('Copy'));
  assert.equal(document.querySelectorAll('#tm-copy').length, 1, 'only one panel');
  [...panel.querySelectorAll('button')].find(b => b.textContent === 'Close').click();
  assert.equal(document.getElementById('tm-copy'), null);
});

test('Copy joins soft-wrapped rows into one line', async () => {
  const long = 'x'.repeat(100); // 80 columns: wraps once
  await env.write('\x1b[2J\x1b[H' + long);
  env.press(env.button('Copy'));
  const panel = document.getElementById('tm-copy');
  assert.equal(panel.querySelector('pre').textContent, long);
  panel.remove();
});

test('closing the text field gives typing back to the terminal', () => {
  env.press(env.button('⌨'));
  assert.ok(env.bar().classList.contains('tm-raw'));
  assert.equal(document.activeElement, term.textarea, 'terminal focused');
  assert.equal(env.window.localStorage.getItem('ttyd-mobile-textfield'), 'off');
  env.now = 60000;
  assert.equal(env.tap().defaultPrevented, false, 'taps go to xterm.js again');
});

test('the script installs only once', () => {
  env.window.eval(require('fs').readFileSync(require('./harness').SCRIPT, 'utf8'));
  return sleep(300).then(() => {
    assert.equal(document.querySelectorAll('#tm-bar').length, 1);
  });
});
