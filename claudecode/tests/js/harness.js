// Loads rootfs/usr/share/ttyd/mobile.js next to a real xterm.js 5.5 terminal in
// jsdom, the way ttyd's web client runs it: the script first, then
// `window.term` once the "websocket" is up. One environment per process: each
// *.test.js file gets its own, since `node --test` runs files in separate
// processes.
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SCRIPT = path.resolve(__dirname, '../../rootfs/usr/share/ttyd/mobile.js');

// SGR mouse reports for wheel up (button 64) and wheel down (65).
const WHEEL_UP = /^\x1b\[<64;\d+;\d+M$/;
const WHEEL_DOWN = /^\x1b\[<65;\d+;\d+M$/;

function createEnv({ touchOnly = true, storage = {} } = {}) {
  const dom = new JSDOM(
    '<!doctype html><html><head></head><body><div id="terminal-container"></div></body></html>',
    { pretendToBeVisual: true, runScripts: 'outside-only', url: 'https://ha.example/' });
  const { window } = dom;
  // xterm.js reaches for browser globals; Node >= 21 has a read-only navigator.
  for (const k of ['window', 'self', 'document', 'navigator', 'HTMLElement', 'Element', 'Node',
    'MouseEvent', 'WheelEvent', 'KeyboardEvent', 'getComputedStyle', 'requestAnimationFrame',
    'cancelAnimationFrame', 'MutationObserver']) {
    Object.defineProperty(global, k, {
      value: k === 'window' || k === 'self' ? window : window[k],
      configurable: true, writable: true,
    });
  }
  for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);

  // A phone: (hover: none) and (pointer: coarse). A desktop matches neither.
  window.matchMedia = q => ({
    matches: touchOnly && /pointer: coarse/.test(q), media: q,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
  });
  // jsdom does no layout: give every element an 800x480 box (24 rows of 20px)
  // and no padding, and xterm.js fixed cell metrics, so mouse reports carry
  // real coordinates.
  window.HTMLCanvasElement.prototype.getContext = () => null;
  window.Element.prototype.getBoundingClientRect = function () {
    return { left: 0, top: 0, right: 800, bottom: 480, width: 800, height: 480, x: 0, y: 0 };
  };
  const gcs = window.getComputedStyle.bind(window);
  window.getComputedStyle = el => new Proxy(gcs(el), {
    get(t, k) {
      if (k === 'getPropertyValue') return n => (/^padding/.test(n) ? '0px' : t.getPropertyValue(n));
      const v = t[k];
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });

  const { Terminal } = require('@xterm/xterm');
  const term = new Terminal({ cols: 80, rows: 24, theme: { background: '#000000', foreground: '#ffffff' } });
  term.open(window.document.getElementById('terminal-container'));
  const core = term._core;
  Object.defineProperty(core._renderService, 'dimensions', {
    get: () => ({
      css: { cell: { width: 10, height: 20 }, canvas: { width: 800, height: 480 } },
      device: { cell: { width: 10, height: 20 } },
    }),
  });
  Object.defineProperty(core._charSizeService, 'hasValidSize', { get: () => true });

  const env = { window, document: window.document, term, out: [], fits: 0, now: 0 };
  term.fit = () => { env.fits++; }; // ttyd adds this to window.term
  term.onData(d => env.out.push(d));

  window.eval(fs.readFileSync(SCRIPT, 'utf8'));
  window.term = term;

  env.screen = () => term.element.querySelector('.xterm-screen');

  // A synthetic TouchEvent (jsdom has none) at env.now.
  env.touch = (type, y, x = 400, target = env.screen()) => {
    const ev = new window.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'touches', { value: type === 'touchend' ? [] : [{ clientX: x, clientY: y, target }] });
    Object.defineProperty(ev, 'timeStamp', { value: env.now });
    target.dispatchEvent(ev);
    return ev;
  };

  // A one-finger vertical swipe from y `from` to `to`, `step` px every `dt`
  // ms, then `rest` ms still before lifting (over 100 ms: no glide).
  env.swipe = (from, to, { step = 20, dt = 50, rest = 300 } = {}) => {
    const moves = [];
    const dir = Math.sign(to - from);
    env.touch('touchstart', from);
    for (let y = from + dir * step; dir > 0 ? y <= to : y >= to; y += dir * step) {
      env.now += dt;
      moves.push(env.touch('touchmove', y));
    }
    env.now += rest;
    const end = env.touch('touchend', to);
    return { moves, end };
  };

  // A fast swipe lifted while moving: starts a momentum glide.
  env.flick = (from = 100, to = 300) => {
    env.touch('touchstart', from);
    for (let y = from + 40; y <= to; y += 40) { env.now += 16; env.touch('touchmove', y); }
    return env.touch('touchend', to);
  };

  env.tap = (y = 200) => {
    env.touch('touchstart', y);
    env.now += 80;
    return env.touch('touchend', y);
  };

  // What a tap on a bar button does: a compatibility mousedown, then click.
  env.press = button => {
    button.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    button.click();
  };

  env.bar = () => window.document.getElementById('tm-bar');
  env.button = label => [...env.bar().querySelectorAll('button')].find(b => b.textContent === label);
  env.write = data => new Promise(resolve => term.write(data, resolve));
  env.take = () => env.out.splice(0);
  return env;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

module.exports = { createEnv, sleep, WHEEL_UP, WHEEL_DOWN, SCRIPT };
