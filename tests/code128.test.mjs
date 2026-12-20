import { test } from 'node:test';
import assert from 'node:assert/strict';
import { code128Values, code128Modules, code128Svg } from '../js/code128.js';

test('checksum "PJJ123C": 104+48·1+42·2+42·3+17·4+18·5+19·6+35·7 = 879 → 879 mod 103 = 55', () => {
  const v = code128Values('PJJ123C');
  assert.equal(v[0], 104);
  assert.equal(v.at(-1), 106);
  assert.equal(v.at(-2), 55);
});

test('largo de módulos = 11 por símbolo + 13 del stop', () => {
  const text = '%%SpecCode38';
  const mods = code128Modules(text);
  assert.equal(mods.length, (text.length + 2) * 11 + 13);
  assert.ok(mods.startsWith('11010010000')); // START B
  assert.ok(mods.endsWith('1100011101011')); // STOP
});

test('rechaza caracteres fuera de ASCII imprimible', () => {
  assert.throws(() => code128Values('ñ'));
  assert.throws(() => code128Values(''));
});

test('SVG con fondo blanco y escapa el título', () => {
  const svg = code128Svg('ABC', { title: '<x>' });
  assert.match(svg, /^<svg /);
  assert.match(svg, /fill="#fff"/);
  assert.ok(!svg.includes('<x>'));
});

test('pantallas: código "Apagar escáner" junto al título y solo ese en Ajustes', async () => {
  const { scannerOffHtml, scannerCodesCardHtml, SCANNER_CODES } = await import('../js/ui/scanner-codes.js');
  assert.equal(SCANNER_CODES.shutdown.text, '%%SpecCode38');
  assert.equal((scannerOffHtml().match(/<svg /g) || []).length, 1);
  assert.match(scannerOffHtml(), /scancode-inline/);
  const card = scannerCodesCardHtml();
  assert.equal((card.match(/<svg /g) || []).length, 1);
  assert.match(card, /Apagar escáner/);
});
