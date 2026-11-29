// HTTP-интерфейс над списком дел: GET /todos, GET /todos/stats, POST /todos, POST /todos/:id/complete.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { addTodo, completeTodo, deleteTodo, emptyList, listTodos, todoState, todoStats, type TodoList } from './todos.js';

let state: TodoList = emptyList();

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>);
}

export function handle(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const complete = url.pathname.match(/^\/todos\/(\d+)\/complete$/);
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
      if (req.method === 'GET' && url.pathname === '/todo-state') {
        return send(res, 200, todoState(state));
      }
      const deletion = url.pathname.match(/^\/todos\/(\d+)$/);
      if (req.method === 'DELETE' && deletion) {
        const id = Number(deletion[1]);
        if (!state.items.some((todo) => todo.id === id)) {
          return send(res, 404, { error: 'not found' });
        }
        state = deleteTodo(state, id);
        res.writeHead(204);
        res.end();
        return;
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
