// tests/app-source.cjs: index.html with the app-*.js files put back into its main inline script, for source-reading unit tests.
// The main app script was split out of index.html into app-*.js files (WO-07, PO-54). Unit tests that read function source from
// index.html call appHtml() instead: the result is index.html with each <script src="app-*.js"></script> tag removed and that file's
// text appended, in the order the tags appear, to the inline <script> just before them. The page runs those files in the same order.
// Each file's first line is a one-line purpose comment added by the split; it is left out here, so the result is byte-for-byte the
// pre-split index.html (line endings aside) and hash baselines such as ui-integrity's 'business script' still compare the same code.
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..');
// The files split out of the main inline script (README "File map"). Their order is read from index.html.
const SPLIT = ['app-shell.js', 'app-lineup.js', 'app-media.js', 'app-stats.js', 'app-pitching.js', 'app-scorebook.js', 'app-review.js'];

function appHtml() {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const tag = /[ \t]*<script src="(app-[a-z]+\.js)"><\/script>\r?\n/g;
  const tags = [...html.matchAll(tag)].filter(m => SPLIT.includes(m[1]));
  if (!tags.length) return html;
  // The tags must follow one another, straight after the inline script's closing tag.
  const first = tags[0].index, last = tags[tags.length - 1];
  for (let i = 1; i < tags.length; i++) if (tags[i].index !== tags[i - 1].index + tags[i - 1][0].length) throw new Error('app-*.js tags are not consecutive');
  const close = html.lastIndexOf('</script>', first);
  if (close < 0 || html.slice(close + '</script>'.length, first).trim() !== '') throw new Error('app-*.js tags do not follow an inline script');
  const closeLine = html.lastIndexOf('\n', close) + 1; // start of the `    </script>` line
  const code = tags.map(m => {
    const text = fs.readFileSync(path.join(root, m[1]), 'utf8');
    if (!text.startsWith(`// ${m[1]}：`)) throw new Error(`${m[1]} lost its purpose comment`);
    return text.slice(text.indexOf('\n') + 1);
  }).join('');
  return html.slice(0, closeLine) + code + html.slice(closeLine, first) + html.slice(last.index + last[0].length);
}

module.exports = {appHtml, SPLIT};
