// Post-processing for the prebuilt Tailwind CSS (scripts/build-tailwind.cjs runs it; it is idempotent).
// F3 (WO-17 G2): every Tailwind transition time follows the site-wide motion multiplier --fl-motion-scale (ui-theme.css
// :root, 1 = today's speed), so one number changes the speed of the whole site. At 1 the computed values are unchanged.
function motionScale(css) {
  // written in seconds: calc() in ms can come out a hair off (4600ms*1 -> 4.600000000000001s) after Chrome's ms->s step.
  return css.replace(/transition-duration:(\d+(?:\.\d+)?)ms/g, (m, ms) => `transition-duration:calc(${Number(ms) / 1000}s * var(--fl-motion-scale, 1))`);
}
// G5 (WO-17 G2): all site CSS sits in ONE cascade layer `fl` (ui-comfort/theme/v2.css, the inline <style>, this file), so
// the order and specificity between them are exactly as before; one layer only, because layer order would beat specificity.
function layerWrap(css) {
  if (/^\s*(\/\*[\s\S]*?\*\/\s*)?@layer fl \{/.test(css)) return css;
  const m = css.match(/^\s*\/\*[\s\S]*?\*\/\s*/);  // keep the licence banner first
  const head = m ? m[0] : '', body = css.slice(head.length);
  return `${head}@layer fl {\n${body}${body.endsWith('\n') ? '' : '\n'}} /* @layer fl */\n`;
}
function postProcess(css) { return layerWrap(motionScale(css)); }
module.exports = {postProcess, motionScale, layerWrap};
if (require.main === module) {
  const fs = require('node:fs'), path = require('node:path');
  const file = path.join(__dirname, '..', 'vendor/tailwind-site.css');
  const before = fs.readFileSync(file, 'utf8'), after = postProcess(before);
  if (after !== before) fs.writeFileSync(file, after);
  console.log(after === before ? 'unchanged' : 'updated');
}
