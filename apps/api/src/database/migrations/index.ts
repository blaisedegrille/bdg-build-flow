/**
 * Every migration, in order. Add new migrations to the end of this list.
 * Migrations are forward-only once released: fix mistakes with a new migration.
 */
import { Baseline1796411663269 } from './1796411663269-Baseline.js';
import { Identity1796416783030 } from './1796416783030-Identity.js';
import { CompanyAndReference1796419549096 } from './1796419549096-CompanyAndReference.js';
import { CustomersAndProjects1796431200000 } from './1796431200000-CustomersAndProjects.js';
import { Quotations1796440000000 } from './1796440000000-Quotations.js';
import { MasterData1796450000000 } from './1796450000000-MasterData.js';
import { CostEstimates1796460000000 } from './1796460000000-CostEstimates.js';
import { ProjectSetup1796470000000 } from './1796470000000-ProjectSetup.js';
import { Inventory1796480000000 } from './1796480000000-Inventory.js';
import { Equipment1796490000000 } from './1796490000000-Equipment.js';
import { WorkReports1796500000000 } from './1796500000000-WorkReports.js';
import { Expenses1796510000000 } from './1796510000000-Expenses.js';
import { InvoicesAndPayments1796520000000 } from './1796520000000-InvoicesAndPayments.js';
import { Calendar1796530000000 } from './1796530000000-Calendar.js';
import { TaskDetails1796540000000 } from './1796540000000-TaskDetails.js';
import { Documents1796550000000 } from './1796550000000-Documents.js';
import { Notifications1796560000000 } from './1796560000000-Notifications.js';
import { NoteClientRef1796570000000 } from './1796570000000-NoteClientRef.js';

export const MIGRATIONS = [
  Baseline1796411663269,
  Identity1796416783030,
  CompanyAndReference1796419549096,
  CustomersAndProjects1796431200000,
  Quotations1796440000000,
  MasterData1796450000000,
  CostEstimates1796460000000,
  ProjectSetup1796470000000,
  Inventory1796480000000,
  Equipment1796490000000,
  WorkReports1796500000000,
  Expenses1796510000000,
  InvoicesAndPayments1796520000000,
  Calendar1796530000000,
  TaskDetails1796540000000,
  Documents1796550000000,
  Notifications1796560000000,
  NoteClientRef1796570000000,
];
