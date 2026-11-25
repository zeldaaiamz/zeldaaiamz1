'use strict';
const assert = require('assert');
const { isAuthExempt, showDemoBanner, isLocalLive } = require('../auth-mode.js');

assert.strictEqual(isAuthExempt('localhost', '?demo=1'), true);
assert.strictEqual(isAuthExempt('127.0.0.1', ''), true);
assert.strictEqual(isAuthExempt('127.0.0.1', '?live=1'), false);
assert.strictEqual(isAuthExempt('127.0.0.1', '?live=1&kw=test'), false);
assert.strictEqual(isAuthExempt('localhost', '?demo=1&live=1'), false);
assert.strictEqual(isAuthExempt('zeldaaiamz.github.io', '?demo=1&view=pick'), false);
assert.strictEqual(isAuthExempt('zeldaaiamz.github.io', '?live=1'), false);
assert.strictEqual(isAuthExempt('zeldaaiamz.github.io', ''), false);

assert.strictEqual(showDemoBanner('zeldaaiamz.github.io', '?demo=1'), false);
assert.strictEqual(showDemoBanner('localhost', ''), true);
assert.strictEqual(showDemoBanner('127.0.0.1', '?live=1'), false);

assert.strictEqual(isLocalLive('127.0.0.1', '?live=1'), true);
assert.strictEqual(isLocalLive('localhost', '?kw=a&live=1'), true);
assert.strictEqual(isLocalLive('localhost', ''), false);
assert.strictEqual(isLocalLive('zeldaaiamz.github.io', '?live=1'), false);

console.log('auth-mode.test.js passed');
