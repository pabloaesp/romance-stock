// Generador Code 128 (Code Set B) puro, sin DOM. Devuelve módulos o SVG.
// Se usa para mostrar en pantalla los códigos de configuración del escáner.

// Anchos barra/espacio de los símbolos 0..106 (106 = STOP, 7 elementos).
const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'
];
const START_B = 104;
const STOP = 106;

/** Valores de símbolo (start, datos, checksum, stop) para texto ASCII 32..127. */
export function code128Values(text) {
  const s = String(text);
  if (!s.length) throw new Error('Texto vacío');
  const values = [START_B];
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c < 32 || c > 127) throw new Error(`Carácter no soportado en Code 128 B: ${JSON.stringify(ch)}`);
    values.push(c - 32);
  }
  let sum = values[0];
  for (let i = 1; i < values.length; i++) sum += values[i] * i;
  values.push(sum % 103, STOP);
  return values;
}

/** Cadena de módulos '1' (barra) / '0' (espacio), sin zona de silencio. */
export function code128Modules(text) {
  let out = '';
  for (const v of code128Values(text)) {
    const p = PATTERNS[v];
    for (let i = 0; i < p.length; i++) out += (i % 2 === 0 ? '1' : '0').repeat(Number(p[i]));
  }
  return out;
}

/** SVG con fondo blanco y zona de silencio. module = ancho de módulo en px. */
export function code128Svg(text, { module = 2, height = 56, quiet = 10, title = '' } = {}) {
  const mods = code128Modules(text);
  const w = (mods.length + quiet * 2) * module;
  let rects = '';
  let i = 0;
  while (i < mods.length) {
    if (mods[i] === '1') {
      let j = i;
      while (j < mods.length && mods[j] === '1') j++;
      rects += `<rect x="${(i + quiet) * module}" y="0" width="${(j - i) * module}" height="${height}"/>`;
      i = j;
    } else i++;
  }
  const t = title ? `<title>${String(title).replace(/[<&>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</title>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${height}" width="${w}" height="${height}" role="img" shape-rendering="crispEdges">${t}<rect width="${w}" height="${height}" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
}
