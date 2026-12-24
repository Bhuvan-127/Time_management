namespace projectmanagement;

using { cuid } from '@sap/cds/common';

entity Departments {
    key ID                   : String(20);
        name                 : String(100);
        costCenter           : String(40);
        head                 : Association to Resources;
        internalTransferRate : Decimal(15, 2) default 0;
}

entity Customers {
    key ID          : String(20);
        name        : String(120);
        contractRef : String(60);
        poNumber    : String(60);
        country     : String(60);
}

entity HolidayCalendars {
    key ID            : String(30);
        name          : String(100);
        country       : String(60);
        weeklyOffDays : String(40) default 'Sat,Sun';
        holidaysJson  : LargeString;
}

entity Shifts {
    key code                   : String(20);
        name                   : String(80);
        startTime              : String(10);
        endTime                : String(10);
        breakMinutes           : Integer default 60;
        standardHoursPerDay    : Decimal(5, 2) default 8;
        timeZone               : String(60) default 'UTC';
        crossesMidnight        : Boolean default false;
        overtimeThresholdHours : Decimal(5, 2) default 8;
        weekendMultiplier      : Decimal(4, 2) default 1.5;
        holidayMultiplier      : Decimal(4, 2) default 2.0;
}

entity Modules {
    key code        : String(50);
        name        : String(100);
        defaultLead : Association to Resources;
}

entity RateCards {
    key ID         : String(30);
        name       : String(100);
        rateType   : String(30) default 'Customer';
        grade      : String(40);
        role       : String(50);
        currency   : String(10) default 'USD';
        hourlyRate : Decimal(15, 2) default 0;
}

entity Roles {
    key name     : String(50);
        isCustom : Boolean default false;
}

entity UserRoles : cuid {
    userId      : String(80);
    displayName : String(100);
    email       : String(120);
    roleName    : String(40);
    resource    : Association to Resources;
    department  : Association to Departments;
    active      : Boolean default true;
}

entity AuditLogs : cuid {
    entityName    : String(80);
    entityKey     : String(120);
    action        : String(30);
    fieldName     : String(80);
    oldValue      : LargeString;
    newValue      : LargeString;
    reason        : String(500);
    changedBy     : String(100);
    changedByName : String(120);
    changedAt     : Timestamp;
}

entity Projects {
    key ID                  : String(10);
        name                : String(100);
        customer            : Association to Customers;
        sapLandscape        : String(80) default 'S/4HANA';
        projectType         : String(40) default 'Implementation';
        engagementModel     : String(40) default 'Time and Material';
        owningDepartment    : Association to Departments;
        projectManager      : Association to Resources;
        deliveryHead        : Association to Resources;
        status              : String(20) default 'Active';
        isHomeProject       : Boolean default false;
        billingBasis        : String(30) default 'Billable';
        rateModel           : String(30) default 'Rate Card';
        blendedRate         : Decimal(15, 2) default 0;
        currency            : String(10) default 'USD';
        ticketToolRef       : String(60) default 'Manual / Excel';
        ticketPrefix        : String(20);
        ticketMandatory     : Boolean default false;
        workingCalendar     : Association to HolidayCalendars;
        reportingTimeZone   : String(60) default 'UTC';
        midnightRule        : String(30) default 'Shift Start Date';
        amberThresholdPct   : Decimal(5, 2) default 80;
        redThresholdPct     : Decimal(5, 2) default 100;
        budget              : Decimal(15, 2) default 0;
        estimatedBudget     : Decimal(15, 2) default 0;
        startDate           : Date;
        endDate             : Date;
        scopeModules        : String(500);
        scopeCoverage       : String(500);
        budgetedFtes        : Decimal(6, 2) default 0;
        supportShift        : String(40);
        clientBusinessShift : String(100);
        onCallSupport       : Boolean default false;
        onCallNotes         : String(200);
        ticketMapping       : LargeString;
        template            : Association to Templates;
        requiredRoles       : Composition of many ProjectRoles
                                  on requiredRoles.project = $self;
        modules             : Composition of many ProjectModules
                                  on modules.project = $self;
        budgetVersions      : Composition of many BudgetVersions
                                  on budgetVersions.project = $self;
        allocations         : Association to many Allocations
                                  on allocations.project = $self;
        wbsTasks            : Association to many WBSTasks
                                  on wbsTasks.project = $self;
        tickets             : Association to many Tickets
                                  on tickets.project = $self;
}

entity ProjectModules : cuid {
    project          : Association to Projects;
    moduleCode       : String(50);
    moduleName       : String(100);
    scopeDescription : String(500);
    moduleLead       : Association to Resources;
    budgetedHours    : Decimal(10, 2) default 0;
    allowIncident    : Boolean default true;
    allowCR          : Boolean default true;
    allowEvent       : Boolean default true;
    allowProblem     : Boolean default true;
    isBillable       : Boolean default true;
}

entity BudgetVersions : cuid {
    project      : Association to Projects;
    versionNo    : Integer default 0;
    versionLabel : String(50) default 'Baseline';
    status       : String(30) default 'Approved';
    reason       : String(500);
    approvedBy   : Association to Resources;
    approvedAt   : Timestamp;
    totalHours   : Decimal(12, 2) default 0;
    totalAmount  : Decimal(15, 2) default 0;
    lines        : Composition of many BudgetLines
                       on lines.budgetVersion = $self;
}

entity BudgetLines : cuid {
    budgetVersion        : Association to BudgetVersions;
    projectModule        : Association to ProjectModules;
    moduleCode           : String(50);
    role                 : String(50);
    plannedHeadcount     : Decimal(6, 2) default 1;
    plannedHoursPerMonth : Decimal(10, 2) default 0;
    totalPlannedHours    : Decimal(10, 2) default 0;
    rate                 : Decimal(15, 2) default 0;
    plannedAmount        : Decimal(15, 2) default 0;
}

entity Resources {
    key ID             : String(10);
        emplId         : String(20);
        name           : String(100);
        email          : String(120);
        supervisorName : String(100);
        manager        : Association to Resources;
        emplContr      : String(10) default 'EMP';
        dateOfJoining  : Date;
        contactNumber  : String(40);
        location       : String(80);
        jobId          : String(20);
        jobTitle       : String(100);
        grade          : String(40) default 'Consultant';
        deptId         : String(20);
        deptName       : String(100);
        homeDepartment : Association to Departments;
        homeProject    : Association to Projects;
        status         : String(20) default 'Active';
        poolType       : String(20) default 'Dedicated';
        defaultShift   : Association to Shifts;
        type           : String(20) default 'Full Time';
        salary         : Decimal(15, 2) default 0;
        officeCost     : Decimal(15, 2) default 0;
        overheadCost   : Decimal(15, 2) default 0;
        flc            : Decimal(15, 2) default 0;
        hourlyRate     : Decimal(15, 2) default 0;
        roles          : Composition of many ResourceRoles
                           on roles.resource = $self;
        allocations    : Association to many Allocations
                           on allocations.resource = $self;
}

entity Allocations : cuid {
    project              : Association to Projects;
    projectModule        : Association to ProjectModules;
    moduleCode           : String(50);
    resource             : Association to Resources;
    role                 : String(50);
    allocationPct        : Decimal(5, 2) default 100;
    hours                : Integer;
    startDate            : Date;
    endDate              : Date;
    isBillable           : Boolean default true;
    billingRate          : Decimal(15, 2);
    rateCard             : Association to RateCards;
    ticketAccess         : String(30) default 'All in Module';
    shift                : Association to Shifts;
    rosterPattern        : String(60) default 'Mon-Fri';
    approverOverride     : Association to Resources;
    practiceHeadOverride : Boolean default false;
    overrideReason       : String(300);
}

entity EmployeeRosters : cuid {
    resource     : Association to Resources;
    project      : Association to Projects;
    shift        : Association to Shifts;
    rosterDate   : Date;
    isWorkingDay : Boolean default true;
    notes        : String(200);
}

entity ProjectRoles : cuid {
    project : Association to Projects;
    role    : String(50);
    count   : Integer;
}

entity ResourceRoles : cuid {
    resource : Association to Resources;
    role     : String(50);
}

entity Templates {
    key ID     : String(50);
        name   : String(100);
        phases : Composition of many TemplatePhases
                     on phases.template = $self;
}

entity TemplatePhases : cuid {
    template : Association to Templates;
    name     : String(100);
    sequence : Integer;
    tasks    : Composition of many TemplateTasks
                   on tasks.phase = $self;
}

entity TemplateTasks : cuid {
    phase        : Association to TemplatePhases;
    name         : String(100);
    role         : String(50);
    defaultHours : Integer;
    sequence     : Integer;
}

entity WBSTasks : cuid {
    project        : Association to Projects;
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
    fromTemplate   : Boolean default false;
    timerStartedAt : String(40);
    unloggedHours  : Decimal(10, 4) default 0;
}

entity WorkLogs : cuid {
    project              : Association to Projects;
    projectModule        : Association to ProjectModules;
    timesheet            : Association to Timesheets;
    wbs                  : Association to WBSTasks;
    ticket               : Association to Tickets;
    employee             : Association to Resources;
    homeDepartment       : Association to Departments;
    activityType         : Association to ActivityTypes;
    module               : String(100);
    ticketCategory       : String(30);
    date                 : Date;
    startTime            : String(10);
    endTime              : String(10);
    hours                : Decimal(10, 2);
    overtimeHours        : Decimal(10, 2) default 0;
    overtimeReason       : String(200);
    overtimeAcknowledged : Boolean default false;
    isBillable           : Boolean default true;
    nonBillableType      : String(100);
    description          : String(500);
    ticketAction         : String(30);
    slaClockStatus       : String(30);
    resolutionCode       : String(60);
    rootCauseFlag        : Boolean default false;
    changeType           : String(30);
    effortPhase          : String(30);
    alertSource          : String(60);
    eventType            : String(40);
    actionTaken          : String(200);
    linkedIncidents      : String(200);
    rcaStage             : String(30);
    attachmentsJson      : LargeString;
    approvalStatus       : String(30) default 'Draft';
    approvalComment      : String(500);
    billableAdjustedBy   : String(100);
    billableAdjustedReason : String(300);
    billingBatchId       : String(50);
    unlockedBy           : String(100);
    unlockReason         : String(300);
    versionNo            : Integer default 1;
}

entity ActivityTypes {
    key code           : String(40);
        name           : String(80);
        isBillable     : Boolean default false;
        isLeave        : Boolean default false;
        isHoliday      : Boolean default false;
        ticketOptional : Boolean default false;
        active         : Boolean default true;
}

entity LeaveRecords : cuid {
    resource    : Association to Resources;
    startDate   : Date;
    endDate     : Date;
    leaveType   : String(40);
    hoursPerDay : Decimal(5, 2) default 8;
    status      : String(20) default 'Approved';
    notes       : String(200);
}

entity Timesheets : cuid {
    employee      : Association to Resources;
    periodStart   : Date;
    periodEnd     : Date;
    periodType    : String(20) default 'Weekly';
    status        : String(30) default 'Draft';
    expectedHours : Decimal(10, 2) default 0;
    totalHours    : Decimal(10, 2) default 0;
    submittedAt   : Timestamp;
    version       : Integer default 1;
    notes         : String(500);
}

entity FavoriteTickets : cuid {
    resource     : Association to Resources;
    project      : Association to Projects;
    ticket       : Association to Tickets;
    moduleCode   : String(50);
    activityCode : String(40);
}

entity ApprovalTasks : cuid {
    timesheet      : Association to Timesheets;
    workLog        : Association to WorkLogs;
    ticket         : Association to Tickets;
    project        : Association to Projects;
    moduleCode     : String(50);
    employee       : Association to Resources;
    approvalLevel  : Integer default 1;
    approverRole   : String(40);
    approver       : Association to Resources;
    delegateTo     : Association to Resources;
    escalatedTo    : Association to Resources;
    status         : String(30) default 'Pending';
    decisionReason : String(500);
    dueAt          : Timestamp;
    decidedAt      : Timestamp;
    decidedBy      : String(100);
    createdAt      : Timestamp;
    hasException   : Boolean default false;
    exceptionNotes : String(300);
}

entity ApproverDelegations : cuid {
    delegator : Association to Resources;
    delegate  : Association to Resources;
    startDate : Date;
    endDate   : Date;
    active    : Boolean default true;
    reason    : String(200);
}

entity PeriodLocks : cuid {
    periodMonth  : String(7);
    status       : String(30) default 'Open';
    cutoffDate   : Date;
    lockedBy     : String(100);
    lockedAt     : Timestamp;
    reopenedBy   : String(100);
    reopenReason : String(300);
}

entity UnlockRequests : cuid {
    employee      : Association to Resources;
    project       : Association to Projects;
    periodStart   : Date;
    periodEnd     : Date;
    reason        : String(500);
    status        : String(30) default 'Pending';
    reviewedBy    : Association to Resources;
    reviewedAt    : Timestamp;
    reviewComment : String(300);
}

entity BillingBatches : cuid {
    batchNumber      : String(40);
    project          : Association to Projects;
    customer         : Association to Customers;
    owningDepartment : Association to Departments;
    periodStart      : Date;
    periodEnd        : Date;
    totalHours       : Decimal(12, 2) default 0;
    totalAmount      : Decimal(15, 2) default 0;
    currency         : String(10) default 'USD';
    status           : String(30) default 'Released';
    releasedBy       : String(100);
    releasedAt       : Timestamp;
    invoiceNumber    : String(60);
    invoiceDate      : Date;
    ticketNos        : String(500);
    ticketIdsJson    : LargeString;
    returnReason     : String(500);
    overrideReason   : String(500);
}

entity AdminConfigs {
    key configKey   : String(60);
        value       : String(500);
        description : String(300);
        category    : String(40);
        updatedBy   : String(100);
        updatedAt   : Timestamp;
}

entity NotificationTemplates {
    key code            : String(40);
        name            : String(100);
        channel         : String(20) default 'Email';
        subjectTemplate : String(200);
        bodyTemplate    : LargeString;
        isMandatory     : Boolean default false;
        active          : Boolean default true;
}

entity UserNotificationPrefs : cuid {
    resource     : Association to Resources;
    inAppEnabled : Boolean default true;
    teamsEnabled : Boolean default true;
    slackEnabled : Boolean default false;
    emailOptIn   : Boolean default true;
}

entity NotificationLogs : cuid {
    notificationType : String(40);
    channel          : String(20) default 'InApp';
    recipient        : Association to Resources;
    recipientUserId  : String(80);
    subject          : String(200);
    message          : LargeString;
    relatedEntity    : String(60);
    relatedKey       : String(120);
    status           : String(30) default 'Sent';
    isRead           : Boolean default false;
    sentAt           : Timestamp;
    readAt           : Timestamp;
}

entity IntegrationSyncLogs : cuid {
    systemName   : String(40);
    direction    : String(20);
    entityType   : String(40);
    recordCount  : Integer default 0;
    status       : String(20) default 'Success';
    payloadSummary : LargeString;
    errorMessage : String(500);
    executedBy   : String(100);
    executedAt   : Timestamp;
}

entity Tickets : cuid {
    project         : Association to Projects;
    date            : Date;
    category        : String(30) default 'Incident';
    module          : String(100);
    ticketNo        : String(50);
    description     : String(500);
    priority        : String(20) default 'Medium';
    plannedHours    : Decimal(10, 2) default 0;
    status          : String(40) default 'Open';
    dashboardStatus : String(20) default 'Open';
    createdDate     : Date;
    resolvedDate    : Date;
    sourceSystem    : String(40) default 'Manual';
    slaClockStatus  : String(30);
    resolutionCode  : String(60);
    rootCauseFlag   : Boolean default false;
    changeType      : String(30);
    effortPhase     : String(30);
    alertSource     : String(60);
    eventType       : String(40);
    actionTaken     : String(200);
    linkedIncidents : String(200);
    rcaStage        : String(30);
    timerStartedAt  : String(30);
    unloggedHours   : Decimal(10, 2) default 0;
    resource        : Association to Resources;
    onBehalfOf      : Association to Resources;
}
