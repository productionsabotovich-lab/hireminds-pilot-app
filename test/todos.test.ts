import { describe, expect, it } from 'vitest';
import {
  addTodo,
  completeTodo,
  emptyList,
  listTodos,
  reopenTodo,
  renameTodo,
  todoStats,
  TodoConflictError,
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

describe('renameTodo', () => {
  function listWithTwo(): ReturnType<typeof addTodo>['list'] {
    let { list } = addTodo(emptyList(), 'a');
    list = addTodo(list, 'b').list;
    return list;
  }

  it('trims the title', () => {
    const { todo } = renameTodo(listWithTwo(), 1, ' Купить хлеб ');
    expect(todo.title).toBe('Купить хлеб');
  });

  it('keeps the id, the status and the position of the todo', () => {
    const list = completeTodo(listWithTwo(), 1);
    const { list: renamed, todo } = renameTodo(list, 1, 'новый заголовок');
    expect(todo).toEqual({ id: 1, title: 'новый заголовок', done: true });
    expect(renamed.items.map((t) => t.id)).toEqual([1, 2]);
    expect(renamed.items[0]).toEqual({ id: 1, title: 'новый заголовок', done: true });
    expect(renamed.items[1]).toBe(list.items[1]);
    expect(renamed.nextId).toBe(list.nextId);
  });

  it('rejects an empty title', () => {
    expect(() => renameTodo(listWithTwo(), 1, '')).toThrow('title is empty');
    expect(() => renameTodo(listWithTwo(), 1, '   ')).toThrow('title is empty');
  });

  it('fails to rename an unknown todo', () => {
    expect(() => renameTodo(listWithTwo(), 9, 'заголовок')).toThrow('todo 9 not found');
  });

  it('does not mutate the list', () => {
    const list = listWithTwo();
    const items = list.items;
    const elements = [...list.items];
    const nextId = list.nextId;

    renameTodo(list, 1, 'новый заголовок');

    expect(list.nextId).toBe(nextId);
    expect(list.items).toBe(items);
    expect(list.items).toHaveLength(elements.length);
    expect(list.items.map((t) => t.id)).toEqual(elements.map((t) => t.id));
    expect(list.items.every((t, i) => t === elements[i])).toBe(true);
    expect(list.items.map((t) => ({ ...t }))).toEqual(elements.map((t) => ({ ...t })));
  });

  it('is deterministic', () => {
    const list = listWithTwo();
    expect(renameTodo(list, 1, 'заголовок')).toEqual(renameTodo(list, 1, 'заголовок'));
  });

  it('renames a todo when expectedTitle matches the current title', () => {
    const { list, todo } = renameTodo(listWithTwo(), 1, 'новый заголовок', 'a');
    expect(todo).toEqual({ id: 1, title: 'новый заголовок', done: false });
    expect(list.items[0]).toEqual({ id: 1, title: 'новый заголовок', done: false });
    expect(list.items[1]).toEqual({ id: 2, title: 'b', done: false });
    expect(list.nextId).toBe(3);
  });

  it('ignores spaces around expectedTitle', () => {
    const { todo } = renameTodo(listWithTwo(), 1, 'новый заголовок', '  a  ');
    expect(todo).toEqual({ id: 1, title: 'новый заголовок', done: false });
  });

  it('reports a conflict when the todo was renamed after the client saw it', () => {
    const first = renameTodo(listWithTwo(), 1, 'первый вариант', 'a');

    let caught: unknown;
    try {
      renameTodo(first.list, 1, 'второй вариант', 'a');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(TodoConflictError);
    expect((caught as TodoConflictError).currentTitle).toBe('первый вариант');
  });

  it('does not change the list on a conflict', () => {
    const first = renameTodo(listWithTwo(), 1, 'первый вариант', 'a');
    const items = first.list.items;

    expect(() => renameTodo(first.list, 1, 'второй вариант', 'a')).toThrow(TodoConflictError);

    expect(first.list.items).toBe(items);
    expect(first.list.items[0]).toEqual({ id: 1, title: 'первый вариант', done: false });
    expect(first.list.nextId).toBe(3);
  });

  it('renames without a conflict when expectedTitle is omitted', () => {
    const first = renameTodo(listWithTwo(), 1, 'первый вариант', 'a');
    const { todo } = renameTodo(first.list, 1, 'второй вариант');
    expect(todo).toEqual({ id: 1, title: 'второй вариант', done: false });
  });
});

describe('reopenTodo', () => {
  function listWithOneDone(): ReturnType<typeof addTodo>['list'] {
    let { list } = addTodo(emptyList(), 'a');
    list = addTodo(list, 'b').list;
    list = completeTodo(list, 1);
    return list;
  }

  it('clears the done flag and keeps the id, the title and the position', () => {
    const source = listWithOneDone();
    const { list, todo } = reopenTodo(source, 1);
    expect(todo).toEqual({ id: 1, title: 'a', done: false });
    expect(list.items.map((t) => t.id)).toEqual([1, 2]);
    expect(list.items[0]).toEqual({ id: 1, title: 'a', done: false });
    expect(list.items[1]).toBe(source.items[1]);
    expect(list.nextId).toBe(source.nextId);
  });

  it('is idempotent for an already open todo', () => {
    const first = reopenTodo(listWithOneDone(), 1);
    const second = reopenTodo(first.list, 1);
    expect(second.todo).toEqual({ id: 1, title: 'a', done: false });
    expect(second.list.items.map((t) => ({ ...t }))).toEqual(first.list.items.map((t) => ({ ...t })));
    expect(second.list.items[0]).toBe(first.list.items[0]);
  });

  it('fails to reopen an unknown todo', () => {
    expect(() => reopenTodo(emptyList(), 9)).toThrow('todo 9 not found');
  });

  it('does not mutate the list', () => {
    const list = listWithOneDone();
    const items = list.items;
    const elements = [...list.items];
    const nextId = list.nextId;

    reopenTodo(list, 1);

    expect(list.nextId).toBe(nextId);
    expect(list.items).toBe(items);
    expect(list.items).toHaveLength(elements.length);
    expect(list.items.map((t) => t.id)).toEqual(elements.map((t) => t.id));
    expect(list.items.every((t, i) => t === elements[i])).toBe(true);
    expect(list.items.map((t) => ({ ...t }))).toEqual(elements.map((t) => ({ ...t })));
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
