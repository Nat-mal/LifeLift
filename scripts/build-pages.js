// Copies public/ to _site/ for GitHub Pages, giving index.html the same document shell server.js adds.
import { cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';

rmSync('_site', { recursive: true, force: true });
cpSync('public', '_site', { recursive: true });
const page = readFileSync('public/index.html', 'utf8');
writeFileSync('_site/index.html',
  '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body>' +
  page + '</body></html>');
console.log('Built _site/');
