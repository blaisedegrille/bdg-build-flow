import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };
interface Detail {
  id: string;
  status: string;
  condition: string;
  version: number;
  purchasePrice: string | null;
  currentAssignment: { project: { id: string } | null; employee: { id: string } | null } | null;
  assignments: { returnedAt: string | null; transferredFromId: string | null }[];
  maintenancePlans: { id: string; nextDueAt: string | null; lastDoneAt: string | null }[];
  serviceRecords: { id: string; status: string; version: number }[];
}

/** Phase 4b: equipment register, assignments, maintenance and service records (W11). */
describe('equipment (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let worker: Auth;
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
    await createUser(t.db, { email: 'worker@pelda.hu', roles: ['worker'] });
    owner = { Authorization: `Bearer ${(await signIn(t.app, 'owner@pelda.hu')).token}` };
    worker = { Authorization: `Bearer ${(await signIn(t.app, 'worker@pelda.hu')).token}` };
  });

  const post = async <T>(url: string, body: object, status = 201, auth = owner): Promise<T> =>
    (await http().post(url).set(auth).send(body).expect(status)).body.data as T;
  const detail = async (id: string, auth = owner): Promise<Detail> =>
    (await http().get(`/api/v1/equipment/${id}`).set(auth).expect(200)).body.data as Detail;

  async function setup() {
    const category = await post<{ id: string }>('/api/v1/equipment-categories', {
      name: 'Kéziszerszám',
    });
    const sub = await post<{ id: string }>('/api/v1/equipment-categories', {
      name: 'Fúrógép',
      parentId: category.id,
    });
    const drill = await post<Detail>('/api/v1/equipment', {
      internalCode: 'GEP-001',
      name: 'Ütvefúró',
      categoryId: sub.id,
      serialNumber: 'SN-123',
      purchasePrice: '89990',
    });
    const customer = await post<{ id: string }>('/api/v1/customers', {
      type: 'individual',
      name: 'Kiss Péter',
      contacts: [],
    });
    const project = await post<{ id: string; version: number }>('/api/v1/projects', {
      customerId: customer.id,
      name: 'Fürdőszoba',
    });
    const employee = await post<{ id: string }>('/api/v1/employees', { fullName: 'Kovács Béla' });
    return { category, sub, drill, project, employee };
  }

  it('assigns, transfers and returns equipment and blocks closing a project with it', async () => {
    const { category, drill, project, employee } = await setup();
    expect(drill).toMatchObject({
      status: 'available',
      condition: 'good',
      purchasePrice: '89990.00',
    });
    // Unique codes and serial numbers.
    await post('/api/v1/equipment', { internalCode: 'gep-001', name: 'Másik' }, 409);
    await post(
      '/api/v1/equipment',
      { internalCode: 'GEP-002', name: 'Másik', serialNumber: 'sn-123' },
      409,
    );
    // Filtering by the parent category includes subcategories.
    const listed = (
      await http().get(`/api/v1/equipment?categoryId=${category.id}`).set(owner).expect(200)
    ).body;
    expect(listed.meta.total).toBe(1);

    const assigned = await post<Detail>(`/api/v1/equipment/${drill.id}/assign`, {
      projectId: project.id,
      expectedReturnAt: '2030-01-31',
      version: drill.version,
    });
    expect(assigned).toMatchObject({
      status: 'assigned',
      currentAssignment: { project: { id: project.id } },
    });
    await post(
      `/api/v1/equipment/${drill.id}/assign`,
      { employeeId: employee.id, version: assigned.version },
      422,
    );

    // Closing the project is refused while the drill is out.
    const statuses = (await http().get('/api/v1/project-statuses').set(owner)).body.data;
    const closed = statuses.find((s: { category: string }) => s.category === 'closed');
    await http()
      .post(`/api/v1/projects/${project.id}/status`)
      .set(owner)
      .send({ version: project.version, statusId: closed.id })
      .expect(422);

    const moved = await post<Detail>(`/api/v1/equipment/${drill.id}/transfer`, {
      employeeId: employee.id,
      version: assigned.version,
    });
    expect(moved.currentAssignment).toMatchObject({ project: null, employee: { id: employee.id } });
    expect(moved.assignments).toHaveLength(2);
    expect(moved.assignments[0]!.transferredFromId).not.toBeNull();
    expect(moved.assignments[1]!.returnedAt).not.toBeNull();

    const back = await post<Detail>(`/api/v1/equipment/${drill.id}/return`, {
      condition: 'fair',
      notes: 'Kopott tokmány',
      version: moved.version,
    });
    expect(back).toMatchObject({ status: 'available', condition: 'fair', currentAssignment: null });
    await http()
      .post(`/api/v1/projects/${project.id}/status`)
      .set(owner)
      .send({ version: project.version, statusId: closed.id })
      .expect(200);

    // With history the item can only be retired, not deleted.
    await http().delete(`/api/v1/equipment/${drill.id}`).set(owner).expect(422);
    const retired = await post<Detail>(`/api/v1/equipment/${drill.id}/status`, {
      status: 'retired',
      version: back.version,
    });
    expect(retired.status).toBe('retired');
  });

  it('runs a repair from damage report to cost on the project and moves maintenance plans on', async () => {
    const { drill, project } = await setup();
    const plans = await post<{ id: string; nextDueAt: string }[]>(
      `/api/v1/equipment/${drill.id}/plans`,
      { name: 'Éves felülvizsgálat', intervalDays: 365, lastDoneAt: '2026-01-15' },
    );
    expect(plans[0]).toMatchObject({ nextDueAt: '2027-01-15' });

    const report = await post<{ id: string; version: number; status: string }>(
      `/api/v1/equipment/${drill.id}/service-records`,
      { kind: 'repair', description: 'Nem indul' },
    );
    expect(report.status).toBe('open');
    const working = await http()
      .patch(`/api/v1/equipment/${drill.id}/service-records/${report.id}`)
      .set(owner)
      .send({ status: 'in_progress', version: report.version })
      .expect(200);
    expect((await detail(drill.id)).status).toBe('in_repair');
    await http()
      .patch(`/api/v1/equipment/${drill.id}/service-records/${report.id}`)
      .set(owner)
      .send({
        status: 'done',
        performedAt: '2026-12-01',
        costNet: '24500',
        projectId: project.id,
        resolution: 'Szénkefe csere',
        version: working.body.data.version,
      })
      .expect(200);
    expect((await detail(drill.id)).status).toBe('available');
    const costs = (
      await http().get(`/api/v1/projects/${project.id}/cost-entries`).set(owner).expect(200)
    ).body.data;
    expect(costs).toEqual([
      expect.objectContaining({
        category: 'equipment',
        amountNet: '24500.00',
        sourceType: 'equipment_service',
      }),
    ]);
    // A done record is final.
    await http()
      .patch(`/api/v1/equipment/${drill.id}/service-records/${report.id}`)
      .set(owner)
      .send({ status: 'cancelled', version: working.body.data.version + 1 })
      .expect(422);

    // A maintenance record done against the plan moves its due date on.
    await post(`/api/v1/equipment/${drill.id}/service-records`, {
      kind: 'inspection',
      description: 'Éves felülvizsgálat',
      planId: plans[0]!.id,
      status: 'done',
      performedAt: '2026-12-02',
    });
    expect((await detail(drill.id)).maintenancePlans[0]).toMatchObject({
      lastDoneAt: '2026-12-02',
      nextDueAt: '2027-12-02',
    });
  });

  it('shows workers only what is out with them, without prices', async () => {
    const { drill } = await setup();
    await http()
      .get('/api/v1/equipment')
      .set(worker)
      .expect(200, (res) => {
        expect(res.body.meta.total).toBe(0);
      });
    await http().get(`/api/v1/equipment/${drill.id}`).set(worker).expect(404);
    await post('/api/v1/equipment', { internalCode: 'X', name: 'X' }, 403, worker);
  });
});
