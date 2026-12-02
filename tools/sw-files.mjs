// node tools/sw-files.mjs: rewrites the app file list in sw.js from what's in css/ and js/.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const files = ['css', 'js/config', 'js/core', 'js/data', 'js/ui'].flatMap(d => readdirSync(d).filter(f => /\.(css|js)$/.test(f)).sort().map(f => `  './${d}/${f}',`));
const sw = readFileSync('sw.js', 'utf8');
const start = sw.indexOf("  './js/main.js',\n") + "  './js/main.js',\n".length, end = sw.indexOf('];');
writeFileSync('sw.js', `${sw.slice(0, start)}${files.join('\n')}\n${sw.slice(end)}`);
console.log(`${files.length} files listed`);
