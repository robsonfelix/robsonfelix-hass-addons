// Swipe to scroll on phones and tablets. The Dockerfile inlines this file into
// the ttyd web client.
//
// xterm.js 5.5 ignores touch while the application has mouse reporting on, which
// is always the case under tmux with `mouse on`. The mouse wheel does work, so
// turn a one-finger vertical swipe into wheel events: tmux (or a full-screen
// claude) then sees exactly what a desktop wheel sends. Without mouse reporting
// xterm.js scrolls by touch itself, and this stays out of the way.
(function () {
  'use strict';

  // tmux scrolls 5 lines per wheel event, so this moves a little faster than
  // the finger - there is no momentum scrolling to cover long distances.
  var ROWS_PER_WHEEL = 2;
  // Ignore the jitter of a tap, which must still focus the keyboard.
  var TAP_SLOP_PX = 8;

  var swipe = null;

  // Keep vertical swipes from panning the page or triggering pull-to-refresh. Only
  // with mouse reporting on: otherwise it stops a tap from focusing the keyboard.
  var style = document.createElement('style');
  style.textContent = '.xterm.enable-mouse-events { touch-action: pan-x pinch-zoom; }';
  document.head.appendChild(style);

  function end() { swipe = null; }

  document.addEventListener('touchstart', function (ev) {
    var el = ev.target.closest && ev.target.closest('.xterm');
    swipe = el && ev.touches.length === 1
      ? { el: el, y: ev.touches[0].clientY, active: false }
      : null;
  }, { passive: true });

  document.addEventListener('touchmove', function (ev) {
    // xterm.js sets this class exactly while mouse reporting is on. Without it
    // a wheel event could be sent to the application as arrow keys.
    if (!swipe || !swipe.el.classList.contains('enable-mouse-events')) return;

    var touch = ev.touches[0];
    if (!swipe.active) {
      if (Math.abs(touch.clientY - swipe.y) < TAP_SLOP_PX) return;
      swipe.active = true;
    }
    if (ev.cancelable) ev.preventDefault();

    var rows = (window.term && window.term.rows) || 24;
    var step = Math.max(1, swipe.el.clientHeight / rows) * ROWS_PER_WHEEL;
    var count = Math.trunc((swipe.y - touch.clientY) / step);
    swipe.y -= count * step;

    // A mouse report has a direction but no distance: one event per step.
    for (var i = 0; i < Math.abs(count); i++) {
      swipe.el.dispatchEvent(new WheelEvent('wheel', {
        deltaY: count > 0 ? step : -step,
        clientX: touch.clientX,
        clientY: touch.clientY,
        bubbles: true,
        cancelable: true
      }));
    }
  }, { passive: false });

  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', end, { passive: true });
})();
