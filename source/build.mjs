import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('plugin.json', root), 'utf8'));
const dist = new URL('.millennium/Dist/', root);
const input = readFileSync(new URL('preload.ts', import.meta.url), 'utf8');
const body = stripTypeScriptTypes(input)
  .replace('export default function main()', 'function main()');
if (body.includes('export default') || !body.includes('function main()')) {
  throw new Error('Missing Wishlist webview entry point');
}
const frontend = `(() => {
  const id = ${JSON.stringify(manifest.name)};
  const entry = (window.PLUGIN_LIST ??= {})[id] ??= {};
  entry.default = function main() {};
  entry.__millennium_internal_plugin_name_do_not_use_or_change__ = id;
  if (typeof MILLENNIUM_BACKEND_IPC !== 'undefined') {
    MILLENNIUM_BACKEND_IPC.postMessage(1, { pluginName: id });
  }
})();\n`;
mkdirSync(dist, { recursive: true });
writeFileSync(new URL('index.js', dist), frontend);
writeFileSync(new URL('webkit.js', dist), '(() => {\n' + body + '\nmain();\n})();\n');
