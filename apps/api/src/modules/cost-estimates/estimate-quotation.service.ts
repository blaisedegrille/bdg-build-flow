import { Injectable } from '@nestjs/common';
import type { Quotation } from '@buildflow/contracts';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { BusinessRuleProblem, ValidationProblem } from '../../common/errors/problem.exception.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { QuotationsService } from '../quotations/quotations.service.js';
import type { GenerateQuotationDto } from './cost-estimates.dto.js';
import { CostEstimatesService } from './cost-estimates.service.js';
import { quotationLines } from './quotation-lines.js';

/** W2 "Generate quotation": a draft quotation from a finalized estimate revision. */
@Injectable()
export class EstimateQuotationService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly estimates: CostEstimatesService,
    private readonly quotations: QuotationsService,
  ) {}

  @Transactional()
  async generate(
    user: AuthUser,
    id: string,
    dto: GenerateQuotationDto,
    revisionId?: string,
  ): Promise<Quotation> {
    const estimate = await this.estimates.get(user, id, revisionId);
    const r = estimate.revision;
    if (!r.finalizedAt) {
      throw new BusinessRuleProblem('Only a finalized estimate can become a quotation.', [
        { field: 'status', code: 'notFinalized', message: 'Not finalized.' },
      ]);
    }
    const customerId = dto.customerId ?? estimate.customer?.id ?? null;
    if (!customerId) {
      throw new ValidationProblem([
        { field: 'customerId', code: 'required', message: 'Choose the customer.' },
      ]);
    }
    const lines = quotationLines(estimate, dto.detail);
    if (lines.length === 0) {
      throw new BusinessRuleProblem('The estimate has no items.', [
        { field: 'items', code: 'empty', message: 'No items.' },
      ]);
    }
    const vatRateId = r.vatRateId ?? (await this.defaultVatRateId());
    return this.quotations.createGenerated(user, {
      customerId,
      projectId: dto.projectId === undefined ? (estimate.project?.id ?? null) : dto.projectId,
      kind: dto.kind ?? 'original',
      title: dto.title?.trim() || estimate.name,
      currency: r.currency,
      sourceCeRevisionId: r.id,
      vatRateId,
      lines,
    });
  }

  private async defaultVatRateId(): Promise<string> {
    const [row] = await this.txHost.tx.query<{ id: string }[]>(
      `SELECT default_vat_rate_id AS id FROM company_profile WHERE id = 1 AND default_vat_rate_id IS NOT NULL`,
    );
    if (!row) {
      throw new BusinessRuleProblem('Set the default VAT rate in the company settings.', [
        { field: 'vatRateId', code: 'required', message: 'No VAT rate.' },
      ]);
    }
    return row.id;
  }
}
