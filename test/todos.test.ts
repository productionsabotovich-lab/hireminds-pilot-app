import { describe, expect, it } from 'vitest';
import { addTodo, completeTodo, deleteTodo, emptyList, listTodos, todoState, todoStats } from '../src/todos.js';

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

describe('todoState', () => {
  it('counts empty, open, mixed and completed lists consistently with stats', () => {
    let list = emptyList();
    expect(todoState(list)).toEqual({ open: 0, done: 0 });
    for (const title of ['a', 'b', 'c']) list = addTodo(list, title).list;
    expect(todoState(list)).toEqual({ open: 3, done: 0 });
    list = completeTodo(list, 1);
    expect(todoState(list)).toEqual({ open: 2, done: 1 });
    for (const current of [emptyList(), list, completeTodo(completeTodo(list, 2), 3)]) {
      const { open, done } = todoStats(current);
      expect(todoState(current)).toEqual({ open, done });
    }
    list = completeTodo(completeTodo(list, 2), 3);
    expect(todoState(completeTodo(list, 1))).toEqual({ open: 0, done: 3 });
  });

  it('is deterministic and preserves frozen input and element identities', () => {
    const list = addTodo(emptyList(), 'a').list;
    const items = list.items;
    const todo = items[0];
    const snapshot = JSON.stringify(list);
    Object.freeze(todo); Object.freeze(items); Object.freeze(list);
    expect(todoState(list)).toEqual(todoState(list));
    expect(JSON.stringify(list)).toBe(snapshot);
    expect(list.items).toBe(items);
    expect(list.items[0]).toBe(todo);
  });
});

describe('deleteTodo', () => {
  it('preserves frozen input, remaining identities, order and the next id', () => {
    let list = emptyList();
    for (const title of ['a', 'b', 'c']) list = addTodo(list, title).list;
    list = completeTodo(list, 3);
    const items = list.items;
    const snapshot = JSON.stringify(list);
    items.forEach(Object.freeze); Object.freeze(items); Object.freeze(list);
    const result = deleteTodo(list, 2);
    expect(result).not.toBe(list);
    expect(result.items).toEqual([items[0], items[2]]);
    expect(result.items[0]).toBe(items[0]);
    expect(result.items[1]).toBe(items[2]);
    expect(result.nextId).toBe(list.nextId);
    expect(addTodo(result, 'd').todo.id).toBe(list.nextId);
    expect(deleteTodo(list, 2)).toEqual(result);
    expect(JSON.stringify(list)).toBe(snapshot);
    expect(list.items).toBe(items);
    expect(() => deleteTodo(list, 99)).toThrow('todo 99 not found');
  });
});
