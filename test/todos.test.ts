import { describe, expect, it } from 'vitest';
import { addTodo, completeTodo, deleteTodo, emptyList, listTodos, todoStats } from '../src/todos.js';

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

describe('deleteTodo', () => {
  function listWithThree(): ReturnType<typeof addTodo>['list'] {
    let { list } = addTodo(emptyList(), 'a');
    list = addTodo(list, 'b').list;
    list = addTodo(list, 'c').list;
    return list;
  }

  it('removes the todo and returns it', () => {
    const list = listWithThree();
    const { list: next, todo } = deleteTodo(list, 1);

    expect(todo).toEqual({ id: 1, title: 'a', done: false });
    expect(next.items.map((t) => t.id)).toEqual([2, 3]);
    expect(next.nextId).toBe(list.nextId);
  });

  it('keeps the other todos as is', () => {
    const list = listWithThree();
    const before = [...list.items];
    const { list: next } = deleteTodo(list, 2);

    expect(next.items).toHaveLength(2);
    expect(next.items[0]).toBe(before[0]);
    expect(next.items[1]).toBe(before[2]);
    expect(next.items.map((t) => t.done)).toEqual([false, false]);
  });

  it('returns a completed todo with its actual state', () => {
    const list = completeTodo(listWithThree(), 2);
    const { list: next, todo } = deleteTodo(list, 2);

    expect(todo).toEqual({ id: 2, title: 'b', done: true });
    expect(next.items.map((t) => t.id)).toEqual([1, 3]);
  });

  it('empties the list when the only todo is removed', () => {
    const list = addTodo(emptyList(), 'a').list;
    const { list: next } = deleteTodo(list, 1);

    expect(next.items).toEqual([]);
    expect(next.nextId).toBe(list.nextId);
  });

  it('fails to delete an unknown todo', () => {
    expect(() => deleteTodo(emptyList(), 9)).toThrow('todo 9 not found');
  });

  it('does not mutate the list', () => {
    const list = listWithThree();
    const items = list.items;
    const elements = [...list.items];
    const nextId = list.nextId;

    deleteTodo(list, 2);

    expect(list.nextId).toBe(nextId);
    expect(list.items).toBe(items);
    expect(list.items).toHaveLength(elements.length);
    expect(list.items.every((t, i) => t === elements[i])).toBe(true);
    expect(list.items.map((t) => ({ ...t }))).toEqual(elements.map((t) => ({ ...t })));
  });

  it('does not throw on a frozen list', () => {
    const frozen = Object.freeze(listWithThree());
    const { todo } = deleteTodo(frozen, 1);
    expect(todo).toEqual({ id: 1, title: 'a', done: false });
  });

  it('is deterministic', () => {
    const list = listWithThree();
    expect(deleteTodo(list, 2)).toEqual(deleteTodo(list, 2));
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
