import type { Address } from './company.js';

export const CUSTOMER_TYPES = ['individual', 'company'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export interface CustomerContact {
  id: string;
  name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
}

/** Contact as sent by the client: with `id` to keep an existing one, without to add. */
export type CustomerContactInput = Omit<CustomerContact, 'id'> & { id?: string };

export interface CustomerSummary {
  id: string;
  type: CustomerType;
  name: string;
  taxNumber: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  primaryContact: string | null;
  isActive: boolean;
  projectCount: number;
  createdAt: string;
}

export interface Customer {
  id: string;
  type: CustomerType;
  name: string;
  taxNumber: string | null;
  euVatNumber: string | null;
  registrationNumber: string | null;
  email: string | null;
  phone: string | null;
  billingAddress: Address;
  notes: string | null;
  isActive: boolean;
  contacts: CustomerContact[];
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface CreateCustomerRequest {
  type: CustomerType;
  name: string;
  taxNumber?: string | null;
  euVatNumber?: string | null;
  registrationNumber?: string | null;
  email?: string | null;
  phone?: string | null;
  billingAddress?: Address;
  notes?: string | null;
  contacts?: CustomerContactInput[];
}

/** `contacts`, when sent, replaces the whole list. */
export type UpdateCustomerRequest = Partial<CreateCustomerRequest> & {
  version: number;
  isActive?: boolean;
};

/** A free-text note on a project or customer. */
export interface Note {
  id: string;
  body: string;
  isPinned: boolean;
  author: { id: string; fullName: string } | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface CreateNoteRequest {
  body: string;
  isPinned?: boolean;
  /** A client-generated id for notes written offline: a resend stores nothing new. */
  clientRef?: string;
}

export interface UpdateNoteRequest {
  version: number;
  body?: string;
  isPinned?: boolean;
}
