// Read-only release audit. Report booleans/hashes only; never print a credential or a credential-bearing diff.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trim();
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const main = git('show', '40f2c23:index.html').replace(/\r\n/g, '\n');
const html = read('index.html');
const declaration = /const GITHUB_TOKEN = [^;\r\n]*;/g;
const accepted = main.match(declaration), current = html.match(declaration);
const unchanged = accepted?.length === 1 && current?.length === 1 && accepted[0] === current[0];
// WO-17 G2 (PK23a): the audit keeps only the credential invariants (one accepted declaration, no copies, no data
// change). The old "same inline script and same 5 modules as 40f2c23" checks could never pass again after the app
// split (index.html -> app-*.js) and the later module changes, so passed was always false; they are removed.
const encoded = main.match(/const GITHUB_TOKEN = (\[[\d,\s]+\])/);
if (!encoded) throw new Error('Accepted baseline declaration not recognized');
const token = JSON.parse(encoded[1]).map(c => String.fromCharCode(c)).join('');
const copies = [];
const files = new Set([...git('ls-files', '-z').split('\0'), ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0')]);
for (const file of [...files].filter(Boolean)) {
  if (file === 'index.html' || !fs.existsSync(path.join(root, file))) continue;
  const bytes = fs.readFileSync(path.join(root, file));
  if (bytes.includes(Buffer.from(token)) || bytes.includes(Buffer.from(token, 'utf16le')) || bytes.includes(Buffer.from(encoded[1]))) copies.push(file);
}
const report = {
  at: new Date().toISOString(), head: git('rev-parse', 'HEAD'), branch: git('branch', '--show-current'),
  existingCredentialUnchanged: unchanged, acceptedRisk: 'RISK_ACCEPTED',
  additionalCredentialCopies: copies, formalDataDiff: git('diff', '--name-only', '40f2c23', '--', 'data'),
  remoteRefs: git('ls-remote', 'origin', 'refs/heads/main', 'refs/heads/data'),
  pageSha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'index.html'))).digest('hex')
};
report.passed = unchanged && !copies.length && !report.formalDataDiff;
const out = process.env.PWA_AUDIT_OUTPUT;
if (out) { fs.mkdirSync(path.dirname(out), {recursive: true}); fs.writeFileSync(out, JSON.stringify(report, null, 2)); }
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.passed ? 0 : 1;
