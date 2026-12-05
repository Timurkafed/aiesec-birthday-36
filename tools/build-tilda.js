// Сборка для Tilda из index.html (исходник с комментариями):
//   tilda.html        — читаемый код без комментариев, один блок T123
//   tilda-parts/1-3   — тот же читаемый код тремя блоками T123 (если одного блока Тильде мало)
//   tilda-min.html    — сжатый в строку код (~80 тыс. символов), самый короткий вариант
// Запуск: npm i esbuild && node tools/build-tilda.js
const fs = require('fs'), path = require('path'), esbuild = require('esbuild');
const dir = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');

const css = html.match(/<style>\n?([\s\S]*?)<\/style>/)[1];
const js = html.match(/<script>\n?([\s\S]*?)<\/script>/)[1];
const head = html.slice(html.indexOf('-->') + 3, html.indexOf('<style>')).trim();
const markup = html.slice(html.indexOf('</style>') + 8, html.indexOf('<script>'));

// CONFIG — отдельным скриптом, с комментариями (window.AB36_CONFIG)
const a = js.indexOf('  var CONFIG = {'), b = js.indexOf('\n  };', a) + 5;
if (a < 0 || b < a) throw new Error('CONFIG not found');
const cfg = js.slice(a, b).replace('  var CONFIG = {', 'window.AB36_CONFIG = {').replace(/\n  /g, '\n');
const jsRest = js.slice(0, a) + '  var CONFIG = window.AB36_CONFIG;' + js.slice(b);

const blank = s => s.replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
// читаемый вид: убираем только комментарии и пустые строки
const cssR = blank(css.replace(/\/\*[\s\S]*?\*\//g, ''));
const jsR = blank(jsRest
  .replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*$/gm, '')      // /* … */ на отдельных строках
  .replace(/^[ \t]*\/\/.*$/gm, '')                       // // … на отдельных строках
  .replace(/[ \t]*\/\*[^\n]*?\*\/(?=[ \t]*$)/gm, ''));   // /* … */ в конце строки
const mkR = blank(markup.replace(/<!--[\s\S]*?-->/g, ''));
esbuild.transformSync(jsR, { loader: 'js' }); // проверка, что скрипт не сломался

// сжатый вид
const cssMin = esbuild.transformSync(css, { loader: 'css', minify: true, target: ['chrome90', 'safari14', 'firefox90'] }).code.trim();
const jsMin = esbuild.transformSync(jsRest, { loader: 'js', minify: true, target: 'es2017' }).code.trim();
const squeeze = h => h.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').replace(/\n\s*/g, ' ').trim();

const note = n => `<!-- AIESEC Birthday 36 · ${n}. Исходник с комментариями — index.html в репозитории. -->\n`;
const conf = '<script>\n/* ═══ НАСТРОЙКИ ═══ */\n' + cfg + '\n</script>\n';
const R = {
  head: head, style: '<style>\n' + cssR + '\n</style>', markup: mkR, script: conf + '<script>\n' + jsR + '\n</script>',
};
const files = {
  'tilda.html': note('весь код в одном блоке T123') + [R.head, R.style, R.markup, R.script].join('\n\n'),
  'tilda-parts/1-styles.html': note('блок 1 из 3: стили (самый верхний T123)') + R.head + '\n\n' + R.style,
  'tilda-parts/2-markup.html': note('блок 2 из 3: разметка (сразу под блоком 1)') + R.markup,
  'tilda-parts/3-script.html': note('блок 3 из 3: настройки и скрипт (под блоком 2)') + R.script,
  'tilda-min.html': note('сжатый вариант, весь код в одном блоке T123') + squeeze(head) + '<style>' + cssMin + '</style>' + squeeze(markup) + '\n' + conf + '<script>' + jsMin + '</script>',
};
fs.mkdirSync(path.join(dir, 'tilda-parts'), { recursive: true });
const out = [];
for (const [f, c] of Object.entries(files)) { fs.writeFileSync(path.join(dir, f), c + '\n'); out.push(f.padEnd(28) + String(c.length).padStart(7) + ' символов, ' + c.split('\n').length + ' строк'); }
out.push('index.html'.padEnd(28) + String(html.length).padStart(7) + ' символов (исходник)');
process.stdout.write(out.join('\n') + '\n');
