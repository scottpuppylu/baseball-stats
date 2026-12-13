// escape-html.js - the one shared HTML escape (WO-17 G2, K07).
// Before this, 16 files each carried their own copy. New and touched code uses window.flEscapeHtml (browser) or
// require('./escape-html.js') (Node tests); each later order switches the copies in the areas it touches.
// null and undefined become '' (the same as the `value ?? ''` copies). changelog.js and ability-card.js use
// String(value) without `?? ''` (null -> "null"); switch those only after checking the screen does not change.
(function (root) {
  'use strict';
  const MAP = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => MAP[c]);
  }
  if (typeof module === 'object' && module.exports) module.exports = escapeHtml;
  else root.flEscapeHtml = escapeHtml;
})(typeof window !== 'undefined' ? window : globalThis);
