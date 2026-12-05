import { buffer as readAll } from 'node:stream/consumers';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { writeXlsx } from '../../common/xlsx/xlsx.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { FileStorageService } from '../files/file-storage.service.js';
import { PdfRenderer } from '../pdf/pdf-renderer.js';
import { CostEstimatesService } from './cost-estimates.service.js';
import {
  type EstimateCompany,
  type EstimateVariant,
  estimateFooter,
  estimateWorkbook,
  renderEstimateHtml,
} from './estimate-documents.js';

/** PDF (internal or customer-facing) and Excel exports, generated on demand. */
@Injectable()
export class CostEstimateExportsService {
  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly estimates: CostEstimatesService,
    private readonly files: FileStorageService,
    private readonly pdf: PdfRenderer,
  ) {}

  async pdfFile(
    user: AuthUser,
    id: string,
    variant: EstimateVariant,
    revisionId?: string,
  ): Promise<{ name: string; buffer: Buffer }> {
    if (variant === 'internal' && !CostEstimatesService.internal(user)) {
      throw new ForbiddenException('The internal estimate needs cost-estimation.view-internal.');
    }
    const estimate = await this.estimates.get(user, id, revisionId);
    const html = renderEstimateHtml(estimate, await this.company(), variant);
    const suffix = variant === 'internal' ? '-belso' : '';
    return {
      name: `${estimate.estimateNo}-v${estimate.revision.revisionNo}${suffix}.pdf`,
      buffer: await this.pdf.render(html, { footer: estimateFooter(estimate, variant) }),
    };
  }

  async xlsxFile(
    user: AuthUser,
    id: string,
    revisionId?: string,
  ): Promise<{ name: string; buffer: Buffer }> {
    const estimate = await this.estimates.get(user, id, revisionId);
    return {
      name: `${estimate.estimateNo}-v${estimate.revision.revisionNo}.xlsx`,
      buffer: writeXlsx(estimateWorkbook(estimate)),
    };
  }

  private async company(): Promise<EstimateCompany> {
    const [c] = await this.txHost.tx.query<
      {
        legal_name: string;
        tax_number: string | null;
        address_postal_code: string | null;
        address_city: string | null;
        address_street: string | null;
        phone: string | null;
        email: string | null;
        logo_file_id: string | null;
        primary_color: string;
      }[]
    >(`SELECT * FROM company_profile WHERE id = 1`);
    let logoDataUri: string | null = null;
    if (c?.logo_file_id) {
      const file = await this.files.open(c.logo_file_id).catch(() => null);
      if (file) {
        logoDataUri = `data:${file.mimeType};base64,${(await readAll(file.stream)).toString('base64')}`;
      }
    }
    const city = [c?.address_postal_code, c?.address_city].filter(Boolean).join(' ');
    return {
      name: c?.legal_name ?? '',
      addressLine: [city, c?.address_street].filter(Boolean).join(', '),
      taxNumber: c?.tax_number ?? null,
      contactLine: [c?.phone, c?.email].filter(Boolean).join(' · '),
      logoDataUri,
      primaryColor: c?.primary_color ?? '#2e7d32',
    };
  }
}
