# BUILDFLOW

## Construction Business Management System

### Master Technical Specification & Development Prompt

**Version:** 1.0  
**Project type:** Dedicated business management application  
**Target industry:** Construction and contracting businesses  
**Architecture:** Modular full-stack application  
**Deployment model:** Dedicated installation per client  
**Language:** Hungarian (primary), architecture prepared for localization

---

# 1. PROJECT OVERVIEW

## 1.1. Project Vision

Build a modern, comprehensive construction business management application designed for construction companies and independent contractors.

The system should help businesses manage their complete operational workflow, from customer acquisition and quotation creation to project execution, material management, equipment tracking, cost control, and project completion.

Target users include:

- General contractors
- Construction companies
- Bricklayers
- Tilers
- Painters
- Electricians
- Plumbers
- HVAC contractors
- Roofers
- Carpenters
- Other construction-related businesses

The application must be practical for everyday business operations, both in the office and on construction sites.

The primary goal is to replace scattered spreadsheets, documents, notes, and disconnected tools with one centralized management system.

## 1.2. Deployment Model

This is NOT a traditional multi-tenant SaaS platform.

Each customer receives their own dedicated application installation.

Each installation has:

- Its own database.
- Its own configuration.
- Its own company information.
- Its own branding.
- Its own users and permissions.
- Its own business data.
- Its own file storage.

The application should be developed as a reusable product that can be deployed for multiple independent companies without maintaining separate codebases.

Company-specific customization should be handled through configuration rather than hardcoded customer-specific implementations.

Prepare the architecture for future commercial distribution and easier deployment management.

## 1.3. Main Functional Areas

The application consists of the following main modules:

1. Dashboard
2. Projects
3. Customers (CRM)
4. Quotations
5. Professional Cost Estimation / Bill of Quantities
6. Materials and Inventory
7. Equipment and Tools
8. Tasks and Scheduling
9. Calendar
10. Financial Management
11. Work Reports / Timesheets
12. Document Management
13. Suppliers
14. Users and Permissions
15. Notifications
16. Reports and Analytics
17. Company Settings

---

# 2. FIXED TECHNOLOGY STACK

The technology stack is predefined and MUST NOT be changed.

## 2.1. Backend

- Node.js
- NestJS
- TypeScript
- REST API
- PostgreSQL
- TypeORM or the ORM already present in the repository

Backend requirements:

- Modular NestJS architecture.
- Clear separation of controllers, services, repositories, entities, and DTOs.
- DTO-based input validation.
- Centralized exception handling.
- Authentication and authorization guards.
- Database transactions where necessary.
- Consistent API response structure.
- API versioning.
- Swagger / OpenAPI documentation.
- Structured logging.

## 2.2. Frontend

- Angular
- TypeScript
- Angular Material
- NgRx
- RxJS
- SCSS

Frontend requirements:

- Feature-based architecture.
- Reusable components.
- Lazy-loaded feature modules/routes.
- Angular Reactive Forms.
- Strong typing.
- Centralized API communication.
- NgRx Store, Effects, Selectors, and Actions.
- Angular Material components.
- Responsive layouts.
- Consistent design system.
- Reusable form controls and data tables.

Use Angular standalone components if compatible with the existing Angular version and project conventions.

Do not introduce a second state management solution.

## 2.3. Database

PostgreSQL.

Database requirements:

- Relational database design.
- Proper foreign key relationships.
- Database indexes.
- Unique constraints.
- Check constraints where appropriate.
- Transaction-safe business operations.
- Migration-based schema management.
- Decimal-safe financial calculations.
- Audit fields.
- Referential integrity.

Use UUID identifiers for primary keys unless the existing project architecture requires otherwise.

## 2.4. PWA

The application must be installable as a Progressive Web Application.

Requirements:

- PWA manifest.
- Service worker.
- Installability.
- Responsive layouts.
- Application icons.
- Offline fallback page.
- Appropriate caching strategies.
- Mobile-friendly navigation.

Important: Do not assume that all application functionality is available offline.

Implement offline capabilities selectively.

Potential offline features:

- Viewing previously loaded project information.
- Drafting notes.
- Recording work reports.
- Preparing data for later synchronization.

Implement an explicit synchronization mechanism for offline-created data.

Avoid silently overwriting server-side changes.

Financial transactions, inventory movements, and other sensitive operations must be validated against the server before being committed.

---

# 3. ARCHITECTURAL PRINCIPLES

## 3.1. Modular Monolith

Use a modular monolithic architecture.

Do not introduce microservices without a clear technical justification.

The backend should be organized into independent business modules with well-defined responsibilities.

Suggested backend structure:

```text
src/
├── common/
│   ├── decorators/
│   ├── filters/
│   ├── guards/
│   ├── interceptors/
│   ├── pipes/
│   ├── dto/
│   └── utils/
│
├── config/
│
├── database/
│   ├── migrations/
│   └── seeds/
│
├── auth/
├── users/
├── roles/
├── company/
├── dashboard/
├── customers/
├── projects/
├── quotations/
├── cost-estimation/
├── materials/
├── inventory/
├── suppliers/
├── equipment/
├── tasks/
├── calendar/
├── finance/
├── work-reports/
├── documents/
├── notifications/
├── reports/
└── app.module.ts
```

Each module should contain its own:

- Controllers
- Services
- DTOs
- Entities
- Interfaces
- Business logic

Keep cross-module dependencies explicit.

Avoid circular dependencies.

## 3.2. Separation of Concerns

The application must follow these principles:

- Controllers handle HTTP requests.
- Services contain business logic.
- Repositories handle data access where appropriate.
- DTOs define API input/output contracts.
- Entities represent database structures.
- Guards enforce authorization.
- Interceptors handle cross-cutting concerns.
- Frontend components focus on presentation.
- NgRx manages shared application state.
- API services handle HTTP communication.

Do not put business logic inside Angular components.

Do not put complex business logic inside NestJS controllers.

## 3.3. Code Quality

- Use strict TypeScript typing.
- Avoid `any` wherever possible.
- Follow consistent naming conventions.
- Prefer small, reusable components.
- Avoid unnecessary abstractions.
- Avoid duplicated logic.
- Use dependency injection properly.
- Keep functions focused.
- Document complex business rules.
- Write maintainable code.

---

# 4. COMPANY CONFIGURATION AND BRANDING

Since each customer receives a dedicated installation, company configuration is a core feature.

The application must support configurable branding.

Company settings:

- Company name.
- Logo.
- Company address.
- Tax number.
- Registration number.
- Phone number.
- E-mail address.
- Website.
- Default currency.
- Default VAT settings.
- Default language.
- Date format.
- Number format.
- Measurement preferences.
- Default quotation terms.
- Default payment terms.

## 4.1. Branding

Support:

- Primary brand color.
- Secondary brand color.
- Accent color.
- Logo.
- Light theme.
- Dark theme.
- Company-specific login screen branding.

Use CSS variables or Angular Material theming to implement dynamic branding.

Do not hardcode customer-specific colors into individual components.

## 4.2. Theme Management

Users should be able to select:

- Light theme.
- Dark theme.
- System preference.

Persist the selected preference.

The company administrator should be able to configure default theme settings.

---

# 5. AUTHENTICATION AND AUTHORIZATION

## 5.1. Authentication

Implement secure authentication.

Requirements:

- Login.
- Logout.
- Password hashing.
- Password reset.
- Session management.
- Access token management.
- Refresh token rotation where applicable.
- Protected routes.
- Authentication guards.
- Secure password policies.

Use secure token storage appropriate to the deployment architecture.

Prefer HttpOnly, Secure cookies for browser-based refresh token handling.

## 5.2. Roles

Default roles:

| Role            | Description                        |
| --------------- | ---------------------------------- |
| Owner           | Full system access                 |
| Admin           | Company and user management        |
| Project Manager | Project and task management        |
| Worker          | Assigned projects and tasks        |
| Accountant      | Financial and quotation management |
| Viewer          | Read-only access                   |

## 5.3. Permissions

Implement granular permissions instead of relying exclusively on role names.

Examples:

```text
projects.read
projects.create
projects.update
projects.delete

customers.read
customers.create
customers.update
customers.delete

quotations.read
quotations.create
quotations.update
quotations.approve
quotations.delete

cost-estimation.read
cost-estimation.create
cost-estimation.update

inventory.read
inventory.manage
inventory.stock-movement

equipment.read
equipment.manage

finance.read
finance.manage

users.read
users.manage

settings.read
settings.manage
```

Permissions must be checked on the backend.

Frontend permission checks are only for controlling the user interface.

A user must never gain access to protected operations by manually calling an API endpoint.

Implement role-to-permission mapping.

Prepare the system for custom roles in the future.

---

# 6. DASHBOARD

Create a modern dashboard providing an overview of the business.

The dashboard should be configurable based on user permissions.

## 6.1. Dashboard Widgets

Suggested widgets:

- Active projects.
- Projects in progress.
- Upcoming deadlines.
- Overdue tasks.
- Upcoming site visits.
- Recent customers.
- Recent projects.
- Pending quotations.
- Accepted quotations.
- Monthly revenue.
- Monthly expenses.
- Project profitability.
- Low-stock materials.
- Equipment requiring maintenance.
- Recent activity.

## 6.2. Dashboard Interactions

Widgets should link to the relevant detail pages.

Allow filtering by:

- Date range.
- Project.
- Responsible employee.
- Status.

Avoid excessive information density.

Prioritize actionable information.

---

# 7. PROJECT MANAGEMENT

This is one of the central modules.

A project represents an individual construction job or contract.

## 7.1. Project Data Model

Each project should contain:

- ID.
- Project number.
- Name.
- Description.
- Customer ID.
- Project address.
- Contact person.
- Contact details.
- Project manager.
- Assigned employees.
- Status.
- Priority.
- Planned start date.
- Planned end date.
- Actual start date.
- Actual completion date.
- Planned budget.
- Actual costs.
- Related quotations.
- Related cost estimates.
- Project phases.
- Tasks.
- Materials.
- Equipment.
- Work reports.
- Documents.
- Notes.
- Activity history.

## 7.2. Project Statuses

Default statuses:

- Lead
- Site Survey Required
- Quotation Preparation
- Quotation Sent
- Accepted
- Preparation
- In Progress
- On Hold
- Completion
- Completed
- Cancelled

Statuses should be configurable.

## 7.3. Project Detail Page

Every project must have a dedicated detail page.

Suggested tabs:

1. Overview
2. Work Phases
3. Tasks
4. Schedule
5. Quotations
6. Cost Estimate
7. Materials
8. Equipment
9. Expenses
10. Work Reports
11. Documents
12. Notes
13. Activity Log

## 7.4. Project Phases

A project may contain multiple work phases.

Examples:

- Demolition.
- Masonry.
- Electrical installation.
- Plumbing.
- Plastering.
- Screed.
- Tiling.
- Painting.
- Finishing.

Each phase should have:

- Name.
- Description.
- Responsible person.
- Assigned employees.
- Start date.
- End date.
- Status.
- Planned budget.
- Actual expenses.
- Related tasks.

Allow users to define custom project phases.

---

# 8. CUSTOMER MANAGEMENT (CRM)

Create a centralized customer database.

## 8.1. Customer Types

- Individual.
- Company.

## 8.2. Customer Information

- Name / Company name.
- Tax number.
- Registration number.
- E-mail.
- Phone.
- Billing address.
- Contact person.
- Notes.
- Documents.
- Created date.
- Updated date.

## 8.3. Customer Relationships

A customer can have:

- Multiple projects.
- Multiple quotations.
- Multiple cost estimates.
- Multiple documents.
- Multiple notes.

The customer detail page should display a complete history.

Implement search, filtering, sorting, and pagination.

---

# 9. QUOTATION MODULE

The quotation module should be optimized for speed and ease of use.

It is a simple, professional quotation creation tool, not the detailed construction cost estimation engine.

## 9.1. Quotation Features

Users must be able to:

- Create quotations.
- Select an existing customer.
- Create a customer directly from the quotation form.
- Add a quotation title.
- Add a description.
- Add individual line items.
- Define quantity.
- Select measurement unit.
- Set unit price.
- Set VAT rate.
- Add discounts.
- Add notes.
- Define payment terms.
- Set validity date.
- Save drafts.
- Duplicate quotations.
- Edit quotations.
- Create revisions.
- Export PDF.

## 9.2. Quotation Line Items

Each line item:

- Description.
- Quantity.
- Unit.
- Unit price.
- VAT rate.
- Net amount.
- VAT amount.
- Gross amount.

Support optional categories such as:

- Labor.
- Materials.
- Other services.

## 9.3. Quotation Statuses

- Draft.
- Sent.
- Viewed.
- Accepted.
- Rejected.
- Expired.
- Cancelled.

## 9.4. PDF Export

Generate professional PDF quotations.

PDF requirements:

- Company branding.
- Company information.
- Customer information.
- Quotation number.
- Issue date.
- Expiration date.
- Line items.
- Net total.
- VAT breakdown.
- Gross total.
- Payment terms.
- Notes.
- Signature area.

Prepare the architecture for future electronic acceptance.

## 9.5. Important Business Rules

Once a quotation has been accepted, preserve its historical version.

Changes to the original quotation must not silently overwrite previously accepted financial terms.

Support quotation revision history.

---

# 10. PROFESSIONAL CONSTRUCTION COST ESTIMATION

This is a separate and more advanced module.

The purpose is to create detailed construction budgets and calculate realistic project costs.

Unlike the simple quotation module, this module should support detailed calculations based on work categories, material requirements, labor norms, machine costs, overhead, and profit margins.

## 10.1. Cost Estimate Structure

A cost estimate consists of:

- Cost estimate header.
- Work sections.
- Work items.
- Material requirements.
- Labor requirements.
- Equipment requirements.
- Additional costs.
- Overhead.
- Profit margin.
- Tax calculation.

## 10.2. Work Categories

Allow hierarchical work categories.

Example:

```text
01. Preparation
    01.01. Demolition
    01.02. Waste removal
    01.03. Surface preparation

02. Masonry
    02.01. Brickwork
    02.02. Wall construction
    02.03. Lintels

03. Tiling
    03.01. Floor tiling
    03.02. Wall tiling
    03.03. Waterproofing
    03.04. Grouting

04. Painting
    04.01. Surface preparation
    04.02. Priming
    04.03. Painting
```

Categories must be configurable.

## 10.3. Work Items

Each work item should support:

- Item code.
- Name.
- Description.
- Category.
- Unit.
- Quantity.
- Unit labor cost.
- Unit material cost.
- Unit machine cost.
- Additional unit cost.
- Calculated total.
- Notes.

## 10.4. Material Norms

Each work item may have multiple associated materials.

Example:

**Floor tiling – 1 m²**

| Material      | Norm | Unit  |
| ------------- | ---: | ----- |
| Tile adhesive |  4.5 | kg    |
| Grout         |  0.3 | kg    |
| Primer        | 0.15 | liter |
| Tiles         | 1.05 | m²    |

The system should calculate required material quantities automatically.

Calculation:

```text
Required Material Quantity =
Work Quantity × Material Norm
```

Allow configurable waste factors.

For example, tile material consumption may include a percentage of additional material for cutting and waste.

## 10.5. Labor Norms

Support labor calculations.

Example:

| Work         | Norm | Unit             |
| ------------ | ---: | ---------------- |
| Floor tiling |  0.8 | labor hours / m² |
| Wall tiling  |  1.1 | labor hours / m² |
| Painting     | 0.25 | labor hours / m² |

Calculation:

```text
Total Labor Hours =
Work Quantity × Labor Norm
```

Calculate labor costs using configurable hourly rates.

## 10.6. Equipment Costs

Allow work items to include machine and equipment costs.

Examples:

- Concrete mixer.
- Tile cutter.
- Scaffolding.
- Excavator.
- Lifting equipment.

Support hourly, daily, or unit-based cost calculations.

## 10.7. Overhead and Profit

Allow configurable cost additions:

- General overhead.
- Transport.
- Waste management.
- Logistics.
- Administrative costs.
- Risk allowance.
- Profit margin.

Support both percentage-based and fixed-value additions where appropriate.

Clearly distinguish:

- Direct costs.
- Indirect costs.
- Overhead.
- Profit.
- Net selling price.
- VAT.
- Gross selling price.

## 10.8. Cost Estimate Calculations

The calculation engine must be centralized in the backend.

Do not implement independent financial calculation logic in Angular components.

Example:

```text
Material Cost =
Required Material Quantity × Material Unit Price

Labor Cost =
Total Labor Hours × Hourly Labor Rate

Machine Cost =
Machine Usage × Machine Rate

Direct Cost =
Material Cost + Labor Cost + Machine Cost + Additional Direct Costs

Total Cost =
Direct Cost + Indirect Costs + Overhead

Net Selling Price =
Total Cost + Profit

Gross Selling Price =
Net Selling Price + VAT
```

All formulas must be configurable where business rules require it.

Use decimal-safe calculations.

Never use JavaScript floating-point arithmetic as the authoritative source of financial calculations.

## 10.9. Material Price Management

Material prices should be stored in a reusable material catalog.

Allow:

- Default purchase price.
- Supplier-specific prices.
- Price history.
- Manual price updates.
- Effective dates.
- Price source.

When a cost estimate is saved or finalized, preserve the material prices used at that time.

Historical cost estimates must not change when the material catalog is updated.

## 10.10. Cost Estimate Output

Provide:

- Detailed internal cost breakdown.
- Customer-facing summary.
- Material list.
- Labor summary.
- Equipment summary.
- Cost category breakdown.
- Profit calculation.
- PDF export.
- Excel export, if supported by the project infrastructure.

Internal calculations and margins must not automatically appear in customer-facing documents.

Provide a clear distinction between internal and external document views.

## 10.11. Relationship With Quotations

The cost estimation module and quotation module must remain separate.

Recommended workflow:

1. Create a detailed cost estimate.
2. Review calculated material and labor costs.
3. Add overhead and profit.
4. Finalize the estimated selling price.
5. Transfer selected totals or work items into a quotation.
6. Generate a customer-facing quotation.

Allow users to create a quotation without a cost estimate.

---

# 11. MATERIAL AND INVENTORY MANAGEMENT

Implement a practical inventory management module.

## 11.1. Material Catalog

Material properties:

- Name.
- SKU.
- Category.
- Description.
- Unit.
- Purchase price.
- Default selling price.
- Supplier.
- Minimum stock level.
- Active/inactive status.

## 11.2. Inventory

Support:

- One or multiple warehouses.
- Current stock levels.
- Stock reservations.
- Stock movements.
- Material receipts.
- Material consumption.
- Stock corrections.
- Stock transfers.
- Waste and disposal.

## 11.3. Project Material Allocation

Materials should be assignable to projects.

Support:

- Planned material requirements.
- Reserved quantities.
- Actual material consumption.
- Returned materials.
- Material cost per project.

## 11.4. Stock Movement History

Every stock operation must create a permanent transaction record.

Store:

- Material.
- Warehouse.
- Quantity.
- Movement type.
- Project reference.
- User.
- Date.
- Notes.

Never update stock quantities without recording the corresponding movement.

Use database transactions to ensure stock consistency.

Prevent invalid stock operations according to configurable inventory rules.

---

# 12. SUPPLIER MANAGEMENT

Create a supplier database.

Supplier information:

- Company name.
- Tax number.
- Contact person.
- E-mail.
- Phone.
- Address.
- Notes.
- Related materials.
- Purchase history.
- Documents.

Support multiple suppliers for the same material.

---

# 13. EQUIPMENT AND TOOL MANAGEMENT

Create a centralized equipment register.

Equipment information:

- Name.
- Category.
- Manufacturer.
- Model.
- Serial number.
- Internal identifier.
- Purchase date.
- Purchase price.
- Current condition.
- Storage location.
- Assigned employee.
- Assigned project.
- Maintenance schedule.
- Maintenance history.
- Repair history.

## 13.1. Equipment Operations

Support:

- Equipment assignment.
- Equipment return.
- Equipment transfer.
- Maintenance.
- Repair.
- Damage reports.
- Availability status.

Keep a complete equipment history.

Prepare for future QR-code-based equipment identification.

---

# 14. TASK MANAGEMENT

Tasks can be created independently or linked to projects.

Task properties:

- Title.
- Description.
- Project.
- Project phase.
- Assigned users.
- Start date.
- Due date.
- Priority.
- Status.
- Checklist.
- Attachments.
- Comments.

## 14.1. Task Statuses

- To Do.
- In Progress.
- Review.
- Completed.
- Cancelled.

## 14.2. Views

Implement:

- List view.
- Kanban view.
- Calendar view.

Allow filtering by project, user, status, priority, and date.

---

# 15. CALENDAR AND SCHEDULING

Create a central calendar.

Calendar events may include:

- Project start and end dates.
- Tasks.
- Site visits.
- Customer meetings.
- Employee assignments.
- Equipment maintenance.
- Important deadlines.

Provide:

- Month view.
- Week view.
- Day view.
- Agenda view.

Allow filtering by employee, project, and event type.

---

# 16. WORK REPORTS AND TIMESHEETS

This module is particularly useful for construction businesses.

Allow employees to record work performed on construction sites.

Work report fields:

- Project.
- Date.
- Employee.
- Work phase.
- Work description.
- Start time.
- End time.
- Break duration.
- Total working hours.
- Materials used.
- Equipment used.
- Photos.
- Notes.

Support multiple employees on one work report.

## 16.1. Work Report Workflow

Suggested statuses:

- Draft.
- Submitted.
- Approved.
- Rejected.

Allow managers to review and approve work reports.

Approved work reports should contribute to actual project cost calculations.

---

# 17. FINANCIAL MANAGEMENT

This module provides operational financial visibility.

It is not intended to replace full accounting software.

## 17.1. Financial Records

Support:

- Project income.
- Project expenses.
- Material expenses.
- Labor costs.
- Equipment costs.
- Additional expenses.
- Advance payments.
- Partial payments.
- Outstanding amounts.

## 17.2. Project Profitability

Each project should provide a financial overview.

Display:

- Original quotation value.
- Current contract value.
- Planned material cost.
- Actual material cost.
- Planned labor cost.
- Actual labor cost.
- Additional costs.
- Total project expenses.
- Payments received.
- Outstanding balance.
- Estimated profit.
- Actual profit.

Clearly distinguish planned, estimated, and actual values.

## 17.3. Financial Data Integrity

Financial records must be traceable.

Do not silently overwrite historical financial data.

Use adjustment records where necessary.

Use database transactions for related financial operations.

## 17.4. Future Integrations

Prepare integration interfaces for:

- Számlázz.hu.
- Billingo.
- Other invoicing providers.
- Payment providers.

Do not tightly couple the core finance module to a specific provider.

---

# 18. DOCUMENT MANAGEMENT

Provide centralized document storage.

Documents can be associated with:

- Projects.
- Customers.
- Quotations.
- Cost estimates.
- Suppliers.
- Equipment.
- Work reports.

Supported formats:

- PDF.
- JPEG.
- PNG.
- WebP.
- DOCX.
- XLSX.
- Other configurable formats.

Features:

- Upload.
- Download.
- Preview.
- Categorization.
- Search.
- Metadata.
- Version tracking where appropriate.

Implement file size limits and MIME type validation.

Store files outside the public web root.

All file downloads must enforce authorization.

---

# 19. NOTIFICATIONS

Implement an in-app notification system.

Notification examples:

- New task assignment.
- Upcoming deadline.
- Overdue task.
- Project status change.
- New comment.
- Quotation status change.
- Low stock.
- Equipment maintenance due.
- Work report awaiting approval.

Users should be able to:

- View notifications.
- Mark as read.
- Mark all as read.
- Open the related entity.

Prepare for future e-mail and push notifications.

---

# 20. ACTIVITY LOG

Create an activity log for important operations.

Track:

- User.
- Action.
- Entity type.
- Entity ID.
- Timestamp.
- Relevant change information.

Examples:

- Project created.
- Quotation modified.
- Stock movement recorded.
- Task completed.
- Equipment assigned.
- Expense registered.

The activity log must be append-only from the application's perspective.

Do not expose sensitive information unnecessarily.

---

# 21. REPORTING AND ANALYTICS

Create reports for business operations.

Suggested reports:

- Project overview.
- Project profitability.
- Monthly income and expenses.
- Material consumption.
- Inventory value.
- Low-stock materials.
- Employee working hours.
- Equipment utilization.
- Quotation acceptance rate.
- Pending quotations.
- Project completion performance.

Provide date filters and export capabilities.

Use efficient database queries.

Avoid loading entire datasets into the frontend for aggregation.

---

# 22. FRONTEND DESIGN SYSTEM

The application should have a premium, modern SaaS-style appearance.

Design references:

- Linear.
- Stripe Dashboard.
- Notion.
- Monday.com.

The design should be professional, clean, and practical rather than decorative.

## 22.1. Main Layout

Use:

- Collapsible sidebar.
- Top navigation.
- Breadcrumbs.
- Main content area.
- Contextual actions.
- User menu.
- Notification center.

## 22.2. Navigation Structure

```text
DASHBOARD

PROJECTS
  All Projects
  Project Overview
  Tasks
  Calendar
  Work Reports

CUSTOMERS
  Customers
  Suppliers

FINANCIALS
  Quotations
  Cost Estimates
  Expenses
  Payments
  Financial Overview

INVENTORY
  Materials
  Warehouses
  Stock Movements
  Material Categories

EQUIPMENT
  Equipment Register
  Maintenance
  Equipment History

DOCUMENTS
  Document Library

REPORTS
  Project Reports
  Financial Reports
  Inventory Reports
  Employee Reports

SETTINGS
  Company Profile
  Users
  Roles & Permissions
  Branding
  Appearance
  System Settings
  Integrations
```

Navigation visibility must depend on permissions.

## 22.3. Angular Material

Use Angular Material consistently.

Relevant components:

- MatSidenav.
- MatToolbar.
- MatTable.
- MatPaginator.
- MatSort.
- MatDialog.
- MatDrawer.
- MatFormField.
- MatInput.
- MatSelect.
- MatDatepicker.
- MatMenu.
- MatTabs.
- MatChips.
- MatSnackBar.
- MatTooltip.
- MatExpansionPanel.
- MatStepper.

Customize the Material theme to match the company branding.

Avoid inconsistent styling between features.

## 22.4. Data Tables

Tables should support:

- Sorting.
- Filtering.
- Pagination.
- Search.
- Column visibility.
- Responsive behavior.
- Row actions.
- Loading indicators.
- Empty states.

Use server-side pagination and filtering for large datasets.

## 22.5. Responsive Design

The application must work on:

- Desktop.
- Laptop.
- Tablet.
- Mobile.

On mobile:

- Use a compact navigation system.
- Optimize forms for touch.
- Keep important actions accessible.
- Use cards instead of overly wide tables where appropriate.
- Support camera-based photo uploads.
- Optimize project detail pages for field usage.

---

# 23. ANGULAR APPLICATION ARCHITECTURE

Suggested structure:

```text
src/app/
├── core/
│   ├── auth/
│   ├── guards/
│   ├── interceptors/
│   ├── services/
│   └── layout/
│
├── shared/
│   ├── components/
│   ├── directives/
│   ├── pipes/
│   ├── models/
│   └── utils/
│
├── store/
│   ├── app/
│   ├── auth/
│   └── notifications/
│
├── features/
│   ├── dashboard/
│   ├── projects/
│   ├── customers/
│   ├── quotations/
│   ├── cost-estimation/
│   ├── materials/
│   ├── inventory/
│   ├── suppliers/
│   ├── equipment/
│   ├── tasks/
│   ├── calendar/
│   ├── finance/
│   ├── work-reports/
│   ├── documents/
│   ├── reports/
│   └── settings/
│
└── app.routes.ts
```

## 23.1. NgRx

Use NgRx for shared application state.

Recommended:

- Store.
- Actions.
- Reducers.
- Effects.
- Selectors.
- Entity adapters where appropriate.

Do not put every temporary form field into global state.

Use local component state for short-lived UI state.

Use NgRx for shared and persistent application-level state.

Keep API side effects inside Effects or dedicated services according to established project conventions.

---

# 24. DATABASE DESIGN REQUIREMENTS

Design a normalized relational database.

Suggested core entities:

```text
CompanySettings
Users
Roles
Permissions
UserRoles
RolePermissions

Customers
Suppliers

Projects
ProjectMembers
ProjectPhases
ProjectNotes

Tasks
TaskComments
TaskAttachments

Quotations
QuotationItems
QuotationVersions

CostEstimates
CostEstimateSections
CostEstimateItems
CostEstimateMaterials
CostEstimateLabor
CostEstimateEquipment

MaterialCategories
Materials
Warehouses
InventoryStocks
InventoryMovements
MaterialReservations

EquipmentCategories
Equipment
EquipmentAssignments
EquipmentMaintenance

Expenses
Payments
FinancialRecords

WorkReports
WorkReportEmployees
WorkReportMaterials
WorkReportEquipment

Documents
DocumentCategories

CalendarEvents
Notifications
ActivityLogs
```

This is a starting point, not a rigid schema.

Refine the database design based on actual business relationships.

## 24.1. Common Fields

Where applicable, entities should include:

- id
- createdAt
- updatedAt
- createdBy
- updatedBy

Use soft deletion selectively.

Do not use soft deletion for every entity automatically.

Historical financial and inventory records must remain traceable.

## 24.2. Financial Data

Use PostgreSQL NUMERIC columns for financial values.

Do not use FLOAT or REAL for financial amounts.

Use appropriate precision and scale.

Define a consistent rounding strategy.

Use integer-based quantities only where the measurement unit requires it; otherwise support decimal quantities.

## 24.3. Historical Snapshots

Where historical accuracy is important, store snapshots of relevant values.

Examples:

- Accepted quotation item prices.
- Material prices used in finalized cost estimates.
- VAT rates applied to finalized documents.
- Company information printed on issued documents.

Changes to current master data must not silently modify historical documents.

---

# 25. SECURITY REQUIREMENTS

Security must be implemented throughout the application.

Requirements:

- Secure authentication.
- Password hashing.
- Backend authorization.
- Input validation.
- SQL injection protection.
- XSS protection.
- CSRF protection where applicable.
- Rate limiting.
- Secure HTTP headers.
- File upload validation.
- Secure file access.
- Environment-based secrets.
- Audit logging.
- Appropriate error responses.

Never expose internal stack traces or sensitive configuration in production responses.

Do not trust client-provided user IDs, ownership IDs, or permission information.

Use the authenticated user's identity to determine access rights.

---

# 26. API DESIGN

Use REST API conventions.

Example endpoints:

```text
/api/v1/auth
/api/v1/users
/api/v1/roles
/api/v1/company

/api/v1/dashboard

/api/v1/customers
/api/v1/suppliers

/api/v1/projects
/api/v1/projects/:id/phases
/api/v1/projects/:id/tasks

/api/v1/quotations
/api/v1/quotations/:id/items

/api/v1/cost-estimates
/api/v1/cost-estimates/:id/items

/api/v1/materials
/api/v1/inventory
/api/v1/inventory/movements

/api/v1/equipment

/api/v1/tasks
/api/v1/calendar

/api/v1/finance
/api/v1/expenses
/api/v1/payments

/api/v1/work-reports
/api/v1/documents

/api/v1/notifications
/api/v1/reports
```

Use consistent:

- HTTP status codes.
- Error response formats.
- Pagination.
- Filtering.
- Sorting.
- Validation errors.

Generate and maintain Swagger documentation.

---

# 27. TESTING STRATEGY

Testing is required for critical business logic.

## Backend

Implement:

- Unit tests.
- Integration tests.
- API endpoint tests.
- Authorization tests.
- Database transaction tests.

Especially test:

- Quotation calculations.
- Cost estimation formulas.
- VAT calculations.
- Material norm calculations.
- Labor calculations.
- Inventory movements.
- Stock reservation.
- Project profitability.
- Permission enforcement.

## Frontend

Implement tests for:

- Critical components.
- Forms and validation.
- State management.
- Important user workflows.

## End-to-End

Where possible, cover:

1. User login.
2. Customer creation.
3. Project creation.
4. Quotation creation.
5. Cost estimate creation.
6. Project material allocation.
7. Work report submission.
8. Project completion.

---

# 28. DEVELOPMENT ROADMAP

Develop the application incrementally.

Do not attempt to implement every module in one operation.

## PHASE 1 – FOUNDATION

- Inspect the existing repository.
- Analyze the existing stack.
- Define architecture.
- Configure PostgreSQL.
- Implement database migrations.
- Implement authentication.
- Implement users and roles.
- Implement company settings.
- Implement branding and theme system.
- Establish Angular Material design system.
- Configure NgRx.
- Configure PWA infrastructure.

Deliverable: A functional application foundation with authentication and company configuration.

## PHASE 2 – CORE BUSINESS MODULES

- Dashboard.
- Customer management.
- Project management.
- Project detail pages.
- Project phases.
- Basic task management.

Deliverable: A usable project and customer management system.

## PHASE 3 – QUOTATIONS AND COST ESTIMATION

- Quotation management.
- Quotation line items.
- VAT and totals.
- PDF generation.
- Quotation versioning.
- Cost estimate management.
- Work categories.
- Material norms.
- Labor norms.
- Equipment costs.
- Overhead and profit.
- Cost estimate PDF export.

Deliverable: A complete quotation and professional cost estimation system.

## PHASE 4 – INVENTORY AND EQUIPMENT

- Material catalog.
- Suppliers.
- Warehouses.
- Stock movements.
- Project material allocation.
- Equipment register.
- Equipment assignments.
- Maintenance tracking.

Deliverable: Functional material, inventory, and equipment management.

## PHASE 5 – OPERATIONS AND FINANCE

- Calendar.
- Advanced tasks.
- Work reports.
- Timesheets.
- Project expenses.
- Payments.
- Project profitability.
- Financial overview.

Deliverable: Operational and financial project tracking.

## PHASE 6 – DOCUMENTS AND REPORTING

- Document management.
- Notifications.
- Activity logs.
- Reports.
- Dashboard improvements.
- Export functionality.

Deliverable: Complete business management functionality.

## PHASE 7 – PWA AND FINALIZATION

- Offline capabilities.
- Synchronization.
- Mobile optimization.
- Performance improvements.
- Security review.
- Testing.
- Deployment preparation.

Deliverable: Production-ready responsive PWA.

---

# 29. IMPORTANT BUSINESS RULES

These rules must be followed throughout development.

1. Quotations and professional cost estimates are separate business entities.
2. A cost estimate can generate a quotation, but a quotation does not require a cost estimate.
3. Accepted quotations must preserve their historical values.
4. Project actual costs must be independent from planned costs.
5. Inventory changes must always create stock movement records.
6. Approved work reports may contribute to actual labor costs.
7. Materials used on projects must be traceable.
8. Equipment assignments must have a history.
9. Financial calculations must use decimal-safe arithmetic.
10. VAT rates must be configurable.
11. All business operations must respect user permissions.
12. All documents must enforce access control.
13. Important business operations must be auditable.
14. Historical records must not change silently when master data changes.
15. Company branding must be configurable without changing application code.

---

# 30. CLAUDE CODE DEVELOPMENT INSTRUCTIONS

You are responsible for developing this application as a senior full-stack engineer.

Follow these instructions strictly.

## STEP 1 – REPOSITORY ANALYSIS

Before writing code:

1. Inspect the complete repository structure.
2. Identify the Angular version.
3. Identify the NestJS version.
4. Identify the existing ORM.
5. Inspect the PostgreSQL configuration.
6. Inspect existing authentication.
7. Inspect existing NgRx implementation.
8. Inspect existing Angular Material configuration.
9. Identify existing reusable components.
10. Identify existing coding conventions.

Do not assume the repository is empty.

Do not replace working infrastructure unnecessarily.

## STEP 2 – ARCHITECTURE PROPOSAL

Before implementation, provide:

- Proposed application architecture.
- Backend module structure.
- Frontend feature structure.
- Database entity relationships.
- Authentication and authorization approach.
- Main business workflows.
- Development phases.
- Identified technical risks.

Identify potential architectural conflicts before writing code.

## STEP 3 – DATABASE DESIGN

Create a detailed database schema.

Define:

- Entities.
- Relationships.
- Primary keys.
- Foreign keys.
- Unique constraints.
- Indexes.
- Enums or lookup tables.
- Migration strategy.

Explain important business relationships.

Do not generate an unnecessarily complex schema.

## STEP 4 – INCREMENTAL IMPLEMENTATION

Implement one development phase at a time.

For every phase:

1. Explain the implementation plan.
2. Identify affected files.
3. Implement backend functionality.
4. Implement frontend functionality.
5. Implement state management where necessary.
6. Implement validation.
7. Implement authorization.
8. Add tests.
9. Run relevant checks.
10. Fix errors before continuing.

Do not leave incomplete placeholders in critical business functionality.

## STEP 5 – CODE MODIFICATION RULES

- Preserve existing working code.
- Do not rewrite entire modules without justification.
- Do not change the predefined technology stack.
- Do not introduce unnecessary dependencies.
- Follow existing naming conventions.
- Keep code modular.
- Avoid duplicated logic.
- Avoid oversized components and services.
- Keep business calculations centralized.
- Maintain backward compatibility where possible.

## STEP 6 – QUALITY CONTROL

After each implementation phase:

- Check TypeScript compilation.
- Run linting.
- Run unit tests.
- Run relevant integration tests.
- Verify API contracts.
- Verify database migrations.
- Verify authorization.
- Check responsive behavior.
- Check light and dark themes.

Never claim that something has been tested if the corresponding test has not actually been executed.

## STEP 7 – COMMUNICATION

Before starting a major implementation:

- Explain what will be changed.
- Explain why the change is necessary.
- Identify important dependencies.
- Mention potential risks.

After implementation:

- Summarize completed functionality.
- List important files created or modified.
- Report tests executed.
- Report known limitations.
- Identify the next logical development step.

Do not silently make major architectural decisions.

Ask for approval when a decision would significantly change the architecture, data model, or business behavior.

---

# 31. DEFINITION OF DONE

A module is considered complete only when:

- Its database structure is implemented.
- Its backend functionality works.
- Its API is documented.
- Its frontend is functional.
- Its state management is implemented where needed.
- Its permissions are enforced.
- Its forms are validated.
- Its loading states are handled.
- Its error states are handled.
- Its empty states are handled.
- Its responsive behavior is verified.
- Its critical business logic is tested.

A visually complete frontend without functional backend integration is NOT considered a completed module.

A working API without a usable frontend is also NOT considered a completed module.

The goal is a cohesive, production-quality business application.

---

# FINAL INSTRUCTION

Start by analyzing the existing repository and the current technology stack.

Do not immediately generate the entire application.

First deliver the architecture proposal, database design, module breakdown, and implementation roadmap.

Wait for approval before beginning the first major implementation phase.

Prioritize correctness, maintainability, usability, security, and business logic over development speed.

Build a professional construction business management system that can be deployed independently for multiple companies while maintaining one reusable codebase.
