import { readFile, stat } from 'node:fs/promises';

const dist = new URL('../dist/', import.meta.url);
const maxEntryBytes = 330_000;
const maxPrecacheBytes = Math.floor(2.1 * 1024 * 1024);

async function fileSize(asset) {
  const url = new URL(asset.replace(/^\//, ''), dist);
  if (!url.href.startsWith(dist.href)) {
    throw new Error('Expected a local build asset, received ' + asset);
  }
  return (await stat(url)).size;
}

const [index, serviceWorker] = await Promise.all([
  readFile(new URL('index.html', dist), 'utf8'),
  readFile(new URL('sw.js', dist), 'utf8'),
]);
const entry = index.match(/<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+\.js)"/)?.[1];
const manifest = serviceWorker.match(/\bprecacheAndRoute\(\s*(\[[\s\S]*?\])/)?.[1] ?? '';
const precacheAssets = [...new Set(Array.from(manifest.matchAll(/\burl:\s*["']([^"']+)["']/g), (match) => match[1]))];
if (!entry || !precacheAssets.includes(entry.replace(/^\//, ''))) {
  throw new Error('Expected to find the Vite entry in the Workbox precache manifest.');
}

const [entryBytes, assetSizes] = await Promise.all([
  fileSize(entry),
  Promise.all(precacheAssets.map(fileSize)),
]);
const precacheBytes = assetSizes.reduce((total, size) => total + size, 0);
console.log('Startup entry uses ' + entryBytes + ' bytes of its ' + maxEntryBytes + '-byte budget.');
console.log('Workbox precaches ' + precacheAssets.length + ' assets using ' + precacheBytes +
  ' bytes of its ' + maxPrecacheBytes + '-byte budget.');
if (entryBytes > maxEntryBytes || precacheBytes > maxPrecacheBytes) process.exitCode = 1;
