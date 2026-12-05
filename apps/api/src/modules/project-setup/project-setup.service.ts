import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  BudgetCategory,
  BudgetLine,
  BudgetSource,
  ContractValue,
  MaterialRequirement,
  ProjectBudget,
  ProjectBudgetRef,
  ProjectCommercials,
  QuotationItemCategory,
  QuotationKind,
  RequirementCoverage,
} from '@buildflow/contracts';
import { BUDGET_CATEGORIES } from '@buildflow/contracts';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Decimal, dec, sum, toFixedString } from '../../common/decimal/decimal.js';
import { BusinessRuleProblem } from '../../common/errors/problem.exception.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { RequestContext } from '../access-control/request-context.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import { CostLedgerService } from '../cost-ledger/cost-ledger.service.js';
import { profitability } from '../invoices/finance-rules.js';
import { InvoicesService } from '../invoices/invoices.service.js';
import { ProjectsService } from '../projects/projects.service.js';
import {
  type BudgetLineInput,
  categoryOfQuotationLine,
  combineBudget,
  costPerformance,
} from './budget-lines.js';

interface AcceptedQuotation {
  id: string;
  quotation_no: string;
  kind: QuotationKind;
  title: string;
  customer_id: string;
  project_id: string | null;
  revision_id: string;
  source_ce_revision_id: string | null;
  estimate_id: string | null;
  estimate_project_id: string | null;
}

/**
 * The `project-setup` orchestrator (docs/architecture.md W4, W8): what follows from an
 * accepted quotation. Runs inside the acceptance transaction, so a failure here undoes
 * the acceptance as well.
 */
@Injectable()
export class ProjectSetupService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly access: ProjectAccessPolicy,
    private readonly context: RequestContext,
    private readonly activity: ActivityLogService,
    private readonly projects: ProjectsService,
    private readonly ledger: CostLedgerService,
    private readonly invoices: InvoicesService,
  ) {}

  private query<T>(sql: string, params: unknown[] = []): Promise<T> {
    return this.txHost.tx.query<T>(sql, params);
  }

  private get userId(): string | null {
    return this.context.userId;
  }

  /**
   * W4/W8 after `quotations.accepted_revision_id` is set:
   * 1. an original quotation without a project gets a new project (customer and title);
   * 2. the project moves to the "contracted" status if it has not got that far yet;
   * 3. a new budget version: from the source estimate (sections become phases), or for an
   *    original quotation without an estimate from its line categories; change orders and
   *    reductions without an estimate leave the budget alone;
   * 4. planned material requirements from the estimate's material lines.
   */
  async quotationAccepted(quotationId: string): Promise<void> {
    const [q] = await this.query<AcceptedQuotation[]>(
      `SELECT q.id, q.quotation_no, q.kind, q.title, q.customer_id, q.project_id,
              r.id AS revision_id, r.source_ce_revision_id, ce.id AS estimate_id,
              ce.project_id AS estimate_project_id
         FROM quotations q
         JOIN quotation_revisions r ON r.id = q.accepted_revision_id
         LEFT JOIN cost_estimate_revisions cer ON cer.id = r.source_ce_revision_id
         LEFT JOIN cost_estimates ce ON ce.id = cer.cost_estimate_id
        WHERE q.id = $1`,
      [quotationId],
    );
    if (!q) throw new NotFoundException('Quotation not found.');

    let projectId = q.project_id;
    if (!projectId) {
      if (q.kind !== 'original') return; // Change orders always have a project (checked on create).
      const project = await this.projects.create({ customerId: q.customer_id, name: q.title });
      projectId = project.id;
      await this.query(`UPDATE quotations SET project_id = $1, updated_by = $2 WHERE id = $3`, [
        projectId,
        this.userId,
        q.id,
      ]);
    }
    if (q.estimate_id && !q.estimate_project_id) {
      await this.query(
        `UPDATE cost_estimates SET project_id = $1, updated_by = $2, version = version + 1 WHERE id = $3`,
        [projectId, this.userId, q.estimate_id],
      );
    }

    if (q.kind === 'original') {
      const [other] = await this.query<{ quotation_no: string }[]>(
        `SELECT quotation_no FROM quotations
          WHERE project_id = $1 AND kind = 'original' AND accepted_revision_id IS NOT NULL
            AND deleted_at IS NULL AND id <> $2
          LIMIT 1`,
        [projectId, q.id],
      );
      if (other) {
        throw new BusinessRuleProblem(
          `The project already has an accepted quotation (${other.quotation_no}); record a change order instead.`,
          [{ field: 'kind', code: 'alreadyContracted', message: 'Already contracted.' }],
        );
      }
      await this.markContracted(projectId);
    }

    const phases = q.source_ce_revision_id
      ? await this.phasesForSections(projectId, q.source_ce_revision_id)
      : new Map<string, string>();
    let delta: BudgetLineInput[] | null = null;
    let source: BudgetSource = 'cost_estimate';
    if (q.source_ce_revision_id) {
      delta = await this.estimateBudget(q.source_ce_revision_id, phases);
    } else if (q.kind === 'original') {
      delta = await this.quotationBudget(q.revision_id);
      source = 'quotation';
    }
    if (!delta) return;

    const budgetId = await this.newBudgetVersion(projectId, q, source, delta);
    if (q.source_ce_revision_id && q.kind !== 'reduction') {
      await this.addRequirements(projectId, budgetId, q.source_ce_revision_id, phases);
    }
  }

  /** Moves a project in a lead or pre-contract status to the first "contracted" status. */
  private async markContracted(projectId: string): Promise<void> {
    const [row] = await this.query<
      { status_id: string; category: string; project_no: string; from_name: string }[]
    >(
      `SELECT p.status_id, s.category, p.project_no, s.name AS from_name
         FROM projects p JOIN project_statuses s ON s.id = p.status_id
        WHERE p.id = $1 FOR UPDATE OF p`,
      [projectId],
    );
    if (!row || !['lead', 'pre_contract'].includes(row.category)) return;
    const [target] = await this.query<{ id: string; name: string }[]>(
      `SELECT id, name FROM project_statuses
        WHERE category = 'contracted' AND is_active ORDER BY sort_order, name LIMIT 1`,
    );
    if (!target) return;
    await this.query(
      `UPDATE projects SET status_id = $1, updated_by = $2, version = version + 1 WHERE id = $3`,
      [target.id, this.userId, projectId],
    );
    await this.query(
      `INSERT INTO project_status_history (project_id, from_status_id, to_status_id, changed_by, comment)
       VALUES ($1, $2, $3, $4, $5)`,
      [projectId, row.status_id, target.id, this.userId, 'Ajánlat elfogadva'],
    );
    await this.activity.record({
      action: 'project.status-changed',
      entityType: 'project',
      entityId: projectId,
      projectId,
      summary: `${row.project_no}: ${row.from_name} → ${target.name}`,
    });
  }

  /**
   * Maps each estimate section that has items to a project phase of the same name,
   * creating the missing phases at the end. Nested sections follow their top-level section.
   */
  private async phasesForSections(
    projectId: string,
    ceRevisionId: string,
  ): Promise<Map<string, string>> {
    const sections = await this.query<{ id: string; parent_id: string | null; name: string }[]>(
      `SELECT s.id, s.parent_id, s.name FROM ce_sections s
        WHERE s.revision_id = $1 ORDER BY s.sort_order, s.id`,
      [ceRevisionId],
    );
    const parent = new Map(sections.map((s) => [s.id, s.parent_id]));
    const root = (id: string): string => {
      let current = id;
      for (let p = parent.get(current); p; p = parent.get(current)) current = p;
      return current;
    };
    const used = new Set(
      (
        await this.query<{ section_id: string }[]>(
          `SELECT DISTINCT section_id FROM ce_items WHERE revision_id = $1`,
          [ceRevisionId],
        )
      ).map((r) => root(r.section_id)),
    );
    const existing = await this.query<{ id: string; name: string; sort_order: number }[]>(
      `SELECT id, name, sort_order FROM project_phases WHERE project_id = $1 FOR UPDATE`,
      [projectId],
    );
    const byName = new Map(existing.map((p) => [p.name.trim().toLocaleLowerCase('hu'), p.id]));
    let sortOrder = Math.max(0, ...existing.map((p) => p.sort_order));
    const phaseOfRoot = new Map<string, string>();
    for (const s of sections) {
      if (s.parent_id || !used.has(s.id)) continue;
      const nameKey = s.name.trim().toLocaleLowerCase('hu');
      let phaseId = byName.get(nameKey);
      if (!phaseId) {
        sortOrder += 1;
        const [row] = await this.query<{ id: string }[]>(
          `INSERT INTO project_phases (project_id, name, sort_order, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $4) RETURNING id`,
          [projectId, s.name.trim(), sortOrder, this.userId],
        );
        phaseId = row!.id;
        byName.set(nameKey, phaseId);
      }
      phaseOfRoot.set(s.id, phaseId);
    }
    const phaseOfSection = new Map<string, string>();
    for (const s of sections) {
      const phaseId = phaseOfRoot.get(root(s.id));
      if (phaseId) phaseOfSection.set(s.id, phaseId);
    }
    return phaseOfSection;
  }

  /** Direct costs by phase and category; indirect and overhead additions without a phase. */
  private async estimateBudget(
    ceRevisionId: string,
    phases: Map<string, string>,
  ): Promise<BudgetLineInput[]> {
    const items = await this.query<
      { section_id: string; material: string; labor: string; equipment: string; other: string }[]
    >(
      `SELECT section_id, total_material_cost::text AS material, total_labor_cost::text AS labor,
              total_machine_cost::text AS equipment, total_additional_cost::text AS other
         FROM ce_items WHERE revision_id = $1`,
      [ceRevisionId],
    );
    const [rev] = await this.query<{ indirect: string; overhead: string }[]>(
      `SELECT indirect_cost::text AS indirect, overhead_cost::text AS overhead
         FROM cost_estimate_revisions WHERE id = $1`,
      [ceRevisionId],
    );
    const lines: BudgetLineInput[] = items.flatMap((i) => {
      const phaseId = phases.get(i.section_id) ?? null;
      return (['material', 'labor', 'equipment', 'other'] as const).map((category) => ({
        phaseId,
        category,
        amount: i[category],
      }));
    });
    lines.push({
      phaseId: null,
      category: 'overhead',
      amount: dec(rev?.indirect ?? 0).plus(dec(rev?.overhead ?? 0)),
    });
    return lines;
  }

  /** Net line amounts (after the document discount) by category. */
  private async quotationBudget(revisionId: string): Promise<BudgetLineInput[]> {
    const rows = await this.query<{ category: QuotationItemCategory | null; amount: string }[]>(
      `SELECT category, (net_amount - document_discount_amount)::text AS amount
         FROM quotation_items WHERE revision_id = $1`,
      [revisionId],
    );
    return rows.map((r) => ({
      phaseId: null,
      category: categoryOfQuotationLine(r.category),
      amount: r.amount,
    }));
  }

  private async newBudgetVersion(
    projectId: string,
    q: AcceptedQuotation,
    source: BudgetSource,
    delta: BudgetLineInput[],
  ): Promise<string> {
    const [active] = await this.query<{ id: string }[]>(
      `SELECT id FROM project_budgets WHERE project_id = $1 AND status = 'active' FOR UPDATE`,
      [projectId],
    );
    const previous = active
      ? await this.query<{ phase_id: string | null; category: BudgetCategory; amount: string }[]>(
          `SELECT phase_id, category, amount_net::text AS amount FROM project_budget_lines WHERE budget_id = $1`,
          [active.id],
        )
      : [];
    const lines = combineBudget(
      q.kind,
      previous.map((l) => ({ phaseId: l.phase_id, category: l.category, amount: l.amount })),
      delta,
    );
    if (active) {
      await this.query(`UPDATE project_budgets SET status = 'superseded' WHERE id = $1`, [
        active.id,
      ]);
    }
    const reason =
      q.kind === 'original'
        ? `Elfogadott ajánlat: ${q.quotation_no}`
        : q.kind === 'change_order'
          ? `Pótmunka: ${q.quotation_no}`
          : `Elmaradó munka: ${q.quotation_no}`;
    const [budget] = await this.query<{ id: string; version_no: number }[]>(
      `INSERT INTO project_budgets (project_id, version_no, source_type, source_ce_revision_id,
                                    source_quotation_revision_id, reason, created_by)
       SELECT $1, coalesce(max(version_no), 0) + 1, $2, $3, $4, $5, $6
         FROM project_budgets WHERE project_id = $1
       RETURNING id, version_no`,
      [projectId, source, q.source_ce_revision_id, q.revision_id, reason, this.userId],
    );
    if (lines.length > 0) {
      await this.query(
        `INSERT INTO project_budget_lines (budget_id, project_id, phase_id, category, amount_net)
         SELECT $1, $2, l.phase_id, l.category, l.amount_net
           FROM unnest($3::uuid[], $4::text[], $5::numeric[]) AS l (phase_id, category, amount_net)`,
        [
          budget!.id,
          projectId,
          lines.map((l) => l.phaseId),
          lines.map((l) => l.category),
          lines.map((l) => l.amountNet),
        ],
      );
    }
    await this.activity.record({
      action: 'project.budget-created',
      entityType: 'project',
      entityId: projectId,
      projectId,
      summary: `Költségkeret ${budget!.version_no}. változat: ${toFixedString(sum(lines.map((l) => l.amountNet)))} Ft (${reason})`,
    });
    return budget!.id;
  }

  /** Planned materials, one row per material (or custom name and unit) and phase. */
  private async addRequirements(
    projectId: string,
    budgetId: string,
    ceRevisionId: string,
    phases: Map<string, string>,
  ): Promise<void> {
    const rows = await this.query<
      {
        section_id: string;
        material_id: string | null;
        name: string;
        unit_code: string;
        qty: string;
        total: string;
        line_id: string;
      }[]
    >(
      `SELECT i.section_id, m.material_id, m.name, m.unit_code, m.required_qty::text AS qty,
              m.total_cost::text AS total, m.id AS line_id
         FROM ce_item_materials m JOIN ce_items i ON i.id = m.item_id
        WHERE i.revision_id = $1 AND m.required_qty > 0
        ORDER BY i.sort_order, m.sort_order, m.id`,
      [ceRevisionId],
    );
    const groups = new Map<
      string,
      {
        phaseId: string | null;
        materialId: string | null;
        name: string;
        unitCode: string;
        qty: ReturnType<typeof dec>;
        total: ReturnType<typeof dec>;
        lineId: string | null;
        lines: number;
      }
    >();
    for (const r of rows) {
      const phaseId = phases.get(r.section_id) ?? null;
      const k = `${phaseId ?? ''}|${r.material_id ?? `${r.name.trim()}|${r.unit_code}`}`;
      const g = groups.get(k) ?? {
        phaseId,
        materialId: r.material_id,
        name: r.name.trim(),
        unitCode: r.unit_code,
        qty: dec(0),
        total: dec(0),
        lineId: r.line_id,
        lines: 0,
      };
      g.qty = g.qty.plus(dec(r.qty));
      g.total = g.total.plus(dec(r.total));
      g.lines += 1;
      groups.set(k, g);
    }
    for (const g of groups.values()) {
      await this.query(
        `INSERT INTO project_material_requirements
           (project_id, phase_id, budget_id, material_id, name, unit_code, planned_qty, planned_unit_cost,
            planned_total, source_type, source_ce_item_material_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'cost_estimate', $10, $11)`,
        [
          projectId,
          g.phaseId,
          budgetId,
          g.materialId,
          g.name,
          g.unitCode,
          toFixedString(g.qty, 4),
          toFixedString(g.total.dividedBy(g.qty), 4),
          toFixedString(g.total),
          // A grouped row stands for several estimate lines; the link only fits a single one.
          g.lines === 1 ? g.lineId : null,
          this.userId,
        ],
      );
    }
  }

  /** GET /projects/:id/commercials: contract value, budget and material requirements. */
  async commercials(
    user: AuthUser,
    projectId: string,
    budgetId?: string,
  ): Promise<ProjectCommercials> {
    await this.access.assertCanAccess(user, projectId, 'projects.read');
    const finance = !!user.permissions['finance.read'];
    const budgets = finance ? await this.budgetRefs(projectId) : [];
    const wanted = budgetId ?? budgets.find((b) => b.status === 'active')?.id;
    if (budgetId && !budgets.some((b) => b.id === budgetId)) {
      throw new NotFoundException('Budget not found.');
    }
    const budget = wanted ? await this.budget(wanted, budgets) : null;
    const activeId = budgets.find((b) => b.status === 'active')?.id;
    const active =
      budget?.id === activeId ? budget : activeId ? await this.budget(activeId, budgets) : null;
    const actual = finance ? await this.ledger.actual(projectId) : null;
    const contract =
      finance || user.permissions['quotations.read'] ? await this.contract(projectId) : null;
    // No accepted quotation: no contract value to compare with.
    const contractValue = contract && contract.quotations.length > 0 ? contract.current : null;
    return {
      contract: user.permissions['quotations.read'] ? contract : null,
      budget,
      budgets,
      actual,
      performance: actual ? costPerformance(active?.byCategory ?? null, actual) : null,
      requirements: user.permissions['inventory.read']
        ? await this.requirements(projectId, finance)
        : null,
      income: finance ? await this.invoices.projectIncome(projectId, contractValue) : null,
      profitability: actual
        ? profitability(
            contractValue,
            active?.total ?? null,
            actual.total,
            await this.isClosed(projectId),
          )
        : null,
    };
  }

  private async isClosed(projectId: string): Promise<boolean> {
    const [r] = await this.query<{ closed: boolean }[]>(
      `SELECT s.category = 'closed' AS closed FROM projects p JOIN project_statuses s ON s.id = p.status_id
        WHERE p.id = $1`,
      [projectId],
    );
    return r?.closed ?? false;
  }

  private async contract(projectId: string): Promise<ContractValue> {
    const rows = await this.query<
      {
        id: string;
        quotation_no: string;
        kind: QuotationKind;
        title: string;
        net_total: string;
        decided_at: Date | null;
      }[]
    >(
      `SELECT q.id, q.quotation_no, q.kind, q.title, r.net_total::text, r.decided_at
         FROM quotations q JOIN quotation_revisions r ON r.id = q.accepted_revision_id
        WHERE q.project_id = $1 AND q.deleted_at IS NULL
        ORDER BY r.decided_at, q.quotation_no`,
      [projectId],
    );
    const of = (kind: QuotationKind) =>
      sum(rows.filter((r) => r.kind === kind).map((r) => r.net_total));
    const original = of('original');
    const changeOrders = of('change_order');
    const reductions = of('reduction');
    return {
      original: toFixedString(original),
      changeOrders: toFixedString(changeOrders),
      reductions: toFixedString(reductions),
      current: toFixedString(original.plus(changeOrders).minus(reductions)),
      quotations: rows.map((r) => ({
        id: r.id,
        quotationNo: r.quotation_no,
        kind: r.kind,
        title: r.title,
        netTotal: r.net_total,
        acceptedAt: r.decided_at?.toISOString() ?? null,
      })),
    };
  }

  private async budgetRefs(projectId: string): Promise<ProjectBudgetRef[]> {
    const rows = await this.query<
      {
        id: string;
        version_no: number;
        status: 'active' | 'superseded';
        total: string;
        created_at: Date;
      }[]
    >(
      `SELECT b.id, b.version_no, b.status, coalesce(sum(l.amount_net), 0)::text AS total, b.created_at
         FROM project_budgets b LEFT JOIN project_budget_lines l ON l.budget_id = b.id
        WHERE b.project_id = $1
        GROUP BY b.id ORDER BY b.version_no DESC`,
      [projectId],
    );
    return rows.map((r) => ({
      id: r.id,
      versionNo: r.version_no,
      status: r.status,
      total: toFixedString(r.total),
      createdAt: r.created_at.toISOString(),
    }));
  }

  private async budget(id: string, refs: ProjectBudgetRef[]): Promise<ProjectBudget> {
    const [b] = await this.query<
      {
        source_type: BudgetSource;
        reason: string | null;
        created_by: string | null;
        created_by_name: string | null;
        estimate_id: string | null;
        estimate_no: string | null;
        estimate_revision_no: number | null;
        quotation_id: string | null;
        quotation_no: string | null;
        quotation_revision_no: number | null;
      }[]
    >(
      `SELECT b.source_type, b.reason, b.created_by, u.full_name AS created_by_name,
              ce.id AS estimate_id, ce.estimate_no, cer.revision_no AS estimate_revision_no,
              q.id AS quotation_id, q.quotation_no, qr.revision_no AS quotation_revision_no
         FROM project_budgets b
         LEFT JOIN users u ON u.id = b.created_by
         LEFT JOIN cost_estimate_revisions cer ON cer.id = b.source_ce_revision_id
         LEFT JOIN cost_estimates ce ON ce.id = cer.cost_estimate_id
         LEFT JOIN quotation_revisions qr ON qr.id = b.source_quotation_revision_id
         LEFT JOIN quotations q ON q.id = qr.quotation_id
        WHERE b.id = $1`,
      [id],
    );
    const lines = await this.query<
      {
        phase_id: string | null;
        phase_name: string | null;
        category: BudgetCategory;
        amount: string;
      }[]
    >(
      `SELECT l.phase_id, ph.name AS phase_name, l.category, l.amount_net::text AS amount
         FROM project_budget_lines l LEFT JOIN project_phases ph ON ph.id = l.phase_id
        WHERE l.budget_id = $1
        ORDER BY ph.sort_order NULLS LAST, ph.name, l.category`,
      [id],
    );
    const ref = refs.find((r) => r.id === id)!;
    const byCategory = Object.fromEntries(
      BUDGET_CATEGORIES.map((c) => [
        c,
        toFixedString(sum(lines.filter((l) => l.category === c).map((l) => l.amount))),
      ]),
    ) as Record<BudgetCategory, string>;
    return {
      ...ref,
      sourceType: b!.source_type,
      sourceEstimate: b!.estimate_id
        ? { id: b!.estimate_id, estimateNo: b!.estimate_no!, revisionNo: b!.estimate_revision_no! }
        : null,
      sourceQuotation: b!.quotation_id
        ? {
            id: b!.quotation_id,
            quotationNo: b!.quotation_no!,
            revisionNo: b!.quotation_revision_no!,
          }
        : null,
      reason: b!.reason,
      createdBy: b!.created_by ? { id: b!.created_by, fullName: b!.created_by_name ?? '' } : null,
      byCategory,
      lines: lines.map((l): BudgetLine => ({
        phase: l.phase_id ? { id: l.phase_id, name: l.phase_name ?? '' } : null,
        category: l.category,
        amountNet: l.amount,
      })),
    };
  }

  /**
   * Planned materials with their progress: open reservations and net issues of the same
   * material on the same phase (or both without a phase).
   */
  private async requirements(
    projectId: string,
    withCosts: boolean,
  ): Promise<(MaterialRequirement & RequirementCoverage)[]> {
    const rows = await this.query<
      {
        id: string;
        phase_id: string | null;
        phase_name: string | null;
        material_id: string | null;
        sku: string | null;
        name: string;
        unit_code: string;
        planned_qty: string;
        planned_unit_cost: string | null;
        planned_total: string | null;
        reserved: string;
        issued: string;
      }[]
    >(
      `SELECT r.id, r.phase_id, ph.name AS phase_name, r.material_id, m.sku, r.name, r.unit_code,
              r.planned_qty::text, r.planned_unit_cost::text, r.planned_total::text,
              coalesce((SELECT sum(x.qty_reserved - x.qty_fulfilled) FROM material_reservations x
                         WHERE x.project_id = r.project_id AND x.material_id = r.material_id
                           AND x.phase_id IS NOT DISTINCT FROM r.phase_id AND x.status = 'active'), 0)::text AS reserved,
              coalesce((SELECT sum(-mv.qty_delta) FROM inventory_movements mv
                         WHERE mv.project_id = r.project_id AND mv.material_id = r.material_id
                           AND mv.phase_id IS NOT DISTINCT FROM r.phase_id), 0)::text AS issued
         FROM project_material_requirements r
         LEFT JOIN project_phases ph ON ph.id = r.phase_id
         LEFT JOIN materials m ON m.id = r.material_id
        WHERE r.project_id = $1
        ORDER BY ph.sort_order NULLS LAST, r.name, r.id`,
      [projectId],
    );
    return rows.map((r) => ({
      id: r.id,
      phase: r.phase_id ? { id: r.phase_id, name: r.phase_name ?? '' } : null,
      material: r.material_id ? { id: r.material_id, sku: r.sku ?? '' } : null,
      name: r.name,
      unitCode: r.unit_code,
      plannedQty: r.planned_qty,
      plannedUnitCost: withCosts ? r.planned_unit_cost : null,
      plannedTotal: withCosts ? r.planned_total : null,
      reserved: toFixedString(r.reserved, 4),
      issued: toFixedString(r.issued, 4),
      missing: toFixedString(
        Decimal.max(dec(r.planned_qty).minus(dec(r.reserved)).minus(dec(r.issued)), 0),
        4,
      ),
    }));
  }
}
