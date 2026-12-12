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

  describe('POST /todos/clear-completed', () => {
    it('removes completed todos and keeps the open ones in order', async () => {
      await addTodo('a');
      await addTodo('b');
      await addTodo('c');
      await post('/todos/2/complete');

      const res = await post('/todos/clear-completed');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(await res.text()).toBe('{"removed":1}');

      const todos = await get('/todos');
      expect(await todos.json()).toEqual([
        { id: 1, title: 'a', done: false },
        { id: 3, title: 'c', done: false },
      ]);

      const stats = await get('/todos/stats');
      expect(await stats.text()).toBe('{"total":2,"open":2,"done":0}');
    });

    it('removes nothing from an empty list', async () => {
      const res = await post('/todos/clear-completed');
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('{"removed":0}');
    });

    it('removes every completed todo at once', async () => {
      await addTodo('a');
      await addTodo('b');
      await addTodo('c');
      await post('/todos/1/complete');
      await post('/todos/3/complete');

      const res = await post('/todos/clear-completed');
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('{"removed":2}');
    });

    it('is idempotent', async () => {
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');

      const first = await post('/todos/clear-completed');
      expect(await first.text()).toBe('{"removed":1}');

      const before = await (await get('/todos')).text();
      const beforeStats = await (await get('/todos/stats')).text();

      const second = await post('/todos/clear-completed');
      expect(second.status).toBe(200);
      expect(await second.text()).toBe('{"removed":0}');

      expect(await (await get('/todos')).text()).toBe(before);
      expect(await (await get('/todos/stats')).text()).toBe(beforeStats);
    });

    it('does not reuse the ids of removed todos', async () => {
      await addTodo('a');
      await addTodo('b');
      await addTodo('c');
      await post('/todos/1/complete');
      await post('/todos/3/complete');
      await post('/todos/clear-completed');

      const res = await post('/todos', { title: 'd' });
      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({ id: 4, title: 'd', done: false });
    });

    it('ignores the request body', async () => {
      const res = await fetch(`${baseUrl}/todos/clear-completed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: 'not-json',
      });
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('{"removed":0}');
    });

    it('keeps the existing 404 for other methods', async () => {
      const res = await get('/todos/clear-completed');
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');
    });

    it('keeps the existing 404 for the path with a trailing slash', async () => {
      const res = await post('/todos/clear-completed/');
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');
    });

    it('does not change the existing routes', async () => {
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');

      expect(await (await get('/todos')).text()).toBe(
        '[{"id":1,"title":"a","done":true},{"id":2,"title":"b","done":false}]',
      );
      expect(await (await get('/todos?filter=open')).text()).toBe(
        '[{"id":2,"title":"b","done":false}]',
      );
      expect(await (await get('/todos?filter=done')).text()).toBe(
        '[{"id":1,"title":"a","done":true}]',
      );
      expect(await (await get('/todos/stats')).text()).toBe('{"total":2,"open":1,"done":1}');

      const created = await post('/todos', { title: 'c' });
      expect(created.status).toBe(201);
      expect(await created.json()).toEqual({ id: 3, title: 'c', done: false });

      const completed = await post('/todos/2/complete');
      expect(completed.status).toBe(200);
      expect(await completed.json()).toEqual({ ok: true });

      const unknown = await post('/todos/999/complete');
      expect(unknown.status).toBe(400);
      expect(await unknown.text()).toBe('{"error":"todo 999 not found"}');
    });
  });
});
