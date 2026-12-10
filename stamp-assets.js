// Adds a content fingerprint (?v=<hash>) to every page's links to the site's
// own scripts and stylesheet, so a release never pairs a fresh page with an
// engine file the browser cached before the release (JS/CSS are cached for an
// hour; pages are not).
//
// Run after changing any .js or style.css, before committing:
//   node stamp-assets.js          rewrite stamps
//   node stamp-assets.js --check  exit 1 if any stamp is out of date
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = __dirname;
const check = process.argv.includes('--check');

const assets = fs.readdirSync(root).filter(f => /\.(js|css)$/.test(f) && !/^(stamp-assets|build-.*)\.js$/.test(f));
const hash = {};
for (const a of assets) hash[a] = crypto.createHash('sha1').update(fs.readFileSync(path.join(root, a))).digest('hex').slice(0, 10);

const pages = [
  ...fs.readdirSync(root).filter(f => f.endsWith('.html')),
  ...fs.readdirSync(path.join(root, 'embed')).filter(f => f.endsWith('.html')).map(f => 'embed/' + f),
];
const re = new RegExp('((?:src|href)="(?:\\.\\./)?)(' + assets.map(a => a.replace(/\./g, '\\.')).join('|') + ')(?:\\?v=[0-9a-f]*)?"', 'g');

let changed = 0, stale = [];
for (const p of pages) {
  const file = path.join(root, p), s = fs.readFileSync(file, 'utf8');
  const t = s.replace(re, (m, pre, name) => `${pre}${name}?v=${hash[name]}"`);
  if (t !== s) { if (check) stale.push(p); else { fs.writeFileSync(file, t); changed++; } }
}
if (check) {
  if (stale.length) { console.error('Out-of-date asset stamps in: ' + stale.join(', ') + '\nRun: node stamp-assets.js'); process.exit(1); }
  console.log('asset stamps up to date (' + pages.length + ' pages)');
} else console.log('stamped ' + changed + ' of ' + pages.length + ' pages');
