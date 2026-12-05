/**
 * Master data for estimating (Phase 3b): suppliers, the material catalogue with price
 * history, labor categories and rates, equipment rate cards, work categories and the
 * norm library. Money and quantities are decimal strings.
 */
import type { Address } from './company.js';

// Suppliers -------------------------------------------------------------------------------

export const SUPPLIER_KINDS = ['supplier', 'subcontractor', 'rental', 'service'] as const;
export type SupplierKind = (typeof SUPPLIER_KINDS)[number];

export interface SupplierSummary {
  id: string;
  name: string;
  kind: SupplierKind;
  taxNumber: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  materialCount: number;
  isActive: boolean;
}

export interface Supplier {
  id: string;
  name: string;
  kind: SupplierKind;
  taxNumber: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  address: Address;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface CreateSupplierRequest {
  name: string;
  kind: SupplierKind;
  taxNumber?: string | null;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  address?: Address;
  notes?: string | null;
}

export interface UpdateSupplierRequest extends Partial<CreateSupplierRequest> {
  version: number;
  isActive?: boolean;
}

// Materials -------------------------------------------------------------------------------

export interface MaterialCategory {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  materialCount: number;
  version: number;
}

export interface SaveMaterialCategoryRequest {
  parentId?: string | null;
  name: string;
  sortOrder?: number;
  /** Required on update. */
  version?: number;
}

export const PRICE_TYPES = ['purchase', 'selling'] as const;
export type PriceType = (typeof PRICE_TYPES)[number];
export const PRICE_SOURCES = ['manual', 'receipt', 'expense', 'import'] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];

export interface MaterialSummary {
  id: string;
  sku: string;
  name: string;
  category: { id: string; name: string } | null;
  unitId: string;
  unitCode: string;
  currentPurchasePrice: string | null;
  defaultSellingPrice: string | null;
  currency: string;
  defaultSupplier: { id: string; name: string } | null;
  isStockTracked: boolean;
  isActive: boolean;
}

export interface SupplierMaterial {
  id: string;
  supplier: { id: string; name: string };
  supplierSku: string | null;
  packSize: string | null;
  leadTimeDays: number | null;
  isPreferred: boolean;
  /** Latest purchase price recorded for this supplier, if any. */
  lastPrice: string | null;
  lastPriceAt: string | null;
}

export interface Material extends MaterialSummary {
  description: string | null;
  minStockLevel: string | null;
  notes: string | null;
  suppliers: SupplierMaterial[];
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface CreateMaterialRequest {
  sku: string;
  name: string;
  description?: string | null;
  categoryId?: string | null;
  unitId: string;
  isStockTracked?: boolean;
  defaultSupplierId?: string | null;
  minStockLevel?: string | null;
  notes?: string | null;
  /** Records a price history row when given (and different from the current price). */
  purchasePrice?: string | null;
  sellingPrice?: string | null;
}

export interface UpdateMaterialRequest extends Partial<CreateMaterialRequest> {
  version: number;
  isActive?: boolean;
}

export interface MaterialPrice {
  id: string;
  priceType: PriceType;
  supplier: { id: string; name: string } | null;
  unitPrice: string;
  currency: string;
  validFrom: string;
  source: PriceSource;
  note: string | null;
  createdBy: { id: string; fullName: string } | null;
  createdAt: string;
}

export interface RecordMaterialPriceRequest {
  priceType: PriceType;
  supplierId?: string | null;
  unitPrice: string;
  /** ISO date or date-time; not in the future. Defaults to now. */
  validFrom?: string | null;
  note?: string | null;
}

export interface SupplierMaterialInput {
  supplierId: string;
  supplierSku?: string | null;
  packSize?: string | null;
  leadTimeDays?: number | null;
  isPreferred?: boolean;
}

// Labor, equipment, work categories ------------------------------------------------------

export interface LaborRate {
  id: string;
  hourlyRate: string;
  currency: string;
  validFrom: string;
  note: string | null;
  createdAt: string;
}

export interface LaborCategory {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  /** The rate valid today (null when none has started yet). Only with view-internal. */
  currentRate: string | null;
  rates: LaborRate[];
  version: number;
}

export interface SaveLaborCategoryRequest {
  code: string;
  name: string;
  description?: string | null;
  isActive?: boolean;
  version?: number;
}

export interface AddLaborRateRequest {
  hourlyRate: string;
  validFrom: string;
  note?: string | null;
}

export const RATE_BASES = ['hour', 'day', 'unit'] as const;
export type RateBasis = (typeof RATE_BASES)[number];

export interface EquipmentRateCard {
  id: string;
  code: string;
  name: string;
  rateBasis: RateBasis;
  /** Null for users without cost-estimation.view-internal. */
  rate: string | null;
  currency: string;
  validFrom: string;
  notes: string | null;
  isActive: boolean;
  version: number;
}

export interface SaveEquipmentRateCardRequest {
  code: string;
  name: string;
  rateBasis: RateBasis;
  rate: string;
  validFrom?: string;
  notes?: string | null;
  isActive?: boolean;
  version?: number;
}

export interface WorkCategory {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  templateCount: number;
  version: number;
}

export interface SaveWorkCategoryRequest {
  parentId?: string | null;
  code: string;
  name: string;
  sortOrder?: number;
  isActive?: boolean;
  version?: number;
}

// Norm library ----------------------------------------------------------------------------

export const USAGE_MODES = ['per_unit', 'fixed'] as const;
export type UsageMode = (typeof USAGE_MODES)[number];

export interface WorkItemTemplateSummary {
  id: string;
  code: string;
  name: string;
  workCategory: { id: string; code: string; name: string } | null;
  unitId: string;
  unitCode: string;
  materialCount: number;
  laborHours: string;
  isActive: boolean;
}

export interface TemplateMaterialLine {
  id: string;
  materialId: string;
  sku: string;
  name: string;
  unitCode: string;
  normQty: string;
  wastePct: string;
  /** Catalogue purchase price now (for orientation; estimates copy it when used). */
  currentPrice: string | null;
}

export interface TemplateLaborLine {
  id: string;
  laborCategoryId: string;
  code: string;
  name: string;
  normHours: string;
}

export interface TemplateEquipmentLine {
  id: string;
  rateCardId: string;
  code: string;
  name: string;
  rateBasis: RateBasis;
  usageMode: UsageMode;
  usageNorm: string;
}

export interface WorkItemTemplate extends WorkItemTemplateSummary {
  description: string | null;
  additionalUnitCost: string;
  notes: string | null;
  materials: TemplateMaterialLine[];
  labor: TemplateLaborLine[];
  equipment: TemplateEquipmentLine[];
  version: number;
}

export interface SaveWorkItemTemplateRequest {
  code: string;
  name: string;
  description?: string | null;
  workCategoryId?: string | null;
  unitId: string;
  additionalUnitCost?: string;
  notes?: string | null;
  isActive?: boolean;
  materials: { materialId: string; normQty: string; wastePct?: string }[];
  labor: { laborCategoryId: string; normHours: string }[];
  equipment: { rateCardId: string; usageMode?: UsageMode; usageNorm: string }[];
  /** Required on update. */
  version?: number;
}
