// Список дел в памяти процесса. Чистые функции без I/O.

export type Todo = { id: number; title: string; done: boolean };

export type TodoList = { nextId: number; items: Todo[] };

export type TodoStats = { total: number; open: number; done: number };

export type ClearCompletedResult = { list: TodoList; removed: number };

export function emptyList(): TodoList {
  return { nextId: 1, items: [] };
}

export function addTodo(list: TodoList, title: string): { list: TodoList; todo: Todo } {
  const trimmed = title.trim();
  if (trimmed.length === 0) throw new Error('title is empty');
  const todo: Todo = { id: list.nextId, title: trimmed, done: false };
  return { list: { nextId: list.nextId + 1, items: [...list.items, todo] }, todo };
}

export function completeTodo(list: TodoList, id: number): TodoList {
  if (!list.items.some((t) => t.id === id)) throw new Error(`todo ${id} not found`);
  return { ...list, items: list.items.map((t) => (t.id === id ? { ...t, done: true } : t)) };
}

export function listTodos(list: TodoList, filter: 'all' | 'open' | 'done' = 'all'): Todo[] {
  if (filter === 'open') return list.items.filter((t) => !t.done);
  if (filter === 'done') return list.items.filter((t) => t.done);
  return list.items;
}

// Очистка выполненных дел: удаляются все дела с done === true, открытые остаются
// теми же объектами в исходном порядке. nextId не меняется, вход не мутируется.
export function clearCompleted(list: TodoList): ClearCompletedResult {
  const items = list.items.filter((t) => !t.done);
  return { list: { nextId: list.nextId, items }, removed: list.items.length - items.length };
}

// Сводка по списку: всего, открыто и выполнено. Счёт по флагу done, вход не мутируется.
export function todoStats(list: TodoList): TodoStats {
  let done = 0;
  for (const todo of list.items) {
    if (todo.done) done += 1;
  }
  const total = list.items.length;
  return { total, open: total - done, done };
}
