import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };
interface Task {
  id: string;
  status: string;
  boardRank: string;
  version: number;
  completedAt: string | null;
  checklist: { done: number; total: number };
  commentCount: number;
}

/** Phase 5d: board order, checklists and comments on tasks. */
describe('task board, checklist and comments (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let other: Auth;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetIdentity(t.db);
    await createUser(t.db, { email: 'owner@pelda.hu', roles: ['owner'] });
    await createUser(t.db, { email: 'pm@pelda.hu', roles: ['project_manager'] });
    owner = { Authorization: `Bearer ${(await signIn(t.app, 'owner@pelda.hu')).token}` };
    other = { Authorization: `Bearer ${(await signIn(t.app, 'pm@pelda.hu')).token}` };
  });

  async function send<T>(
    method: 'post' | 'patch' | 'delete',
    url: string,
    body: object,
    status = method === 'post' ? 201 : 200,
    auth = owner,
  ): Promise<T> {
    return (await http()[method](url).set(auth).send(body).expect(status)).body.data as T;
  }

  const order = async (status: string): Promise<string[]> => {
    const rows = (
      await http().get(`/api/v1/tasks?status=${status}&sort=board`).set(owner).expect(200)
    ).body.data as { id: string }[];
    return rows.map((r) => r.id);
  };

  it('orders cards on the board and moves them between columns', async () => {
    const customer = await send<{ id: string }>('post', '/api/v1/customers', {
      type: 'individual',
      name: 'Kiss Péter',
      contacts: [],
    });
    const project = await send<{ id: string }>('post', '/api/v1/projects', {
      customerId: customer.id,
      name: 'Tetőcsere',
    });
    const make = (title: string) =>
      send<Task>('post', '/api/v1/tasks', { title, projectId: project.id });
    const a = await make('A');
    const b = await make('B');
    const c = await make('C');
    expect(await order('todo')).toEqual([a.id, b.id, c.id]);

    // C to the top of the column; then B into review, then completed.
    await send('post', `/api/v1/tasks/${c.id}/move`, {
      status: 'todo',
      beforeId: a.id,
      version: c.version,
    });
    expect(await order('todo')).toEqual([c.id, a.id, b.id]);
    const moved = await send<Task>('post', `/api/v1/tasks/${b.id}/move`, {
      status: 'review',
      version: b.version,
    });
    expect(moved.status).toBe('review');
    const done = await send<Task>('post', `/api/v1/tasks/${b.id}/move`, {
      status: 'completed',
      version: moved.version,
    });
    expect(done.completedAt).not.toBeNull();
    await send('post', `/api/v1/tasks/${b.id}/move`, { status: 'todo', version: b.version }, 409);

    // Equal ranks (old data) are renumbered before inserting between them.
    await t.db.query(`UPDATE tasks SET board_rank = 'm' WHERE id = ANY($1)`, [[a.id, c.id]]);
    const [ranked] = await t.db.query<{ version: number }[]>(
      'SELECT version FROM tasks WHERE id = $1',
      [b.id],
    );
    const [first, second] = await order('todo');
    await send('post', `/api/v1/tasks/${b.id}/move`, {
      status: 'todo',
      afterId: first,
      beforeId: second,
      version: ranked!.version,
    });
    expect(await order('todo')).toEqual([first, b.id, second]);
  });

  it('keeps a checklist and a comment thread', async () => {
    const task = await send<Task>('post', '/api/v1/tasks', { title: 'Felmérés' });
    let items = await send<{ id: string; isDone: boolean }[]>(
      'post',
      `/api/v1/tasks/${task.id}/checklist`,
      { text: 'Fotók' },
    );
    items = await send('post', `/api/v1/tasks/${task.id}/checklist`, { text: 'Méretek' });
    items = await send('patch', `/api/v1/tasks/${task.id}/checklist/${items[0]!.id}`, {
      isDone: true,
    });
    expect(items.map((i) => i.isDone)).toEqual([true, false]);
    await send('delete', `/api/v1/tasks/${task.id}/checklist/${items[1]!.id}`, {});

    const thread = await send<{ id: string; mine: boolean }[]>(
      'post',
      `/api/v1/tasks/${task.id}/comments`,
      { body: 'Holnap 9-kor megyek.' },
    );
    expect(thread[0]!.mine).toBe(true);
    const got = (await http().get(`/api/v1/tasks/${task.id}`).set(owner).expect(200)).body
      .data as Task;
    expect(got).toMatchObject({ checklist: { done: 1, total: 1 }, commentCount: 1 });

    // Only the author edits; the owner (all tasks) may delete.
    await send(
      'patch',
      `/api/v1/tasks/${task.id}/comments/${thread[0]!.id}`,
      { body: 'x' },
      403,
      other,
    );
    const after = await send<{ deleted: boolean; body: string }[]>(
      'delete',
      `/api/v1/tasks/${task.id}/comments/${thread[0]!.id}`,
      {},
    );
    expect(after[0]).toMatchObject({ deleted: true, body: '' });
  });
});
