import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createScanBuffer, startScanner, onRawKey } from '../js/scanner.js';

function setup(opts = {}) {
  const scans = [];
  const buf = createScanBuffer({ onScan: (code, info) => scans.push({ code, ...info }), ...opts });
  return { buf, scans };
}

/** Alimenta una cadena con un gap fijo; devuelve el timestamp final. */
function type(buf, str, start, gap) {
  let t = start;
  for (const ch of str) {
    buf.feed(ch, t);
    t += gap;
  }
  return t - gap;
}

test('ráfaga rápida + Enter → scan', () => {
  const { buf, scans } = setup();
  const last = type(buf, '7791234567890', 1000, 10);
  const res = buf.feed('Enter', last + 8);
  assert.equal(res.type, 'scan');
  assert.deepEqual(scans, [{ code: '7791234567890', terminator: 'Enter', durationMs: 128 }]);
  assert.equal(buf.length, 0);
});

test('terminador Tab', () => {
  const { buf, scans } = setup();
  const last = type(buf, 'ABC-123', 0, 5);
  buf.feed('Tab', last + 5);
  assert.equal(scans.length, 1);
  assert.equal(scans[0].code, 'ABC-123');
  assert.equal(scans[0].terminator, 'Tab');
});

test('tipeo humano lento + Enter → no es scan', () => {
  const { buf, scans } = setup();
  const last = type(buf, '12345', 0, 150);
  const res = buf.feed('Enter', last + 150);
  assert.equal(res.type, 'pass');
  assert.equal(scans.length, 0);
});

test('humano tipeando lento y luego rápido solo al final (2 chars) → no es scan', () => {
  const { buf, scans } = setup();
  buf.feed('a', 0);
  buf.feed('b', 200);
  buf.feed('c', 230); // solo "bc" es ráfaga, < minLength
  buf.feed('Enter', 260);
  assert.equal(scans.length, 0);
});

test('un gap largo reinicia el buffer: solo la parte rápida cuenta', () => {
  const { buf, scans } = setup();
  buf.feed('x', 0); // humano
  const last = type(buf, '998877', 500, 12); // escáner
  buf.feed('Enter', last + 10);
  assert.equal(scans[0].code, '998877');
});

test('timeout sin terminador → scan con terminator "none"', () => {
  const { buf, scans } = setup();
  const last = type(buf, '4006381333931', 0, 8);
  assert.equal(buf.tick(last + 50), null); // todavía no
  const res = buf.tick(last + 120);
  assert.equal(res.type, 'scan');
  assert.deepEqual(scans, [{ code: '4006381333931', terminator: 'none', durationMs: 96 }]);
});

test('timeout con menos de minLength chars → descarta sin emitir', () => {
  const { buf, scans } = setup();
  type(buf, 'ab', 0, 10);
  assert.equal(buf.tick(500), null);
  assert.equal(scans.length, 0);
  assert.equal(buf.length, 0);
});

test('Enter tardío (después del timeout) no completa el scan', () => {
  const { buf, scans } = setup();
  const last = type(buf, '12345', 0, 10);
  assert.equal(buf.feed('Enter', last + 500).type, 'pass');
  assert.equal(scans.length, 0);
});

test('modificadores (Shift, etc.) se ignoran y no rompen la ráfaga', () => {
  const { buf, scans } = setup();
  let t = 0;
  for (const k of ['Shift', 'A', 'Shift', 'B', 'CapsLock', '1', 'Control', '2']) {
    const r = buf.feed(k, t);
    if (k.length > 1) assert.equal(r.type, 'ignore');
    t += 10;
  }
  buf.feed('Enter', t);
  assert.equal(scans[0].code, 'AB12');
});

test('teclas no imprimibles (Backspace) rompen la ráfaga', () => {
  const { buf, scans } = setup();
  type(buf, '123', 0, 10);
  assert.equal(buf.feed('Backspace', 35).type, 'pass');
  buf.feed('Enter', 40);
  assert.equal(scans.length, 0);
});

test('minLength configurable y burst flag', () => {
  const { buf, scans } = setup({ minLength: 5 });
  assert.equal(buf.feed('1', 0).burst, false);
  assert.equal(buf.feed('2', 10).burst, true);
  buf.feed('3', 20);
  buf.feed('Enter', 30);
  assert.equal(scans.length, 0);
});

test('maxGapMs configurable', () => {
  const { buf, scans } = setup({ maxGapMs: 100 });
  const last = type(buf, '55555', 0, 90);
  buf.feed('Enter', last + 20);
  assert.equal(scans.length, 1);
});

test('dos escaneos seguidos', () => {
  const { buf, scans } = setup();
  let last = type(buf, '111', 0, 10);
  buf.feed('Enter', last + 5);
  last = type(buf, '222', last + 300, 10);
  buf.feed('Enter', last + 5);
  assert.deepEqual(scans.map((s) => s.code), ['111', '222']);
});

test('startScanner/onRawKey no fallan sin document (Node)', () => {
  const stop = startScanner({ onScan() {} });
  assert.equal(typeof stop, 'function');
  stop();
  const unsub = onRawKey(() => {});
  assert.equal(typeof unsub, 'function');
  unsub();
});

// --- startScanner con un DOM mínimo simulado ----------------------------------

function fakeDom() {
  const handlers = [];
  class FakeElement extends EventTarget {}
  const input = Object.assign(new FakeElement(), {
    tagName: 'INPUT', type: 'text', value: '', dataset: {}, selectionStart: 0,
    setSelectionRange(a) { this.selectionStart = a; },
  });
  const scanInput = Object.assign(new FakeElement(), { tagName: 'INPUT', type: 'text', value: '', dataset: { scan: 'true' } });
  const body = Object.assign(new FakeElement(), { tagName: 'BODY', dataset: {} });
  const doc = {
    activeElement: body,
    addEventListener: (t, h) => handlers.push(h),
    removeEventListener: (t, h) => handlers.splice(handlers.indexOf(h), 1),
  };
  const press = (target, key) => {
    const ev = { key, target, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
    for (const h of [...handlers]) h(ev);
    // Emula el navegador: un carácter no cancelado entra al input.
    if (!ev.prevented && key.length === 1 && target.tagName === 'INPUT') {
      target.value += key;
      target.selectionStart = target.value.length;
    }
    return ev;
  };
  return { FakeElement, input, scanInput, body, doc, handlers, press };
}

async function withDom(fn) {
  const dom = fakeDom();
  const saved = { document: globalThis.document, Element: globalThis.Element };
  globalThis.document = dom.doc;
  globalThis.Element = dom.FakeElement;
  try { await fn(dom); } finally {
    globalThis.document = saved.document;
    globalThis.Element = saved.Element;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('startScanner: scan fuera de inputs → onScan y Enter cancelado', () => withDom(({ body, press, handlers }) => {
  const scans = [];
  const stop = startScanner({ onScan: (c, i) => scans.push([c, i.terminator]) });
  for (const ch of '12345678') press(body, ch);
  const ev = press(body, 'Enter');
  assert.deepEqual(scans, [['12345678', 'Enter']]);
  assert.ok(ev.prevented && ev.stopped);
  stop();
  assert.equal(handlers.length, 0);
}));

test('startScanner: scan en input normal → se quita el código del input', () => withDom(({ input, press }) => {
  const scans = [];
  let inputEvents = 0;
  input.addEventListener('input', () => inputEvents++);
  input.value = 'hola ';
  input.selectionStart = input.value.length;
  const stop = startScanner({ onScan: (c) => scans.push(c) });
  for (const ch of 'ABC123') press(input, ch);
  assert.equal(input.value, 'hola ABC123');
  const ev = press(input, 'Enter');
  assert.ok(ev.prevented);
  assert.equal(input.value, 'hola ');
  assert.equal(inputEvents, 1);
  assert.deepEqual(scans, ['ABC123']);
  stop();
}));

test('startScanner: tipeo humano lento en input → no interfiere', () => withDom(async ({ input, press }) => {
  const scans = [];
  const stop = startScanner({ onScan: (c) => scans.push(c) });
  for (const ch of 'abc') { press(input, ch); await sleep(80); }
  const ev = press(input, 'Enter');
  assert.equal(ev.prevented, false);
  assert.equal(input.value, 'abc');
  assert.equal(scans.length, 0);
  stop();
}));

test('startScanner: input data-scan="true" → no emite onScan ni cancela Enter', () => withDom(({ scanInput, press }) => {
  const scans = [];
  const stop = startScanner({ onScan: (c) => scans.push(c) });
  for (const ch of '7790001') press(scanInput, ch);
  const ev = press(scanInput, 'Enter');
  assert.equal(ev.prevented, false);
  assert.equal(scanInput.value, '7790001');
  assert.equal(scans.length, 0);
  stop();
}));

test('startScanner: sin terminador → emite por timeout', () => withDom(async ({ body, press }) => {
  const scans = [];
  const stop = startScanner({ onScan: (c, i) => scans.push([c, i.terminator]) });
  for (const ch of '55501') press(body, ch);
  await sleep(200);
  assert.deepEqual(scans, [['55501', 'none']]);
  stop();
}));
