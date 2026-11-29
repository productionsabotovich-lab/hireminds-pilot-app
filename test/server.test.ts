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


  async function remove(path: string): Promise<void> {
    const res = await fetch(baseUrl + path, { method: 'DELETE', body: 'ignored' });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(res.headers.get('content-type')).toBeNull();
    expect(res.headers.get('content-length')).toBeNull();
  }

  async function expectState(body: string, path = '/todo-state'): Promise<void> {
    const res = await get(path);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await res.text()).toBe(body);
  }

  describe('GET /todo-state', () => {
    it('returns exact zero counters for a fresh list', async () => {
      await expectState('{"open":0,"done":0}');
    });

    it('reflects additions and completion without counting completion twice', async () => {
      await addTodo('a');
      await expectState('{"open":1,"done":0}');
      await addTodo('b');
      expect((await post('/todos/2/complete')).status).toBe(200);
      await expectState('{"open":1,"done":1}');
      await post('/todos/2/complete');
      await expectState('{"open":1,"done":1}');
      await post('/todos/1/complete');
      await expectState('{"open":0,"done":2}');
    });

    it('preserves todos and ids, ignores queries and agrees with stats', async () => {
      await addTodo('a'); await addTodo('b');
      await post('/todos/2/complete');
      const before = await (await get('/todos')).text();
      await expectState('{"open":1,"done":1}');
      await expectState('{"open":1,"done":1}');
      await expectState('{"open":1,"done":1}', '/todo-state?filter=open&unknown=x');
      expect(await (await get('/todos')).text()).toBe(before);
      expect(await (await get('/todos/stats')).text()).toBe('{"total":2,"open":1,"done":1}');
      expect(await (await post('/todos', { title: 'c' })).json()).toEqual({ id: 3, title: 'c', done: false });
    });

    it('keeps 404 for a trailing slash and other methods', async () => {
      for (const res of [await get('/todo-state/'), await post('/todo-state')]) {
        expect(res.status).toBe(404);
        expect(await res.text()).toBe('{"error":"not found"}');
      }
    });

    it('returns zeros immediately after deleting the last todo', async () => {
      await addTodo('last');
      await remove('/todos/1');
      await expectState('{"open":0,"done":0}');
    });

    it('transitions from a nonempty mixed list to an empty list', async () => {
      await addTodo('open'); await addTodo('done');
      await post('/todos/2/complete');
      await expectState('{"open":1,"done":1}');
      await remove('/todos/1');
      await expectState('{"open":0,"done":1}');
      await remove('/todos/2');
      await expectState('{"open":0,"done":0}');
      expect(await (await get('/todos')).text()).toBe('[]');
      expect(await (await get('/todos/stats')).text()).toBe('{"total":0,"open":0,"done":0}');
    });
  });

  describe('DELETE /todos/:id', () => {
    it('ignores query and body, accepts leading zeros and never reuses ids', async () => {
      await addTodo('a');
      await remove('/todos/001?filter=open');
      expect(await (await get('/todos')).text()).toBe('[]');
      expect(await (await get('/todos/stats')).text()).toBe('{"total":0,"open":0,"done":0}');
      expect(await (await post('/todos', { title: 'b' })).json()).toEqual({ id: 2, title: 'b', done: false });
    });

    it('keeps unknown ids, repeated deletion and invalid routes at 404 without mutation', async () => {
      await addTodo('a'); await addTodo('b');
      await remove('/todos/1');
      const before = await (await get('/todos')).text();
      for (const [method, path] of [
        ['DELETE', '/todos/1'], ['DELETE', '/todos/999'], ['DELETE', '/todos'],
        ['DELETE', '/todos/abc'], ['DELETE', '/todos/-1'], ['DELETE', '/todos/'],
        ['DELETE', '/todos/2/complete'], ['PUT', '/todos/2'], ['PATCH', '/todos/2'],
        ['POST', '/todos/2'], ['OPTIONS', '/todos/2'],
      ]) {
        const res = await fetch(baseUrl + path, { method });
        expect(res.status).toBe(404);
        expect(await res.text()).toBe('{"error":"not found"}');
      }
      expect(await (await get('/todos')).text()).toBe(before);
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
