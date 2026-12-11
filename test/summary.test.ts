import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chunk, isPng, readPages } from '../src/summary.ts';

const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];

test('only a real PNG (signature + IHDR) is accepted', () => {
  const ok = new Uint8Array(64); ok.set(sig);
  assert.ok(isPng(ok));
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.ok(!isPng(svg));
  const noIhdr = ok.slice(); noIhdr[12] = 0x41; assert.ok(!isPng(noIhdr));
  assert.ok(!isPng(new Uint8Array(sig)));
});

test('chunks rebuild the exact bytes', () => {
  const b = new Uint8Array(1_200_000).map((_, i) => i & 255);
  const parts = chunk(b);
  assert.equal(parts.length, 3);
  assert.ok(parts.every((p) => p.length <= 512 * 1024));
  const back = new Uint8Array(b.length); let o = 0; for (const p of parts) { back.set(p, o); o += p.length; }
  assert.deepEqual(back, b);
});

test('the upload takes only PNG "page" files, 1 to 20', async () => {
  const png = new Uint8Array(64); png.set(sig);
  const req = (f: FormData) => new Request('https://x/', { method: 'POST', body: f });
  const one = new FormData(); one.append('page', new Blob([png]), 'a.png'); one.append('page', new Blob([png]), 'b.png');
  assert.equal((await readPages(req(one)))?.length, 2);
  const extra = new FormData(); extra.append('page', new Blob([png]), 'a.png'); extra.append('email', 'x@y.z');
  assert.equal(await readPages(req(extra)), null);
  const notPng = new FormData(); notPng.append('page', new Blob(['<svg/>']), 'a.png');
  assert.equal(await readPages(req(notPng)), null);
  const many = new FormData(); for (let i = 0; i < 21; i++) many.append('page', new Blob([png]), i + '.png');
  assert.equal(await readPages(req(many)), null);
  assert.equal(await readPages(new Request('https://x/', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: png })), null);
});
