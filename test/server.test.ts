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

  async function del(path: string, body?: unknown): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      method: 'DELETE',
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

  describe('DELETE /todos/:id', () => {
    it('deletes an existing todo and returns it', async () => {
      await addTodo('Купить хлеб');
      const listed = (await (await get('/todos')).json()) as { id: number; title: string; done: boolean }[];

      const res = await del('/todos/1');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(await res.text()).toBe('{"id":1,"title":"Купить хлеб","done":false}');
      expect(await (await get('/todos')).json()).toEqual([]);
      expect(listed).toEqual([{ id: 1, title: 'Купить хлеб', done: false }]);
    });

    it('returns a completed todo with its actual state', async () => {
      await addTodo('a');
      await post('/todos/1/complete');

      const res = await del('/todos/1');
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('{"id":1,"title":"a","done":true}');
    });

    it('removes the todo from the list and from the stats', async () => {
      await addTodo('a');
      await addTodo('b');
      await addTodo('c');
      await post('/todos/2/complete');

      const before = (await (await get('/todos')).json()) as { id: number; title: string; done: boolean }[];
      const res = await del('/todos/1');
      expect(res.status).toBe(200);

      expect(await (await get('/todos')).json()).toEqual([before[1], before[2]]);
      expect(await (await get('/todos?filter=open')).json()).toEqual([before[2]]);
      expect(await (await get('/todos?filter=done')).json()).toEqual([before[1]]);

      const stats = (await (await get('/todos/stats')).json()) as {
        total: number;
        open: number;
        done: number;
      };
      expect(stats).toEqual({ total: 2, open: 1, done: 1 });
      expect(stats.total).toBe(stats.open + stats.done);
    });

    it('does not change the other todos', async () => {
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');

      const before = await (await get('/todos')).text();
      await del('/todos/2');
      const after = await (await get('/todos')).text();

      expect(after).toBe(JSON.stringify([{ id: 1, title: 'a', done: true }]));
      expect(after).not.toBe(before);
    });

    it('returns 404 for a repeated deletion', async () => {
      await addTodo('a');
      expect((await del('/todos/1')).status).toBe(200);

      const res = await del('/todos/1');
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');
    });

    it('returns 404 for an unknown id', async () => {
      await addTodo('a');
      const res = await del('/todos/999');
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');
    });

    it('returns 404 on an empty list', async () => {
      const res = await del('/todos/1');
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');
    });

    it('returns 404 for a non-numeric or non-positive id', async () => {
      await addTodo('a');
      for (const path of ['/todos/abc', '/todos/0', '/todos/-1', '/todos/1.5']) {
        const res = await del(path);
        expect(res.status).toBe(404);
        expect(await res.text()).toBe('{"error":"not found"}');
      }
    });

    it('rejects leading zeros even when such a todo exists', async () => {
      for (let i = 0; i < 7; i += 1) await addTodo(`t${i}`);

      for (const path of ['/todos/007', '/todos/01', '/todos/00']) {
        const res = await del(path);
        expect(res.status).toBe(404);
        expect(await res.text()).toBe('{"error":"not found"}');
      }

      const listed = (await (await get('/todos')).json()) as { id: number }[];
      expect(listed.map((t) => t.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    });

    it('deletes a todo with a multi-digit id', async () => {
      for (let i = 0; i < 10; i += 1) await addTodo(`t${i}`);

      const res = await del('/todos/10');
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('{"id":10,"title":"t9","done":false}');
    });

    it('returns 404 for invalid paths', async () => {
      await addTodo('a');
      for (const path of ['/todos', '/todos/1/complete', '/todos/1/', '/todos/']) {
        const res = await del(path);
        expect(res.status).toBe(404);
        expect(await res.text()).toBe('{"error":"not found"}');
      }
    });

    it('keeps the existing 404 for other methods', async () => {
      const res = await post('/todos/1');
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');
    });

    it('ignores query parameters and the request body', async () => {
      await addTodo('a');
      const withQuery = await del('/todos/1?filter=open');
      expect(withQuery.status).toBe(200);
      expect(await withQuery.text()).toBe('{"id":1,"title":"a","done":false}');

      await addTodo('b');
      const withBody = await del('/todos/2', { ignored: true });
      expect(withBody.status).toBe(200);
      expect(await withBody.text()).toBe('{"id":2,"title":"b","done":false}');
    });

    it('does not reuse the deleted id', async () => {
      await addTodo('a');
      await del('/todos/1');

      const created = await post('/todos', { title: 'b' });
      expect(created.status).toBe(201);
      expect(await created.json()).toEqual({ id: 2, title: 'b', done: false });
    });

    it('keeps the behaviour of the existing routes', async () => {
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');

      expect(await (await get('/todos')).text()).toBe(
        JSON.stringify([
          { id: 1, title: 'a', done: true },
          { id: 2, title: 'b', done: false },
        ]),
      );
      expect(await (await get('/todos/stats')).text()).toBe('{"total":2,"open":1,"done":1}');

      const unknown = await post('/todos/999/complete');
      expect(unknown.status).toBe(400);
      expect(await unknown.text()).toBe('{"error":"todo 999 not found"}');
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
