import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectiveQuestions, toCollectiveCsv } from '../src/admin.ts';

test('the collective CSV holds no email, note, id or time', () => {
  assert.ok(!collectiveQuestions().some((q) => q.type === 'email'));
  const csv = toCollectiveCsv([{ answers_json: JSON.stringify({ email: 'secret@example.com', emirat: 'Dubai', problemi: '=1+1' }) }]);
  assert.ok(!csv.includes('secret@example.com'));
  assert.ok(!/Beleška|Vreme|ID/.test(csv.split('\r\n')[0]!));
  assert.ok(csv.includes('"Dubai"'));
  assert.ok(csv.includes(`"'=1+1"`));
});
