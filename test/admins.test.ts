import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeAdminEmail } from '../src/admins.ts';

test('admin emails are exact, lower-cased plain addresses', () => {
  assert.equal(normalizeAdminEmail('  Milena.Tri.Mitic@Gmail.com '), 'milena.tri.mitic@gmail.com');
  assert.equal(normalizeAdminEmail('a+b@sub.example.org'), 'a+b@sub.example.org');
  for (const bad of ['', 'x', '@example.com', 'a@b', '*@example.com', 'a@*.com', 'a b@example.com', 'a@example.com,b@example.com', 42, null, 'a'.repeat(250) + '@example.com']) {
    assert.equal(normalizeAdminEmail(bad), null, String(bad));
  }
});
