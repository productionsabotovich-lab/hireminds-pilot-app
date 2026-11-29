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

  describe('GET /api-version', () => {
    async function version(path = '/api-version') {
      const res = await get(path);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toMatch(/^application\/json(?:;|$)/);
      const body = await res.json();
      expect(body).toEqual({ version: 1 });
      expect(Object.keys(body)).toEqual(['version']);
      expect(typeof body.version).toBe('number');
      return body;
    }

    it('returns the constant version for empty, populated and mixed lists', async () => {
      const empty = await version();
      await addTodo('a');
      await addTodo('b');
      expect(await version()).toEqual(empty);
      await post('/todos/1/complete');
      expect(await version()).toEqual(empty);
      expect(await version()).toEqual(empty);
    });

    it('returns the same numeric version for ?client=web without changing todos', async () => {
      await addTodo('a');
      await post('/todos/1/complete');
      const before = await (await get('/todos')).json();
      expect(await version('/api-version?client=web')).toEqual(await version());
      expect(await (await get('/todos')).json()).toEqual(before);
      const created = await post('/todos', { title: 'b' });
      expect(created.status).toBe(201);
      expect(await created.json()).toEqual({ id: 2, title: 'b', done: false });
    });

    it.each(['?filter=open', '?client=', '?client=web&client=mobile', '?unknown=value'])(
      'ignores query parameters %s and preserves todos and the next id', async (query) => {
        await addTodo('a');
        const before = await (await get('/todos')).json();
        await version(`/api-version${query}`);
        expect(await (await get('/todos')).json()).toEqual(before);
        const created = await post('/todos', { title: 'b' });
        expect(created.status).toBe(201);
        expect(await created.json()).toEqual({ id: 2, title: 'b', done: false });
      },
    );

    it('preserves todos, filters, stats and the next id after repeated requests', async () => {
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');
      const todos = [
        { id: 1, title: 'a', done: true },
        { id: 2, title: 'b', done: false },
      ];
      const before = await (await get('/todos')).json();
      await version();
      await version();
      for (const [query, expected] of [
        ['', todos], ['?filter=all', todos], ['?filter=unknown', todos],
        ['?filter=open', [todos[1]]], ['?filter=done', [todos[0]]],
      ] as const) {
        const res = await get(`/todos${query}`);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(expected);
      }
      expect(await (await get('/todos')).json()).toEqual(before);
      const stats = await get('/todos/stats');
      expect(stats.status).toBe(200);
      expect(await stats.json()).toEqual({ total: 2, open: 1, done: 1 });
      const created = await post('/todos', { title: 'c' });
      expect(created.status).toBe(201);
      expect(await created.json()).toEqual({ id: 3, title: 'c', done: false });
    });

    it('keeps the existing 404 for other methods and unknown paths', async () => {
      for (const res of [await post('/api-version'), await get('/api-version/'), await get('/?client=web')]) {
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: 'not found' });
      }
    });
  });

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
});
