// A phone where the text field was left open last time: it opens with it.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv, sleep } = require('./harness');

test('the text field choice is remembered across reloads', async () => {
  const env = createEnv({ touchOnly: true, storage: { 'ttyd-mobile-textfield': 'on' } });
  await sleep(300);
  assert.equal(env.bar().classList.contains('tm-raw'), false);
  assert.equal(env.button('⌨').getAttribute('aria-pressed'), 'true');
});
