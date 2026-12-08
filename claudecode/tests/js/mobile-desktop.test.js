// mobile.js on a desktop browser: no bar, and the mouse wheel behaves exactly
// as without the script.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv, sleep, WHEEL_UP, WHEEL_DOWN } = require('./harness');

const env = createEnv({ touchOnly: false });
const { document, term } = env;

test('no key bar and no layout change', async () => {
  await sleep(300);
  assert.equal(env.bar(), null);
  assert.equal(document.documentElement.classList.contains('tm-bar'), false);
  assert.equal(env.fits, 0, 'terminal not refitted');
});

test('only the touch-action/overscroll style is added', () => {
  const css = [...document.querySelectorAll('style')].map(s => s.textContent).join('');
  assert.match(css, /\.xterm\{touch-action:none\}/);
  assert.doesNotMatch(css, /#tm-bar/);
});

test('a real mouse wheel is still forwarded once, untouched', async () => {
  await env.write('\x1b[?1000h\x1b[?1006h');
  const wheel = deltaY => {
    const ev = new env.window.WheelEvent('wheel', {
      deltaY, deltaMode: 0, clientX: 100, clientY: 100, bubbles: true, cancelable: true,
    });
    env.screen().dispatchEvent(ev);
    return ev;
  };
  const up = wheel(-100);
  assert.deepEqual(env.take().map(r => WHEEL_UP.test(r)), [true]);
  assert.ok(up.defaultPrevented, 'xterm.js still cancels it');
  wheel(100);
  assert.deepEqual(env.take().map(r => WHEEL_DOWN.test(r)), [true]);
});

test('keyboard input is unaffected', () => {
  term.input('ls\r', true);
  assert.deepEqual(env.take(), ['ls\r']);
});
