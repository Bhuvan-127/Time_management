using { projectmanagement as db } from '../db/schema';

service ProjectManagerService @(path: '/browse') {

    // Master & Org Entities
    entity Departments        as projection on db.Departments;
    entity Customers          as projection on db.Customers;
    @cds.redirection.target
    entity Resources          as projection on db.Resources;
    entity ResourceRoles      as projection on db.ResourceRoles;

    // Project Scoping, Budgets & Shifts
    @cds.redirection.target
    entity Projects           as projection on db.Projects;
    entity ProjectRoles       as projection on db.ProjectRoles;
    @cds.redirection.target
    entity ProjectModules     as projection on db.ProjectModules;
    entity BudgetLines        as projection on db.BudgetLines;
    entity ShiftDefinitions   as projection on db.ShiftDefinitions;
    entity EmployeeRosters    as projection on db.EmployeeRosters;
    entity CalendarsAndLeaves as projection on db.CalendarsAndLeaves;
    entity Allocations        as projection on db.Allocations;

    // Execution, Timesheets & Billing
    entity ProjectTasks       as projection on db.ProjectTasks;
    @cds.redirection.target
    entity Tickets            as projection on db.Tickets;
    @cds.redirection.target
    entity Timesheets         as projection on db.Timesheets;
    @cds.redirection.target
    entity BillingBatches     as projection on db.BillingBatches;
    @cds.redirection.target
    entity WorkLogs           as projection on db.WorkLogs;

    // Governance, Period Locks, Notifications & Audit
    @cds.redirection.target
    entity ApprovalTasks      as projection on db.ApprovalTasks;
    entity PeriodLocks        as projection on db.PeriodLocks;
    entity NotificationLogs   as projection on db.NotificationLogs;
    @readonly
    entity AuditLogs          as projection on db.AuditLogs;

    // ============================================================
    // Analytical & Reporting Views
    // ============================================================

    @readonly
    entity EDiaryView as
        select from db.WorkLogs {
            key ID,
                date,
                hours,
                isBillable,
                nonBillableType,
                description,
                ticketCategory,
                activityType,
                approvalStatus,
                overtimeReason,
                rejectionReason,
                periodLocked,
                versionNo,
                employee.ID                              as employeeId          : String(10),
                employee.name                            as employeeName        : String(100),
                employee.resourcePoolType                as resourcePoolType    : String(20),
                employee.homeDepartment.ID               as homeDepartmentId    : String(20),
                task.ID                                  as taskId              : UUID,
                task.name                                as taskName            : String(100),
                task.phaseName                           as phaseName           : String(100),
                coalesce(task.project.ID, project.ID)    as projectId           : String(10),
                coalesce(task.project.name, project.name) as projectName        : String(100),
                project.owningDepartment.ID              as projectDepartmentId : String(20),
                project.customer.name                    as customerName        : String(100),
                projectModule.ID                         as projectModuleId     : UUID,
                coalesce(projectModule.moduleCode, module) as module            : String(50),
                ticket.ID                                as ticketId            : UUID,
                ticket.ticketNo                          as ticketNo            : String(50),
                billingBatch.ID                          as billingBatchId      : UUID,
                billingBatch.batchNumber                 as billingBatchNumber  : String(30)
        };

    @readonly
    entity Report_Module_Budget_Actual as
        select from db.ProjectModules as m
        left join db.WorkLogs as w
            on w.projectModule.ID = m.ID
        {
            key m.ID                                                          as projectModuleId  : UUID,
                m.project.ID                                                  as projectId        : String(10),
                m.project.name                                                as projectName      : String(100),
                m.moduleCode                                                  as moduleCode       : String(50),
                m.moduleName                                                  as moduleName       : String(100),
                m.moduleLead.name                                             as moduleLeadName   : String(100),
                m.budgetedHours                                               as budgetedHours    : Decimal(10, 2),
                coalesce(sum(w.hours), 0)                                     as actualHours      : Decimal(10, 2),
                coalesce(sum(case when w.isBillable = true  then w.hours else 0 end), 0) as billableHours    : Decimal(10, 2),
                coalesce(sum(case when w.isBillable = false then w.hours else 0 end), 0) as nonBillableHours : Decimal(10, 2),
                count(w.ID)                                                   as workLogCount     : Integer
        }
        group by
            m.ID,
            m.project.ID,
            m.project.name,
            m.moduleCode,
            m.moduleName,
            m.moduleLead.name,
            m.budgetedHours;

    @readonly
    entity Report_InterDept_Billable as
        select from db.WorkLogs {
            key employee.ID                                                                 as employeeId           : String(10),
            key project.ID                                                                  as projectId            : String(10),
                employee.name                                                               as employeeName         : String(100),
                employee.resourcePoolType                                                   as resourcePoolType     : String(20),
                employee.homeDepartment.ID                                                  as homeDepartmentId     : String(20),
                employee.homeDepartment.name                                                as homeDepartmentName   : String(100),
                project.name                                                                as projectName          : String(100),
                project.owningDepartment.ID                                                 as projectDepartmentId  : String(20),
                project.owningDepartment.name                                               as projectDepartmentName: String(100),
                employee.transferRate                                                       as transferRate         : Decimal(15, 2),
                employee.hourlyRate                                                         as hourlyRate           : Decimal(15, 2),
                coalesce(sum(case when isBillable = true  then hours else 0 end), 0)        as billableHours        : Decimal(10, 2),
                coalesce(sum(case when isBillable = false then hours else 0 end), 0)        as nonBillableHours     : Decimal(10, 2),
                coalesce(sum(hours), 0)                                                     as totalHours           : Decimal(10, 2),
                coalesce(sum(case when isBillable = true then hours * coalesce(employee.transferRate, employee.hourlyRate) else 0 end), 0) as internalChargeAmount : Decimal(15, 2)
        }
        where project.ID is not null
        group by
            employee.ID,
            project.ID,
            employee.name,
            employee.resourcePoolType,
            employee.homeDepartment.ID,
            employee.homeDepartment.name,
            project.name,
            project.owningDepartment.ID,
            project.owningDepartment.name,
            employee.transferRate,
            employee.hourlyRate;

    @readonly
    entity Report_Ticket_Category_Summary as
        select from db.Tickets as t
        left join db.WorkLogs as w
            on w.ticket.ID = t.ID
        {
            key t.ID                   as ticketId     : UUID,
                t.ticketNo             as ticketNo     : String(50),
                t.project.ID           as projectId    : String(10),
                t.project.name         as projectName  : String(100),
                t.category             as category     : String(30),
                t.module               as module       : String(100),
                t.priority             as priority     : String(20),
                t.severity             as severity     : String(10),
                t.status               as status       : String(40),
                t.plannedHours         as plannedHours : Decimal(10, 2),
                coalesce(sum(w.hours), 0) as loggedHours : Decimal(10, 2),
                count(w.ID)            as logCount     : Integer
        }
        group by
            t.ID,
            t.ticketNo,
            t.project.ID,
            t.project.name,
            t.category,
            t.module,
            t.priority,
            t.severity,
            t.status,
            t.plannedHours;

    @readonly
    entity ApproverInboxView as
        select from db.ApprovalTasks {
            key ID,
                level,
                decision,
                reason,
                dueAt,
                decidedAt,
                timesheet.ID             as timesheetId     : UUID,
                timesheet.status         as timesheetStatus : String(30),
                timesheet.periodStart    as periodStart     : Date,
                timesheet.periodEnd      as periodEnd       : Date,
                timesheet.enteredHours   as enteredHours    : Decimal(10, 2),
                workLog.ID               as workLogId       : UUID,
                workLog.date             as workLogDate     : Date,
                workLog.hours            as workLogHours    : Decimal(10, 2),
                workLog.employee.ID      as employeeId      : String(10),
                workLog.employee.name    as employeeName    : String(100),
                project.ID               as projectId       : String(10),
                project.name             as projectName     : String(100),
                projectModule.moduleCode as moduleCode      : String(50),
                approver.ID              as approverId      : String(10),
                approver.name            as approverName    : String(100),
                delegatedTo.ID           as delegatedToId   : String(10),
                delegatedTo.name         as delegatedToName : String(100)
        };

    // ============================================================
    // Workflow, Governance & Compliance Actions
    // ============================================================

    action submitTimesheet(
        employeeId  : String,
        periodStart : Date,
        periodEnd   : Date,
        periodType  : String
    ) returns Timesheets;

    action decideApprovalTask(
        taskId     : UUID,
        approverId : String,
        decision   : String,
        reason     : String
    ) returns ApprovalTasks;

    action recallTimesheet(
        timesheetId : UUID,
        employeeId  : String,
        reason      : String
    ) returns Timesheets;

    action releaseBillingBatch(
        projectId    : String,
        periodMonth  : String,
        releasedById : String,
        workLogIds   : array of UUID
    ) returns BillingBatches;

    action updateBillingBatchStatus(
        batchId       : UUID,
        status        : String,
        invoiceNumber : String,
        reason        : String,
        actorId       : String
    ) returns BillingBatches;

    type DefaulterEntry {
        employeeId    : String;
        employeeName  : String;
        loggedHours   : Decimal(10, 2);
        expectedHours : Decimal(10, 2);
        missingHours  : Decimal(10, 2);
    };

    type MissingTimesheetResult {
        periodStart    : Date;
        periodEnd      : Date;
        defaulterCount : Integer;
        defaulters     : array of DefaulterEntry;
    };

    action runMissingTimesheetCheck(
        periodStart      : Date,
        periodEnd        : Date,
        minExpectedHours : Decimal(10, 2),
        actorId          : String
    ) returns MissingTimesheetResult;

    action unlockPeriod(
        periodMonth : String,
        actorId     : String,
        reason      : String
    ) returns PeriodLocks;
}
