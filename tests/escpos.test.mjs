import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReceipt,
  buildStockReport,
  buildTestPage,
  encodeText,
  money,
  formatDateTime,
  colsFor,
  rowLR,
} from '../js/escpos.js';

// --- helpers ---------------------------------------------------------------

/** Quita los comandos ESC/POS conocidos y devuelve las líneas de texto (bytes CP858 → latin1 string). */
function textLines(bytes) {
  const out = [];
  let cur = [];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x1b) {
      const c = bytes[i + 1];
      if (c === 0x40) { i += 1; continue; }
      if ([0x74, 0x61, 0x45, 0x64, 0x21].includes(c)) { i += 2; continue; }
      throw new Error(`ESC desconocido 0x${c.toString(16)}`);
    }
    if (b === 0x1d) {
      const c = bytes[i + 1];
      if ([0x21, 0x48, 0x68, 0x77, 0x66].includes(c)) { i += 2; continue; }
      if (c === 0x56) { i += 3; continue; }
      if (c === 0x6b) { const n = bytes[i + 3]; i += 3 + n; continue; }
      throw new Error(`GS desconocido 0x${c.toString(16)}`);
    }
    if (b === 0x0a) { out.push(String.fromCharCode(...cur)); cur = []; continue; }
    cur.push(b);
  }
  if (cur.length) out.push(String.fromCharCode(...cur));
  return out;
}

function hasSeq(bytes, seq) {
  outer: for (let i = 0; i <= bytes.length - seq.length; i++) {
    for (let j = 0; j < seq.length; j++) if (bytes[i + j] !== seq[j]) continue outer;
    return true;
  }
  return false;
}

const sampleLines = [
  { name: 'Remera básica', size: 'M', color: 'Rojo', qty: 2, unitPrice: 590 },
  { name: 'Pantalón de jean elastizado tiro alto con bolsillos', size: '42', color: 'Azul oscuro', qty: 1, unitPrice: 1890 },
  { name: 'Medias', size: '', color: '', qty: 10, unitPrice: 99 },
];

// --- encodeText --------------------------------------------------------------

test('encodeText: ASCII pasa sin cambios', () => {
  assert.deepEqual([...encodeText('Hola 123')], [...Buffer.from('Hola 123', 'latin1')]);
});

test('encodeText: caracteres españoles → bytes CP858', () => {
  const expected = {
    'á': 0xa0, 'é': 0x82, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3,
    'Á': 0xb5, 'É': 0x90, 'Í': 0xd6, 'Ó': 0xe0, 'Ú': 0xe9,
    'ñ': 0xa4, 'Ñ': 0xa5, 'ü': 0x81, 'Ü': 0x9a,
    '¿': 0xa8, '¡': 0xad, '°': 0xf8, '€': 0xd5,
  };
  for (const [ch, byte] of Object.entries(expected)) {
    assert.deepEqual([...encodeText(ch)], [byte], `char ${ch}`);
  }
  assert.deepEqual([...encodeText('Año')], [0x41, 0xa4, 0x6f]);
});

test('encodeText: caracteres desconocidos → "?" (uno por code point)', () => {
  assert.deepEqual([...encodeText('漢')], [0x3f]);
  assert.deepEqual([...encodeText('a😀b')], [0x61, 0x3f, 0x62]);
  assert.deepEqual([...encodeText('\u0007')], [0x3f]);
});

test('encodeText: tipográficos → ASCII, conserva \\n', () => {
  assert.equal(Buffer.from(encodeText('“x” – ok…')).toString('latin1'), '"x" - ok...');
  assert.deepEqual([...encodeText('a\nb')], [0x61, 0x0a, 0x62]);
});

// --- helpers de formato --------------------------------------------------------

test('money: formato es-UY sin decimales', () => {
  assert.equal(money(0), '$ 0');
  assert.equal(money(1234), '$ 1.234');
  assert.equal(money(1234567.6), '$ 1.234.568');
  assert.equal(money(-500), '-$ 500');
});

test('formatDateTime: dd/mm/yyyy hh:mm', () => {
  assert.equal(formatDateTime(new Date(2026, 0, 5, 9, 7)), '05/01/2026 09:07');
});

test('colsFor: 58→32, 80→48', () => {
  assert.equal(colsFor(58), 32);
  assert.equal(colsFor(80), 48);
});

test('rowLR: alinea a la derecha y trunca el lado izquierdo', () => {
  assert.equal(rowLR('a', 'b', 5), 'a   b');
  const r = rowLR('x'.repeat(50), '$ 1.000', 32);
  assert.equal(r.length, 32);
  assert.ok(r.endsWith(' $ 1.000'));
});

// --- recibo -----------------------------------------------------------------

test('buildReceipt: comienza con ESC @ y selecciona CP858 (ESC t 19)', () => {
  const bytes = buildReceipt({ lines: sampleLines, saleId: 'abc', date: new Date(2026, 0, 1) });
  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual([...bytes.slice(0, 5)], [0x1b, 0x40, 0x1b, 0x74, 19]);
});

test('buildReceipt: termina con feed y corte GS V', () => {
  const bytes = buildReceipt({ lines: sampleLines });
  assert.deepEqual([...bytes.slice(-7)], [0x1b, 0x64, 4, 0x1d, 0x56, 0x42, 0x00]);
});

for (const pw of [58, 80]) {
  test(`buildReceipt ${pw}mm: ninguna línea excede las columnas`, () => {
    const cols = colsFor(pw);
    const bytes = buildReceipt({
      storeName: 'ROMANCE BOUTIQUE DE MODA FEMENINA Y MASCULINA',
      lines: sampleLines,
      total: 99999999,
      saleId: '3f2a9c1e-1111-2222-3333-444455556666',
      date: new Date(2026, 11, 20, 18, 30),
      paperWidth: pw,
      footer: '¡Gracias por su compra! Cambios dentro de los 30 días con ticket.',
    });
    const lines = textLines(bytes);
    assert.ok(lines.length > 8);
    for (const l of lines) assert.ok(l.length <= cols, `"${l}" (${l.length}) > ${cols}`);
  });
}

test('buildReceipt: contenido (fecha, id, subtotales, total, pie, negrita)', () => {
  const bytes = buildReceipt({
    lines: sampleLines,
    saleId: '3f2a9c1e-1111-2222',
    date: new Date(2026, 11, 20, 18, 30),
  });
  const text = textLines(bytes).join('\n');
  assert.match(text, /ROMANCE/);
  assert.match(text, /20\/12\/2026 18:30/);
  assert.match(text, /Venta #3F2A9C1E/);
  assert.match(text, /2 x \$ 590 +\$ 1\.180/);
  assert.match(text, /10 x \$ 99 +\$ 990/);
  assert.match(text, /TOTAL +\$ 4\.060/); // total calculado cuando no se pasa
  // Pie por defecto codificado en CP858: ¡ = 0xAD
  assert.ok(hasSeq(bytes, [0xad, ...Buffer.from('Gracias por su compra!', 'latin1')]));
  assert.ok(hasSeq(bytes, [0x1b, 0x45, 1])); // negrita on
  assert.ok(hasSeq(bytes, [0x1b, 0x61, 1])); // centrado
});

test('buildReceipt: nombres largos se truncan con "."', () => {
  const bytes = buildReceipt({ lines: [sampleLines[1]], paperWidth: 58 });
  const nameLine = textLines(bytes).find((l) => l.startsWith('Pantal'));
  assert.equal(nameLine.length, 32);
  assert.ok(nameLine.endsWith('.'));
});

test('buildReceipt: usa total explícito si se pasa', () => {
  const text = textLines(buildReceipt({ lines: sampleLines, total: 100 })).join('\n');
  assert.match(text, /TOTAL +\$ 100$/m);
});

// --- reporte de stock ---------------------------------------------------------

test('buildStockReport: marcadores de bajo stock y ancho', () => {
  const rows = [
    { name: 'Remera', size: 'M', color: 'Negro', stock: 12, low: false },
    { name: 'Vestido largo de fiesta con lentejuelas', size: 'S', color: 'Dorado', stock: 1, low: true },
  ];
  for (const pw of [58, 80]) {
    const cols = colsFor(pw);
    const lines = textLines(buildStockReport({ rows, paperWidth: pw, date: new Date(2026, 0, 1) }));
    for (const l of lines) assert.ok(l.length <= cols, `"${l}" > ${cols}`);
    const text = lines.join('\n');
    assert.match(text, /REPORTE DE STOCK/);
    assert.match(text, /Remera M Negro \.+ 12$/m);
    if (pw === 58) assert.match(text, /1\*$/m);
    else assert.match(text, /1 \(BAJO\)$/m);
  }
});

// --- página de prueba ---------------------------------------------------------

test('buildTestPage: init, regla al ancho y CODE128 de 123456789012', () => {
  for (const pw of [58, 80]) {
    const cols = colsFor(pw);
    const bytes = buildTestPage(pw);
    assert.deepEqual([...bytes.slice(0, 5)], [0x1b, 0x40, 0x1b, 0x74, 19]);
    const lines = textLines(bytes);
    for (const l of lines) assert.ok(l.length <= cols);
    const ruler = lines.find((l) => /^1234567890/.test(l));
    assert.equal(ruler.length, cols);
    const data = [...Buffer.from('{B123456789012', 'latin1')];
    assert.ok(hasSeq(bytes, [0x1d, 0x6b, 73, data.length, ...data]));
    assert.ok(hasSeq(bytes, [0xa4])); // ñ
  }
});
