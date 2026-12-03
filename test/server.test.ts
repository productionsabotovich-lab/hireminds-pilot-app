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

  async function patch(path: string, body?: unknown): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      method: 'PATCH',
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

  describe('PATCH /todos/:id', () => {
    it('renames a todo and keeps its id and status', async () => {
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');

      const res = await patch('/todos/1', { title: 'новый заголовок' });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(await res.json()).toEqual({ id: 1, title: 'новый заголовок', done: true });

      const done = await get('/todos?filter=done');
      expect(done.status).toBe(200);
      expect(await done.json()).toEqual([{ id: 1, title: 'новый заголовок', done: true }]);
    });

    it('trims the title', async () => {
      await addTodo('a');

      const res = await patch('/todos/1', { title: '  Купить хлеб  ' });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ id: 1, title: 'Купить хлеб', done: false });

      const list = await get('/todos');
      expect(await list.json()).toEqual([{ id: 1, title: 'Купить хлеб', done: false }]);
    });

    it('rejects an empty, missing or non-string title and keeps the state', async () => {
      await addTodo('a');
      await addTodo('b');
      const before = await (await get('/todos')).text();
      const statsBefore = await (await get('/todos/stats')).text();

      for (const body of [{ title: '' }, { title: '   ' }, {}, { title: 42 }, { title: null }, { title: { x: 1 } }]) {
        const res = await patch('/todos/1', body);
        expect(res.status).toBe(400);
        expect(await res.text()).toBe('{"error":"title is empty"}');
      }

      expect(await (await get('/todos')).text()).toBe(before);
      expect(await (await get('/todos/stats')).text()).toBe(statsBefore);
    });

    it('returns 404 for an unknown id and keeps the state', async () => {
      await addTodo('a');
      const before = await (await get('/todos')).text();
      const statsBefore = await (await get('/todos/stats')).text();

      const res = await patch('/todos/999', { title: 'заголовок' });
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');

      expect(await (await get('/todos')).text()).toBe(before);
      expect(await (await get('/todos/stats')).text()).toBe(statsBefore);
    });

    it('returns 404 for a non-numeric id', async () => {
      const res = await patch('/todos/abc', { title: 'заголовок' });
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');
    });

    it('saves the new title when expectedTitle matches the current one', async () => {
      await addTodo('Купить хлеб');

      const res = await patch('/todos/1', { title: '  Новый заголовок  ', expectedTitle: 'Купить хлеб' });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ id: 1, title: 'Новый заголовок', done: false });

      const list = await get('/todos');
      expect(await list.json()).toEqual([{ id: 1, title: 'Новый заголовок', done: false }]);
    });

    it('keeps the previous behaviour when expectedTitle is omitted', async () => {
      await addTodo('Купить хлеб');

      const res = await patch('/todos/1', { title: 'Новый заголовок' });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ id: 1, title: 'Новый заголовок', done: false });
    });

    it('returns 409 with the current title when the todo was renamed after the client saw it', async () => {
      await addTodo('Купить хлеб');
      await addTodo('Позвонить врачу');

      const res = await patch('/todos/1', { title: 'Новый заголовок', expectedTitle: 'Другое дело' });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'title conflict', currentTitle: 'Купить хлеб' });

      const list = await get('/todos');
      expect(await list.json()).toEqual([
        { id: 1, title: 'Купить хлеб', done: false },
        { id: 2, title: 'Позвонить врачу', done: false },
      ]);
      const stats = await get('/todos/stats');
      expect(await stats.json()).toEqual({ total: 2, open: 2, done: 0 });
    });

    it('rejects the second of two renames made from the same original title', async () => {
      await addTodo('Купить хлеб');
      await addTodo('Позвонить врачу');

      const first = await patch('/todos/1', { title: 'Первый вариант', expectedTitle: 'Купить хлеб' });
      expect(first.status).toBe(200);
      expect(await first.json()).toEqual({ id: 1, title: 'Первый вариант', done: false });

      const second = await patch('/todos/1', { title: 'Второй вариант', expectedTitle: 'Купить хлеб' });
      expect(second.status).toBe(409);
      expect(await second.json()).toEqual({ error: 'title conflict', currentTitle: 'Первый вариант' });

      const list = await get('/todos');
      expect(await list.json()).toEqual([
        { id: 1, title: 'Первый вариант', done: false },
        { id: 2, title: 'Позвонить врачу', done: false },
      ]);
      const stats = await get('/todos/stats');
      expect(await stats.json()).toEqual({ total: 2, open: 2, done: 0 });
    });

    it('returns 404 for an unknown id even with expectedTitle', async () => {
      const res = await patch('/todos/999', { title: 'заголовок', expectedTitle: 'Купить хлеб' });
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');
    });

    it('rejects a non-string expectedTitle and keeps the state', async () => {
      await addTodo('Купить хлеб');
      const before = await (await get('/todos')).text();

      for (const body of [
        { title: 'Новый заголовок', expectedTitle: 42 },
        { title: 'Новый заголовок', expectedTitle: null },
        { title: 'Новый заголовок', expectedTitle: { x: 1 } },
      ]) {
        const res = await patch('/todos/1', body);
        expect(res.status).toBe(400);
        expect(await res.text()).toBe('{"error":"expectedTitle is invalid"}');
      }

      expect(await (await get('/todos')).text()).toBe(before);
    });

    it('reports an invalid title before a conflict', async () => {
      await addTodo('Купить хлеб');

      const res = await patch('/todos/1', { title: '   ', expectedTitle: 'Другое дело' });
      expect(res.status).toBe(400);
      expect(await res.text()).toBe('{"error":"title is empty"}');
    });
  });

  describe('POST /todos/:id/reopen', () => {
    it('reopens a completed todo', async () => {
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');

      const res = await post('/todos/1/reopen');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(await res.json()).toEqual({ id: 1, title: 'a', done: false });

      const open = await get('/todos?filter=open');
      expect(open.status).toBe(200);
      expect(await open.json()).toEqual([
        { id: 1, title: 'a', done: false },
        { id: 2, title: 'b', done: false },
      ]);

      const done = await get('/todos?filter=done');
      expect(await done.json()).toEqual([]);

      const stats = await get('/todos/stats');
      expect(await stats.json()).toEqual({ total: 2, open: 2, done: 0 });
    });

    it('is idempotent and ignores the request body', async () => {
      await addTodo('a');
      await addTodo('b');
      await post('/todos/1/complete');

      const first = await post('/todos/1/reopen');
      expect(first.status).toBe(200);
      const firstBody = await first.text();
      const listAfterFirst = await (await get('/todos')).text();

      const second = await post('/todos/1/reopen', { title: 'ignored' });
      expect(second.status).toBe(200);
      expect(await second.text()).toBe(firstBody);
      expect(await (await get('/todos')).text()).toBe(listAfterFirst);
    });

    it('keeps an already open todo open', async () => {
      await addTodo('a');
      const before = await (await get('/todos/stats')).text();

      const res = await post('/todos/1/reopen');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ id: 1, title: 'a', done: false });
      expect(await (await get('/todos/stats')).text()).toBe(before);
    });

    it('returns 404 for an unknown id and keeps the state', async () => {
      await addTodo('a');
      const before = await (await get('/todos')).text();
      const statsBefore = await (await get('/todos/stats')).text();

      const res = await post('/todos/999/reopen');
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');

      expect(await (await get('/todos')).text()).toBe(before);
      expect(await (await get('/todos/stats')).text()).toBe(statsBefore);
    });

    it('returns 404 for a non-numeric id', async () => {
      const res = await post('/todos/abc/reopen');
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('{"error":"not found"}');
    });
  });

  describe('scenario from the issue', () => {
    it('renames and reopens a todo without changing the rest of the list', async () => {
      await addTodo('Купить хлеб');
      await addTodo('Позвонить врачу');
      await post('/todos/1/complete');

      const stats = await get('/todos/stats');
      expect(await stats.json()).toEqual({ total: 2, open: 1, done: 1 });

      const renamed = await patch('/todos/1', { title: '  Новый заголовок  ' });
      expect(renamed.status).toBe(200);
      expect(await renamed.json()).toEqual({ id: 1, title: 'Новый заголовок', done: true });

      const doneAfterRename = await get('/todos?filter=done');
      expect(await doneAfterRename.json()).toEqual([{ id: 1, title: 'Новый заголовок', done: true }]);

      const reopened = await post('/todos/1/reopen');
      expect(reopened.status).toBe(200);
      expect(await reopened.json()).toEqual({ id: 1, title: 'Новый заголовок', done: false });

      const reopenedAgain = await post('/todos/1/reopen');
      expect(reopenedAgain.status).toBe(200);
      expect(await reopenedAgain.json()).toEqual({ id: 1, title: 'Новый заголовок', done: false });

      const open = await get('/todos?filter=open');
      expect(await open.json()).toEqual([
        { id: 1, title: 'Новый заголовок', done: false },
        { id: 2, title: 'Позвонить врачу', done: false },
      ]);

      const done = await get('/todos?filter=done');
      expect(await done.json()).toEqual([]);

      const statsAfter = await get('/todos/stats');
      expect(await statsAfter.json()).toEqual({ total: 2, open: 2, done: 0 });

      const before = await (await get('/todos')).text();
      const statsBefore = await (await get('/todos/stats')).text();

      const badTitle = await patch('/todos/1', { title: '   ' });
      expect(badTitle.status).toBe(400);
      const missingTitle = await patch('/todos/1', {});
      expect(missingTitle.status).toBe(400);
      const wrongType = await patch('/todos/1', { title: 42 });
      expect(wrongType.status).toBe(400);
      const unknownRename = await patch('/todos/999', { title: 'заголовок' });
      expect(unknownRename.status).toBe(404);
      const unknownReopen = await post('/todos/999/reopen');
      expect(unknownReopen.status).toBe(404);

      expect(await (await get('/todos')).text()).toBe(before);
      expect(await (await get('/todos/stats')).text()).toBe(statsBefore);
    });
  });
});
