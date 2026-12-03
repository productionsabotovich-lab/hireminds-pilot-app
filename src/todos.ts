// Список дел в памяти процесса. Чистые функции без I/O.

export type Todo = { id: number; title: string; done: boolean };

export type TodoList = { nextId: number; items: Todo[] };

export type TodoStats = { total: number; open: number; done: number };

export type BulkPreview = { toComplete: number[]; alreadyDone: number[]; missing: number[] };

export type BulkCompleteOutcome = {
  list: TodoList;
  completed: number[];
  alreadyDone: number[];
  missing: number[];
};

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

// Сводка по списку: всего, открыто и выполнено. Счёт по флагу done, вход не мутируется.
export function todoStats(list: TodoList): TodoStats {
  let done = 0;
  for (const todo of list.items) {
    if (todo.done) done += 1;
  }
  const total = list.items.length;
  return { total, open: total - done, done };
}

// Раскладывает набор ID на три группы: открытые, уже выполненные и отсутствующие.
// Повторяющиеся ID учитываются один раз, порядок — по первому появлению во входе.
function classifyIds(list: TodoList, ids: number[]): BulkPreview {
  const toComplete: number[] = [];
  const alreadyDone: number[] = [];
  const missing: number[] = [];
  const seen = new Set<number>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const todo = list.items.find((t) => t.id === id);
    if (!todo) missing.push(id);
    else if (todo.done) alreadyDone.push(id);
    else toComplete.push(id);
  }
  return { toComplete, alreadyDone, missing };
}

// Предпросмотр массового завершения: показывает, что изменится, и ничего не меняет.
export function previewBulkComplete(list: TodoList, ids: number[]): BulkPreview {
  return classifyIds(list, ids);
}

// Массовое завершение дел по набору ID. Если хотя бы один ID отсутствует, ничего
// не завершается и список возвращается без изменений — операция «всё или ничего».
export function bulkComplete(list: TodoList, ids: number[]): BulkCompleteOutcome {
  const { toComplete, alreadyDone, missing } = classifyIds(list, ids);
  if (missing.length > 0) {
    return { list, completed: [], alreadyDone, missing };
  }
  const completed = toComplete;
  const completedIds = new Set(completed);
  const items = list.items.map((t) => (completedIds.has(t.id) ? { ...t, done: true } : t));
  return { list: { ...list, items }, completed, alreadyDone, missing };
}
