import { describe, expect, it } from 'vitest';
import {
  addTodo,
  bulkComplete,
  completeTodo,
  emptyList,
  listTodos,
  previewBulkComplete,
  todoStats,
} from '../src/todos.js';

describe('todos', () => {
  it('adds a todo with a sequential id', () => {
    const { list, todo } = addTodo(emptyList(), ' Купить хлеб ');
    expect(todo).toEqual({ id: 1, title: 'Купить хлеб', done: false });
    expect(list.nextId).toBe(2);
  });

  it('rejects an empty title', () => {
    expect(() => addTodo(emptyList(), '   ')).toThrow('title is empty');
  });

  it('completes a todo and filters by state', () => {
    let { list } = addTodo(emptyList(), 'a');
    list = addTodo(list, 'b').list;
    list = completeTodo(list, 1);
    expect(listTodos(list, 'open').map((t) => t.title)).toEqual(['b']);
    expect(listTodos(list, 'done').map((t) => t.title)).toEqual(['a']);
    expect(listTodos(list)).toHaveLength(2);
  });

  it('fails to complete an unknown todo', () => {
    expect(() => completeTodo(emptyList(), 9)).toThrow('todo 9 not found');
  });
});

describe('todoStats', () => {
  function listWithOneDone(): ReturnType<typeof addTodo>['list'] {
    let { list } = addTodo(emptyList(), 'a');
    list = addTodo(list, 'b').list;
    list = completeTodo(list, 1);
    return list;
  }

  it('counts zeros for an empty list', () => {
    expect(todoStats(emptyList())).toEqual({ total: 0, open: 0, done: 0 });
  });

  it('counts open and done todos in a mixed list', () => {
    let { list } = addTodo(emptyList(), 'a');
    list = addTodo(list, 'b').list;
    list = addTodo(list, 'c').list;
    list = completeTodo(list, 1);
    expect(todoStats(list)).toEqual({ total: 3, open: 2, done: 1 });
  });

  it('counts every todo as done when all of them are completed', () => {
    let { list } = addTodo(emptyList(), 'a');
    list = addTodo(list, 'b').list;
    list = completeTodo(list, 1);
    list = completeTodo(list, 2);
    expect(todoStats(list)).toEqual({ total: 2, open: 0, done: 2 });
  });

  it('does not count a completed todo twice', () => {
    let list = listWithOneDone();
    list = completeTodo(list, 1);
    expect(todoStats(list)).toEqual({ total: 2, open: 1, done: 1 });
  });

  it('keeps total equal to open plus done', () => {
    const stats = todoStats(listWithOneDone());
    expect(stats.total).toBe(stats.open + stats.done);
    for (const value of Object.values(stats)) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }
  });

  it('does not mutate the list', () => {
    const list = listWithOneDone();
    const items = list.items;
    const elements = [...list.items];
    const nextId = list.nextId;

    todoStats(list);

    expect(list.nextId).toBe(nextId);
    expect(list.items).toBe(items);
    expect(list.items).toHaveLength(elements.length);
    expect(list.items.map((t) => t.id)).toEqual(elements.map((t) => t.id));
    expect(list.items.every((t, i) => t === elements[i])).toBe(true);
    expect(list.items.map((t) => ({ ...t }))).toEqual(elements.map((t) => ({ ...t })));
  });

  it('does not throw on a frozen list', () => {
    const frozen = Object.freeze(listWithOneDone());
    expect(todoStats(frozen)).toEqual({ total: 2, open: 1, done: 1 });
  });

  it('is deterministic', () => {
    const list = listWithOneDone();
    expect(todoStats(list)).toEqual(todoStats(list));
  });
});

// Список из трёх дел: первое и третье открыты, второе выполнено.
function listWithOneDone(): ReturnType<typeof addTodo>['list'] {
  let { list } = addTodo(emptyList(), 'a');
  list = addTodo(list, 'b').list;
  list = addTodo(list, 'c').list;
  list = completeTodo(list, 2);
  return list;
}

describe('previewBulkComplete', () => {
  it('splits ids into toComplete, alreadyDone and missing', () => {
    expect(previewBulkComplete(listWithOneDone(), [1, 2, 999, 1])).toEqual({
      toComplete: [1],
      alreadyDone: [2],
      missing: [999],
    });
  });

  it('counts a repeated id once', () => {
    expect(previewBulkComplete(listWithOneDone(), [1, 1, 2])).toEqual({
      toComplete: [1],
      alreadyDone: [2],
      missing: [],
    });
  });

  it('keeps the order of the first appearance instead of sorting', () => {
    expect(previewBulkComplete(listWithOneDone(), [3, 1]).toComplete).toEqual([3, 1]);
    expect(previewBulkComplete(listWithOneDone(), [999, 3]).missing).toEqual([999]);
  });

  it('does not mutate the list', () => {
    const list = listWithOneDone();
    const items = list.items;
    const elements = [...list.items];
    const nextId = list.nextId;

    previewBulkComplete(list, [1, 2, 999]);

    expect(list.nextId).toBe(nextId);
    expect(list.items).toBe(items);
    expect(list.items).toHaveLength(elements.length);
    expect(list.items.map((t) => t.id)).toEqual(elements.map((t) => t.id));
    expect(list.items.every((t, i) => t === elements[i])).toBe(true);
    expect(list.items.map((t) => ({ ...t }))).toEqual(elements.map((t) => ({ ...t })));
  });

  it('is deterministic', () => {
    const list = listWithOneDone();
    expect(previewBulkComplete(list, [1, 2, 999])).toEqual(previewBulkComplete(list, [1, 2, 999]));
  });
});

describe('bulkComplete', () => {
  it('completes the open todos of the set and keeps the rest', () => {
    const list = listWithOneDone();
    const outcome = bulkComplete(list, [1, 2]);

    expect(outcome.completed).toEqual([1]);
    expect(outcome.alreadyDone).toEqual([2]);
    expect(outcome.missing).toEqual([]);
    expect(outcome.list.items.map((t) => ({ id: t.id, done: t.done }))).toEqual([
      { id: 1, done: true },
      { id: 2, done: true },
      { id: 3, done: false },
    ]);
    expect(outcome.list.nextId).toBe(list.nextId);
  });

  it('does not complete anything when an id is missing', () => {
    const list = listWithOneDone();
    const outcome = bulkComplete(list, [1, 2, 999]);

    expect(outcome.completed).toEqual([]);
    expect(outcome.missing).toEqual([999]);
    expect(outcome.alreadyDone).toEqual([2]);
    expect(outcome.list.items).toBe(list.items);
    expect(outcome.list.items.map((t) => ({ ...t }))).toEqual([
      { id: 1, title: 'a', done: false },
      { id: 2, title: 'b', done: true },
      { id: 3, title: 'c', done: false },
    ]);
  });

  it('is idempotent: a repeated request completes nothing', () => {
    const first = bulkComplete(listWithOneDone(), [1, 2]);
    const second = bulkComplete(first.list, [1, 2]);

    expect(second.completed).toEqual([]);
    expect(second.alreadyDone).toEqual([1, 2]);
    expect(second.missing).toEqual([]);
    expect(second.list.items.map((t) => ({ ...t }))).toEqual(
      first.list.items.map((t) => ({ ...t })),
    );
    expect(second.list.nextId).toBe(first.list.nextId);
  });

  it('counts a repeated id once and keeps the order of the first appearance', () => {
    const outcome = bulkComplete(listWithOneDone(), [3, 1, 3]);
    expect(outcome.completed).toEqual([3, 1]);
    expect(outcome.alreadyDone).toEqual([]);
  });

  it('does not mutate the list on success', () => {
    const list = listWithOneDone();
    const items = list.items;
    const elements = [...list.items];
    const nextId = list.nextId;

    bulkComplete(list, [1, 2]);

    expect(list.nextId).toBe(nextId);
    expect(list.items).toBe(items);
    expect(list.items).toHaveLength(elements.length);
    expect(list.items.map((t) => t.id)).toEqual(elements.map((t) => t.id));
    expect(list.items.every((t, i) => t === elements[i])).toBe(true);
    expect(list.items.map((t) => ({ ...t }))).toEqual(elements.map((t) => ({ ...t })));
  });
});
