namespace projectmanagement;

using { cuid, managed } from '@sap/cds/common';

// ============================================================
// Organization, Customer & Resource Master Entities
// ============================================================

entity Departments {
    key ID                  : String(20);
        name                : String(100);
        costCenter          : String(30);
        head                : Association to Resources;
        defaultTransferRate : Decimal(15, 2) default 0;
}

entity Customers {
    key ID                  : String(20);
        name                : String(100);
        country             : String(50);
        contractRef         : String(50);
        poNumber            : String(50);
        invoiceTemplateType : String(40) default 'Standard';
}

entity Resources {
    key ID               : String(10);
        name             : String(100);
        email            : String(120);
        type             : String(20); // Full Time | Contract
        grade            : String(30);
        appRole          : String(40) default 'Consultant'; // Consultant | Module Lead | Project Manager | Practice Head | PMO | Dept Manager | Admin
        resourcePoolType : String(20) default 'Dedicated'; // Dedicated | SharedPool
        homeDepartment   : Association to Departments;
        manager          : Association to Resources;
        salary           : Decimal(15, 2) default 0;
        officeCost       : Decimal(15, 2) default 0;
        overheadCost     : Decimal(15, 2) default 0;
        hourlyRate       : Decimal(15, 2) default 0;
        transferRate     : Decimal(15, 2) default 0; // Internal cross-department rate
        status           : String(20) default 'Active';
        roles            : Composition of many ResourceRoles
                               on roles.resource = $self;
        allocations      : Association to many Allocations
                               on allocations.resource = $self;
}

entity ResourceRoles : cuid {
    resource : Association to Resources;
    role     : String(50);
}

// ============================================================
// Project Master, Scope Modules, Budget Lines & Shifts
// ============================================================

entity Projects {
    key ID                   : String(10);
        name                 : String(100);
        customer             : Association to Customers;
        owningDepartment     : Association to Departments;
        projectManager       : Association to Resources;
        deliveryHead         : Association to Resources;
        projectType          : String(30) default 'AMS'; // AMS | Implementation | Rollout | Upgrade | Enhancement
        engagementModel      : String(30) default 'T&M'; // T&M | Fixed Capacity | Fixed Price | Retainer
        status               : String(20) default 'Active'; // Draft | Active | On hold | Closed
        budget               : Decimal(15, 2) default 0;
        billingCurrency      : String(10) default 'USD';
        isBillableDefault    : Boolean default true;
        ticketMandatory      : Boolean default false;
        countryCalendar      : String(20) default 'US';
        warnThresholdPct     : Integer default 80;
        criticalThresholdPct : Integer default 100;
        startDate            : Date;
        endDate              : Date;
        scopeModules         : String(500);
        scopeCoverage        : String(500);
        budgetedFtes         : Decimal(6, 2) default 0;
        supportShift         : String(40);
        clientBusinessShift  : String(100);
        onCallSupport        : Boolean default false;
        onCallNotes          : String(200);
        ticketMapping        : LargeString;
        requiredRoles        : Composition of many ProjectRoles
                                   on requiredRoles.project = $self;
        modules              : Composition of many ProjectModules
                                   on modules.project = $self;
        budgetLines          : Composition of many BudgetLines
                                   on budgetLines.project = $self;
        allocations          : Association to many Allocations
                                   on allocations.project = $self;
        projectTasks         : Association to many ProjectTasks
                                   on projectTasks.project = $self;
        tickets              : Association to many Tickets
                                   on tickets.project = $self;
}

entity ProjectRoles : cuid {
    project    : Association to Projects;
    role       : String(50);
    count      : Integer;
    moduleLead : Association to Resources;
}

entity ProjectModules : cuid {
    project         : Association to Projects;
    moduleCode      : String(50);
    moduleName      : String(100);
    scopeText       : String(500);
    moduleLead      : Association to Resources;
    budgetedHours   : Decimal(10, 2) default 0;
    supportIncident : Boolean default true;
    supportCR       : Boolean default true;
    supportEvent    : Boolean default false;
    supportProblem  : Boolean default false;
    isBillable      : Boolean default true;
}

entity BudgetLines : cuid {
    project          : Association to Projects;
    projectModule    : Association to ProjectModules;
    moduleCode       : String(50);
    role             : String(50);
    version          : String(30) default 'Baseline'; // Baseline | Revision 1 | Revision 2 ...
    periodMonth      : String(7); // YYYY-MM or null for full term
    plannedHeadcount : Decimal(6, 2) default 0;
    plannedHours     : Decimal(10, 2) default 0;
    rate             : Decimal(15, 2) default 0;
    approvedBy       : Association to Resources;
    approvedAt       : Timestamp;
    reason           : String(200);
}

entity ShiftDefinitions {
    key ID                 : String(30); // GENERAL | EARLY | LATE | NIGHT
        name               : String(60);
        startTime          : String(5);
        endTime            : String(5);
        breakMinutes       : Integer default 60;
        standardHours      : Decimal(5, 2) default 8.00;
        timezone           : String(40) default 'UTC';
        overtimeMultiplier : Decimal(4, 2) default 1.50;
        weekendMultiplier  : Decimal(4, 2) default 2.00;
        holidayMultiplier  : Decimal(4, 2) default 2.00;
}

entity EmployeeRosters : cuid {
    employee      : Association to Resources;
    project       : Association to Projects;
    shift         : Association to ShiftDefinitions;
    rosterDate    : Date;
    isOffDay      : Boolean default false;
    expectedHours : Decimal(5, 2) default 8.00;
}

entity CalendarsAndLeaves : cuid {
    recordType : String(20); // Holiday | Leave
    country    : String(20);
    project    : Association to Projects;
    employee   : Association to Resources;
    entryDate  : Date;
    hours      : Decimal(5, 2) default 8.00;
    leaveType  : String(40);
    status     : String(20) default 'Approved';
}

entity Allocations : cuid {
    project              : Association to Projects;
    projectModule        : Association to ProjectModules;
    resource             : Association to Resources;
    role                 : String(50);
    hours                : Integer;
    allocationPercent    : Decimal(5, 2) default 100;
    startDate            : Date;
    endDate              : Date;
    isBillable           : Boolean default true;
    rateOverride         : Decimal(15, 2);
    ticketAccessScope    : String(30) default 'AllInModule'; // AllInModule | NamedOnly
    approverOverride     : Association to Resources;
    practiceHeadOverride : Boolean default false;
    assignedBy           : Association to Resources;
}

// ============================================================
// Execution: Project Tasks, ITSM Tickets, Timesheets & Time Logs
// ============================================================

entity ProjectTasks : cuid {
    project        : Association to Projects;
    projectModule  : Association to ProjectModules;
    ticket         : Association to Tickets;
    phaseName      : String(100);
    name           : String(100);
    role           : String(50);
    resource       : Association to Resources;
    reallocatedTo  : Association to Resources;
    hours          : Integer;
    startDate      : Date;
    endDate        : Date;
    status         : String(30) default 'Not Started';
    sequence       : Integer;
    predecessor_ID : String(100);
}

entity Tickets : cuid {
    project       : Association to Projects;
    projectModule : Association to ProjectModules;
    date          : Date;
    category      : String(30) default 'Incident'; // Incident | Change Request | Event Management | Problem Management
    module        : String(100);
    ticketNo      : String(50);
    description   : String(500);
    priority      : String(20) default 'Medium';
    severity      : String(10) default 'P3'; // P1 | P2 | P3 | P4
    plannedHours  : Decimal(10, 2) default 0;
    status        : String(40) default 'Open'; // Open | In Progress | Resolved | Closed
    changeType    : String(30); // Standard | Normal | Emergency
    changePhase   : String(30); // Analysis | Build | Test | Deploy
    alertSource   : String(60);
    linkedProblem : String(50);
    rcaStage      : String(40);
    slaDueDate    : Date;
    createdDate   : Date;
    resolvedDate  : Date;
    closedDate    : Date;
    sourceSystem  : String(40) default 'Manual';
    resource      : Association to Resources;
    onBehalfOf    : Association to Resources;
}

entity Timesheets : cuid {
    employee      : Association to Resources;
    periodType    : String(20) default 'Weekly'; // Weekly | Monthly
    periodStart   : Date;
    periodEnd     : Date;
    expectedHours : Decimal(10, 2) default 0;
    enteredHours  : Decimal(10, 2) default 0;
    status        : String(30) default 'Draft'; // Draft | Submitted | MLApproved | PMApproved | Released | Invoiced | Rejected | Unlocked
    submittedAt   : Timestamp;
    lockedAt      : Timestamp;
    entries       : Association to many WorkLogs
                        on entries.timesheet = $self;
}

entity BillingBatches : cuid {
    batchNumber   : String(30);
    project       : Association to Projects;
    periodMonth   : String(7); // YYYY-MM
    totalHours    : Decimal(10, 2) default 0;
    totalAmount   : Decimal(15, 2) default 0;
    currency      : String(10) default 'USD';
    status        : String(30) default 'Released'; // Released | Invoiced | ReturnedToPM
    releasedBy    : Association to Resources;
    releasedAt    : Timestamp;
    invoiceNumber : String(50);
    invoicedAt    : Timestamp;
    returnReason  : String(300);
}

entity WorkLogs : cuid {
    project         : Association to Projects;
    projectModule   : Association to ProjectModules;
    timesheet       : Association to Timesheets;
    task            : Association to ProjectTasks;
    ticket          : Association to Tickets;
    employee        : Association to Resources;
    module          : String(50);
    ticketCategory  : String(30) default 'Non-Ticket'; // Incident | Change Request | Event Management | Problem Management | Non-Ticket
    activityType    : String(40) default 'Project work';
    date            : Date;
    hours           : Decimal(10, 2);
    isBillable      : Boolean default true;
    nonBillableType : String(100);
    description     : String(500);
    approvalStatus  : String(30) default 'Draft'; // Draft | Submitted | MLApproved | PMApproved | Released | Invoiced | Rejected
    overtimeReason  : String(200);
    rejectionReason : String(300);
    billingBatch    : Association to BillingBatches;
    periodLocked    : Boolean default false;
    versionNo       : Integer default 1;
}

// ============================================================
// Governance, Workflow, Period Locks, Notifications & Audit
// ============================================================

entity ApprovalTasks : cuid {
    timesheet     : Association to Timesheets;
    workLog       : Association to WorkLogs;
    project       : Association to Projects;
    projectModule : Association to ProjectModules;
    level         : String(20); // ModuleLead | ProjectManager | PracticeHead
    approver      : Association to Resources;
    delegatedTo   : Association to Resources;
    decision      : String(20) default 'Pending'; // Pending | Approved | Rejected | Escalated
    reason        : String(300);
    dueAt         : Timestamp;
    decidedAt     : Timestamp;
}

entity PeriodLocks : cuid {
    periodMonth    : String(7); // YYYY-MM
    entryStatus    : String(20) default 'Open'; // Open | Closed
    approvalStatus : String(20) default 'Open'; // Open | Closed
    cutoffDate     : Date;
    closedBy       : Association to Resources;
    reopenedBy     : Association to Resources;
    reopenReason   : String(200);
}

entity NotificationLogs : cuid {
    triggerType     : String(50); // DailyMissing | WeeklyReminder | Escalation | SLAExceeded | Budget80 | Budget100 | EndingAssignment | TimesheetRejected | BillableReleased
    recipient       : Association to Resources;
    channel         : String(20) default 'InApp'; // Email | Teams | Slack | InApp
    subject         : String(200);
    message         : String(500);
    status          : String(20) default 'Sent'; // Queued | Sent | Read
    sentAt          : Timestamp;
    readAt          : Timestamp;
    relatedEntityId : String(60);
}

entity AuditLogs : cuid, managed {
    entityName : String(50);
    recordId   : String(60);
    fieldName  : String(60);
    action     : String(20); // CREATE | UPDATE | DELETE | APPROVE | REJECT | RELEASE | INVOICE | UNLOCK
    oldValue   : LargeString;
    newValue   : LargeString;
    changedBy  : String(100);
    changedAt  : Timestamp;
}
