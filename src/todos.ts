// Список дел в памяти процесса. Чистые функции без I/O.

export type Todo = { id: number; title: string; done: boolean };

export type TodoList = { nextId: number; items: Todo[] };

export type TodoStats = { total: number; open: number; done: number };

// Конфликт переименования: дело уже переименовали после того, как клиент увидел заголовок.
// В ошибке — текущий заголовок дела, чтобы клиент мог показать его пользователю.
export class TodoConflictError extends Error {
  readonly currentTitle: string;

  constructor(currentTitle: string) {
    super('title conflict');
    this.name = 'TodoConflictError';
    this.currentTitle = currentTitle;
  }
}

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

// Переименование дела: меняется только заголовок, ID, статус и место в списке прежние.
// expectedTitle — заголовок, который клиент видел перед правкой. Если он не совпадает с текущим,
// дело переименовали раньше: бросается TodoConflictError с текущим заголовком, список не меняется.
// Без expectedTitle переименование безусловное — прежнее поведение.
export function renameTodo(
  list: TodoList,
  id: number,
  title: string,
  expectedTitle?: string,
): { list: TodoList; todo: Todo } {
  const index = list.items.findIndex((t) => t.id === id);
  if (index === -1) throw new Error(`todo ${id} not found`);
  const trimmed = title.trim();
  if (trimmed.length === 0) throw new Error('title is empty');
  const current = list.items[index];
  if (expectedTitle !== undefined && expectedTitle.trim() !== current.title) {
    throw new TodoConflictError(current.title);
  }
  const todo: Todo = { ...current, title: trimmed };
  const items = list.items.map((t, i) => (i === index ? todo : t));
  return { list: { ...list, items }, todo };
}

// Повторное открытие дела: снимается отметка о выполнении, ID, заголовок и место прежние.
// Повторный вызов на уже открытом деле ничего не меняет.
export function reopenTodo(list: TodoList, id: number): { list: TodoList; todo: Todo } {
  const index = list.items.findIndex((t) => t.id === id);
  if (index === -1) throw new Error(`todo ${id} not found`);
  const current = list.items[index];
  const todo: Todo = current.done ? { ...current, done: false } : current;
  const items = list.items.map((t, i) => (i === index ? todo : t));
  return { list: { ...list, items }, todo };
}

export function listTodos(list: TodoList, filter: 'all' | 'open' | 'done' = 'all'): Todo[] {
  if (filter === 'open') return list.items.filter((t) => !t.done);
  if (filter === 'done') return list.items.filter((t) => t.done);
  return list.items;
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
