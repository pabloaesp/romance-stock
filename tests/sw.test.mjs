import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

test('el service worker precachea todos los .js, .css e íconos de la app', () => {
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const files = [...walk(join(root, 'js')), ...walk(join(root, 'css')), ...walk(join(root, 'icons'))]
    .map((p) => relative(root, p).split('\\').join('/'));
  const missing = files.filter((f) => !sw.includes(`'${f}'`));
  assert.deepEqual(missing, [], `Faltan en APP_FILES de sw.js: ${missing.join(', ')}`);
});

test('todos los .js de la app tienen sintaxis válida (node --check)', async () => {
  const { execFileSync } = await import('node:child_process');
  const files = [...walk(join(root, 'js')), join(root, 'sw.js')];
  const broken = [];
  for (const f of files) {
    try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
    catch (e) { broken.push(`${relative(root, f)}: ${String(e.stderr).split('\n').slice(0, 2).join(' ')}`); }
  }
  assert.deepEqual(broken, []);
});
