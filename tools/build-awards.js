// Сборка голосования для Tilda из awards.html (исходник с комментариями):
//   awards-tilda.html — шрифты + сжатые стили, разметка и скрипт; CONFIG оставлен читаемым (window.AW36_CONFIG)
// Запуск: npm i esbuild && node tools/build-awards.js
const fs = require('fs'), path = require('path'), esbuild = require('esbuild');
const dir = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(dir, 'awards.html'), 'utf8');

const fonts = html.match(/<link rel="preconnect"[\s\S]*?rel="stylesheet">/)[0];
const css = html.match(/<style>\n?([\s\S]*?)<\/style>/)[1];
const js = html.match(/<script>\n?([\s\S]*?)<\/script>/)[1];
const markup = html.slice(html.indexOf('</style>') + 8, html.indexOf('<script>'));

const a = js.indexOf('  var CONFIG = {'), b = js.indexOf('\n  };', a) + 5;
if (a < 0 || b < a) throw new Error('CONFIG not found');
const cfg = js.slice(a, b).replace('  var CONFIG = {', 'window.AW36_CONFIG = {').replace(/\n  /g, '\n');
const jsRest = js.slice(0, a) + '  var CONFIG = window.AW36_CONFIG;' + js.slice(b);

const cssMin = esbuild.transformSync(css, { loader: 'css', minify: true, target: ['chrome90', 'safari14', 'firefox90'] }).code.trim();
const jsMin = esbuild.transformSync(jsRest, { loader: 'js', minify: true, target: 'es2017' }).code.trim();
const mk = markup.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').replace(/\n\s*/g, ' ').trim();

const out = '<!-- AIESEC Awards 36 · голосование. Исходник с комментариями — awards.html в репозитории. -->\n' +
  fonts + '\n<style>' + cssMin + '</style>\n' + mk + '\n<script>\n/* ═══ НАСТРОЙКИ ═══ */\n' + cfg + '\n</script>\n<script>' + jsMin + '</script>\n';
fs.writeFileSync(path.join(dir, 'awards-tilda.html'), out);
console.log('awards-tilda.html', out.length, 'символов');
