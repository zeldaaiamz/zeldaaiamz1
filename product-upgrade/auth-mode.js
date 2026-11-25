'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ProductUpgradeAuth = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function isLocalHost(hostname) {
    return hostname === 'localhost' || hostname === '127.0.0.1';
  }
  /** 仅本机预览可跳过登录。github.io 上即使带 ?demo=1 也必须有会话。 */
  function isAuthExempt(hostname, search) {
    return isLocalHost(hostname);
  }
  function showDemoBanner(hostname, search) {
    return isLocalHost(hostname);
  }
  return { isLocalHost, isAuthExempt, showDemoBanner };
});
