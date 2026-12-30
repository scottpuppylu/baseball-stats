// Deterministic release builder: writes the release into a stage folder (never into the source); never creates a second credential file.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const extras = ['vendor/fonts/tk-sans-400.woff2', 'vendor/fonts/tk-sans-500.woff2', 'vendor/fonts/tk-sans-700.woff2', 'vendor/fonts/serif-latin-400.woff2', 'vendor/fonts/serif-latin-600.woff2', 'vendor/fonts/serif-latin-700.woff2', 'vendor/fonts/tk-serif-600.woff2', 'vendor/fonts/tk-serif-700.woff2', 'vendor/fonts/tk-serif-900.woff2', 'assets/logo-128.webp', 'assets/logo-256.webp', 'assets/logo-512.webp', 'assets/bg-orbit.webp', 'assets/bg-orbit-portrait.webp', 'assets/bg-profile.webp', 'assets/bg-profile-portrait.webp', 'assets/bg-scorebook-setup.webp', 'assets/bg-scorebook-setup-portrait.webp', 'assets/bg-scorebook-live.webp', 'assets/bg-scorebook-live-portrait.webp', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/maskable-192.png', 'assets/icons/maskable-512.png'];
// Published with the site but not precached for offline use (about 1 MB of page scenes; offline shows the dark base).
const SCENES = ['overview', 'analytics', 'pitching', 'records', 'leaderboard', 'compare', 'health', 'lineup', 'glossary', 'changelog'];
// WO-37 (PO-310): the PO's 13 aircraft photographs, wide and tall. One is loaded per page view; offline shows the plain deep blue.
// PO-374: the inner pages use the toned copies (day-NN, made by scripts/tone_sky_photos.py from sky-NN); the home page shows 07 as shot (58 in a low, wide window). 60 is behind the videos (PO-398); its toned copy is behind the scorebook's setup page (WO-47).
const SKY = ['03', '04', '07', '10', '13', '15', '25', '30', '42', '47', '57', '58', '59'];
// PO-438: the pictures of sets 1 and 2 are whatever ui-scenes.css names (made by scripts/build_scenes_css.py). Loaded when a page shows them, never precached.
const MORE = [...new Set(fs.readFileSync(path.join(__dirname, '../ui-scenes.css'), 'utf8').match(/assets\/[\w-]+\.webp/g))];
const publicOnly = [...new Set([...SCENES.flatMap(name => [`assets/bg-${name}.webp`, `assets/bg-${name}-portrait.webp`]), ...SKY.flatMap(n => { const f = n === '07' ? 'sky' : 'day'; return [`assets/${f}-${n}-d.webp`, `assets/${f}-${n}-m.webp`]; }), 'assets/sky-58-d.webp', 'assets/sky-60-m.webp', 'assets/day-60-d.webp', 'assets/day-60-m.webp', ...require('node:fs').readdirSync(require('node:path').join(__dirname, '../assets/milestones')).map(f => `assets/milestones/${f}`), ...MORE])]; /// 開發里程碑: one small picture each, loaded when looked at
// WO-05: the scorebook/review UI. index.html's closing script creates these tags (so the tag scan above never sees
// them); listed here so they are published and precached, and the scorebook works offline.
const lazy = ['milestones.js', 'ui-milestones.js', 'ui-milestones.css', 'ui-v2.css', 'scorebook-v2-haptics.js', 'scorebook-input.js', 'scorebook-v2.js', 'review-v2/review-v2.js', 'review-v2/review-cache.js', 'review-v2/review-core.js', 'review-v2/review-detail.js', 'review-v2/review-edit.js', 'review-v2/review-fix.js', 'lineup-recommender.js', 'ui-lineup.js', 'ui-lineup.css'];
function build(read) {
  let html = read('index.html').toString().replace(/\r\n/g, '\n');
  html = html.replace(/\s*<meta name="baseball-release" content="[^"]+">/g, '');
  const worker = read('sw.js').toString().replace(/\r\n/g, '\n').replace(/const RELEASE = .*; \/\/ generated-release/, 'const RELEASE = null; // generated-release');
  const files = new Map();
  html = html.replace(/(<(?:script|link)\b[^>]*(?:src|href)=")([^"?#]+)(?:\?[^"#]*)?("[^>]*>)/g, (all, before, file, after) => {
    if (/^(?:https?:|\/\/|data:)/.test(file)) throw new Error('External program dependency');
    const bytes = read(file); files.set(file, bytes);
    return before + file + '?v=' + digest(bytes).slice(0, 20) + after;
  });
  for (const file of extras) files.set(file, read(file));
  for (const file of lazy) files.set(file, read(file));
  const version = digest(html + worker + [...files].map(([file, bytes]) => file + digest(bytes)).join('\n')).slice(0, 24);
  html = html.replace('<head>', `<head>\n  <meta name="baseball-release" content="${version}">`);
  files.set('index.html', Buffer.from(html));
  const entries = [...files].map(([file, bytes]) => ({file, sha256: digest(bytes), url: file === 'index.html' ? file : file + '?v=' + digest(bytes).slice(0, 20)}));
  const release = {version, files: entries};
  files.set('sw.js', Buffer.from(worker.replace('const RELEASE = null; // generated-release', 'const RELEASE = ' + JSON.stringify(release) + '; // generated-release')));
  return {version, files, release, publicOnly};
}
module.exports = {build, digest, extras, lazy, publicOnly};
if (require.main === module) {
  // WO-17 G2 (K06): the builder never writes into the source checkout. The built index.html/sw.js and every published
  // file are written (copied, not moved) into the stage folder; without --stage it only prints the summary.
  const root = path.resolve(__dirname, '..');
  const result = build(file => fs.readFileSync(path.join(root, file)));
  const stageAt = process.argv.indexOf('--stage');
  if (stageAt !== -1) {
    const stage = path.resolve(process.argv[stageAt + 1]);
    if (stage === root || stage.startsWith(root + path.sep)) throw new Error('Stage must be outside source checkout');
    fs.mkdirSync(stage, {recursive: true});
    const put = (file, bytes) => { fs.mkdirSync(path.dirname(path.join(stage, file)), {recursive: true}); fs.writeFileSync(path.join(stage, file), bytes); };
    for (const [file, bytes] of result.files) put(file, bytes);
    for (const file of result.publicOnly) put(file, fs.readFileSync(path.join(root, file)));
    // Preserve the site's existing last-resort public JSON fallback, but never put it in the SW shell cache.
    fs.cpSync(path.join(root, 'data'), path.join(stage, 'data'), {recursive: true});
    fs.writeFileSync(path.join(stage, '.nojekyll'), '');
  }
  console.log(JSON.stringify({version: result.version, publicFiles: result.files.size, credentialFiles: 1, staged: stageAt !== -1}));
}
