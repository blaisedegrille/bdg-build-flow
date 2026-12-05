import { TestBed } from '@angular/core/testing';
import type { Task } from '@buildflow/contracts';
import { TaskList } from './task-list';

const task = (overrides: Partial<Task>): Task => ({
  id: 't1',
  title: 'Csempe megrendelése',
  description: null,
  status: 'todo',
  priority: 'normal',
  project: { id: 'p1', projectNo: 'PR-2026-0001', name: 'Fürdőszoba' },
  phase: null,
  startDate: null,
  dueDate: null,
  completedAt: null,
  assignees: [{ id: 'e1', fullName: 'Kiss Béla' }],
  boardRank: 'm',
  checklist: { done: 0, total: 0 },
  commentCount: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  version: 1,
  ...overrides,
});

describe('TaskList', () => {
  async function render(tasks: Task[], canManage = true) {
    const fixture = TestBed.createComponent(TaskList);
    fixture.componentRef.setInput('tasks', tasks);
    fixture.componentRef.setInput('canManage', canManage);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('marks open tasks past their due date as overdue, but not finished ones', async () => {
    const { el } = await render([
      task({ id: 'a', dueDate: '2020-01-01' }),
      task({ id: 'b', dueDate: '2020-01-01', status: 'completed' }),
      task({ id: 'c', dueDate: '2999-01-01' }),
    ]);
    const times = [...el.querySelectorAll('time')];
    expect(times.map((t) => t.classList.contains('overdue'))).toEqual([true, false, false]);
  });

  it('shows the project and assignees, and the empty text when there are no tasks', async () => {
    const { el, fixture } = await render([task({})]);
    expect(el.textContent).toContain('PR-2026-0001 · Fürdőszoba');
    expect(el.textContent).toContain('Kiss Béla');
    fixture.componentRef.setInput('tasks', []);
    await fixture.whenStable();
    expect(el.textContent).toContain('Nincs feladat.');
  });

  it('emits tick when ticked, and disables ticking without permission', async () => {
    const { el, fixture } = await render([task({})]);
    const events: { done: boolean }[] = [];
    fixture.componentInstance.tick.subscribe((e) => events.push(e));
    el.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    expect(events).toEqual([expect.objectContaining({ done: true })]);

    const readOnly = await render([task({})], false);
    expect(readOnly.el.querySelector<HTMLInputElement>('input[type=checkbox]')!.disabled).toBe(
      true,
    );
  });
});
