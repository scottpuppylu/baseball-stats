// Runs in the page before its scripts: says yes to every confirmation, both the browser's own and the site's
// (askConfirm in app-shell.js, a #uiFormDialog without fields). Forms with fields are left for the test to fill in.
module.exports = () => {
  window.confirm = () => true; window.alert = () => {};
  new MutationObserver(() => {
    const dialog = document.getElementById('uiFormDialog');
    if (dialog && !dialog.querySelector('[data-dialog-field]')) dialog.querySelector('form').requestSubmit();
  }).observe(document, {childList: true, subtree: true});
};
