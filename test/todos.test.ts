import { describe, expect, it } from 'vitest';
import { addTodo, clearCompletedTodos, completeTodo, emptyList, listTodos, todoStats } from '../src/todos.js';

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

describe('clearCompletedTodos', () => {
  function listWithThreeTodos(): ReturnType<typeof addTodo>['list'] {
    let { list } = addTodo(emptyList(), 'a');
    list = addTodo(list, 'b').list;
    list = addTodo(list, 'c').list;
    return list;
  }

  function mixedList(): ReturnType<typeof addTodo>['list'] {
    return completeTodo(listWithThreeTodos(), 2);
  }

  it('removes nothing from an empty list', () => {
    const result = clearCompletedTodos(emptyList());
    expect(result.removed).toBe(0);
    expect(result.list.items).toEqual([]);
    expect(result.list.nextId).toBe(1);
  });

  it('removes completed todos and keeps the open ones', () => {
    const result = clearCompletedTodos(mixedList());
    expect(result.removed).toBe(1);
    expect(result.list.items).toEqual([
      { id: 1, title: 'a', done: false },
      { id: 3, title: 'c', done: false },
    ]);
  });

  it('removes every todo when all of them are completed', () => {
    let list = mixedList();
    list = completeTodo(list, 1);
    list = completeTodo(list, 3);

    const result = clearCompletedTodos(list);
    expect(result.removed).toBe(3);
    expect(result.list.items).toEqual([]);
    expect(result.list.nextId).toBe(list.nextId);
  });

  it('keeps the list as is when there are no completed todos', () => {
    const list = listWithThreeTodos();
    const result = clearCompletedTodos(list);
    expect(result.removed).toBe(0);
    expect(result.list.items).toEqual(list.items);
    expect(result.list.nextId).toBe(list.nextId);
  });

  it('keeps the ids and the order of the open todos', () => {
    const list = mixedList();
    const result = clearCompletedTodos(list);
    expect(result.list.items.map((t) => t.id)).toEqual([1, 3]);
    expect(result.list.items.map((t) => t.title)).toEqual(['a', 'c']);
  });

  it('does not mutate the list', () => {
    const list = mixedList();
    const items = list.items;
    const elements = [...list.items];
    const nextId = list.nextId;

    clearCompletedTodos(list);

    expect(list.nextId).toBe(nextId);
    expect(list.items).toBe(items);
    expect(list.items).toHaveLength(elements.length);
    expect(list.items.map((t) => t.id)).toEqual(elements.map((t) => t.id));
    expect(list.items.every((t, i) => t === elements[i])).toBe(true);
    expect(list.items.map((t) => ({ ...t }))).toEqual(elements.map((t) => ({ ...t })));
  });

  it('does not throw on a frozen list', () => {
    const list = mixedList();
    Object.freeze(list.items);
    Object.freeze(list);

    const result = clearCompletedTodos(list);
    expect(result.removed).toBe(1);
    expect(result.list.items.map((t) => t.id)).toEqual([1, 3]);
  });

  it('keeps nextId and does not reuse the removed ids', () => {
    const list = mixedList();
    const result = clearCompletedTodos(list);
    expect(result.list.nextId).toBe(list.nextId);
    expect(result.list.nextId).toBe(4);

    const added = addTodo(result.list, 'd');
    expect(added.todo.id).toBe(result.list.nextId);
  });

  it('is deterministic', () => {
    const list = mixedList();
    expect(clearCompletedTodos(list)).toEqual(clearCompletedTodos(list));
  });

  it('is idempotent', () => {
    const first = clearCompletedTodos(mixedList());
    const second = clearCompletedTodos(first.list);
    expect(second.removed).toBe(0);
    expect(second.list).toEqual(first.list);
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
