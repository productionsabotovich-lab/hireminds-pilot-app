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
    async function snapshot(path: string) {
      const res = await get(path);
      return { status: res.status, contentType: res.headers.get('content-type'), body: await res.text() };
    }

    const expected = {
      status: 200,
      contentType: 'application/json; charset=utf-8',
      body: '{"service":"todo-api","apiVersion":1}',
    };

    it('returns the constant service and numeric API version for an empty list', async () => {
      const res = await snapshot('/service-version');
      expect(res).toEqual(expected);
      const body = JSON.parse(res.body);
      expect(body).toEqual({ service: 'todo-api', apiVersion: 1 });
      expect(Object.keys(body).sort()).toEqual(['apiVersion', 'service']);
      expect(typeof body.service).toBe('string');
      expect(typeof body.apiVersion).toBe('number');
    });

    it('stays constant for populated and mixed lists without changing todos or IDs', async () => {
      await addTodo('a');
      await addTodo('b');
      expect(await snapshot('/service-version')).toEqual(expected);
      const completed = await post('/todos/1/complete');
      expect(completed.status).toBe(200);
      expect(await completed.json()).toEqual({ ok: true });
      const before = await snapshot('/todos');
      for (const path of ['/service-version', '/service-version', '/service-version?client=unknown']) {
        expect(await snapshot(path)).toEqual(expected);
      }
      expect(await snapshot('/todos')).toEqual(before);
      const next = await post('/todos', { title: 'c' });
      expect(next.status).toBe(201);
      expect(await next.json()).toEqual({ id: 3, title: 'c', done: false });
    });

    it('preserves the empty list and existing todo filters', async () => {
      expect(await snapshot('/todos')).toEqual({
        status: 200, contentType: 'application/json; charset=utf-8', body: '[]',
      });
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');
      await get('/service-version');
      const all = [{ id: 1, title: 'a', done: true }, { id: 2, title: 'b', done: false }];
      for (const [query, todos] of [
        ['', all], ['?filter=all', all], ['?filter=weird', all],
        ['?filter=open', [all[1]]], ['?filter=done', [all[0]]],
      ] as const) {
        const res = await get('/todos' + query);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
        expect(await res.json()).toEqual(todos);
      }
    });

    it('ignores query parameters', async () => {
      expect(await snapshot('/service-version?filter=open')).toEqual(expected);
    });

    it('ignores an unknown query parameter', async () => {
      const plain = await snapshot('/service-version');
      expect(plain).toEqual(expected);
      for (const query of [
        '?client=unknown', '?client=web', '?client=', '?client=unknown&version=2',
        '?filter=weird', '?filter=open&client=unknown',
      ]) {
        const unknown = await snapshot('/service-version' + query);
        expect(unknown).toEqual(plain);
        expect(Object.keys(JSON.parse(unknown.body)).sort()).toEqual(['apiVersion', 'service']);
      }
    });

    it('keeps the existing 404 for other methods and paths', async () => {
      for (const res of [await post('/service-version'), await get('/service-version/'), await get('/?filter=open')]) {
        expect(res.status).toBe(404);
        expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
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
