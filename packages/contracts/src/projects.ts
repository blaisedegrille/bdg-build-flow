import type { ProjectStatusCategory } from './reference.js';

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PHASE_STATUSES = ['not_started', 'in_progress', 'on_hold', 'completed'] as const;
export type PhaseStatus = (typeof PHASE_STATUSES)[number];

export interface PersonRef {
  id: string;
  fullName: string;
}

export interface ProjectStatusRef {
  id: string;
  name: string;
  category: ProjectStatusCategory;
  color: string;
}

export interface ProjectSummary {
  id: string;
  projectNo: string;
  name: string;
  customer: { id: string; name: string };
  status: ProjectStatusRef;
  priority: Priority;
  manager: PersonRef | null;
  siteCity: string | null;
  plannedStart: string | null;
  plannedEnd: string | null;
  updatedAt: string;
}

export interface ProjectMember {
  employeeId: string;
  fullName: string;
  trade: string | null;
  projectRole: string | null;
  assignedFrom: string | null;
  assignedTo: string | null;
}

export interface SiteAddress {
  postalCode: string | null;
  city: string | null;
  street: string | null;
}

export interface SiteContact {
  name: string | null;
  phone: string | null;
  email: string | null;
}

export interface Project extends ProjectSummary {
  description: string | null;
  siteAddress: SiteAddress;
  siteContact: SiteContact;
  actualStart: string | null;
  actualEnd: string | null;
  currency: string;
  members: ProjectMember[];
  taskCounts: { open: number; overdue: number; completed: number };
  createdAt: string;
  version: number;
}

export interface CreateProjectRequest {
  name: string;
  customerId: string;
  description?: string | null;
  siteAddress?: SiteAddress;
  siteContact?: SiteContact;
  managerEmployeeId?: string | null;
  /** Defaults to the first active status of the "lead" category. */
  statusId?: string;
  priority?: Priority;
  plannedStart?: string | null;
  plannedEnd?: string | null;
  memberIds?: string[];
}

/** Status changes go through `ChangeProjectStatusRequest` so they are recorded in history. */
export type UpdateProjectRequest = Partial<Omit<CreateProjectRequest, 'statusId' | 'memberIds'>> & {
  version: number;
  actualStart?: string | null;
  actualEnd?: string | null;
};

export interface ChangeProjectStatusRequest {
  version: number;
  statusId: string;
  comment?: string | null;
}

export interface ProjectStatusChange {
  id: string;
  from: { id: string; name: string } | null;
  to: { id: string; name: string };
  changedBy: PersonRef | null;
  changedAt: string;
  comment: string | null;
}

export interface AddProjectMemberRequest {
  employeeId: string;
  projectRole?: string | null;
  assignedFrom?: string | null;
  assignedTo?: string | null;
}

export interface ProjectPhase {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  status: PhaseStatus;
  responsible: PersonRef | null;
  members: PersonRef[];
  plannedStart: string | null;
  plannedEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  openTaskCount: number;
  version: number;
}

export interface CreatePhaseRequest {
  name: string;
  description?: string | null;
  status?: PhaseStatus;
  responsibleEmployeeId?: string | null;
  memberIds?: string[];
  plannedStart?: string | null;
  plannedEnd?: string | null;
  phaseTemplateId?: string | null;
}

export type UpdatePhaseRequest = Partial<Omit<CreatePhaseRequest, 'phaseTemplateId'>> & {
  version: number;
  actualStart?: string | null;
  actualEnd?: string | null;
};

export interface PhaseTemplate {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
}
