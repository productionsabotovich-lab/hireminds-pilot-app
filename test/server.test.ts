// HTTP-поведение маршрутов. Состояние `state` — переменная модуля src/server.ts,
// поэтому перед каждым кейсом реестр модулей сбрасывается и модуль импортируется заново.
import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('server routes', () => {
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    vi.resetModules();
    const { handle } = await import('../src/server.js');
    server = createServer(handle);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('server address is not available');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  async function get(path: string): Promise<Response> {
    return fetch(`${baseUrl}${path}`);
  }

  async function post(path: string, body?: unknown): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function addTodo(title: string): Promise<void> {
    const res = await post('/todos', { title });
    expect(res.status).toBe(201);
  }

  describe('GET /todos/stats', () => {
    it('returns zero counters for an empty list', async () => {
      const res = await get('/todos/stats');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(await res.text()).toBe('{"total":0,"open":0,"done":0}');
    });

    it('reflects the current state of the list', async () => {
      await addTodo('Купить хлеб');
      await addTodo('Позвонить врачу');
      const completed = await post('/todos/1/complete');
      expect(completed.status).toBe(200);

      const res = await get('/todos/stats');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ total: 2, open: 1, done: 1 });
    });

    it('keeps total equal to open plus done', async () => {
      await addTodo('a');
      await addTodo('b');
      await addTodo('c');
      await post('/todos/2/complete');

      const stats = (await (await get('/todos/stats')).json()) as {
        total: number;
        open: number;
        done: number;
      };
      expect(stats.total).toBe(stats.open + stats.done);
      expect(Object.keys(stats).sort()).toEqual(['done', 'open', 'total']);
    });

    it('does not change the todos', async () => {
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');

      const before = await (await get('/todos')).text();
      const first = await (await get('/todos/stats')).text();
      const second = await (await get('/todos/stats')).text();
      const after = await (await get('/todos')).text();

      expect(after).toBe(before);
      expect(second).toBe(first);
      expect(first).toBe('{"total":2,"open":1,"done":1}');
    });

    it('ignores query parameters', async () => {
      await addTodo('a');
      await post('/todos/1/complete');

      const plain = await (await get('/todos/stats')).text();
      const filtered = await (await get('/todos/stats?filter=open')).text();
      expect(filtered).toBe(plain);
      expect(filtered).toBe('{"total":1,"open":0,"done":1}');
    });

    it('keeps the existing 404 for non-GET methods', async () => {
      const res = await post('/todos/stats');
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');
    });
  });

  describe('existing routes', () => {
    it('lists todos and filters them by state', async () => {
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');

      const all = await get('/todos');
      expect(all.status).toBe(200);
      expect(await all.json()).toEqual([
        { id: 1, title: 'a', done: true },
        { id: 2, title: 'b', done: false },
      ]);

      const open = await get('/todos?filter=open');
      expect(open.status).toBe(200);
      expect(await open.json()).toEqual([{ id: 2, title: 'b', done: false }]);

      const done = await get('/todos?filter=done');
      expect(done.status).toBe(200);
      expect(await done.json()).toEqual([{ id: 1, title: 'a', done: true }]);
    });

    it('adds a todo and completes it', async () => {
      const created = await post('/todos', { title: 'a' });
      expect(created.status).toBe(201);
      expect(await created.json()).toEqual({ id: 1, title: 'a', done: false });

      const completed = await post('/todos/1/complete');
      expect(completed.status).toBe(200);
      expect(await completed.json()).toEqual({ ok: true });
    });

    it('keeps the existing 404 for unknown paths', async () => {
      const res = await get('/todos/stats/');
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');
    });
  });

  describe('bulk complete', () => {
    // Три дела: первое и третье открыты, второе выполнено.
    async function threeTodosWithSecondDone(): Promise<void> {
      await post('/todos', { title: 'a' });
      await post('/todos', { title: 'b' });
      await post('/todos', { title: 'c' });
      await post('/todos/2/complete');
    }

    it('previews the changes without touching the state', async () => {
      await threeTodosWithSecondDone();

      const res = await post('/todos/bulk-complete/preview', { ids: [1, 2, 999, 1] });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(await res.text()).toBe('{"toComplete":[1],"alreadyDone":[2],"missing":[999]}');

      expect(await (await get('/todos/stats')).text()).toBe('{"total":3,"open":2,"done":1}');
      expect(await (await get('/todos')).text()).toBe(
        '[{"id":1,"title":"a","done":false},{"id":2,"title":"b","done":true},{"id":3,"title":"c","done":false}]',
      );
    });

    it('always returns the three keys of the preview', async () => {
      await post('/todos', { title: 'a' });

      const res = await post('/todos/bulk-complete/preview', { ids: [1] });
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('{"toComplete":[1],"alreadyDone":[],"missing":[]}');
    });

    it('does not complete anything when an id is missing', async () => {
      await threeTodosWithSecondDone();
      const before = await (await get('/todos')).text();

      const res = await post('/todos/bulk-complete', { ids: [1, 2, 999, 1] });
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"missing":[999]}');

      expect(await (await get('/todos')).text()).toBe(before);
      expect(await (await get('/todos/stats')).text()).toBe('{"total":3,"open":2,"done":1}');
      const todos = (await (await get('/todos')).json()) as { id: number; done: boolean }[];
      expect(todos.find((t) => t.id === 1)?.done).toBe(false);
    });

    it('completes the open todos of the set', async () => {
      await threeTodosWithSecondDone();

      const res = await post('/todos/bulk-complete', { ids: [1, 2, 1] });
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('{"completed":[1],"alreadyDone":[2]}');

      expect(await (await get('/todos/stats')).text()).toBe('{"total":3,"open":1,"done":2}');
      const todos = (await (await get('/todos')).json()) as { id: number; done: boolean }[];
      expect(todos.find((t) => t.id === 1)?.done).toBe(true);
      expect(todos.find((t) => t.id === 3)?.done).toBe(false);
    });

    it('completes nothing when the same set is sent again', async () => {
      await threeTodosWithSecondDone();
      await post('/todos/bulk-complete', { ids: [1, 2, 1] });

      const res = await post('/todos/bulk-complete', { ids: [1, 2, 1] });
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('{"completed":[],"alreadyDone":[1,2]}');

      expect(await (await get('/todos/stats')).text()).toBe('{"total":3,"open":1,"done":2}');
    });

    it('rejects an invalid ids format with 400 on both routes', async () => {
      const bodies = [{}, { ids: [] }, { ids: '1' }, { ids: ['1'] }, { ids: [0] }, { ids: [-1] }, { ids: [1.5] }];

      for (const body of bodies) {
        for (const path of ['/todos/bulk-complete/preview', '/todos/bulk-complete']) {
          const res = await post(path, body);
          expect(res.status, `${path} ${JSON.stringify(body)}`).toBe(400);
          expect(Object.keys((await res.json()) as Record<string, unknown>)).toEqual(['error']);
        }
      }
    });

    it('does not change the state after a 400 response', async () => {
      await threeTodosWithSecondDone();
      const before = await (await get('/todos')).text();

      await post('/todos/bulk-complete/preview', { ids: [] });
      await post('/todos/bulk-complete', { ids: ['1'] });

      expect(await (await get('/todos')).text()).toBe(before);
      expect(await (await get('/todos/stats')).text()).toBe('{"total":3,"open":2,"done":1}');
    });

    it('keeps the existing 404 for other methods and paths', async () => {
      for (const path of ['/todos/bulk-complete', '/todos/bulk-complete/preview']) {
        const res = await get(path);
        expect(res.status).toBe(404);
        expect(await res.text()).toBe('{"error":"not found"}');
      }

      const withSlash = await post('/todos/bulk-complete/', { ids: [1] });
      expect(withSlash.status).toBe(404);
      expect(await withSlash.text()).toBe('{"error":"not found"}');
    });

    it('follows the acceptance scenario end to end', async () => {
      await threeTodosWithSecondDone();
      expect(await (await get('/todos/stats')).text()).toBe('{"total":3,"open":2,"done":1}');

      const preview = await post('/todos/bulk-complete/preview', { ids: [1, 2, 999, 1] });
      expect(preview.status).toBe(200);
      expect(await preview.text()).toBe('{"toComplete":[1],"alreadyDone":[2],"missing":[999]}');
      expect(await (await get('/todos/stats')).text()).toBe('{"total":3,"open":2,"done":1}');

      const missing = await post('/todos/bulk-complete', { ids: [1, 2, 999, 1] });
      expect(missing.status).toBe(404);
      expect(await missing.text()).toBe('{"missing":[999]}');
      expect(await (await get('/todos/stats')).text()).toBe('{"total":3,"open":2,"done":1}');

      const applied = await post('/todos/bulk-complete', { ids: [1, 2, 1] });
      expect(applied.status).toBe(200);
      expect(await applied.text()).toBe('{"completed":[1],"alreadyDone":[2]}');

      const repeated = await post('/todos/bulk-complete', { ids: [1, 2, 1] });
      expect(repeated.status).toBe(200);
      expect(await repeated.text()).toBe('{"completed":[],"alreadyDone":[1,2]}');

      expect(await (await get('/todos/stats')).text()).toBe('{"total":3,"open":1,"done":2}');
      const todos = (await (await get('/todos')).json()) as { id: number; done: boolean }[];
      expect(todos.find((t) => t.id === 3)?.done).toBe(false);
    });
  });
});
