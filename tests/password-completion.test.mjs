import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../core/api.js', import.meta.url), 'utf8');
const email = 'employee@example.test';
function apiContext(rows) {
  return vm.createContext({
    SB: 'https://auth.example.test', KEY: 'public-test-key', Response,
    sessionStorage: { getItem: () => 'synthetic-token' },
    fetch: async (url, init) => {
      const parsed = new URL(url);
      assert.equal(init.method, 'PATCH');
      assert.equal(parsed.searchParams.get('email'), `eq.${email}`);
      // Model production column grants: RETURNING * is forbidden.
      const columns = parsed.searchParams.get('select')?.split(',') || ['*'];
      if (columns.some(column => !['email', 'must_change_password'].includes(column))) {
        return Response.json({ code: '42501', message: 'permission denied for table app_user_access' }, { status: 403 });
      }
      assert.equal(init.headers.Prefer, 'return=representation');
      assert.equal(JSON.parse(init.body).must_change_password, false);
      return Response.json(rows);
    },
  });
}

test('password completion works with column-level grants', async () => {
  const context = apiContext([{ email, must_change_password: false }]);
  vm.runInContext(source, context);
  const result = await context.markPasswordChanged(email);
  assert.equal(result[0].must_change_password, false);
});

test('no matched profile or unchanged flag cannot appear successful', async () => {
  for (const rows of [[], [{ email, must_change_password: true }], [{ email: 'other@example.test', must_change_password: false }]]) {
    const context = apiContext(rows);
    vm.runInContext(source, context);
    await assert.rejects(context.markPasswordChanged(email), /帳號狀態尚未同步/);
  }
});
