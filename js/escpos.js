// escpos.js — generación de bytes ESC/POS (pura: sin window/document).
// Impresora objetivo: Urovo K329 (203 dpi). Codepage CP858 (= CP850 + €), ESC t 19.

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

export const CODEPAGE_CP858 = 19;

/** Columnas de texto (fuente A, 12x24) según ancho de papel. */
export function colsFor(paperWidth = 58) {
  return Number(paperWidth) === 80 ? 48 : 32;
}

// ---------------------------------------------------------------------------
// CP858: Unicode → byte (mitad alta 0x80..0xFF)
// ---------------------------------------------------------------------------
const CP858_HIGH = [
  // 0x80
  'Ç', 'ü', 'é', 'â', 'ä', 'à', 'å', 'ç', 'ê', 'ë', 'è', 'ï', 'î', 'ì', 'Ä', 'Å',
  // 0x90
  'É', 'æ', 'Æ', 'ô', 'ö', 'ò', 'û', 'ù', 'ÿ', 'Ö', 'Ü', 'ø', '£', 'Ø', '×', 'ƒ',
  // 0xA0
  'á', 'í', 'ó', 'ú', 'ñ', 'Ñ', 'ª', 'º', '¿', '®', '¬', '½', '¼', '¡', '«', '»',
  // 0xB0
  '░', '▒', '▓', '│', '┤', 'Á', 'Â', 'À', '©', '╣', '║', '╗', '╝', '¢', '¥', '┐',
  // 0xC0
  '└', '┴', '┬', '├', '─', '┼', 'ã', 'Ã', '╚', '╔', '╩', '╦', '╠', '═', '╬', '¤',
  // 0xD0
  'ð', 'Ð', 'Ê', 'Ë', 'È', '€', 'Í', 'Î', 'Ï', '┘', '┌', '█', '▄', '¦', 'Ì', '▀',
  // 0xE0
  'Ó', 'ß', 'Ô', 'Ò', 'õ', 'Õ', 'µ', 'þ', 'Þ', 'Ú', 'Û', 'Ù', 'ý', 'Ý', '¯', '´',
  // 0xF0
  '\u00AD', '±', '‗', '¾', '¶', '§', '÷', '¸', '°', '¨', '·', '¹', '³', '²', '■', '\u00A0',
];

const CP858_MAP = new Map();
CP858_HIGH.forEach((ch, i) => CP858_MAP.set(ch, 0x80 + i));
// NBSP se imprime como espacio normal; equivalentes tipográficos → ASCII.
CP858_MAP.set('\u00A0', 0x20);
const ASCII_FALLBACK = new Map([
  ['\u2018', "'"], ['\u2019', "'"], ['\u201A', "'"], ['\u2032', "'"],
  ['\u201C', '"'], ['\u201D', '"'], ['\u201E', '"'], ['\u2033', '"'],
  ['\u2013', '-'], ['\u2014', '-'], ['\u2212', '-'], ['\u2010', '-'], ['\u2011', '-'],
  ['\u2026', '...'], ['\u2022', '·'], ['\u00B7', '·'],
  ['\u2009', ' '], ['\u202F', ' '], ['\u2007', ' '], ['\t', ' '],
]);

const Q = 0x3f; // '?'

function encodeChar(ch, out) {
  const cp = ch.codePointAt(0);
  if (cp === LF) { out.push(LF); return; }
  if (cp >= 0x20 && cp < 0x7f) { out.push(cp); return; }
  const b = CP858_MAP.get(ch);
  if (b !== undefined) { out.push(b); return; }
  const fb = ASCII_FALLBACK.get(ch);
  if (fb !== undefined) { for (const c of fb) encodeChar(c, out); return; }
  // Letras acentuadas no presentes (ŝ, ő, ...) → letra base si queda ASCII.
  if (cp > 0x7f) {
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (base.length === 1 && base.charCodeAt(0) >= 0x20 && base.charCodeAt(0) < 0x7f) {
      out.push(base.charCodeAt(0));
      return;
    }
  }
  out.push(Q);
}

/** Codifica texto a CP858. Caracteres no mapeados → '?'. Conserva '\n'. */
export function encodeText(str) {
  const out = [];
  for (const ch of String(str ?? '')) encodeChar(ch, out);
  return Uint8Array.from(out);
}

// ---------------------------------------------------------------------------
// Helpers de formato (texto; 1 carácter = 1 columna en CP858)
// ---------------------------------------------------------------------------

/** Limpia saltos/controles y normaliza espacios para una sola línea. */
function clean(s) {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Longitud en columnas (cuenta code points; cada uno imprime 1 col o '?'). */
function width(s) {
  return [...s].length;
}

function truncate(s, n) {
  const chars = [...s];
  if (chars.length <= n) return s;
  if (n <= 1) return chars.slice(0, n).join('');
  return chars.slice(0, n - 1).join('') + '.';
}

/** Texto a la izquierda y a la derecha, relleno con `fill`. Nunca excede cols. */
export function rowLR(left, right, cols, fill = ' ') {
  left = clean(left);
  right = truncate(clean(right), cols);
  const maxLeft = Math.max(0, cols - width(right) - (right ? 1 : 0));
  left = truncate(left, maxLeft);
  const gap = cols - width(left) - width(right);
  if (!right) return left;
  if (gap <= 0) return left + right;
  // Con relleno de puntos dejamos un espacio a cada lado para legibilidad.
  if (fill !== ' ' && gap >= 3) return left + ' ' + fill.repeat(gap - 2) + ' ' + right;
  return left + ' '.repeat(gap) + right;
}

/** Formato de dinero es-UY: '$ 1.234' (sin decimales). Local, sin depender de logic.js. */
export function money(n) {
  const v = Math.round(Number(n) || 0);
  const abs = Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (v < 0 ? '-$ ' : '$ ') + abs;
}

function pad2(n) { return String(n).padStart(2, '0'); }

/** dd/mm/yyyy hh:mm en hora local. */
export function formatDateTime(date) {
  const d = date instanceof Date ? date : new Date(date ?? Date.now());
  if (Number.isNaN(d.getTime())) return '';
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// ---------------------------------------------------------------------------
// Constructor de comandos
// ---------------------------------------------------------------------------
class Builder {
  constructor(cols) {
    this.cols = cols;
    this.bytes = [];
  }
  raw(...b) { for (const x of b) this.bytes.push(x & 0xff); return this; }
  init() { return this.raw(ESC, 0x40).raw(ESC, 0x74, CODEPAGE_CP858); }
  align(a) { return this.raw(ESC, 0x61, a === 'center' ? 1 : a === 'right' ? 2 : 0); }
  bold(on) { return this.raw(ESC, 0x45, on ? 1 : 0); }
  /** GS ! n — solo doble alto (no cambia el ancho de columnas). */
  size(doubleHeight) { return this.raw(GS, 0x21, doubleHeight ? 0x01 : 0x00); }
  text(s) { for (const b of encodeText(s)) this.bytes.push(b); return this; }
  /** Una línea, truncada a cols. */
  line(s = '') { return this.text(truncate(clean(s), this.cols)).raw(LF); }
  sep(ch = '-') { return this.line(ch.repeat(this.cols)); }
  lr(l, r, fill) { return this.text(rowLR(l, r, this.cols, fill)).raw(LF); }
  feed(n) { return this.raw(ESC, 0x64, Math.max(0, Math.min(255, n))); }
  /** GS V 66 0 — corte parcial con avance; las impresoras sin cuchilla lo ignoran. */
  cut() { return this.raw(GS, 0x56, 0x42, 0x00); }
  /** CODE128 (GS k 73) con code set B. */
  code128(data) {
    const payload = [...String(data)].filter((c) => c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) < 0x7f).join('');
    const body = [0x7b, 0x42, ...[...payload].map((c) => c.charCodeAt(0))]; // "{B" + datos
    this.raw(GS, 0x68, 80); // alto 80 dots
    this.raw(GS, 0x77, 2); // ancho de módulo 2
    this.raw(GS, 0x48, 2); // HRI debajo
    this.raw(GS, 0x66, 0); // fuente HRI A
    this.raw(GS, 0x6b, 73, body.length, ...body);
    return this.raw(LF);
  }
  finish() { return this.feed(4).cut(); }
  build() { return Uint8Array.from(this.bytes); }
}

function shortId(id) {
  return clean(id).replace(/-/g, '').slice(0, 8).toUpperCase();
}

function variantLabel(size, color) {
  return [clean(size), clean(color)].filter(Boolean).join(' / ');
}

// ---------------------------------------------------------------------------
// Documentos
// ---------------------------------------------------------------------------

/** Comprobante de venta. */
export function buildReceipt({
  storeName = 'ROMANCE',
  lines = [],
  total,
  saleId,
  date,
  paperWidth = 58,
  footer = '¡Gracias por su compra!',
} = {}) {
  const b = new Builder(colsFor(paperWidth));
  const computed = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0), 0);
  const grand = total == null ? computed : Number(total) || 0;
  const units = lines.reduce((s, l) => s + (Number(l.qty) || 0), 0);

  b.init();
  b.align('center').bold(true).size(true).line(storeName).size(false).bold(false);
  b.line(formatDateTime(date ?? new Date()));
  if (saleId) b.line(`Venta #${shortId(saleId)}`);
  b.align('left').sep('-');

  for (const l of lines) {
    const v = variantLabel(l.size, l.color);
    b.line(v ? `${clean(l.name)} (${v})` : clean(l.name));
    const qty = Number(l.qty) || 0;
    const price = Number(l.unitPrice) || 0;
    b.lr(`  ${qty} x ${money(price)}`, money(qty * price));
  }

  b.sep('-');
  b.lr('Artículos', String(units));
  b.bold(true).size(true).lr('TOTAL', money(grand)).size(false).bold(false);
  b.sep('=');
  if (footer) b.align('center').line(footer).align('left');
  b.finish();
  return b.build();
}

/** Reporte de stock. rows: [{name, size, color, stock, low}] */
export function buildStockReport({ rows = [], paperWidth = 58, date } = {}) {
  const cols = colsFor(paperWidth);
  const wide = cols >= 48;
  const b = new Builder(cols);
  b.init();
  b.align('center').bold(true).size(true).line('REPORTE DE STOCK').size(false).bold(false);
  b.line(formatDateTime(date ?? new Date()));
  b.align('left').sep('-');
  b.lr('Prenda', 'Stock');
  b.sep('-');
  let lowCount = 0;
  for (const r of rows) {
    const left = [clean(r.name), clean(r.size), clean(r.color)].filter(Boolean).join(' ');
    const stock = String(Number(r.stock) || 0);
    if (r.low) lowCount++;
    const right = r.low ? (wide ? `${stock} (BAJO)` : `${stock}*`) : stock;
    b.lr(left, right, '.');
  }
  b.sep('-');
  b.lr('Ítems', String(rows.length));
  b.lr('Con stock bajo', String(lowCount));
  if (!wide && lowCount) b.line('* = stock bajo');
  b.finish();
  return b.build();
}

/** Página de prueba: juego de caracteres, regla de columnas y CODE128. */
export function buildTestPage(paperWidth = 58) {
  const cols = colsFor(paperWidth);
  const b = new Builder(cols);
  b.init();
  b.align('center').bold(true).size(true).line('PÁGINA DE PRUEBA').size(false).bold(false);
  b.line(`Papel ${Number(paperWidth) === 80 ? 80 : 58} mm - ${cols} columnas`);
  b.align('left').sep('-');
  b.line('Caracteres (CP858):');
  b.line('áéíóú ÁÉÍÓÚ ñÑ üÜ');
  b.line('¿Qué tal? ¡Año nuevo! 25°C 10€');
  b.line('Ñandú, pingüino, camión, ACCIÓN');
  b.sep('-');
  b.line('Regla:');
  let tens = '';
  let units = '';
  for (let i = 1; i <= cols; i++) {
    tens += i % 10 === 0 ? String((i / 10) % 10) : ' ';
    units += String(i % 10);
  }
  b.line(tens);
  b.line(units);
  b.line('<' + '-'.repeat(cols - 2) + '>');
  b.sep('-');
  b.lr('Izquierda', 'Derecha');
  b.bold(true).line('Negrita').bold(false);
  b.size(true).line('Doble alto').size(false);
  b.lr('TOTAL', money(1234567));
  b.sep('-');
  b.line('CODE128:');
  b.align('center').code128('123456789012').align('left');
  b.finish();
  return b.build();
}
