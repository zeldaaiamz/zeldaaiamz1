'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ProductUpgradeAuth = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function isLocalHost(hostname) {
    return hostname === 'localhost' || hostname === '127.0.0.1';
  }
  function queryOf(search) {
    const q = String(search || '');
    return new URLSearchParams(q.startsWith('?') ? q.slice(1) : q);
  }
  function hasFlag(search, name, value) {
    return queryOf(search).get(name) === value;
  }
  /** 仅本机、且没有 ?live=1 时可跳过登录走示例。github.io 上 demo/live 都不能跳过。 */
  function isAuthExempt(hostname, search) {
    if (!isLocalHost(hostname)) return false;
    if (hasFlag(search, 'live', '1')) return false;
    return true;
  }
  function isLocalLive(hostname, search) {
    return isLocalHost(hostname) && hasFlag(search, 'live', '1');
  }
  function showDemoBanner(hostname, search) {
    return isAuthExempt(hostname, search);
  }
  return { isLocalHost, isAuthExempt, isLocalLive, showDemoBanner, hasFlag };
});
