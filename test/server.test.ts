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

  describe('GET /service-version', () => {
    it('returns the constant service and numeric API version', async () => {
      const res = await get('/service-version');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
      const body = await res.json();
      expect(body).toEqual({ service: 'todo-api', apiVersion: 1 });
      expect(Object.keys(body).sort()).toEqual(['apiVersion', 'service']);
    });

    it('returns the same response for empty, populated and mixed lists', async () => {
      const empty = await (await get('/service-version')).text();
      await addTodo('a');
      await addTodo('b');
      expect(await (await get('/service-version')).text()).toBe(empty);
      await post('/todos/1/complete');
      expect(await (await get('/service-version')).text()).toBe(empty);
      expect(await (await get('/service-version')).text()).toBe(empty);
    });

    it('preserves todos and the next id across repeated reads and query parameters', async () => {
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');
      const before = await get('/todos');
      const beforeBody = await before.text();
      for (const path of ['/service-version', '/service-version', '/service-version?client=unknown']) {
        expect((await get(path)).status).toBe(200);
      }
      const after = await get('/todos');
      expect(after.status).toBe(before.status);
      expect(after.headers.get('content-type')).toBe(before.headers.get('content-type'));
      expect(await after.text()).toBe(beforeBody);
      const created = await post('/todos', { title: 'c' });
      expect(created.status).toBe(201);
      expect(await created.json()).toEqual({ id: 3, title: 'c', done: false });
    });

    it('preserves the empty list and all existing todo filters', async () => {
      const empty = await get('/todos');
      expect(empty.status).toBe(200);
      expect(empty.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(await empty.text()).toBe('[]');
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');
      await get('/service-version');
      const all = [{ id: 1, title: 'a', done: true }, { id: 2, title: 'b', done: false }];
      for (const [query, expected] of [
        ['', all], ['?filter=all', all], ['?filter=unknown', all],
        ['?filter=open', [all[1]]], ['?filter=done', [all[0]]],
      ] as const) {
        const res = await get(`/todos${query}`);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
        expect(await res.json()).toEqual(expected);
      }
    });

    it('ignores query parameters', async () => {
      const plain = await (await get('/service-version')).text();
      for (const query of ['filter=open', 'client=web', 'client=', 'client=unknown&version=2', 'filter=weird', 'filter=open&client=unknown']) {
        const res = await get(`/service-version?${query}`);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
        expect(await res.text()).toBe(plain);
      }
    });

    it('ignores an unknown query parameter', async () => {
      const plain = await get('/service-version');
      expect(plain.status).toBe(200);
      const plainBody = await plain.text();

      const res = await get('/service-version?client=unknown');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(await res.text()).toBe(plainBody);
      expect(plainBody).toBe('{"service":"todo-api","apiVersion":1}');

      const unknown = (await (await get('/service-version?client=unknown')).json()) as Record<
        string,
        unknown
      >;
      expect(unknown).toEqual({ service: 'todo-api', apiVersion: 1 });
      expect(Object.keys(unknown).sort()).toEqual(['apiVersion', 'service']);
    });

    it('keeps the existing 404 for other methods and paths', async () => {
      for (const res of [await post('/service-version'), await get('/service-version/'), await get('/?filter=open')]) {
        expect(res.status).toBe(404);
        expect(await res.text()).toBe('{"error":"not found"}');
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
