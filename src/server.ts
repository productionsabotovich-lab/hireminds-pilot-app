// HTTP-интерфейс над списком дел: GET /todos, GET /todos/stats, POST /todos,
// POST /todos/:id/complete, PATCH /todos/:id, POST /todos/:id/reopen.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import {
  addTodo,
  completeTodo,
  emptyList,
  listTodos,
  reopenTodo,
  renameTodo,
  todoStats,
  TodoConflictError,
  type TodoList,
} from './todos.js';

let state: TodoList = emptyList();

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readText(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const text = await readText(req);
  return text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>);
}

export function handle(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const complete = url.pathname.match(/^\/todos\/(\d+)\/complete$/);
  const rename = url.pathname.match(/^\/todos\/(\d+)$/);
  const reopen = url.pathname.match(/^\/todos\/(\d+)\/reopen$/);
  void (async () => {
    try {
      if (req.method === 'GET' && url.pathname === '/todos') {
        const filter = url.searchParams.get('filter');
        const allowed = filter === 'open' || filter === 'done' ? filter : 'all';
        return send(res, 200, listTodos(state, allowed));
      }
      if (req.method === 'GET' && url.pathname === '/todos/stats') {
        return send(res, 200, todoStats(state));
      }
      if (req.method === 'POST' && url.pathname === '/todos') {
        const body = await readJson(req);
        const result = addTodo(state, String(body.title ?? ''));
        state = result.list;
        return send(res, 201, result.todo);
      }
      if (req.method === 'POST' && complete) {
        state = completeTodo(state, Number(complete[1]));
        return send(res, 200, { ok: true });
      }
      // Переименование: ответ определяется сначала существованием дела (404), потом заголовком (400),
      // потом конфликтом по ожидаемому заголовку (409).
      if (req.method === 'PATCH' && rename) {
        const id = Number(rename[1]);
        const text = await readText(req);
        if (!state.items.some((t) => t.id === id)) return send(res, 404, { error: 'not found' });
        const parsed: unknown = text.length === 0 ? {} : JSON.parse(text);
        const body =
          typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : {};
        if (typeof body.title !== 'string') return send(res, 400, { error: 'title is empty' });
        const expectedTitle = body.expectedTitle;
        if (expectedTitle !== undefined && typeof expectedTitle !== 'string') {
          return send(res, 400, { error: 'expectedTitle is invalid' });
        }
        try {
          const result = renameTodo(state, id, body.title, expectedTitle);
          state = result.list;
          return send(res, 200, result.todo);
        } catch (error) {
          // Дело переименовали после того, как клиент увидел заголовок: отдаём текущий заголовок.
          if (error instanceof TodoConflictError) {
            return send(res, 409, { error: 'title conflict', currentTitle: error.currentTitle });
          }
          throw error;
        }
      }
      // Повторное открытие: тело запроса не разбирается и игнорируется.
      if (req.method === 'POST' && reopen) {
        const id = Number(reopen[1]);
        await readText(req);
        if (!state.items.some((t) => t.id === id)) return send(res, 404, { error: 'not found' });
        const result = reopenTodo(state, id);
        state = result.list;
        return send(res, 200, result.todo);
      }
      return send(res, 404, { error: 'not found' });
    } catch (error) {
      return send(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  })();
}

if (process.argv[1]?.endsWith('server.js')) {
  const port = Number(process.env.PORT ?? 3000);
  createServer(handle).listen(port, '127.0.0.1', () => {
    console.log(`hireminds-pilot-app listening on http://127.0.0.1:${port}`);
  });
}
