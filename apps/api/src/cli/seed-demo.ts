/**
 * Fills an installation with demo data, through the REST API, so every business rule,
 * number sequence, ledger entry and money calculation runs exactly as in normal use.
 *
 *   # in the running API container (talks to the API on localhost:3001):
 *   docker compose -f deploy/compose.yaml exec api node dist/cli/seed-demo.js \
 *     --email owner@example.hu --password '…'
 *
 *   # from the host, against any installation:
 *   node apps/api/dist/cli/seed-demo.js --url http://127.0.0.1:8180 --email … --password …
 *
 * Signs in with an existing owner account. Creates employees, three users (project manager,
 * worker, accountant; password from --demo-password), suppliers, materials and stock,
 * equipment, customers, cost estimates and quotations (accepted ones become projects),
 * phases, tasks, work reports, stock issues, expenses, invoices, payments, calendar events
 * and notes. Dates are relative to today, so the dashboard has something to show.
 *
 * Refuses to run when the installation already has projects (use --force to add a second
 * demo set anyway). Not for production data: it is a showcase and a test bed.
 */
import { parseArgs } from 'node:util';
import type {
  AddEmployeeCostRateRequest,
  AssignEquipmentRequest,
  ChangeProjectStatusRequest,
  CreateCostEstimateRequest,
  CreateCustomerRequest,
  CreateEmployeeRequest,
  CreateEquipmentRequest,
  CreateMaterialRequest,
  CreateNoteRequest,
  CreateQuotationRequest,
  CreateSupplierRequest,
  CreateTaskRequest,
  CreateUserRequest,
  CreateUserResponse,
  GenerateQuotationRequest,
  IssueRequest,
  LoginRequest,
  QuotationDecisionRequest,
  ReceiptRequest,
  RecordPaymentRequest,
  ResetPasswordRequest,
  SaveAdditionsRequest,
  SaveCalendarEventRequest,
  SaveEquipmentCategoryRequest,
  SaveExpenseRequest,
  SaveInvoiceRequest,
  SaveItemRequest,
  SaveMaterialCategoryRequest,
  SaveSectionRequest,
  SaveWorkReportRequest,
  UpdateProjectRequest,
  UpdateUserRequest,
} from '@buildflow/contracts';

// ---------------------------------------------------------------- arguments

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:3001' },
    email: { type: 'string' },
    password: { type: 'string' },
    'demo-password': { type: 'string', default: 'Demo-jelszo-2026' },
    'demo-domain': { type: 'string', default: 'demo.example.hu' },
    force: { type: 'boolean', default: false },
    /** "Full Name <e-mail>": a full-access (owner) user who also manages the demo projects. */
    user: { type: 'string', multiple: true, default: [] },
    /** E-mail of a user who already exists: keeps their login, manages the demo projects. */
    'existing-user': { type: 'string', multiple: true, default: [] },
    /** Domain of the staff e-mail addresses. Default: the company website's, else demo-domain. */
    'staff-domain': { type: 'string' },
  },
});
if (!values.email || !values.password) {
  process.stderr.write(
    'Usage: seed-demo --email <owner e-mail> --password <owner password> ' +
      '[--url http://127.0.0.1:3001] [--demo-password …] [--demo-domain …] [--force]\n' +
      '       [--user "Full Name <e-mail>"]…   full-access users who run the demo projects\n' +
      '       [--existing-user <e-mail>]…     the same, for users who already exist\n' +
      '       [--staff-domain alpiszig.hu]   staff e-mail domain (default: the company website)\n',
  );
  process.exit(2);
}
const BASE = `${values.url.replace(/\/+$/, '')}/api/v1`;
const DEMO_PASSWORD = values['demo-password'];
const DOMAIN = values['demo-domain'];

interface NamedUser {
  key: string;
  fullName: string;
  email: string;
}
const NAMED_USERS: NamedUser[] = (values.user ?? []).map((spec, n) => {
  const m = /^\s*(.+?)\s*<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/.exec(spec);
  if (!m) {
    process.stderr.write(`--user must look like "Full Name <e-mail>", got: ${spec}\n`);
    process.exit(2);
  }
  return { key: `named${n}`, fullName: m[1]!, email: m[2]!.toLowerCase() };
});
const EXISTING_USERS = (values['existing-user'] ?? []).map((email, n) => ({
  key: `existing${n}`,
  email: email.trim().toLowerCase(),
}));
/** Staff e-mail domain, settled after sign-in (see main). */
let STAFF_DOMAIN = DOMAIN;
/** Who manages the projects: the named users if given, else the demo project manager. */
const MANAGERS = [...EXISTING_USERS.map((u) => u.key), ...NAMED_USERS.map((u) => u.key)];
const PM1 = MANAGERS[0] ?? 'marta';
const PM2 = MANAGERS[1] ?? PM1;

// ---------------------------------------------------------------- HTTP

class ApiError extends Error {}

let token = '';
let requests = 0;

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    requests++;
    const res = await fetch(`${BASE}/${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429 && attempt < 5) {
      const wait = Number(res.headers.get('retry-after') ?? '5');
      log(`  (rate limited, waiting ${wait}s)`);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const text = await res.text();
    if (!res.ok) {
      throw new ApiError(
        `${method} /api/v1/${path} → ${res.status}\n${text}\nRequest: ${path.startsWith('auth/') ? '(not shown: contains a password)' : JSON.stringify(body)}`,
      );
    }
    if (!text) return undefined as T;
    const json = JSON.parse(text) as { data?: T };
    return (json.data ?? json) as T;
  }
}
const get = <T>(path: string) => call<T>('GET', path);
const post = <T>(path: string, body: unknown = {}) => call<T>('POST', path, body);
const put = <T>(path: string, body: unknown) => call<T>('PUT', path, body);

function log(message: string): void {
  process.stdout.write(`${message}\n`);
}

// ---------------------------------------------------------------- dates (Europe/Budapest)

const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Budapest' }).format(
  new Date(),
);
const TODAY = new Date(`${todayIso}T12:00:00Z`);

/** A date `n` days from today (negative: past), as YYYY-MM-DD. */
function day(n: number): string {
  const d = new Date(TODAY);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** The last `count` working days before today (oldest first). */
function workdaysBack(count: number): string[] {
  const out: string[] = [];
  for (let n = -1; out.length < count; n--) {
    const wd = new Date(`${day(n)}T12:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6) out.unshift(day(n));
  }
  return out;
}
/** An ISO timestamp `n` days from today at hh:mm Budapest time (close enough: UTC+1). */
function at(n: number, hhmm: string): string {
  return new Date(`${day(n)}T${hhmm}:00+01:00`).toISOString();
}

// ---------------------------------------------------------------- response shapes used here

interface Ref {
  id: string;
}
interface Versioned extends Ref {
  version: number;
}
interface RefCode extends Ref {
  code: string;
}
interface Estimate extends Ref {
  revision: { version: number; sections: Ref[] };
}
interface Quotation extends Ref {
  revision: { version: number };
}
interface Accepted extends Ref {
  project: Ref | null;
}
interface Project extends Versioned {
  name: string;
}
interface Paged<T> {
  data: T[];
  meta: { total: number };
}

// ---------------------------------------------------------------- reference data

const ref = {
  unit: {} as Record<string, string>,
  vat: {} as Record<string, string>,
  status: {} as Record<string, string>,
};

async function loadReference(): Promise<void> {
  for (const u of await get<RefCode[]>('units')) ref.unit[u.code] = u.id;
  for (const v of await get<RefCode[]>('vat-rates')) ref.vat[v.code] = v.id;
  for (const s of await get<(Ref & { key: string })[]>('project-statuses'))
    ref.status[s.key] = s.id;
}

const unit = (code: string) => ref.unit[code] ?? fail(`Unit ${code} is missing.`);
const vat27 = () => ref.vat['27'] ?? fail('VAT rate 27% is missing.');

function fail(message: string): never {
  throw new Error(message);
}

// ---------------------------------------------------------------- people

interface Person {
  key: string;
  fullName: string;
  trade: string;
  hourlyCost: string;
  email: string;
}

const PEOPLE: Person[] = [
  {
    key: 'marta',
    fullName: 'Szabó Márta',
    trade: 'projektvezető',
    hourlyCost: '6500',
    email: 'szabo.marta',
  },
  { key: 'bela', fullName: 'Kiss Béla', trade: 'burkoló', hourlyCost: '4200', email: 'kiss.bela' },
  {
    key: 'gabor',
    fullName: 'Nagy Gábor',
    trade: 'vízszerelő',
    hourlyCost: '4500',
    email: 'nagy.gabor',
  },
  {
    key: 'laszlo',
    fullName: 'Tóth László',
    trade: 'kőműves',
    hourlyCost: '4000',
    email: 'toth.laszlo',
  },
  {
    key: 'zoltan',
    fullName: 'Varga Zoltán',
    trade: 'villanyszerelő',
    hourlyCost: '4600',
    email: 'varga.zoltan',
  },
  {
    key: 'peter',
    fullName: 'Horváth Péter',
    trade: 'segédmunkás',
    hourlyCost: '2800',
    email: 'horvath.peter',
  },
];

const emp: Record<string, string> = {};

/** A random password for a named user: 16 letters and digits, after a fixed prefix. */
function newPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `Bf-${[...bytes].map((b) => alphabet[b % alphabet.length]).join('')}`;
}

async function seedPeople(): Promise<{ email: string; role: string; password: string }[]> {
  log('Employees');
  if (EXISTING_USERS.length) {
    const all =
      await get<{ id: string; email: string; fullName: string; employeeId: string | null }[]>(
        'users?pageSize=100',
      );
    for (const [n, u] of EXISTING_USERS.entries()) {
      const user =
        all.find((x) => x.email.toLowerCase() === u.email) ?? fail(`No user ${u.email}.`);
      if (user.employeeId) {
        emp[u.key] = user.employeeId;
        continue;
      }
      const body: CreateEmployeeRequest = {
        fullName: user.fullName,
        trade: n === 0 ? 'ügyvezető' : 'projektvezető',
        phone: null,
        email: u.email,
        employmentType: 'employee',
        hiredOn: day(-1500),
        leftOn: null,
        notes: null,
      };
      emp[u.key] = (await post<Ref>('employees', body)).id;
      const detail = await get<{ version: number }>(`users/${user.id}`);
      await call('PATCH', `users/${user.id}`, {
        version: detail.version,
        employeeId: emp[u.key],
      } satisfies UpdateUserRequest);
    }
  }
  for (const [n, u] of NAMED_USERS.entries()) {
    const body: CreateEmployeeRequest = {
      fullName: u.fullName,
      trade: n === 0 ? 'ügyvezető' : 'projektvezető',
      phone: null,
      email: u.email,
      employmentType: 'employee',
      hiredOn: day(-1500),
      leftOn: null,
      notes: null,
    };
    emp[u.key] = (await post<Ref>('employees', body)).id;
    await post(`employees/${emp[u.key]}/cost-rates`, {
      hourlyCost: n === 0 ? '9000' : '7500',
      validFrom: day(-365),
    } satisfies AddEmployeeCostRateRequest);
  }
  for (const p of PEOPLE) {
    const body: CreateEmployeeRequest = {
      fullName: p.fullName,
      trade: p.trade,
      phone: `+36 30 ${String(1000000 + PEOPLE.indexOf(p) * 137911).slice(0, 3)} ${String(4000 + PEOPLE.indexOf(p) * 731).slice(0, 4)}`,
      email: `${p.email}@${STAFF_DOMAIN}`,
      employmentType: p.key === 'zoltan' ? 'contractor' : 'employee',
      hiredOn: day(-900 + PEOPLE.indexOf(p) * 60),
      leftOn: null,
      notes: null,
    };
    emp[p.key] = (await post<Ref>('employees', body)).id;
    const rate: AddEmployeeCostRateRequest = { hourlyCost: p.hourlyCost, validFrom: day(-365) };
    await post(`employees/${emp[p.key]}/cost-rates`, rate);
  }

  log('Users');
  const users: {
    email: string;
    role: string;
    employee: string | null;
    name: string;
    password?: string;
  }[] = MANAGERS.length
    ? NAMED_USERS.map((u) => ({
        email: u.email,
        role: 'owner',
        employee: emp[u.key]!,
        name: u.fullName,
        password: newPassword(),
      }))
    : [
        {
          email: `szabo.marta@${STAFF_DOMAIN}`,
          role: 'project_manager',
          employee: emp['marta']!,
          name: 'Szabó Márta',
        },
        {
          email: `kiss.bela@${STAFF_DOMAIN}`,
          role: 'worker',
          employee: emp['bela']!,
          name: 'Kiss Béla',
        },
        {
          email: `feher.judit@${STAFF_DOMAIN}`,
          role: 'accountant',
          employee: null,
          name: 'Fehér Judit',
        },
      ];
  const created: { email: string; role: string; password: string }[] = [];
  for (const u of users) {
    const body: CreateUserRequest = {
      email: u.email,
      fullName: u.name,
      roleKeys: [u.role],
      employeeId: u.employee,
    };
    const res = await post<CreateUserResponse>('users', body);
    const reset: ResetPasswordRequest = {
      token: res.passwordLink.token,
      newPassword: u.password ?? DEMO_PASSWORD,
    };
    await post('auth/password/reset', reset);
    created.push({ email: u.email, role: u.role, password: u.password ?? DEMO_PASSWORD });
  }
  return created;
}

// ---------------------------------------------------------------- catalogue and stock

const mat: Record<string, string> = {};
const sup: Record<string, string> = {};
let warehouseId = '';

async function seedCatalogue(): Promise<void> {
  log('Suppliers');
  const suppliers: (CreateSupplierRequest & { key: string })[] = [
    {
      key: 'tuzep',
      name: 'Szekszárdi Tüzép Kft.',
      kind: 'supplier',
      taxNumber: '12345678-2-17',
      contactName: 'Molnár Ferenc',
      phone: '+36 74 555 010',
      email: `rendeles@tuzep.${DOMAIN}`,
    },
    {
      key: 'csempe',
      name: 'Dél-Dunántúli Csempe Kft.',
      kind: 'supplier',
      taxNumber: '23456789-2-17',
      contactName: 'Balogh Erika',
      phone: '+36 72 555 0202',
      email: `info@csempe.${DOMAIN}`,
    },
    {
      key: 'gep',
      name: 'Tolnai Gépkölcsönző Bt.',
      kind: 'rental',
      taxNumber: '34567890-1-17',
      phone: '+36 30 555 0303',
    },
    {
      key: 'villany',
      name: 'Villszer Kft.',
      kind: 'subcontractor',
      taxNumber: '45678901-2-17',
      contactName: 'Lakatos Imre',
      phone: '+36 20 555 0404',
    },
  ];
  for (const { key, ...s } of suppliers) sup[key] = (await post<Ref>('suppliers', s)).id;

  log('Materials');
  const cats: Record<string, string> = {};
  for (const name of ['Burkolás', 'Falazás és vakolás', 'Gépészet', 'Villanyszerelés']) {
    const body: SaveMaterialCategoryRequest = { name };
    cats[name] = (await post<Ref>('material-categories', body)).id;
  }
  const materials: (CreateMaterialRequest & { key: string; stock: string })[] = [
    {
      key: 'ragaszto',
      sku: 'RAG-25',
      name: 'Csemperagasztó flexibilis, 25 kg',
      categoryId: cats['Burkolás'],
      unitId: unit('zsak'),
      isStockTracked: true,
      defaultSupplierId: sup['tuzep'],
      minStockLevel: '20',
      purchasePrice: '6890',
      sellingPrice: '8990',
      stock: '60',
    },
    {
      key: 'fugazo',
      sku: 'FUG-5',
      name: 'Fugázó, szürke, 5 kg',
      categoryId: cats['Burkolás'],
      unitId: unit('zsak'),
      isStockTracked: true,
      defaultSupplierId: sup['tuzep'],
      minStockLevel: '10',
      purchasePrice: '3290',
      sellingPrice: '4290',
      stock: '8',
    },
    {
      key: 'csempe',
      sku: 'CS-3060',
      name: 'Falicsempe 30×60, fehér matt',
      categoryId: cats['Burkolás'],
      unitId: unit('m2'),
      isStockTracked: true,
      defaultSupplierId: sup['csempe'],
      minStockLevel: '0',
      purchasePrice: '7490',
      sellingPrice: '9490',
      stock: '45',
    },
    {
      key: 'jarolap',
      sku: 'JL-6060',
      name: 'Gres járólap 60×60, antracit',
      categoryId: cats['Burkolás'],
      unitId: unit('m2'),
      isStockTracked: true,
      defaultSupplierId: sup['csempe'],
      minStockLevel: '0',
      purchasePrice: '9990',
      sellingPrice: '12490',
      stock: '30',
    },
    {
      key: 'kenhet',
      sku: 'KSZ-7',
      name: 'Kenhető szigetelés, 7 kg',
      categoryId: cats['Burkolás'],
      unitId: unit('db'),
      isStockTracked: true,
      defaultSupplierId: sup['tuzep'],
      minStockLevel: '4',
      purchasePrice: '12990',
      sellingPrice: '15990',
      stock: '12',
    },
    {
      key: 'tegla',
      sku: 'POR-30',
      name: 'Pórusbeton falazóelem 30 cm',
      categoryId: cats['Falazás és vakolás'],
      unitId: unit('db'),
      isStockTracked: true,
      defaultSupplierId: sup['tuzep'],
      minStockLevel: '100',
      purchasePrice: '1190',
      sellingPrice: '1490',
      stock: '400',
    },
    {
      key: 'vakolat',
      sku: 'VAK-40',
      name: 'Gépi alapvakolat, 40 kg',
      categoryId: cats['Falazás és vakolás'],
      unitId: unit('zsak'),
      isStockTracked: true,
      defaultSupplierId: sup['tuzep'],
      minStockLevel: '30',
      purchasePrice: '2490',
      sellingPrice: '3190',
      stock: '25',
    },
    {
      key: 'cso',
      sku: 'PPR-20',
      name: 'PPR cső 20 mm',
      categoryId: cats['Gépészet'],
      unitId: unit('m'),
      isStockTracked: true,
      minStockLevel: '50',
      purchasePrice: '590',
      sellingPrice: '790',
      stock: '160',
    },
    {
      key: 'kabel',
      sku: 'NYM-3x2.5',
      name: 'NYM-J 3×2,5 kábel',
      categoryId: cats['Villanyszerelés'],
      unitId: unit('m'),
      isStockTracked: true,
      minStockLevel: '100',
      purchasePrice: '640',
      sellingPrice: '860',
      stock: '300',
    },
    {
      key: 'szaniter',
      sku: 'WC-FALI',
      name: 'Fali WC szett, beépíthető tartállyal',
      categoryId: cats['Gépészet'],
      unitId: unit('db'),
      isStockTracked: false,
      purchasePrice: '119000',
      sellingPrice: '149000',
      stock: '0',
    },
  ];
  const warehouses = await get<(Ref & { isDefault: boolean })[]>('warehouses');
  warehouseId = (warehouses.find((w) => w.isDefault) ?? warehouses[0] ?? fail('No warehouse.')).id;
  const receipt: ReceiptRequest = {
    warehouseId,
    supplierId: sup['tuzep'],
    documentRef: 'NYITÓ',
    notes: 'Nyitókészlet (demó)',
    lines: [],
  };
  for (const { key, stock, ...m } of materials) {
    mat[key] = (await post<Ref>('materials', m)).id;
    if (m.isStockTracked && Number(stock) > 0) {
      receipt.lines.push({ materialId: mat[key]!, quantity: stock, unitCost: m.purchasePrice! });
    }
  }
  log('Opening stock');
  await post('inventory/receipts', receipt);
}

// ---------------------------------------------------------------- equipment

const equipment: Record<string, Versioned> = {};

async function seedEquipment(): Promise<void> {
  log('Equipment');
  const cat = async (name: string, parentId: string | null = null) => {
    const body: SaveEquipmentCategoryRequest = { name, parentId };
    return (await post<Ref>('equipment-categories', body)).id;
  };
  const tools = await cat('Kéziszerszám');
  const drills = await cat('Fúrógépek', tools);
  const machines = await cat('Építőgép');
  const items: (CreateEquipmentRequest & { key: string })[] = [
    {
      key: 'furo',
      internalCode: 'GEP-001',
      name: 'Akkus ütvefúró',
      categoryId: drills,
      manufacturer: 'Demo Tools',
      model: 'XD-18',
      serialNumber: 'DT18-001245',
      purchaseDate: day(-500),
      purchasePrice: '89000',
      condition: 'good',
      homeWarehouseId: warehouseId,
      internalDailyRate: '3000',
    },
    {
      key: 'veso',
      internalCode: 'GEP-002',
      name: 'Vésőgép 10 kg',
      categoryId: tools,
      manufacturer: 'Demo Tools',
      model: 'VH-10',
      serialNumber: 'VH10-77812',
      purchaseDate: day(-700),
      purchasePrice: '215000',
      condition: 'fair',
      homeWarehouseId: warehouseId,
      internalDailyRate: '8000',
    },
    {
      key: 'vago',
      internalCode: 'GEP-003',
      name: 'Csempevágó 120 cm',
      categoryId: tools,
      purchaseDate: day(-300),
      purchasePrice: '64000',
      condition: 'good',
      homeWarehouseId: warehouseId,
      internalDailyRate: '2500',
    },
    {
      key: 'kevero',
      internalCode: 'GEP-004',
      name: 'Betonkeverő 160 l',
      categoryId: machines,
      manufacturer: 'Demo Machines',
      model: 'BK-160',
      serialNumber: 'BK160-0099',
      purchaseDate: day(-1100),
      purchasePrice: '129000',
      condition: 'fair',
      homeWarehouseId: warehouseId,
      internalDailyRate: '5000',
    },
    {
      key: 'allvany',
      internalCode: 'GEP-005',
      name: 'Gurulóállvány 6 m',
      categoryId: machines,
      purchaseDate: day(-800),
      purchasePrice: '340000',
      condition: 'good',
      homeWarehouseId: warehouseId,
      internalDailyRate: '6000',
    },
  ];
  for (const { key, ...e } of items) equipment[key] = await post<Versioned>('equipment', e);
}

// ---------------------------------------------------------------- customers

const cust: Record<string, string> = {};

async function seedCustomers(): Promise<void> {
  log('Customers');
  const customers: (CreateCustomerRequest & { key: string })[] = [
    {
      key: 'szabo',
      type: 'individual',
      name: 'Szabó Péter',
      email: `szabo.peter@${DOMAIN}`,
      phone: '+36 30 987 6543',
      billingAddress: {
        postalCode: '7100',
        city: 'Szekszárd',
        street: 'Kadarka utca 12.',
        country: 'HU',
      },
      contacts: [
        {
          name: 'Szabó Péterné',
          role: 'feleség',
          phone: '+36 30 123 4567',
          email: null,
          isPrimary: true,
        },
      ],
    },
    {
      key: 'horvath',
      type: 'individual',
      name: 'Horváth Eszter',
      email: `horvath.eszter@${DOMAIN}`,
      phone: '+36 20 111 2222',
      billingAddress: {
        postalCode: '7150',
        city: 'Bonyhád',
        street: 'Perczel Mór utca 31.',
        country: 'HU',
      },
      contacts: [],
    },
    {
      key: 'kovacs',
      type: 'individual',
      name: 'Kovács Tamás',
      email: `kovacs.tamas@${DOMAIN}`,
      phone: '+36 70 333 4444',
      billingAddress: {
        postalCode: '7030',
        city: 'Paks',
        street: 'Dózsa György út 54. 2/7',
        country: 'HU',
      },
      contacts: [],
    },
    {
      key: 'nemeth',
      type: 'individual',
      name: 'Németh Anikó',
      phone: '+36 30 555 6666',
      billingAddress: {
        postalCode: '7144',
        city: 'Decs',
        street: 'Kossuth Lajos utca 5.',
        country: 'HU',
      },
      contacts: [],
    },
    {
      key: 'lakopark',
      type: 'company',
      name: 'Sió-Lakópark Kft.',
      taxNumber: '12345678-2-17',
      email: `iroda@siolakopark.${DOMAIN}`,
      phone: '+36 74 555 1234',
      billingAddress: {
        postalCode: '7100',
        city: 'Szekszárd',
        street: 'Rákóczi utca 120.',
        country: 'HU',
      },
      contacts: [
        {
          name: 'Varga Ildikó',
          role: 'műszaki vezető',
          email: `varga.ildiko@siolakopark.${DOMAIN}`,
          phone: '+36 74 555 1234',
          isPrimary: true,
        },
      ],
    },
    {
      key: 'irodahaz',
      type: 'company',
      name: 'Tolnai Agrár Zrt.',
      taxNumber: '87654321-2-17',
      email: `uzemeltetes@tolnaiagrar.${DOMAIN}`,
      phone: '+36 74 555 9876',
      billingAddress: {
        postalCode: '7130',
        city: 'Tolna',
        street: 'Ipari park 3.',
        country: 'HU',
      },
      contacts: [
        {
          name: 'Fekete Gergely',
          role: 'létesítményvezető',
          email: null,
          phone: '+36 30 555 9876',
          isPrimary: true,
        },
      ],
    },
    {
      key: 'biro',
      type: 'individual',
      name: 'Bíró Gergely',
      email: `biro.gergely@${DOMAIN}`,
      phone: '+36 30 444 1290',
      billingAddress: {
        postalCode: '7140',
        city: 'Bátaszék',
        street: 'Budai utca 87.',
        country: 'HU',
      },
      contacts: [
        {
          name: 'Bíró Gergelyné',
          role: 'feleség',
          email: null,
          phone: '+36 30 444 1291',
          isPrimary: false,
        },
      ],
    },
  ];
  for (const { key, ...c } of customers) cust[key] = (await post<Ref>('customers', c)).id;
}

// ---------------------------------------------------------------- estimates and quotations

interface ItemSpec {
  name: string;
  unit: string;
  quantity: string;
  labor: string;
  material?: string;
  materials?: { key: string; normQty: string; wastePct?: string }[];
  /** Components items: skilled hours per unit (at SKILLED_RATE); `labor` is ignored. */
  hours?: string;
}

/** Hourly rate for the labour lines of components items. */
const SKILLED_RATE = '8500';
interface SectionSpec {
  name: string;
  items: ItemSpec[];
}

async function estimate(
  body: CreateCostEstimateRequest,
  sections: SectionSpec[],
  profitPercent: string,
): Promise<Estimate> {
  let e = await post<Estimate>('cost-estimates', body);
  for (const s of sections) {
    const section: SaveSectionRequest = { name: s.name, version: e.revision.version };
    e = await post<Estimate>(`cost-estimates/${e.id}/sections`, section);
    const sectionId = e.revision.sections.at(-1)!.id;
    for (const it of s.items) {
      const item: SaveItemRequest = {
        sectionId,
        name: it.name,
        unitId: unit(it.unit),
        quantity: it.quantity,
        version: e.revision.version,
        ...(it.materials
          ? {
              materials: it.materials.map((m) => ({
                materialId: mat[m.key]!,
                normQty: m.normQty,
                wastePct: m.wastePct,
              })),
              labor: [{ name: 'Szakmunka', normHours: it.hours ?? '1', hourlyRate: SKILLED_RATE }],
            }
          : {
              pricingMode: 'manual',
              unitLaborCost: it.labor,
              unitMaterialCost: it.material ?? '0',
            }),
      };
      e = await post<Estimate>(`cost-estimates/${e.id}/items`, item);
    }
  }
  const additions: SaveAdditionsRequest = {
    version: e.revision.version,
    additions: [
      { kind: 'overhead', method: 'percent', base: 'direct', percent: '8' },
      { kind: 'profit', method: 'percent', base: 'direct', percent: profitPercent },
    ],
  };
  e = await put<Estimate>(`cost-estimates/${e.id}/additions`, additions);
  return post<Estimate>(`cost-estimates/${e.id}/finalize`, { version: e.revision.version });
}

async function quotationFrom(e: Estimate, body: GenerateQuotationRequest): Promise<Quotation> {
  return post<Quotation>(`cost-estimates/${e.id}/quotation`, body);
}

async function send(q: Quotation): Promise<Quotation> {
  return post<Quotation>(`quotations/${q.id}/send`, { version: q.revision.version });
}

async function decide(
  q: Quotation,
  decision: 'accepted' | 'rejected',
  note?: string,
): Promise<Accepted> {
  const sent = await send(q);
  const body: QuotationDecisionRequest = {
    version: sent.revision.version,
    decision,
    note: note ?? null,
  };
  return post<Accepted>(`quotations/${q.id}/decision`, body);
}

const BATHROOM: SectionSpec[] = [
  {
    name: 'Bontás',
    items: [
      {
        name: 'Meglévő csempe és járólap bontása',
        unit: 'm2',
        quantity: '32',
        labor: '2800',
        material: '0',
      },
      {
        name: 'Szanitertárgyak leszerelése',
        unit: 'klt',
        quantity: '1',
        labor: '45000',
        material: '0',
      },
      {
        name: 'Sitt elszállítása konténerrel',
        unit: 'klt',
        quantity: '1',
        labor: '15000',
        material: '68000',
      },
    ],
  },
  {
    name: 'Gépészet',
    items: [
      {
        name: 'Víz- és lefolyóvezeték cseréje',
        unit: 'klt',
        quantity: '1',
        labor: '180000',
        material: '95000',
      },
      { name: 'Fali WC beépítése', unit: 'db', quantity: '1', labor: '38000', material: '149000' },
    ],
  },
  {
    name: 'Burkolás',
    items: [
      {
        name: 'Kenhető szigetelés zuhany körül',
        unit: 'm2',
        quantity: '9',
        labor: '0',
        hours: '0.4',
        materials: [{ key: 'kenhet', normQty: '0.25' }],
      },
      {
        name: 'Falburkolás 30×60',
        unit: 'm2',
        quantity: '24',
        labor: '0',
        hours: '1.1',
        materials: [
          { key: 'csempe', normQty: '1', wastePct: '10' },
          { key: 'ragaszto', normQty: '0.2' },
          { key: 'fugazo', normQty: '0.06' },
        ],
      },
      {
        name: 'Padlóburkolás 60×60',
        unit: 'm2',
        quantity: '8',
        labor: '0',
        hours: '1.25',
        materials: [
          { key: 'jarolap', normQty: '1', wastePct: '8' },
          { key: 'ragaszto', normQty: '0.25' },
          { key: 'fugazo', normQty: '0.05' },
        ],
      },
    ],
  },
];

const ROOF: SectionSpec[] = [
  {
    name: 'Előkészítés',
    items: [
      { name: 'Állványozás', unit: 'm2', quantity: '180', labor: '1200', material: '900' },
      {
        name: 'Régi cserépfedés bontása',
        unit: 'm2',
        quantity: '140',
        labor: '1800',
        material: '0',
      },
    ],
  },
  {
    name: 'Tetőfedés',
    items: [
      {
        name: 'Páraáteresztő fólia és ellenléc',
        unit: 'm2',
        quantity: '140',
        labor: '1600',
        material: '1900',
      },
      { name: 'Betoncserép fedés', unit: 'm2', quantity: '140', labor: '3900', material: '5200' },
      { name: 'Bádogos munkák', unit: 'fm', quantity: '46', labor: '4500', material: '6800' },
    ],
  },
];

const KITCHEN: SectionSpec[] = [
  {
    name: 'Falazás',
    items: [
      {
        name: 'Válaszfal pórusbetonból',
        unit: 'm2',
        quantity: '14',
        labor: '0',
        hours: '0.75',
        materials: [{ key: 'tegla', normQty: '8.5', wastePct: '5' }],
      },
      {
        name: 'Gépi vakolás',
        unit: 'm2',
        quantity: '62',
        labor: '0',
        hours: '0.35',
        materials: [{ key: 'vakolat', normQty: '0.4' }],
      },
    ],
  },
  {
    name: 'Villanyszerelés',
    items: [
      {
        name: 'Konyhai áramkörök kiépítése',
        unit: 'klt',
        quantity: '1',
        labor: '0',
        hours: '19',
        materials: [{ key: 'kabel', normQty: '85' }],
      },
    ],
  },
];

/** A 1970s detached house: insulation and render, about 160 m² of wall. */
const FACADE: SectionSpec[] = [
  {
    name: 'Előkészítés',
    items: [
      {
        name: 'Homlokzati állvány bérlése és felállítása (6 hét)',
        unit: 'm2',
        quantity: '210',
        labor: '900',
        material: '1400',
      },
      {
        name: 'Régi festék és laza vakolat eltávolítása',
        unit: 'm2',
        quantity: '160',
        labor: '1500',
        material: '150',
      },
      { name: 'Ablakpárkányok bontása', unit: 'fm', quantity: '24', labor: '1800', material: '0' },
    ],
  },
  {
    name: 'Hőszigetelés',
    items: [
      {
        name: 'Grafitos EPS 15 cm ragasztása, dübelezése',
        unit: 'm2',
        quantity: '160',
        labor: '5200',
        material: '7900',
      },
      {
        name: 'Üvegszövet háló beágyazása',
        unit: 'm2',
        quantity: '160',
        labor: '1900',
        material: '1100',
      },
      {
        name: 'Kávák szigetelése, élvédők',
        unit: 'fm',
        quantity: '96',
        labor: '2400',
        material: '900',
      },
      { name: 'Lábazati XPS 8 cm', unit: 'm2', quantity: '28', labor: '5600', material: '6200' },
    ],
  },
  {
    name: 'Vakolás és befejezés',
    items: [
      {
        name: 'Szilikon vékonyvakolat 1,5 mm, színezve',
        unit: 'm2',
        quantity: '160',
        labor: '2600',
        material: '3900',
      },
      {
        name: 'Új alumínium ablakpárkányok',
        unit: 'fm',
        quantity: '24',
        labor: '2200',
        material: '6400',
      },
      {
        name: 'Állványbontás, takarítás',
        unit: 'klt',
        quantity: '1',
        labor: '85000',
        material: '0',
      },
    ],
  },
];

const OFFICE: SectionSpec[] = [
  {
    name: 'Festés',
    items: [
      {
        name: 'Falfelületek glettelése, festése',
        unit: 'm2',
        quantity: '640',
        labor: '1900',
        material: '650',
      },
      { name: 'Álmennyezet javítása', unit: 'm2', quantity: '45', labor: '4800', material: '3100' },
    ],
  },
];

// ---------------------------------------------------------------- projects

async function project(id: string): Promise<Project> {
  return get<Project>(`projects/${id}`);
}

async function setStatus(id: string, key: string, comment: string): Promise<void> {
  const p = await project(id);
  const body: ChangeProjectStatusRequest = {
    version: p.version,
    statusId: ref.status[key] ?? fail(`Status ${key}?`),
    comment,
  };
  await post(`projects/${id}/status`, body);
}

async function setManager(
  id: string,
  key: string,
  more: Omit<UpdateProjectRequest, 'version'> = {},
): Promise<void> {
  const p = await project(id);
  await call('PATCH', `projects/${id}`, {
    version: p.version,
    managerEmployeeId: emp[key],
    ...more,
  } satisfies UpdateProjectRequest);
}

async function phasesOf(id: string): Promise<(Ref & { name: string })[]> {
  return get<(Ref & { name: string })[]>(`projects/${id}/phases`);
}

async function addMembers(projectId: string, members: [string, string][]): Promise<void> {
  for (const [key, role] of members) {
    await post(`projects/${projectId}/members`, {
      employeeId: emp[key],
      projectRole: role,
      assignedFrom: day(-30),
    });
  }
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  log(`BuildFlow demo data → ${BASE}`);
  const login: LoginRequest = { email: values.email!, password: values.password! };
  token = (await post<{ accessToken: string }>('auth/login', login)).accessToken;

  const res = await fetch(`${BASE}/projects?pageSize=1`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { meta } = (await res.json()) as Paged<Ref>;
  if (meta.total > 0 && !values.force) {
    fail(
      `This installation already has ${meta.total} project(s). Use --force to add demo data anyway.`,
    );
  }

  const company = await get<{ website: string | null; shortName: string | null }>('company');
  STAFF_DOMAIN =
    values['staff-domain'] ??
    (company.website
      ? new URL(
          company.website.includes('://') ? company.website : `https://${company.website}`,
        ).hostname.replace(/^www\./, '')
      : DOMAIN);
  log(`Staff e-mail domain: ${STAFF_DOMAIN}`);

  await loadReference();
  const users = await seedPeople();
  await seedCatalogue();
  await seedEquipment();
  await seedCustomers();

  // --- Quotations: three accepted (they become projects), one waiting, one rejected, one draft.
  log('Cost estimates and quotations');
  const bathEst = await estimate(
    {
      name: 'Fürdőszoba felújítás – Szekszárd',
      customerId: cust['szabo'],
      vatRateId: vat27(),
      notes: 'Kb. 6 m² fürdő, zuhanyzóval.',
    },
    BATHROOM,
    '15',
  );
  const bathQ = await quotationFrom(bathEst, {
    detail: 'sections',
    title: 'Fürdőszoba felújítás – Szekszárd',
  });
  const bath =
    (await decide(bathQ, 'accepted', 'Telefonon elfogadva, szerződés aláírva.')).project ??
    fail('No project from the accepted quotation.');

  const roofEst = await estimate(
    { name: 'Tetőcsere – Bonyhád', customerId: cust['horvath'], vatRateId: vat27() },
    ROOF,
    '12',
  );
  const roofQ = await quotationFrom(roofEst, { detail: 'items', title: 'Tetőcsere – Bonyhád' });
  const roof = (await decide(roofQ, 'accepted')).project ?? fail('No project.');

  const kitchenEst = await estimate(
    { name: 'Konyha átalakítás – Paks', customerId: cust['kovacs'], vatRateId: vat27() },
    KITCHEN,
    '18',
  );
  const kitchenQ = await quotationFrom(kitchenEst, {
    detail: 'sections',
    title: 'Konyha átalakítás – Paks',
  });
  const kitchen = (await decide(kitchenQ, 'accepted')).project ?? fail('No project.');

  const officeEst = await estimate(
    { name: 'Irodaépület festése – Tolna', customerId: cust['irodahaz'], vatRateId: vat27() },
    OFFICE,
    '10',
  );
  await send(
    await quotationFrom(officeEst, { detail: 'lump_sum', title: 'Irodaépület festése – Tolna' }),
  );

  const lostEst = await estimate(
    { name: 'Lépcsőház felújítás – Szekszárd', customerId: cust['lakopark'], vatRateId: vat27() },
    OFFICE,
    '20',
  );
  await decide(
    await quotationFrom(lostEst, { detail: 'sections', title: 'Lépcsőház felújítás – Szekszárd' }),
    'rejected',
    'Olcsóbb ajánlatot választottak.',
  );

  const draft: CreateQuotationRequest = {
    customerId: cust['nemeth']!,
    title: 'Terasz burkolása',
    description: 'Kb. 20 m² fagyálló burkolat, lépcsővel.',
    items: [
      {
        category: 'labor',
        description: 'Aljzat előkészítése',
        quantity: '20',
        unitId: unit('m2'),
        unitPrice: '4500',
        vatRateId: vat27(),
      },
      {
        category: 'labor',
        description: 'Fagyálló burkolat lerakása',
        quantity: '20',
        unitId: unit('m2'),
        unitPrice: '11000',
        vatRateId: vat27(),
      },
      {
        category: 'material',
        description: 'Fagyálló gres lap, ragasztó, fuga',
        quantity: '22',
        unitId: unit('m2'),
        unitPrice: '14500',
        vatRateId: vat27(),
      },
    ],
  };
  await post('quotations', draft);

  // Accepted, starts in about ten days: the next big job.
  const facadeEst = await estimate(
    {
      name: 'Homlokzati hőszigetelés – Bátaszék',
      customerId: cust['biro'],
      vatRateId: vat27(),
      notes: '1978-as kockaház, 15 cm grafitos EPS, színezett szilikon vakolat.',
    },
    FACADE,
    '14',
  );
  const facade =
    (
      await decide(
        await quotationFrom(facadeEst, {
          detail: 'sections',
          title: 'Homlokzati hőszigetelés – Bátaszék',
        }),
        'accepted',
        'Szerződés aláírva, előleg a kezdés előtt.',
      )
    ).project ?? fail('No project.');

  // --- A lead without a quotation yet, and a finished job.
  log('Projects');
  const leadBody = {
    name: 'Garázs építése – Decs',
    customerId: cust['nemeth'],
    description: 'Kétállásos garázs, előzetes felmérés kell.',
    siteAddress: { postalCode: '7144', city: 'Decs', street: 'Kossuth Lajos utca 5.' },
    managerEmployeeId: emp[PM1],
    priority: 'normal',
    plannedStart: day(45),
    plannedEnd: day(120),
  };
  await post<Ref>('projects', leadBody);
  const doneBody = {
    name: 'Lakás festése – Paks',
    customerId: cust['kovacs'],
    managerEmployeeId: emp[PM2],
    plannedStart: day(-75),
    plannedEnd: day(-60),
    memberIds: [emp['laszlo'], emp['peter']],
  };
  const done = await post<Ref>('projects', doneBody);
  await setStatus(done.id, 'contracted', 'Szóbeli megrendelés.');
  await setStatus(done.id, 'in_progress', 'Kezdés.');
  await setStatus(done.id, 'completed', 'Átadva, ügyfél elégedett.');

  // --- Running projects: team, status, phases.
  await addMembers(bath.id, [
    [PM1, 'projektvezető'],
    ['bela', 'burkoló'],
    ['gabor', 'vízszerelő'],
    ['peter', 'segédmunkás'],
  ]);
  await addMembers(roof.id, [
    [PM2, 'projektvezető'],
    ['laszlo', 'kőműves'],
    ['peter', 'segédmunkás'],
  ]);
  await addMembers(kitchen.id, [
    [PM1, 'projektvezető'],
    ['laszlo', 'kőműves'],
    ['zoltan', 'villanyszerelő'],
  ]);
  await setManager(bath.id, PM1, {
    siteAddress: { postalCode: '7100', city: 'Szekszárd', street: 'Kadarka utca 12.' },
    siteContact: { name: 'Szabó Péterné', phone: '+36 30 123 4567', email: null },
  });
  await setManager(roof.id, PM2, {
    siteAddress: { postalCode: '7150', city: 'Bonyhád', street: 'Perczel Mór utca 31.' },
  });
  await setManager(kitchen.id, PM1, {
    siteAddress: { postalCode: '7030', city: 'Paks', street: 'Dózsa György út 54. 2/7' },
  });
  await setManager(facade.id, PM2);
  await addMembers(facade.id, [
    [PM2, 'projektvezető'],
    ['laszlo', 'kőműves'],
    ['peter', 'segédmunkás'],
  ]);
  const facadeProject = await project(facade.id);
  await call('PATCH', `projects/${facade.id}`, {
    version: facadeProject.version,
    siteAddress: { postalCode: '7140', city: 'Bátaszék', street: 'Budai utca 87.' },
    siteContact: { name: 'Bíró Gergely', phone: '+36 30 444 1290', email: null },
    plannedStart: day(10),
    plannedEnd: day(52),
    priority: 'high',
  } satisfies UpdateProjectRequest);
  await setStatus(bath.id, 'in_progress', 'Munkaterület átvéve.');
  await setStatus(roof.id, 'in_progress', 'Állványozás elkezdve.');
  const bathPhases = await phasesOf(bath.id);
  const roofPhases = await phasesOf(roof.id);
  const phase = (list: (Ref & { name: string })[], name: string) =>
    list.find((p) => p.name === name)?.id ?? null;

  // --- Tasks.
  log('Tasks');
  const tasks: CreateTaskRequest[] = [
    {
      title: 'Csempe megrendelése',
      projectId: bath.id,
      phaseId: phase(bathPhases, 'Burkolás'),
      status: 'completed',
      priority: 'high',
      dueDate: day(-10),
      assigneeIds: [emp[PM1]!],
    },
    {
      title: 'Vízszerelő egyeztetés',
      projectId: bath.id,
      phaseId: phase(bathPhases, 'Gépészet'),
      status: 'in_progress',
      priority: 'high',
      dueDate: day(-2),
      assigneeIds: [emp['gabor']!],
    },
    {
      title: 'Szigetelés száradás ellenőrzése',
      projectId: bath.id,
      phaseId: phase(bathPhases, 'Burkolás'),
      status: 'todo',
      priority: 'normal',
      dueDate: day(2),
      assigneeIds: [emp['bela']!],
    },
    {
      title: 'Falburkolás',
      projectId: bath.id,
      phaseId: phase(bathPhases, 'Burkolás'),
      status: 'todo',
      priority: 'normal',
      startDate: day(3),
      dueDate: day(8),
      assigneeIds: [emp['bela']!, emp['peter']!],
    },
    {
      title: 'Szaniterek beépítése',
      projectId: bath.id,
      phaseId: phase(bathPhases, 'Gépészet'),
      status: 'todo',
      priority: 'normal',
      dueDate: day(12),
      assigneeIds: [emp['gabor']!],
    },
    {
      title: 'Bontás',
      projectId: bath.id,
      phaseId: phase(bathPhases, 'Bontás'),
      status: 'completed',
      priority: 'normal',
      dueDate: day(-12),
      assigneeIds: [emp['peter']!],
    },
    {
      title: 'Tetőléc anyagkigyűjtés',
      projectId: roof.id,
      phaseId: phase(roofPhases, 'Tetőfedés'),
      status: 'todo',
      priority: 'normal',
      dueDate: day(4),
      assigneeIds: [emp['laszlo']!],
    },
    {
      title: 'Bádogos ajánlat bekérése',
      projectId: roof.id,
      status: 'review',
      priority: 'normal',
      dueDate: day(1),
      assigneeIds: [emp[PM2]!],
    },
    {
      title: 'Cserépbontás',
      projectId: roof.id,
      phaseId: phase(roofPhases, 'Előkészítés'),
      status: 'in_progress',
      priority: 'urgent',
      dueDate: day(-1),
      assigneeIds: [emp['laszlo']!, emp['peter']!],
    },
    {
      title: 'Konyhaterv egyeztetése az ügyféllel',
      projectId: kitchen.id,
      status: 'todo',
      priority: 'high',
      dueDate: day(5),
      assigneeIds: [emp[PM1]!],
    },
    {
      title: 'Elektromos tervrajz bekérése',
      projectId: kitchen.id,
      status: 'todo',
      priority: 'normal',
      dueDate: day(9),
      assigneeIds: [emp['zoltan']!],
    },
    {
      title: 'Kisteherautó műszaki vizsga',
      status: 'todo',
      priority: 'high',
      dueDate: day(6),
      assigneeIds: [emp[PM2]!],
    },
    {
      title: 'Raktár leltár',
      status: 'todo',
      priority: 'low',
      dueDate: day(20),
      assigneeIds: [emp['peter']!],
    },
  ];
  tasks.push(
    {
      title: 'Állvány megrendelése (Tolnai Gépkölcsönző Bt.)',
      projectId: facade.id,
      status: 'todo',
      priority: 'high',
      dueDate: day(5),
      assigneeIds: [emp[PM2]!],
    },
    {
      title: 'EPS és ragasztó ajánlatkérés két beszállítótól',
      projectId: facade.id,
      status: 'in_progress',
      priority: 'normal',
      dueDate: day(3),
      assigneeIds: [emp[PM2]!],
    },
    {
      title: 'Színminta egyeztetése az ügyféllel',
      projectId: facade.id,
      status: 'todo',
      priority: 'normal',
      dueDate: day(8),
      assigneeIds: [emp[PM2]!],
    },
    {
      title: 'Előlegszámla kiállítása – Bátaszék',
      projectId: facade.id,
      status: 'todo',
      priority: 'high',
      dueDate: day(2),
      assigneeIds: [emp[PM1]!],
    },
  );
  for (const t of tasks) await post('tasks', t);

  // --- Work reports: the last two weeks on the bathroom and the roof.
  log('Work reports');
  const days = workdaysBack(9);
  for (const [i, date] of days.entries()) {
    const last = i === days.length - 1;
    const bathReport: SaveWorkReportRequest = {
      projectId: bath.id,
      phaseId: phase(bathPhases, i < 3 ? 'Bontás' : i < 6 ? 'Gépészet' : 'Burkolás'),
      reportDate: date,
      description:
        i < 3
          ? 'Bontás, sitt kihordása.'
          : i < 6
            ? 'Vezetékcsere, nyomáspróba.'
            : 'Aljzat előkészítése, szigetelés.',
      entries: [
        {
          employeeId: emp[i < 6 ? 'gabor' : 'bela']!,
          startTime: '07:00',
          endTime: '15:30',
          breakMinutes: 30,
        },
        { employeeId: emp['peter']!, startTime: '07:00', endTime: '15:30', breakMinutes: 30 },
      ],
      submit: true,
    };
    const r = await post<Versioned>('work-reports', bathReport);
    if (!last) await post(`work-reports/${r.id}/approve`, { version: r.version });

    if (i >= 4) {
      const roofReport: SaveWorkReportRequest = {
        projectId: roof.id,
        phaseId: phase(roofPhases, 'Előkészítés'),
        reportDate: date,
        description: i === 4 ? 'Állvány felállítása.' : 'Cserépbontás, léc ellenőrzése.',
        entries: [
          { employeeId: emp['laszlo']!, startTime: '07:30', endTime: '16:00', breakMinutes: 30 },
          { employeeId: emp['peter']!, hours: '4', description: 'Délután a tetőn' },
        ],
        submit: !last,
      };
      const rr = await post<Versioned>('work-reports', roofReport);
      if (i < days.length - 2) await post(`work-reports/${rr.id}/approve`, { version: rr.version });
    }
  }

  // --- Stock to the bathroom, the drill and the mixer out on site.
  log('Stock issues and equipment');
  const issue: IssueRequest = {
    warehouseId,
    projectId: bath.id,
    phaseId: phase(bathPhases, 'Burkolás'),
    notes: 'Kiszállítás a helyszínre',
    lines: [
      { materialId: mat['ragaszto']!, quantity: '12' },
      { materialId: mat['csempe']!, quantity: '27' },
      { materialId: mat['kenhet']!, quantity: '3' },
      { materialId: mat['fugazo']!, quantity: '3' },
    ],
  };
  await post('inventory/issues', issue);
  await post('inventory/issues', {
    warehouseId,
    projectId: roof.id,
    lines: [{ materialId: mat['vakolat']!, quantity: '6' }],
  } satisfies IssueRequest);
  const assignDrill: AssignEquipmentRequest = {
    projectId: bath.id,
    employeeId: emp['bela'],
    expectedReturnAt: day(10),
    version: equipment['furo']!.version,
  };
  await post(`equipment/${equipment['furo']!.id}/assign`, assignDrill);
  const assignScaffold: AssignEquipmentRequest = {
    projectId: roof.id,
    expectedReturnAt: day(-1),
    version: equipment['allvany']!.version,
    notes: 'Visszahozatal csúszik',
  };
  await post(`equipment/${equipment['allvany']!.id}/assign`, assignScaffold);

  // --- Expenses: supplier invoices on projects and the warehouse.
  log('Expenses');
  const expenses: SaveExpenseRequest[] = [
    {
      supplierId: sup['csempe'],
      documentNumber: 'CSC-2026/1187',
      documentDate: day(-14),
      dueDate: day(-6),
      post: true,
      lines: [
        {
          description: 'Gres járólap 60×60',
          materialId: mat['jarolap'],
          quantity: '10',
          unitCode: 'm2',
          unitPriceNet: '9990',
          vatRateId: vat27(),
          allocation: 'warehouse',
          warehouseId,
        },
        {
          description: 'Díszcsík, élvédő',
          quantity: '1',
          unitCode: 'klt',
          unitPriceNet: '38500',
          vatRateId: vat27(),
          allocation: 'project',
          projectId: bath.id,
          costCategory: 'material',
        },
      ],
    },
    {
      supplierId: sup['gep'],
      documentNumber: 'GK-0451',
      documentDate: day(-8),
      dueDate: day(7),
      post: true,
      lines: [
        {
          description: 'Konténer bérlés és elszállítás',
          quantity: '1',
          unitCode: 'klt',
          unitPriceNet: '68000',
          vatRateId: vat27(),
          allocation: 'project',
          projectId: bath.id,
          costCategory: 'equipment',
        },
      ],
    },
    {
      supplierId: sup['villany'],
      documentNumber: 'VSZ-2026-033',
      documentDate: day(-4),
      dueDate: day(11),
      post: true,
      lines: [
        {
          description: 'Kábelezés előkészítése (alvállalkozó)',
          quantity: '1',
          unitCode: 'klt',
          unitPriceNet: '120000',
          vatRateId: vat27(),
          allocation: 'project',
          projectId: kitchen.id,
          costCategory: 'subcontract',
        },
      ],
    },
    {
      vendorName: 'Benzinkút',
      documentNumber: 'NY-778812',
      documentDate: day(-3),
      post: true,
      lines: [
        {
          description: 'Üzemanyag, kisteherautó',
          quantity: '1',
          unitCode: 'klt',
          unitPriceNet: '31496',
          vatRateId: vat27(),
          allocation: 'overhead',
        },
      ],
    },
    {
      supplierId: sup['tuzep'],
      documentNumber: 'TZ-2026/0099',
      documentDate: day(-1),
      lines: [
        {
          description: 'Pórusbeton falazóelem',
          materialId: mat['tegla'],
          quantity: '120',
          unitCode: 'db',
          unitPriceNet: '1190',
          vatRateId: vat27(),
          allocation: 'project',
          projectId: kitchen.id,
        },
      ],
    },
  ];
  const posted: (Versioned & { totalGross: string })[] = [];
  for (const x of expenses)
    posted.push(await post<Versioned & { totalGross: string }>('expenses', x));
  const pay: RecordPaymentRequest = {
    amount: posted[0]!.totalGross,
    paidOn: day(-7),
    method: 'transfer',
    reference: 'Átutalás',
  };
  await post(`expenses/${posted[0]!.id}/payments`, pay);
  await post(`expenses/${posted[3]!.id}/payments`, {
    amount: posted[3]!.totalGross,
    paidOn: day(-3),
    method: 'card',
  } satisfies RecordPaymentRequest);

  // --- Invoices: advance paid, a partial one overdue, the finished job paid.
  log('Invoices and payments');
  const year = todayIso.slice(0, 4);
  const invoices: SaveInvoiceRequest[] = [
    {
      invoiceNumber: `E-${year}-001`,
      projectId: bath.id,
      kind: 'advance',
      description: 'Előleg, 30%',
      issueDate: day(-20),
      fulfilmentDate: day(-20),
      dueDate: day(-12),
      net: '600000',
      vatRateId: vat27(),
    },
    {
      invoiceNumber: `E-${year}-002`,
      projectId: roof.id,
      kind: 'advance',
      description: 'Előleg, anyagbeszerzésre',
      issueDate: day(-18),
      fulfilmentDate: day(-18),
      dueDate: day(-10),
      net: '850000',
      vatRateId: vat27(),
    },
    {
      invoiceNumber: `E-${year}-003`,
      projectId: bath.id,
      kind: 'partial',
      description: 'Részszámla: bontás és gépészet',
      issueDate: day(-9),
      fulfilmentDate: day(-9),
      dueDate: day(-1),
      net: '540000',
      vatRateId: vat27(),
    },
    {
      invoiceNumber: `E-${year}-004`,
      projectId: done.id,
      kind: 'final',
      description: 'Végszámla: lakás festése',
      issueDate: day(-58),
      fulfilmentDate: day(-60),
      dueDate: day(-50),
      net: '780000',
      vatRateId: vat27(),
    },
  ];
  const issued: (Ref & { gross: string })[] = [];
  for (const inv of invoices) issued.push(await post<Ref & { gross: string }>('invoices', inv));
  await post(`invoices/${issued[0]!.id}/payments`, {
    amount: issued[0]!.gross,
    paidOn: day(-14),
    method: 'transfer',
    reference: 'Szabó P. utalás',
  } satisfies RecordPaymentRequest);
  await post(`invoices/${issued[1]!.id}/payments`, {
    amount: '500000',
    paidOn: day(-11),
    method: 'transfer',
  } satisfies RecordPaymentRequest);
  await post(`invoices/${issued[3]!.id}/payments`, {
    amount: issued[3]!.gross,
    paidOn: day(-52),
    method: 'cash',
  } satisfies RecordPaymentRequest);

  // --- Calendar and notes.
  log('Calendar and notes');
  const events: SaveCalendarEventRequest[] = [
    {
      type: 'site_visit',
      title: 'Felmérés – garázs',
      start: at(2, '09:00'),
      end: at(2, '10:30'),
      allDay: false,
      location: 'Decs, Kossuth Lajos utca 5.',
      customerId: cust['nemeth'],
      attendeeIds: [emp[PM1]!, emp['laszlo']!],
    },
    {
      type: 'meeting',
      title: 'Csempeválasztás az ügyféllel',
      start: at(1, '16:00'),
      end: at(1, '17:00'),
      allDay: false,
      location: 'Dél-Dunántúli Csempe bemutatóterem, Szekszárd',
      projectId: bath.id,
      attendeeIds: [emp[PM1]!, emp['bela']!],
    },
    {
      type: 'deadline',
      title: 'Tetőfedés befejezése',
      start: day(14),
      end: day(14),
      // All-day: plain dates, the end is inclusive.
      allDay: true,
      projectId: roof.id,
      attendeeIds: [emp['laszlo']!],
    },
    {
      type: 'meeting',
      title: 'Heti koordináció',
      start: at(3, '07:30'),
      end: at(3, '08:00'),
      allDay: false,
      location: 'Telephely, Várdomb',
      attendeeIds: Object.values(emp),
    },
  ];
  events.push({
    type: 'site_visit',
    title: 'Helyszíni bejárás – Bátaszék, homlokzat',
    start: at(6, '10:00'),
    end: at(6, '11:30'),
    allDay: false,
    location: 'Bátaszék, Budai utca 87.',
    projectId: facade.id,
    attendeeIds: [emp[PM2]!, emp['laszlo']!],
  });
  for (const ev of events) await post('calendar/events', ev);
  const notes: [string, CreateNoteRequest][] = [
    [
      `projects/${bath.id}/notes`,
      {
        body: 'A kulcs a szomszédnál van (Kadarka utca 14.). Reggel 7 előtt ne kezdjünk zajos munkát.',
        isPinned: true,
      },
    ],
    [
      `projects/${bath.id}/notes`,
      { body: 'Az ügyfél a fugát világosszürkében kéri, nem fehérben.' },
    ],
    [
      `projects/${roof.id}/notes`,
      { body: 'Az utca keskeny, a konténert csak hétvégén lehet kitenni.' },
    ],
    [
      `customers/${cust['lakopark']}/notes`,
      { body: 'Fizetési határidő 30 nap, csak teljesítésigazolással számlázhatunk.' },
    ],
  ] as [string, CreateNoteRequest][];
  for (const [path, note] of notes) await post(path, note);

  log(`\nDone: ${requests} requests.`);
  log('Sign-in accounts:');
  for (const u of users) log(`  ${u.role.padEnd(16)} ${u.email.padEnd(40)} ${u.password}`);
}

main().catch((error: unknown) => {
  process.stderr.write(
    `\nSeeding stopped: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
