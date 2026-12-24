using { projectmanagement as db } from '../db/schema';

@(requires: 'authenticated-user')
service ProjectManagerService @(path: '/browse') {

    entity Departments      as projection on db.Departments;
    entity Customers        as projection on db.Customers;
    entity HolidayCalendars as projection on db.HolidayCalendars;
    entity Shifts           as projection on db.Shifts;
    entity Modules          as projection on db.Modules;
    entity RateCards        as projection on db.RateCards;
    entity Roles            as projection on db.Roles;
    entity UserRoles        as projection on db.UserRoles;

    @readonly
    entity AuditLogs        as projection on db.AuditLogs;

    @cds.redirection.target
    entity Projects         as projection on db.Projects;
    entity ProjectModules   as projection on db.ProjectModules;
    entity BudgetVersions   as projection on db.BudgetVersions;
    entity BudgetLines      as projection on db.BudgetLines;
    entity ProjectRoles     as projection on db.ProjectRoles;

    entity Resources        as projection on db.Resources;
    entity ResourceRoles    as projection on db.ResourceRoles;
    entity Allocations      as projection on db.Allocations;
    entity EmployeeRosters  as projection on db.EmployeeRosters;
    entity ActivityTypes    as projection on db.ActivityTypes;
    entity LeaveRecords     as projection on db.LeaveRecords;

    entity Timesheets          as projection on db.Timesheets;
    entity FavoriteTickets     as projection on db.FavoriteTickets;
    entity ApprovalTasks       as projection on db.ApprovalTasks;
    entity ApproverDelegations as projection on db.ApproverDelegations;
    entity PeriodLocks         as projection on db.PeriodLocks;
    entity UnlockRequests      as projection on db.UnlockRequests;
    entity BillingBatches      as projection on db.BillingBatches;
    entity AdminConfigs        as projection on db.AdminConfigs;
    entity NotificationTemplates as projection on db.NotificationTemplates;
    entity UserNotificationPrefs as projection on db.UserNotificationPrefs;
    entity NotificationLogs    as projection on db.NotificationLogs;

    @readonly
    entity IntegrationSyncLogs as projection on db.IntegrationSyncLogs;

    entity Templates        as projection on db.Templates;
    entity TemplatePhases   as projection on db.TemplatePhases;
    entity TemplateTasks    as projection on db.TemplateTasks;
    entity WBSTasks         as projection on db.WBSTasks;

    @cds.redirection.target
    entity WorkLogs         as projection on db.WorkLogs;

    @cds.redirection.target
    entity Tickets          as projection on db.Tickets;

    @readonly
    entity EDiaryView as
        select from db.WorkLogs {
            key ID,
                date,
                startTime,
                endTime,
                hours,
                overtimeHours,
                overtimeReason,
                isBillable,
                nonBillableType,
                description,
                approvalStatus,
                approvalComment,
                billingBatchId,
                activityType.code                                             as activityTypeCode   : String(40),
                activityType.name                                             as activityTypeName   : String(80),
                ticketAction,
                timesheet.ID                                                  as timesheetId        : UUID,
                employee.ID                                                   as employeeId         : String(10),
                employee.emplId                                               as employeeEmplId     : String(20),
                employee.name                                                 as employeeName       : String(100),
                employee.location                                             as employeeLocation   : String(80),
                coalesce(homeDepartment.ID, employee.homeDepartment.ID)       as homeDepartmentId   : String(20),
                coalesce(homeDepartment.name, employee.homeDepartment.name)   as homeDepartmentName : String(100),
                wbs.ID                                                        as wbsId              : UUID,
                wbs.name                                                      as taskName           : String(100),
                wbs.phaseName                                                 as phaseName          : String(100),
                ticket.ID                                                     as ticketId           : UUID,
                ticket.ticketNo                                               as ticketNo           : String(50),
                ticket.description                                            as ticketDescription  : String(500),
                coalesce(ticketCategory, ticket.category, 'Non-Ticket')       as ticketCategory     : String(30),
                coalesce(module, ticket.module, wbs.role)                     as moduleName         : String(100),
                coalesce(wbs.project.ID, ticket.project.ID, project.ID)       as projectId          : String(10),
                coalesce(wbs.project.name, ticket.project.name, project.name) as projectName        : String(100),
                coalesce(wbs.project.isHomeProject, ticket.project.isHomeProject, project.isHomeProject) as isHomeProject : Boolean
        };

    @readonly
    entity Analytics_Cost_Consumption as
        select from db.Projects {
            key ID                                                                    as projectId     : String(10),
                name                                                                  as projectName   : String(100),
                budget                                                                as projectBudget : Decimal(15, 2),
                @Core.Computed
                coalesce(sum(allocations.hours * allocations.resource.hourlyRate), 0) as consumedCost  : Decimal(15, 2)
        }
        group by
            ID,
            name,
            budget;

    @readonly
    entity Analytics_Ticket_Categories as
        select from db.Tickets {
            key project.ID as projectId : String(10),
            key category   as category  : String(30),
                count(ID)  as totalCount : Integer,
                sum(case when dashboardStatus = 'Open' then 1 else 0 end) as openCount : Integer,
                sum(case when dashboardStatus = 'In Progress' then 1 else 0 end) as inProgressCount : Integer,
                sum(case when dashboardStatus = 'Closed' then 1 else 0 end) as closedCount : Integer
        }
        group by
            project.ID,
            category;

    type UserContextResult {
        userId       : String;
        displayName  : String;
        email        : String;
        resourceId   : String;
        departmentId : String;
        roles        : array of String;
    };

    type ApproverChainResult {
        firstLevelApproverId  : String;
        firstLevelRole        : String;
        firstLevelEscalated   : Boolean;
        secondLevelApproverId : String;
        secondLevelRole       : String;
        secondLevelEscalated  : Boolean;
    };

    type BulkUploadResult {
        uploadType   : String;
        totalRows    : Integer;
        successCount : Integer;
        errorCount   : Integer;
        resultsJson  : LargeString;
    };

    function getCurrentUserContext() returns UserContextResult;

    function resolveApprover(
        projectId           : String,
        moduleCode          : String,
        submitterResourceId : String
    ) returns ApproverChainResult;

    action cloneProject(
        projectId    : String,
        newProjectId : String,
        newName      : String,
        newStartDate : Date,
        newEndDate   : Date
    ) returns Projects;

    action bulkUploadMaster(
        uploadType : String,
        rowsJson   : LargeString
    ) returns BulkUploadResult;

    action createBudgetRevision(
        projectId        : String,
        versionLabel     : String,
        reason           : String,
        linesJson        : LargeString,
        approveImmediate : Boolean
    ) returns BudgetVersions;

    action approveBudgetRevision(
        budgetVersionId : String,
        reason          : String
    ) returns BudgetVersions;

    // --- Workstream 4: Weekly Grid, Copy & All-10 Validations ---
    function getWeeklyGrid(employeeId : String, weekStartDate : Date) returns LargeString;
    action saveWeeklyGrid(employeeId : String, weekStartDate : Date, rowsJson : LargeString, referenceDate : Date) returns LargeString;
    action copyPreviousWeek(employeeId : String, targetWeekStart : Date, referenceDate : Date) returns LargeString;
    action validateTimesheet(employeeId : String, weekStartDate : Date, referenceDate : Date) returns LargeString;

    // --- Workstream 5: Timesheet Submit/Recall, 2-Level Approvals, Unlocks & Billing Batches ---
    action submitTimesheet(timesheetId : String, employeeId : String, weekStartDate : Date, referenceDate : Date) returns LargeString;
    action recallTimesheet(timesheetId : String) returns Timesheets;
    function getApproverInbox(projectId : String, moduleCode : String, category : String, employeeId : String, status : String) returns LargeString;
    action reviewApprovalTasks(
        taskIdsJson        : LargeString,
        decision           : String,
        reason             : String,
        overrideHours      : Decimal,
        overrideBillable   : Boolean,
        acknowledgeOvertime : Boolean
    ) returns LargeString;
    action requestUnlock(employeeId : String, projectId : String, periodStart : Date, periodEnd : Date, reason : String) returns UnlockRequests;
    action approveUnlock(unlockRequestId : String, approve : Boolean, comment : String) returns UnlockRequests;
    action releaseBillingBatch(projectId : String, periodStart : Date, periodEnd : Date, workLogIdsJson : LargeString, overrideReason : String) returns BillingBatches;
    action reverseBillingBatch(batchId : String, reason : String) returns BillingBatches;
    action markBatchInvoiced(batchIdsJson : LargeString, invoiceNumber : String, invoiceDate : Date) returns LargeString;
    action returnBillingBatch(batchId : String, reason : String) returns BillingBatches;
    action setPeriodLock(periodMonth : String, status : String, cutoffDate : Date, reason : String) returns PeriodLocks;

    // --- Workstream 6: Defaulters & Automated Reminder Engine ---
    function getDefaulters(periodStart : Date, periodEnd : Date, projectId : String, departmentId : String) returns LargeString;
    action runReminderJob(referenceDate : Date, periodStart : Date) returns LargeString;
    action markNotificationRead(notificationId : String) returns NotificationLogs;

    // --- Workstreams 7, 8, 9: Dashboards, Reports 1-5, KPIs 1-16 & Async Export ---
    function getDashboardData(scope : String, startDate : Date, endDate : Date, projectId : String, departmentId : String, employeeId : String, includePending : Boolean) returns LargeString;
    function getOperationalReport(
        reportType      : String,
        startDate       : Date,
        endDate         : Date,
        projectId       : String,
        departmentId    : String,
        moduleCode      : String,
        employeeId      : String,
        ticketCategory  : String,
        budgetVersionId : String,
        includePending  : Boolean
    ) returns LargeString;
    function getKpiReport(startDate : Date, endDate : Date, projectId : String, departmentId : String) returns LargeString;
    action exportReportData(sourceType : String, format : String, paramsJson : LargeString) returns LargeString;

    // --- Workstream 11: External Integration Adapters (HR, ITSM, Finance) ---
    action syncHrMaster(payloadJson : LargeString) returns LargeString;
    action syncItsmTickets(payloadJson : LargeString) returns LargeString;
    action syncFinanceInvoices(batchIdsJson : LargeString) returns LargeString;
}
