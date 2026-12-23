// First script on the page: hides the half-built layout until the app shell (ui-app.js) has arranged it, so a reload
// never flashes the old page. A splash (ui-theme.css) shows meanwhile; a timer guarantees the page always appears.
document.documentElement.classList.add('fl-booting');
setTimeout(() => document.documentElement.classList.remove('fl-booting'), 6000);
// PO-336: two complete looks, no default. Each open draws one at random; it stays for that visit (reloads and page changes
// included). ?look=star or ?look=sky picks one for a check.
(() => {
  const LOOKS = ['star', 'sky'], asked = new URLSearchParams(location.search).get('look');
  let look = LOOKS.includes(asked) ? asked : '';
  try { look = look || sessionStorage.getItem('fl_look') || ''; } catch (error) { /* private mode */ }
  if (!LOOKS.includes(look)) look = LOOKS[Math.floor(Math.random() * LOOKS.length)];
  try { sessionStorage.setItem('fl_look', look); } catch (error) { /* private mode */ }
  document.documentElement.classList.add('art-' + look);
})();
