// Сборка для Tilda: index.html → tilda.html (один блок T123) и tilda-parts/1-3 (три блока T123, если одного мало).
// Запуск: npm i esbuild && node tools/build-tilda.js
const fs = require('fs'), path = require('path'), esbuild = require('esbuild');
const dir = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');

const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
const cssMin = esbuild.transformSync(css, { loader: 'css', minify: true, target: ['chrome90', 'safari14', 'firefox90'] }).code.trim();

// CONFIG остаётся читаемым (window.AB36_CONFIG), остальной JS сжимается
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const a = js.indexOf('  var CONFIG = {'), b = js.indexOf('\n  };', a) + 5;
if (a < 0 || b < a) throw new Error('CONFIG not found');
const cfg = js.slice(a, b).replace('  var CONFIG = {', 'window.AB36_CONFIG = {').replace(/\n  /g, '\n');
const jsMin = esbuild.transformSync(js.slice(0, a) + '  var CONFIG = window.AB36_CONFIG;' + js.slice(b), { loader: 'js', minify: true, target: 'es2017' }).code.trim();

const head = html.slice(html.indexOf('-->') + 3, html.indexOf('<style>'));
const markup = html.slice(html.indexOf('</style>') + 8, html.indexOf('<script>'));
const squeeze = h => h.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').replace(/\n\s*/g, ' ').trim();
const note = n => `<!-- AIESEC Birthday 36 · ${n}. Исходник с комментариями — index.html в репозитории. -->\n`;

const style = '<style>' + cssMin + '</style>';
const script = '<script>\n/* ═══ НАСТРОЙКИ ═══ */\n' + cfg + '\n</script>\n<script>' + jsMin + '</script>';
const parts = {
  'tilda.html': note('весь код в одном блоке T123') + squeeze(head) + style + squeeze(markup) + '\n' + script,
  'tilda-parts/1-styles.html': note('блок 1 из 3: стили (самый верхний T123)') + squeeze(head) + style,
  'tilda-parts/2-markup.html': note('блок 2 из 3: разметка (сразу под блоком 1)') + squeeze(markup),
  'tilda-parts/3-script.html': note('блок 3 из 3: настройки и скрипт (под блоком 2)') + script,
};
fs.mkdirSync(path.join(dir, 'tilda-parts'), { recursive: true });
for (const [f, c] of Object.entries(parts)) { fs.writeFileSync(path.join(dir, f), c + '\n'); console.log(f.padEnd(28), c.length, 'символов'); }
console.log('index.html'.padEnd(28), html.length, 'символов (исходник)');
