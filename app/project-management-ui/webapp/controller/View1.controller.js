sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "sap/ui/core/format/DateFormat"
], (Controller, JSONModel, MessageToast, MessageBox, DateFormat) => {
    "use strict";

    const BATCH_GROUP = "$auto";
    const TICKET_MAPPING_FIELDS = [
        { key: "date", label: "Date", aliases: ["date", "ticket date", "created date", "logged date", "in created on", "created on", "created"] },
        { key: "ticketNo", label: "Ticket No / Ref", aliases: ["ticket no / ref", "ticket no/ref", "ticket no", "ticket ref", "ticketno", "ticket number", "ticket #", "ticket", "ref", "reference", "in id", "incident id", "cr id", "id"] },
        { key: "module", label: "Module", aliases: ["module", "module name", "roles", "role", "area", "in category", "category", "component"] },
        { key: "category", label: "Category", aliases: ["ticket category", "ticket type", "type", "in type", "issue type", "classification"] },
        { key: "description", label: "Description", aliases: ["description", "ticket description", "desc", "summary", "details", "in description", "short description"] },
        { key: "resource", label: "Assign", aliases: ["resource", "resource name", "assigned resource", "assigned to", "assign", "assignee", "employee", "in created by", "owner"] },
        { key: "onBehalfOf", label: "On Behalf Of", aliases: ["on behalf of", "onbehalfof", "on behalf", "behalf of", "behalf", "in changed by"] },
        { key: "plannedHours", label: "Planned Hours", aliases: ["planned hours", "planned hrs", "est hours", "estimated hours", "hours", "hrs", "effort"] },
        { key: "priority", label: "Priority", aliases: ["priority", "prio", "severity", "in priority"] },
        { key: "status", label: "Status", aliases: ["status", "ticket status", "state", "in status", "cr status"] }
    ];

    function createEmptyTicketMappingFields() {
        const m = {};
        TICKET_MAPPING_FIELDS.forEach((f) => { m[f.key] = ""; });
        return m;
    }

    const ROLE_OPTIONS = [
        { key: "Consultant", label: "Consultant" },
        { key: "ModuleLead", label: "Module Lead" },
        { key: "ProjectManager", label: "Project Manager" },
        { key: "PMO", label: "Practice Head / PMO" }
    ];

    const ROLE_CONFIGS = {
        Consultant: {
            key: "Consultant",
            label: "Consultant",
            icon: "sap-icon://employee",
            description: "Records time against assigned tickets and tracks own timesheet submissions.",
            defaultTab: "employees",
            allowedTabs: ["employees", "ediary", "tickets"],
            permissions: {
                canViewProjections: false,
                canViewResources: false,
                canManageResources: false,
                canViewProjects: false,
                canManageProjects: false,
                canAllocateResources: false,
                canSwitchTimesheetResource: false,
                canFilterAllEmployeesInEDiary: false,
                canManageTickets: false,
                canViewApprovals: false,
                canViewBilling: false
            }
        },
        ModuleLead: {
            key: "ModuleLead",
            label: "Module Lead",
            icon: "sap-icon://collaborate",
            description: "Reviews module-level time & approvals • Owns resource allocation, resource changes & ticket assignment.",
            defaultTab: "projects",
            allowedTabs: ["projections", "resources", "projects", "employees", "ediary", "tickets", "approvals"],
            permissions: {
                canViewProjections: true,
                canViewResources: true,
                canManageResources: true,
                canViewProjects: true,
                canManageProjects: false,
                canAllocateResources: true,
                canSwitchTimesheetResource: true,
                canFilterAllEmployeesInEDiary: true,
                canManageTickets: true,
                canViewApprovals: true,
                canViewBilling: false
            }
        },
        ProjectManager: {
            key: "ProjectManager",
            label: "Project Manager",
            icon: "sap-icon://manager",
            description: "Manages project master, scope & budgets • Approves project time and releases billable hours.",
            defaultTab: "projects",
            allowedTabs: ["projections", "resources", "projects", "employees", "ediary", "tickets", "approvals", "billing"],
            permissions: {
                canViewProjections: true,
                canViewResources: true,
                canManageResources: false,
                canViewProjects: true,
                canManageProjects: true,
                canAllocateResources: false,
                canSwitchTimesheetResource: true,
                canFilterAllEmployeesInEDiary: true,
                canManageTickets: true,
                canViewApprovals: true,
                canViewBilling: true
            }
        },
        PMO: {
            key: "PMO",
            label: "Practice Head / PMO",
            icon: "sap-icon://business-objects-experience",
            description: "Portfolio & financial oversight • Monitors utilization, invoicing readiness and practice KPIs.",
            defaultTab: "projections",
            allowedTabs: ["projections", "resources", "projects", "employees", "ediary", "tickets", "approvals", "billing"],
            permissions: {
                canViewProjections: true,
                canViewResources: true,
                canManageResources: false,
                canViewProjects: true,
                canManageProjects: false,
                canAllocateResources: false,
                canSwitchTimesheetResource: true,
                canFilterAllEmployeesInEDiary: true,
                canManageTickets: false,
                canViewApprovals: true,
                canViewBilling: true
            }
        }
    };

    function computeInitials(sName, sFallback) {
        const parts = String(sName || "").trim().split(/\s+/).filter(Boolean);
        if (parts.length === 0) return sFallback || "JD";
        if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }

    return Controller.extend("projectmanagement.controller.View1", {
        _customRolesStorageKey: "customRoles",
        _personaAuthStorageKey: "activePersonaAuth",

        _getSavedPersonaAuth: function () {
            try {
                const parsed = JSON.parse(localStorage.getItem(this._personaAuthStorageKey) || "{}");
                const role = ROLE_CONFIGS[parsed.role] ? parsed.role : "ProjectManager";
                return { role: role, userId: parsed.userId ? String(parsed.userId) : "" };
            } catch (e) {
                return { role: "ProjectManager", userId: "" };
            }
        },

        _savePersonaAuth: function (sRole, sUserId) {
            try {
                localStorage.setItem(this._personaAuthStorageKey, JSON.stringify({
                    role: sRole || "ProjectManager",
                    userId: sUserId || ""
                }));
            } catch (ignore) { }
        },

        _buildInitialAuthState: function () {
            const saved = this._getSavedPersonaAuth();
            const cfg = ROLE_CONFIGS[saved.role] || ROLE_CONFIGS.ProjectManager;
            return {
                role: cfg.key,
                roleLabel: cfg.label,
                roleIcon: cfg.icon,
                roleDescription: cfg.description,
                roles: ROLE_OPTIONS,
                userId: saved.userId || "",
                userName: "",
                userInitials: computeInitials(cfg.label, "PM"),
                userModules: [],
                userModulesText: "",
                personaUsers: [],
                permissions: Object.assign({}, cfg.permissions)
            };
        },

        _requirePermission: function (sPermissionKey, sDeniedMessage) {
            const oView = this.getView && this.getView();
            const oModel = oView && oView.getModel && oView.getModel();
            const oAuth = oModel && oModel.getProperty ? oModel.getProperty("/auth") : null;
            if (!oAuth || typeof oAuth !== "object" || !oAuth.permissions) {
                return true;
            }
            if (oAuth.permissions[sPermissionKey]) {
                return true;
            }
            MessageToast.show(sDeniedMessage || `Action not permitted for role "${oAuth.roleLabel}".`);
            return false;
        },

        _syncPersonaState: function (bSwitchToRoleDefaultTab) {
            const oModel = this.getView().getModel();
            const oAuth = oModel.getProperty("/auth");
            if (!oAuth || typeof oAuth !== "object") return;

            const sRole = ROLE_CONFIGS[oAuth.role] ? oAuth.role : "ProjectManager";
            const cfg = ROLE_CONFIGS[sRole];
            const aResources = oModel.getProperty("/resources") || [];

            const aPersonaUsers = aResources.map((r) => ({
                id: r.id,
                label: r.roles && r.roles.length > 0 ? `${r.name} (${r.roles.join(", ")})` : r.name
            }));

            let sUserId = oAuth.userId || "";
            let oActiveUser = aResources.find((r) => r.id === sUserId) || null;
            if (!oActiveUser && aResources.length > 0) {
                oActiveUser = aResources[0];
                sUserId = oActiveUser.id;
            }

            const sUserName = oActiveUser ? oActiveUser.name : "";
            const aUserModules = (oActiveUser && Array.isArray(oActiveUser.roles)) ? oActiveUser.roles : [];

            oModel.setProperty("/auth", {
                role: cfg.key,
                roleLabel: cfg.label,
                roleIcon: cfg.icon,
                roleDescription: cfg.description,
                roles: ROLE_OPTIONS,
                userId: sUserId,
                userName: sUserName,
                userInitials: computeInitials(sUserName || cfg.label, "PM"),
                userModules: aUserModules,
                userModulesText: aUserModules.join(", "),
                personaUsers: aPersonaUsers,
                permissions: Object.assign({}, cfg.permissions)
            });

            this._savePersonaAuth(cfg.key, sUserId);

            const sCurrentTab = oModel.getProperty("/activeTab") || "projects";
            if (bSwitchToRoleDefaultTab || !cfg.allowedTabs.includes(sCurrentTab)) {
                const sNextTab = !cfg.allowedTabs.includes(sCurrentTab) ? cfg.defaultTab : (bSwitchToRoleDefaultTab ? cfg.defaultTab : sCurrentTab);
                oModel.setProperty("/activeTab", sNextTab);
            }

            if (cfg.key === "Consultant" && sUserId) {
                oModel.setProperty("/employeeSelectedResourceId", sUserId);
            }

            this._computeTicketsData();
            this._computeTimesheetData();
            if (oModel.getProperty("/employeeSelectedResourceId")) {
                this._computeEmployeeTasks();
            }
        },

        onRoleChange: function () {
            const oModel = this.getView().getModel();
            const sRole = oModel.getProperty("/auth/role");
            const cfg = ROLE_CONFIGS[sRole] || ROLE_CONFIGS.ProjectManager;
            const sCurrentTab = oModel.getProperty("/activeTab");
            const bNeedTabRedirect = !cfg.allowedTabs.includes(sCurrentTab) || sRole === "Consultant";
            this._syncPersonaState(bNeedTabRedirect);
            MessageToast.show(`Switched active role to ${cfg.label}`);
        },

        onPersonaUserChange: function () {
            this._syncPersonaState(false);
        },

        onMainTabSelect: function (oEvent) {
            const sKey = oEvent.getParameter("key");
            if (sKey) {
                this.getView().getModel().setProperty("/activeTab", sKey);
            }
        },

        _getODataModel: function () {
            const oComp = this.getOwnerComponent();
            // Use getModel() with no args to avoid "sModelName must be a string or omitted" when "" is not accepted
            return oComp.getModel();
        },

        _createEntry: function (oODataModel, sPath, oPayload) {
            // Use 2 args only so mParameters is not mistaken for aSorters (Unsupported sorter: [object Object])
            const oListBinding = oODataModel.bindList(sPath);
            const oContext = oListBinding.create();
            if (oPayload && oContext.setProperty) {
                Object.keys(oPayload).forEach(function (key) {
                    oContext.setProperty(key, oPayload[key]);
                });
            }
            return oContext;
        },

        _formatDateForOData: function (dateVal) {
            if (!dateVal) return null;
            const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
            if (isNaN(d.getTime())) return null;
            return d.toISOString().slice(0, 10);
        },

        _getPersistedCustomRoles: function () {
            try {
                const aRoles = JSON.parse(localStorage.getItem(this._customRolesStorageKey) || "[]");
                if (!Array.isArray(aRoles)) return [];
                return aRoles
                    .map(function (r) { return (r || "").toString().trim(); })
                    .filter(Boolean);
            } catch (e) {
                return [];
            }
        },

        _savePersistedCustomRoles: function (aRoles) {
            const uniqueRoles = Array.from(new Set(
                (aRoles || [])
                    .map(function (r) { return (r || "").toString().trim(); })
                    .filter(Boolean)
            ));
            localStorage.setItem(this._customRolesStorageKey, JSON.stringify(uniqueRoles));
        },

        _parseDateToUtcMidnightTimestamp: function (dateVal) {
            if (!dateVal) return NaN;

            let d;
            if (dateVal instanceof Date) {
                d = new Date(dateVal.getTime());
            } else if (typeof dateVal === "string") {
                const s = dateVal.trim();
                if (!s) return NaN;

                const ymdMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
                if (ymdMatch) {
                    return Date.UTC(
                        parseInt(ymdMatch[1], 10),
                        parseInt(ymdMatch[2], 10) - 1,
                        parseInt(ymdMatch[3], 10)
                    );
                }
                d = new Date(s);
            } else {
                d = new Date(dateVal);
            }

            if (!d || isNaN(d.getTime())) return NaN;
            return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
        },

        onInit() {
            const oInitialAuth = this._buildInitialAuthState();
            const oInitialCfg = ROLE_CONFIGS[oInitialAuth.role] || ROLE_CONFIGS.ProjectManager;
            const oData = {
                activeTab: oInitialCfg.defaultTab,
                auth: oInitialAuth,
                availableRoles: [],

                projects: [],
                resources: [],
                projectionProjectFilterOptions: [{ id: "__ALL__", name: "All" }],
                projectionResourceFilterOptions: [{ id: "__ALL__", name: "All" }],
                ediaryProjectFilterOptions: [{ id: "__NONE__", name: "None" }, { id: "__ALL__", name: "All" }],
                ediaryEmployeeFilterOptions: [{ id: "__ALL__", name: "All" }],
                timesheetResourceOptions: [{ id: "__ALL__", name: "All" }],
                allocations: [],

                editingProjectId: null,
                editingResourceId: null,
                newCustomRole: "",
                newProject: {
                    requiredRoles: [],
                    scopeModules: [],
                    scopeCoverage: [],
                    budget: "",
                    budgetedFtes: "",
                    supportShift: "",
                    clientBusinessShift: "",
                    onCallSupport: false,
                    onCallNotes: "",
                    maxDailyHoursCap: "12",
                    sharedSupportPool: false,
                    ticketMapping: { fileName: "", sampleHeaders: [], mapping: createEmptyTicketMappingFields() },
                    ticketMappingConfigured: false,
                    ticketMappingPreviewItems: [],
                    ticketMappingSummaryText: ""
                },
                ticketMappingDialog: {
                    mode: "project",
                    targetProjectId: "",
                    fileName: "",
                    headerCount: 0,
                    sampleHeaders: [],
                    headerOptions: [],
                    mapping: createEmptyTicketMappingFields()
                },
                ticketImportDialog: {
                    fileName: "",
                    rowCount: 0,
                    helperText: "",
                    selectedProjectId: "",
                    mappingStatusText: "",
                    previewItems: [],
                    projectOptions: [],
                    headers: [],
                    rows: []
                },
                ticketImportReviewDialog: {
                    summaryTitle: "",
                    hasNewModules: false,
                    multiProjectModules: false,
                    addModulesDecision: "add",
                    newModules: [],
                    hasUnmatchedResources: false,
                    unmatchedResources: [],
                    employeeOptions: []
                },
                newResource: { roles: [] },
                newAllocation: { projectId: "" },
                newAllocationSlots: [],
                selectedProjectCapacity: 0,

                filters: { projectId: "", resourceId: "" },
                dashboardFilters: { periodPreset: "ALL", startDate: "", endDate: "" },

                departments: [],
                customers: [],
                projectModules: [],
                timesheets: [],
                billingBatches: [],
                approvalTasks: [],
                periodLocks: [],
                approverInboxRows: [],
                approverInboxForDisplay: [],
                interDeptBillableRows: [],
                interDeptForDisplay: [],
                idbCrossDeptOnly: true,
                rawReportModuleBudget: [],
                rawReportTicketCat: [],

                tickets: [],
                ticketsForDisplay: [],
                ticketSelectedProjectId: "",
                ticketSelectedCategory: "__ALL__",
                ticketProjectFilterOptions: [{ id: "__ALL__", name: "All" }],
                itsmUploadBanner: {
                    title: "ITSM Upload Status:",
                    detail: "No ITSM ticket file uploaded yet.",
                    statusText: "No Upload Yet",
                    hasUpload: false
                },
                ticketCategorySummary: { Incident: 0, ChangeRequest: 0, EventManagement: 0, ProblemManagement: 0 },
                newTicket: { date: "", category: "Incident", severity: "P3", slaDueDate: "", module: "", ticketNo: "", description: "", priority: "Medium", plannedHours: "", status: "Open", resourceId: "", onBehalfOfId: "" },

                analytics: {
                    enrichedProjects: [], enrichedResources: [], projectionsByProject: [], projectionsByResource: [], moduleBudgetRows: [], summary: {}
                },

                dashboards: {
                    consultantId: "R001",
                    consultant: {
                        timesheetStatus: "Draft",
                        utilizationDisplay: "0%",
                        billableHours: 0,
                        nonBillableHours: 0,
                        catIncidentCount: 0,
                        catIncidentHours: 0,
                        catCRCount: 0,
                        catCRHours: 0,
                        catEventCount: 0,
                        catEventHours: 0,
                        catProblemCount: 0,
                        catProblemHours: 0,
                        avgResolutionHours: 0,
                        practiceAvgResolutionHours: 0,
                        myTickets: [],
                        myAllocations: []
                    },
                    pm: {
                        billableApprovedHours: 0,
                        pendingApprovalsCount: 0,
                        unreleasedBillableHours: 0,
                        overThresholdModulesCount: 0,
                        categoryAgeingRows: []
                    },
                    practice: {
                        utilizationPct: 0,
                        billablePct: 0,
                        ragGreen: 0,
                        ragAmber: 0,
                        ragRed: 0,
                        overAllocatedCount: 0,
                        pendingSheetsCount: 0,
                        interDeptChargeTotal: 0,
                        interDeptHoursTotal: 0,
                        poolRiskRows: [],
                        projectCategoryMatrix: []
                    }
                },

                wbsTasks: [],
                wbsTasksForSelectedProject: [],
                wbsSelectedProjectId: "",

                timelineSelectedProjectId: "",
                timelineActiveSection: "tasks",
                timelineData: { tasks: [], weeks: [] },
                timelineResourceData: [],
                employeeSelectedResourceId: "",
                onBehalfOfId: "",
                employeeTasks: [],
                myTimesheetPeriod: {
                    periodStart: "2026-03-23",
                    periodEnd: "2026-03-29",
                    expectedHours: 40,
                    enteredHours: 0,
                    varianceHours: 0,
                    timesheetStatus: "Draft",
                    draftCount: 0,
                    rejectedCount: 0,
                    timesheetId: "",
                    logs: [],
                    dayCoverage: [],
                    missingDaysCount: 0,
                    partialDaysCount: 0,
                    missingSummaryText: ""
                },

                timesheetsForDisplay: [],
                report2PivotRows: [],
                timesheetFilters: { projectId: "", employeeId: "", status: "", category: "__ALL__", approvalBasis: "ALL", startDate: "", endDate: "", taskId: "" },
                timesheetSummary: { totalEntries: 0, totalHours: 0, billableHours: 0, nonBillableHours: 0 },
                newWorkLog: {},
                manualTickets: [],

                approvalFilters: { approverId: "__ALL__", decision: "Pending", projectId: "__ALL__" },
                approvalSummary: { pendingModuleCount: 0, pendingPmCount: 0, approvedCount: 0, rejectedCount: 0, pendingVisibleCount: 0 },
                defaulterScan: { periodStart: "2026-04-06", periodEnd: "2026-04-12", minExpectedHours: 40, defaulters: [] },
                billingControl: { projectId: "P001", periodMonth: "2026-03", eligibleHours: 0, eligibleAmount: 0, eligibleCount: 0 },
                governanceDialog: {
                    mode: "",
                    title: "",
                    subtitle: "",
                    confirmText: "Confirm",
                    destructive: false,
                    showInput: false,
                    inputLabel: "",
                    inputValue: "",
                    inputPlaceholder: "",
                    showReason: false,
                    reasonLabel: "Reason",
                    reasonRequired: false,
                    reasonPlaceholder: "",
                    reason: "",
                    contextData: null
                }
            };

            const oModel = new JSONModel(oData);
            this.getView().setModel(oModel);
            this._loadBackendData();
        },

        _loadBackendData: async function () {
            const oODataModel = this._getODataModel();
            const oViewModel = this.getView().getModel();

            const loadList = async (sPath) => {
                const oListBinding = oODataModel.bindList(sPath);
                const aContexts = await oListBinding.requestContexts();
                return aContexts.map((oCtx) => oCtx.getObject());
            };

            try {
                const [
                    aProjectsRaw,
                    aResourcesRaw,
                    aAllocationsRaw,
                    aProjectRolesRaw,
                    aResourceRolesRaw,
                    aProjectTasksRaw,
                    aWorkLogsRaw,
                    aEDiaryViewRaw,
                    aTicketsRaw,
                    aDepartmentsRaw,
                    aCustomersRaw,
                    aProjectModulesRaw,
                    aTimesheetsRaw,
                    aBillingBatchesRaw,
                    aApprovalTasksRaw,
                    aPeriodLocksRaw,
                    aRepModBudgetRaw,
                    aRepIdbRaw,
                    aRepTicketCatRaw,
                    aApproverInboxRaw
                ] = await Promise.all([
                    loadList("/Projects"),
                    loadList("/Resources"),
                    loadList("/Allocations"),
                    loadList("/ProjectRoles"),
                    loadList("/ResourceRoles"),
                    loadList("/ProjectTasks"),
                    loadList("/WorkLogs"),
                    loadList("/EDiaryView"),
                    loadList("/Tickets").catch(() => []),
                    loadList("/Departments").catch(() => []),
                    loadList("/Customers").catch(() => []),
                    loadList("/ProjectModules").catch(() => []),
                    loadList("/Timesheets").catch(() => []),
                    loadList("/BillingBatches").catch(() => []),
                    loadList("/ApprovalTasks").catch(() => []),
                    loadList("/PeriodLocks").catch(() => []),
                    loadList("/Report_Module_Budget_Actual").catch(() => []),
                    loadList("/Report_InterDept_Billable").catch(() => []),
                    loadList("/Report_Ticket_Category_Summary").catch(() => []),
                    loadList("/ApproverInboxView").catch(() => [])
                ]);

                const aDepartments = aDepartmentsRaw.map((d) => ({
                    id: d.ID,
                    name: d.name,
                    costCenter: d.costCenter,
                    headId: d.head_ID,
                    defaultTransferRate: Number(d.defaultTransferRate) || 0
                }));

                const aCustomers = aCustomersRaw.map((c) => ({
                    id: c.ID,
                    name: c.name,
                    country: c.country,
                    contractRef: c.contractRef,
                    poNumber: c.poNumber,
                    invoiceTemplateType: c.invoiceTemplateType
                }));

                const mProjRolesByProject = {};
                aProjectRolesRaw.forEach((pr) => {
                    const sProjId = pr.project_ID;
                    if (!sProjId) {
                        return;
                    }
                    if (!mProjRolesByProject[sProjId]) {
                        mProjRolesByProject[sProjId] = [];
                    }
                    mProjRolesByProject[sProjId].push({
                        role: pr.role,
                        count: pr.count
                    });
                });

                const mResRolesByResource = {};
                aResourceRolesRaw.forEach((rr) => {
                    const sResId = rr.resource_ID;
                    if (!sResId) {
                        return;
                    }
                    if (!mResRolesByResource[sResId]) {
                        mResRolesByResource[sResId] = [];
                    }
                    mResRolesByResource[sResId].push(rr.role);
                });

                const aProjects = aProjectsRaw.map((p) => {
                    const aScopeModules = this._parseStringArrayField(p.scopeModules);
                    const aScopeCoverage = this._parseStringArrayField(p.scopeCoverage);
                    const oCust = aCustomers.find((c) => c.id === p.customer_ID);
                    return {
                        id: p.ID,
                        name: p.name,
                        status: p.status || "Active",
                        projectType: p.projectType || "AMS",
                        engagementModel: p.engagementModel || "T&M",
                        billingCurrency: p.billingCurrency || "USD",
                        customerId: p.customer_ID || "",
                        customerName: oCust ? oCust.name : "",
                        owningDepartmentId: p.owningDepartment_ID || "",
                        projectManagerId: p.projectManager_ID || "",
                        ticketMandatory: Boolean(p.ticketMandatory),
                        warnThresholdPct: Number(p.warnThresholdPct) || 80,
                        criticalThresholdPct: Number(p.criticalThresholdPct) || 100,
                        budget: Number(p.budget) || 0,
                        startDate: p.startDate,
                        endDate: p.endDate,
                        scopeModules: aScopeModules,
                        scopeModulesText: aScopeModules.join(", "),
                        scopeCoverage: aScopeCoverage,
                        scopeCoverageText: aScopeCoverage.join(", "),
                        budgetedFtes: Number(p.budgetedFtes) || 0,
                        supportShift: p.supportShift || "",
                        clientBusinessShift: p.clientBusinessShift || "",
                        onCallSupport: Boolean(p.onCallSupport),
                        onCallNotes: p.onCallNotes || "",
                        ticketMapping: this._parseTicketMapping(p.ticketMapping),
                        requiredRoles: mProjRolesByProject[p.ID] || []
                    };
                });

                const aResources = aResourcesRaw.map((r) => {
                    return {
                        id: r.ID,
                        name: r.name,
                        email: r.email || "",
                        type: r.type,
                        grade: r.grade || "",
                        appRole: r.appRole || "Consultant",
                        resourcePoolType: r.resourcePoolType || "Dedicated",
                        defaultShift: (this._getResourceUiMetaMap()[r.ID] && this._getResourceUiMetaMap()[r.ID].defaultShift) || "GENERAL",
                        homeDepartmentId: r.homeDepartment_ID || "",
                        transferRate: Number(r.transferRate) || 0,
                        salary: Number(r.salary) || 0,
                        officeCost: Number(r.officeCost) || 0,
                        overheadCost: Number(r.overheadCost) || 0,
                        hourlyRate: Number(r.hourlyRate) || 0,
                        roles: mResRolesByResource[r.ID] || []
                    };
                });

                const aAllocations = aAllocationsRaw.map((a) => {
                    return {
                        id: a.ID,
                        projectId: a.project_ID,
                        projectModuleId: a.projectModule_ID || "",
                        resourceId: a.resource_ID,
                        role: a.role,
                        hours: a.hours,
                        allocationPercent: a.allocationPercent != null ? Number(a.allocationPercent) : 100,
                        startDate: a.startDate || "",
                        endDate: a.endDate || "",
                        isBillable: a.isBillable !== false,
                        rateOverride: a.rateOverride != null ? Number(a.rateOverride) : "",
                        practiceHeadOverride: Boolean(a.practiceHeadOverride)
                    };
                });

                const oRoleSet = new Set();
                aProjectRolesRaw.forEach((pr) => {
                    if (pr.role) {
                        oRoleSet.add(pr.role);
                    }
                });
                aResourceRolesRaw.forEach((rr) => {
                    if (rr.role) {
                        oRoleSet.add(rr.role);
                    }
                });
                this._getPersistedCustomRoles().forEach(function (role) {
                    oRoleSet.add(role);
                });

                // --- Map ProjectTasks to local format ---
                const aWbsTasks = aProjectTasksRaw.map((w) => {
                    return {
                        id: w.ID,
                        projectId: w.project_ID,
                        phaseName: w.phaseName,
                        name: w.name,
                        role: w.role,
                        resourceId: w.resource_ID || '',
                        hours: w.hours,
                        startDate: w.startDate,
                        endDate: w.endDate,
                        status: w.status || 'Not Started',
                        sequence: w.sequence,
                        predecessor: w.predecessor_ID || '',
                        reallocatedToId: w.reallocatedTo_ID || ''
                    };
                });

                // --- Map WorkLogs ---
                const aWorkLogs = aWorkLogsRaw.map(wl => ({
                    id: wl.ID,
                    project_ID: wl.project_ID || '',
                    task_ID: wl.task_ID,
                    ticket_ID: wl.ticket_ID || '',
                    employee_ID: wl.employee_ID,
                    module: wl.module || '',
                    ticketCategory: wl.ticketCategory || 'Non-Ticket',
                    activityType: wl.activityType || 'Project work',
                    approvalStatus: wl.approvalStatus || 'Draft',
                    rejectionReason: wl.rejectionReason || '',
                    periodLocked: Boolean(wl.periodLocked),
                    billingBatch_ID: wl.billingBatch_ID || '',
                    date: wl.date,
                    hours: Number(wl.hours) || 0,
                    isBillable: wl.isBillable,
                    nonBillableType: wl.nonBillableType,
                    description: wl.description
                }));

                // --- Map EDiaryView ---
                const aEDiaryView = aEDiaryViewRaw.map(ed => ({
                    id: ed.ID,
                    date: ed.date,
                    hours: Number(ed.hours) || 0,
                    isBillable: ed.isBillable,
                    nonBillableType: ed.nonBillableType,
                    description: ed.description,
                    employeeId: ed.employeeId,
                    employeeName: ed.employeeName,
                    resourcePoolType: ed.resourcePoolType || 'Dedicated',
                    homeDepartmentId: ed.homeDepartmentId || '',
                    projectDepartmentId: ed.projectDepartmentId || '',
                    taskId: ed.taskId,
                    taskName: ed.taskName,
                    phaseName: ed.phaseName,
                    projectId: ed.projectId,
                    projectName: ed.projectName,
                    module: ed.module || '',
                    ticketId: ed.ticketId || '',
                    ticketNo: ed.ticketNo || '',
                    ticketCategory: ed.ticketCategory || 'Non-Ticket',
                    activityType: ed.activityType || 'Project work',
                    approvalStatus: ed.approvalStatus || 'Draft',
                    rejectionReason: ed.rejectionReason || '',
                    billingBatchNumber: ed.billingBatchNumber || '',
                    periodLocked: Boolean(ed.periodLocked)
                }));

                // --- Map Tickets ---
                const aTickets = aTicketsRaw.map(t => {
                    const proj = aProjects.find(p => p.id === t.project_ID);
                    const res = aResources.find(r => r.id === t.resource_ID);
                    const onBehalf = aResources.find(r => r.id === t.onBehalfOf_ID);
                    return {
                        id: t.ID,
                        projectId: t.project_ID || '',
                        projectName: proj ? proj.name : '',
                        date: t.date,
                        category: t.category || 'Incident',
                        severity: t.severity || 'P3',
                        slaDueDate: t.slaDueDate || '',
                        createdDate: t.createdDate || t.date || '',
                        resolvedDate: t.resolvedDate || '',
                        closedDate: t.closedDate || '',
                        sourceSystem: t.sourceSystem || 'Manual',
                        module: t.module,
                        ticketNo: t.ticketNo,
                        description: t.description,
                        priority: t.priority || 'Medium',
                        plannedHours: Number(t.plannedHours) || 0,
                        status: t.status || 'Open',
                        resourceId: t.resource_ID || '',
                        resourceName: res ? res.name : '',
                        onBehalfOfId: t.onBehalfOf_ID || '',
                        onBehalfOfName: onBehalf ? onBehalf.name : ''
                    };
                });

                const aBillingBatches = aBillingBatchesRaw.map(b => {
                    const proj = aProjects.find(p => p.id === b.project_ID);
                    return {
                        id: b.ID,
                        batchNumber: b.batchNumber,
                        projectId: b.project_ID,
                        projectName: proj ? proj.name : b.project_ID,
                        periodMonth: b.periodMonth,
                        totalHours: Number(b.totalHours) || 0,
                        totalAmount: Number(b.totalAmount) || 0,
                        currency: b.currency || 'USD',
                        status: b.status || 'Released',
                        invoiceNumber: b.invoiceNumber || '',
                        returnReason: b.returnReason || ''
                    };
                });

                oViewModel.setProperty("/departments", aDepartments);
                oViewModel.setProperty("/customers", aCustomers);
                oViewModel.setProperty("/projectModules", aProjectModulesRaw);
                oViewModel.setProperty("/timesheets", aTimesheetsRaw);
                oViewModel.setProperty("/billingBatches", aBillingBatches);
                oViewModel.setProperty("/approvalTasks", aApprovalTasksRaw);
                oViewModel.setProperty("/periodLocks", aPeriodLocksRaw);
                oViewModel.setProperty("/approverInboxRows", aApproverInboxRaw);
                oViewModel.setProperty("/interDeptBillableRows", aRepIdbRaw);
                oViewModel.setProperty("/rawReportModuleBudget", aRepModBudgetRaw);
                oViewModel.setProperty("/rawReportTicketCat", aRepTicketCatRaw);

                oViewModel.setProperty("/projects", aProjects);
                oViewModel.setProperty("/resources", aResources);
                oViewModel.setProperty("/projectionProjectFilterOptions", [
                    { id: "__ALL__", name: "All" },
                    ...aProjects
                ]);
                oViewModel.setProperty("/projectionResourceFilterOptions", [
                    { id: "__ALL__", name: "All" },
                    ...aResources
                ]);
                oViewModel.setProperty("/ediaryProjectFilterOptions", [
                    { id: "__NONE__", name: "None" },
                    { id: "__ALL__", name: "All" },
                    ...aProjects
                ]);
                oViewModel.setProperty("/ediaryEmployeeFilterOptions", [
                    { id: "__ALL__", name: "All" },
                    ...aResources
                ]);
                oViewModel.setProperty("/timesheetResourceOptions", [
                    { id: "__ALL__", name: "All" },
                    ...aResources
                ]);
                oViewModel.setProperty("/ticketProjectFilterOptions", [
                    { id: "__ALL__", name: "All" },
                    ...aProjects
                ]);
                const sSelectedTicketProjId = oViewModel.getProperty("/ticketSelectedProjectId");
                if (sSelectedTicketProjId && sSelectedTicketProjId !== "__ALL__" && !aProjects.some((p) => p.id === sSelectedTicketProjId)) {
                    oViewModel.setProperty("/ticketSelectedProjectId", "");
                }
                oViewModel.setProperty("/allocations", aAllocations);
                oViewModel.setProperty("/availableRoles", Array.from(oRoleSet));
                oViewModel.setProperty("/wbsTasks", aWbsTasks);
                oViewModel.setProperty("/workLogs", aWorkLogs);
                oViewModel.setProperty("/eDiaryView", aEDiaryView);
                oViewModel.setProperty("/tickets", aTickets);

                this._calculateAnalytics();
                this._computeWbsTasks();
                this._computeTimelineData();
                this._syncPersonaState(false);
            } catch (e) {
                MessageToast.show("Failed to load data from service");
                // eslint-disable-next-line no-console
                console.error("Error loading data from CAP service", e);
            }
        },

        getWorkingHours: function (startStr, endStr) {
            if (!startStr || !endStr) return 0;
            const s = new Date(startStr);
            const e = new Date(endStr);
            if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return 0;
            let count = 0;
            const cur = new Date(s);
            while (cur <= e) {
                const day = cur.getDay();
                if (day !== 0 && day !== 6) count++;
                cur.setDate(cur.getDate() + 1);
            }
            return count * 8;
        },

        _calculateAnalytics: function () {
            const oModel = this.getView().getModel();
            const data = oModel.getData();
            const MAX_HOURS = 2080;

            const enrichedProjects = data.projects.map(p => {
                let actualCost = 0;
                const workingHoursPerResource = this.getWorkingHours(p.startDate, p.endDate);
                const assignedResources = data.allocations
                    .filter(a => a.projectId === p.id && a.resourceId) // Only include actual allocations with a valid resourceId
                    .map(a => {
                        const res = data.resources.find(r => r.id === a.resourceId);
                        if (res) actualCost += a.hours * res.hourlyRate;
                        const weekendHrs = Math.max(0, a.hours - workingHoursPerResource);
                        return { name: res?.name || 'Unknown', role: a.role || 'Unassigned', hours: a.hours, weekendHrs: weekendHrs };
                    });

                const standardCapacity = workingHoursPerResource * (assignedResources.length || 1);

                return { ...p, assignedResources, actualCost, standardCapacity };
            });

            const enrichedResources = data.resources.map(r => {
                const assignedProjects = new Set();
                data.allocations.filter(a => a.resourceId === r.id).forEach(a => {
                    const p = data.projects.find(proj => proj.id === a.projectId);
                    if (p) assignedProjects.add(p.name);
                });
                return { ...r, assignedProjects: Array.from(assignedProjects).join(', ') || 'None' };
            });

            let projectionsByProject = data.projects.map(p => {
                let allocatedCost = 0;
                const activeResources = new Set();
                data.allocations.filter(a => a.projectId === p.id).forEach(alloc => {
                    const res = data.resources.find(r => r.id === alloc.resourceId);
                    if (res) {
                        allocatedCost += alloc.hours * res.hourlyRate;
                        activeResources.add(res.name);
                    }
                });

                // Calculate allocated hours from resource allocations (strictly ticket/allocation based)
                const allocatedPlanHours = data.allocations
                    .filter(a => a.projectId === p.id)
                    .reduce((sum, a) => sum + (a.hours || 0), 0);

                const remaining = p.budget - allocatedCost;
                let statusState = "Success";
                if (remaining < 0) statusState = "Error"; else if (remaining < 10000) statusState = "Warning";
                return { ...p, allocatedCost, remaining, resourceCount: activeResources.size, statusState, allocatedPlanHours };
            });

            let projectionsByResource = data.resources.map(r => {
                let totalHours = 0, totalStandardHours = 0, totalWeekendHours = 0;
                const projectNames = new Set();
                const allocationsBreakdown = [];
                let colorIndex = 0;

                data.allocations.filter(a => a.resourceId === r.id).forEach(alloc => {
                    totalHours += alloc.hours;
                    const proj = data.projects.find(p => p.id === alloc.projectId);
                    if (proj) projectNames.add(proj.name);

                    const projCapacity = proj ? this.getWorkingHours(proj.startDate, proj.endDate) : 0;
                    totalStandardHours += Math.min(alloc.hours, projCapacity);
                    totalWeekendHours += Math.max(0, alloc.hours - projCapacity);

                    allocationsBreakdown.push({
                        projectName: proj ? proj.name : 'Unknown',
                        hours: alloc.hours,
                        percentage: ((alloc.hours / MAX_HOURS) * 100) + "%",
                        colorKey: String(colorIndex++ % 4) // <--- CHANGED THIS LINE
                    });
                });

                allocationsBreakdown.forEach(ab => {
                    if (totalHours > MAX_HOURS) ab.percentage = ((ab.hours / totalHours) * 100) + "%";
                });

                // Calculate total task hours from WBS tasks assigned to this resource
                const totalTaskHours = (data.wbsTasks || [])
                    .filter(t => t.resourceId === r.id)
                    .reduce((sum, t) => sum + (t.hours || 0), 0);
                const extraTaskHours = Math.max(0, totalTaskHours - totalHours);

                return {
                    ...r, totalHours, totalStandardHours, totalWeekendHours,
                    totalTaskHours, extraTaskHours,
                    totalBilled: totalHours * r.hourlyRate,
                    projectsAssigned: Array.from(projectNames).join(', ') || 'None',
                    statusText: totalHours > MAX_HOURS ? "Over Occupied" : "Within Capacity",
                    statusState: totalHours > MAX_HOURS ? "Error" : "Success",
                    utilizationPercent: (totalHours / MAX_HOURS) * 100,
                    utilizationDisplay: `${Math.round((totalHours / MAX_HOURS) * 100)}%`,
                    allocationsBreakdown
                };
            });

            const totalBudget = data.projects.reduce((sum, p) => sum + p.budget, 0);
            const totalCost = projectionsByProject.reduce((sum, p) => sum + p.allocatedCost, 0);
            // Sum the total standard hours capacity across all active projects' timelines
            const totalCapacity = enrichedProjects.reduce((sum, p) => sum + (p.standardCapacity || 0), 0);
            // Sum the new allocatedPlanHours (from WBS tasks) across all projects
            const totalAllocatedHours = projectionsByProject.reduce((sum, p) => sum + (p.allocatedPlanHours || 0), 0);

            const summary = {
                totalBudget, totalCost,
                budgetConsumption: totalBudget ? (totalCost / totalBudget) * 100 : 0,
                totalCapacity, totalAllocatedHours,
                hoursUtilization: totalCapacity ? (totalAllocatedHours / totalCapacity) * 100 : 0
            };

            const projFilter = data.filters.projectId === "__ALL__" ? "" : data.filters.projectId;
            const resFilter = data.filters.resourceId === "__ALL__" ? "" : data.filters.resourceId;

            if (projFilter) {
                projectionsByProject = projectionsByProject.filter(p => p.id === projFilter);
                projectionsByResource = projectionsByResource.filter(r => data.allocations.some(a => a.resourceId === r.id && a.projectId === projFilter));
            }
            if (resFilter) {
                projectionsByProject = projectionsByProject.filter(p => data.allocations.some(a => a.projectId === p.id && a.resourceId === resFilter));
                projectionsByResource = projectionsByResource.filter(r => r.id === resFilter);
            }

            oModel.setProperty("/analytics/enrichedProjects", enrichedProjects);
            oModel.setProperty("/analytics/enrichedResources", enrichedResources);
            oModel.setProperty("/analytics/projectionsByProject", projectionsByProject);
            oModel.setProperty("/analytics/projectionsByResource", projectionsByResource);
            oModel.setProperty("/analytics/summary", summary);

            if (typeof this._computeDashboardsAndGovernance === "function") {
                this._computeDashboardsAndGovernance();
            }
        },

        onFilterChange: function () { this._calculateAnalytics(); },
        onClearFilters: function () {
            const oModel = this.getView().getModel();
            oModel.setProperty("/filters", { projectId: "", resourceId: "" });
            oModel.setProperty("/dashboardFilters", { periodPreset: "ALL", startDate: "", endDate: "" });
            this._calculateAnalytics();
        },

        _openDialog: function (sFragmentName) {
            const oView = this.getView();
            const sPath = "projectmanagement.view.fragments." + sFragmentName;

            if (!this["_p" + sFragmentName]) {
                this["_p" + sFragmentName] = this.loadFragment({ name: sPath }).then(function (oDialog) {
                    oView.addDependent(oDialog);
                    return oDialog;
                });
            }
            this["_p" + sFragmentName].then(function (oDialog) { oDialog.open(); });
        },

        onCloseDialog: function (oEvent) { oEvent.getSource().getParent().close(); },

        _parseTicketMapping: function (vRaw) {
            const empty = {
                fileName: "",
                sampleHeaders: [],
                mapping: createEmptyTicketMappingFields()
            };
            if (!vRaw) return empty;
            let obj = vRaw;
            if (typeof vRaw === "string") {
                try {
                    obj = JSON.parse(vRaw);
                } catch (ignore) {
                    return empty;
                }
            }
            if (!obj || typeof obj !== "object") return empty;
            const mapping = createEmptyTicketMappingFields();
            const rawMap = obj.mapping && typeof obj.mapping === "object" ? obj.mapping : {};
            TICKET_MAPPING_FIELDS.forEach((f) => {
                const rawVal = rawMap[f.key] ? String(rawMap[f.key]).trim() : "";
                mapping[f.key] = rawVal === "__UNMAPPED__" ? "" : rawVal;
            });
            const sampleHeaders = Array.isArray(obj.sampleHeaders)
                ? obj.sampleHeaders.map((h) => String(h || "").trim()).filter(Boolean)
                : [];
            return {
                fileName: obj.fileName ? String(obj.fileName) : "",
                sampleHeaders: sampleHeaders,
                mapping: mapping
            };
        },

        _serializeTicketMapping: function (oTicketMapping) {
            const parsed = this._parseTicketMapping(oTicketMapping);
            const hasMapped = TICKET_MAPPING_FIELDS.some((f) => Boolean(parsed.mapping[f.key]));
            if (!hasMapped && parsed.sampleHeaders.length === 0) {
                return "";
            }
            return JSON.stringify(parsed);
        },

        _buildMappingPreviewState: function (oTicketMapping) {
            const parsed = this._parseTicketMapping(oTicketMapping);
            const previewItems = [];
            TICKET_MAPPING_FIELDS.forEach((f) => {
                const header = parsed.mapping[f.key];
                if (header) {
                    previewItems.push({ key: f.key, label: f.label, header: header });
                }
            });
            const configured = previewItems.length > 0 || parsed.sampleHeaders.length > 0;
            let summaryText = "";
            if (previewItems.length > 0) {
                const fileLabel = parsed.fileName ? ` from "${parsed.fileName}"` : "";
                summaryText = `${previewItems.length} of ${TICKET_MAPPING_FIELDS.length} fields mapped${fileLabel}`;
            } else if (parsed.sampleHeaders.length > 0) {
                const fileLabel = parsed.fileName ? `"${parsed.fileName}" ` : "";
                summaryText = `Sample ${fileLabel}loaded (${parsed.sampleHeaders.length} columns) — click Edit Mapping to map fields.`;
            }
            return {
                ticketMapping: parsed,
                ticketMappingConfigured: configured,
                ticketMappingPreviewItems: previewItems,
                ticketMappingSummaryText: summaryText
            };
        },

        _applyMappingPreviewToNewProject: function (oProjDraft, oTicketMapping) {
            const state = this._buildMappingPreviewState(oTicketMapping);
            oProjDraft.ticketMapping = state.ticketMapping;
            oProjDraft.ticketMappingConfigured = state.ticketMappingConfigured;
            oProjDraft.ticketMappingPreviewItems = state.ticketMappingPreviewItems;
            oProjDraft.ticketMappingSummaryText = state.ticketMappingSummaryText;
            return oProjDraft;
        },

        _autoMatchMappingFromHeaders: function (aHeaders, mBaseMapping) {
            const nextMapping = Object.assign(createEmptyTicketMappingFields(), mBaseMapping || {});
            const lowerHeaders = (aHeaders || []).map((h) => ({ raw: h, norm: String(h || "").trim().toLowerCase() }));

            TICKET_MAPPING_FIELDS.forEach((field) => {
                if (nextMapping[field.key] && nextMapping[field.key] !== "__UNMAPPED__") return;
                nextMapping[field.key] = "";
                const candidates = [field.label.toLowerCase(), field.key.toLowerCase(), ...(field.aliases || [])];
                for (let i = 0; i < candidates.length; i++) {
                    const match = lowerHeaders.find((h) => h.norm === candidates[i]);
                    if (match) {
                        nextMapping[field.key] = match.raw;
                        return;
                    }
                }
            });
            return nextMapping;
        },

        _parseStringArrayField: function (vRaw) {
            if (!vRaw) return [];
            if (Array.isArray(vRaw)) {
                return vRaw.map((s) => String(s || "").trim()).filter(Boolean);
            }
            const sRaw = String(vRaw).trim();
            if (!sRaw) return [];
            if (sRaw.startsWith("[")) {
                try {
                    const arr = JSON.parse(sRaw);
                    if (Array.isArray(arr)) {
                        return arr.map((s) => String(s || "").trim()).filter(Boolean);
                    }
                } catch (ignore) { }
            }
            return sRaw.split(",").map((s) => s.trim()).filter(Boolean);
        },

        _serializeStringArrayField: function (aList) {
            const seen = new Set();
            return this._parseStringArrayField(aList)
                .filter((item) => {
                    if (seen.has(item)) return false;
                    seen.add(item);
                    return true;
                })
                .join(", ");
        },

        onScopeModulesChange: function (oEvent) {
            const oModel = this.getView().getModel();
            const oSource = oEvent && oEvent.getSource ? oEvent.getSource() : null;
            const aSelectedModules = oSource && oSource.getSelectedKeys
                ? oSource.getSelectedKeys()
                : this._parseStringArrayField(oModel.getProperty("/newProject/scopeModules"));

            oModel.setProperty("/newProject/scopeModules", aSelectedModules);

            const aExistingRoles = oModel.getProperty("/newProject/requiredRoles") || [];
            const mExistingByRole = {};
            const aManualRoles = [];

            aExistingRoles.forEach((r) => {
                if (!r) return;
                if (r.role && !mExistingByRole[r.role]) {
                    mExistingByRole[r.role] = r;
                }
                if (!r.autoScoped && (!r.role || !aSelectedModules.includes(r.role))) {
                    aManualRoles.push(r);
                }
            });

            const aSyncedScopeRoles = aSelectedModules.map((sMod) => {
                const prev = mExistingByRole[sMod];
                return {
                    role: sMod,
                    count: prev ? (parseInt(prev.count, 10) || 1) : 1,
                    budgetedHours: prev && prev.budgetedHours != null ? String(prev.budgetedHours) : "",
                    autoScoped: true
                };
            });

            oModel.setProperty("/newProject/requiredRoles", aSyncedScopeRoles.concat(aManualRoles));
        },

        onAddProject: function () {
            if (!this._requirePermission("canManageProjects", "Only a Project Manager can create projects.")) {
                return;
            }
            const oModel = this.getView().getModel();
            const aProjects = oModel.getProperty("/projects") || [];
            let maxId = 0;
            aProjects.forEach(p => {
                const sId = (p.id || p.ID || "").toString();
                const numStr = sId.replace(/\D/g, "");
                if (numStr) {
                    const num = parseInt(numStr, 10);
                    if (num > maxId) maxId = num;
                }
            });
            const newId = `P${String(maxId + 1).padStart(3, '0')}`;
            oModel.setProperty("/editingProjectId", null);
            const oDraft = this._applyMappingPreviewToNewProject(
                {
                    id: newId,
                    name: "",
                    status: "Active",
                    projectType: "AMS",
                    engagementModel: "T&M",
                    billingCurrency: "USD",
                    customerId: "",
                    owningDepartmentId: "",
                    projectManagerId: "",
                    ticketMandatory: false,
                    warnThresholdPct: 80,
                    criticalThresholdPct: 100,
                    budget: "",
                    startDate: "",
                    endDate: "",
                    scopeModules: [],
                    scopeCoverage: [],
                    budgetedFtes: "",
                    supportShift: "",
                    clientBusinessShift: "",
                    onCallSupport: false,
                    onCallNotes: "",
                    maxDailyHoursCap: "12",
                    sharedSupportPool: false,
                    requiredRoles: []
                },
                null
            );
            oModel.setProperty("/newProject", oDraft);
            this._openDialog("CreateProject");
        },

        onEditProject: function (oEvent) {
            if (!this._requirePermission("canManageProjects", "Only a Project Manager can edit projects.")) {
                return;
            }
            const oItem = oEvent.getSource().getBindingContext().getObject();
            const oModel = this.getView().getModel();
            const itemCopy = JSON.parse(JSON.stringify(oItem));
            itemCopy.scopeModules = this._parseStringArrayField(itemCopy.scopeModules);
            itemCopy.scopeCoverage = this._parseStringArrayField(itemCopy.scopeCoverage);
            itemCopy.budget = itemCopy.budget ? String(itemCopy.budget) : "";
            itemCopy.budgetedFtes = itemCopy.budgetedFtes ? String(itemCopy.budgetedFtes) : "";
            itemCopy.status = itemCopy.status || "Active";
            itemCopy.projectType = itemCopy.projectType || "AMS";
            itemCopy.engagementModel = itemCopy.engagementModel || "T&M";
            itemCopy.billingCurrency = itemCopy.billingCurrency || "USD";
            itemCopy.customerId = itemCopy.customerId || "";
            itemCopy.owningDepartmentId = itemCopy.owningDepartmentId || "";
            itemCopy.projectManagerId = itemCopy.projectManagerId || "";
            itemCopy.ticketMandatory = Boolean(itemCopy.ticketMandatory);
            itemCopy.warnThresholdPct = itemCopy.warnThresholdPct != null ? itemCopy.warnThresholdPct : 80;
            itemCopy.criticalThresholdPct = itemCopy.criticalThresholdPct != null ? itemCopy.criticalThresholdPct : 100;
            itemCopy.supportShift = itemCopy.supportShift || "";
            itemCopy.clientBusinessShift = itemCopy.clientBusinessShift || "";
            itemCopy.onCallSupport = Boolean(itemCopy.onCallSupport);
            itemCopy.onCallNotes = itemCopy.onCallNotes || "";
            const oUiCtrl = this._getProjectUiControlsMap()[itemCopy.id] || {};
            const mSavedModHrs = oUiCtrl.moduleBudgetedHours || {};
            const aProjModules = (oModel.getProperty("/projectModules") || []).filter((pm) => pm.project_ID === itemCopy.id);
            itemCopy.maxDailyHoursCap = String(oUiCtrl.maxDailyHoursCap || "12");
            itemCopy.sharedSupportPool = Boolean(oUiCtrl.sharedSupportPool);
            itemCopy.requiredRoles = (itemCopy.requiredRoles || []).map((r) => {
                const sSavedHrs = mSavedModHrs[r.role];
                const oMatchedMod = aProjModules.find((pm) => pm.moduleCode === r.role || pm.moduleName === r.role);
                const sBudgetHrs = sSavedHrs != null && sSavedHrs !== ""
                    ? String(sSavedHrs)
                    : (oMatchedMod && Number(oMatchedMod.budgetedHours) > 0 ? String(oMatchedMod.budgetedHours) : "");
                return {
                    ...r,
                    budgetedHours: sBudgetHrs,
                    autoScoped: itemCopy.scopeModules.includes(r.role)
                };
            });

            this._applyMappingPreviewToNewProject(itemCopy, itemCopy.ticketMapping);

            oModel.setProperty("/editingProjectId", itemCopy.id);
            oModel.setProperty("/newProject", itemCopy);
            this._openDialog("CreateProject");
        },

        onUploadProjectMappingSample: function () {
            const oFileUploader = this.byId("projectMappingSampleUploader");
            if (oFileUploader) {
                const oDomRef = oFileUploader.getDomRef();
                if (oDomRef) {
                    const oInput = oDomRef.querySelector("input[type='file']");
                    if (oInput) {
                        oInput.value = "";
                        oInput.click();
                        return;
                    }
                }
            }
            this._promptFilePicker(".xlsx,.xls,.csv", (file) => {
                this._loadSampleHeadersAndOpenMapping(file, "project", "");
            });
        },

        onProjectMappingFileSelected: function (oEvent) {
            const oFile = oEvent.getParameter("files") && oEvent.getParameter("files")[0];
            if (!oFile) {
                MessageToast.show("No file selected.");
                return;
            }
            this._loadSampleHeadersAndOpenMapping(oFile, "project", "");
            const oUploader = oEvent.getSource();
            if (oUploader && typeof oUploader.clear === "function") {
                oUploader.clear();
            }
        },

        onEditProjectTicketMapping: function () {
            const oModel = this.getView().getModel();
            const oCurrent = this._parseTicketMapping(oModel.getProperty("/newProject/ticketMapping"));
            if (!oCurrent.sampleHeaders || oCurrent.sampleHeaders.length === 0) {
                const usedHeaders = TICKET_MAPPING_FIELDS
                    .map((f) => oCurrent.mapping[f.key])
                    .filter((h, idx, arr) => h && arr.indexOf(h) === idx);
                oCurrent.sampleHeaders = usedHeaders;
            }
            if (oCurrent.sampleHeaders.length === 0) {
                MessageToast.show("Please upload a sample Excel or CSV file first.");
                return;
            }
            this._openTicketMappingDialog(oCurrent.fileName || "Saved Sample", oCurrent.sampleHeaders, oCurrent.mapping, "project", "");
        },

        _loadSampleHeadersAndOpenMapping: async function (oFile, sMode, sTargetProjectId) {
            try {
                const oParsed = await this._extractSpreadsheetData(oFile);
                if (!oParsed.headers || oParsed.headers.length === 0) {
                    MessageToast.show("No column headers found in the selected file.");
                    return;
                }
                const oModel = this.getView().getModel();
                let oExisting = null;
                if (sMode === "import") {
                    const aProjects = oModel.getProperty("/projects") || [];
                    const oProj = aProjects.find((p) => p.id === sTargetProjectId);
                    oExisting = this._parseTicketMapping(oProj && oProj.ticketMapping);
                } else {
                    oExisting = this._parseTicketMapping(oModel.getProperty("/newProject/ticketMapping"));
                }

                // Retain existing mapped headers that also exist in the newly uploaded sample
                const mInitial = createEmptyTicketMappingFields();
                TICKET_MAPPING_FIELDS.forEach((f) => {
                    const prevHeader = oExisting.mapping[f.key];
                    if (prevHeader && oParsed.headers.includes(prevHeader)) {
                        mInitial[f.key] = prevHeader;
                    }
                });

                this._openTicketMappingDialog(oParsed.fileName, oParsed.headers, mInitial, sMode, sTargetProjectId);
            } catch (e) {
                MessageBox.error("Error reading sample file. Ensure it is a valid Excel or CSV file.");
                console.error("Sample header read error", e);
            }
        },

        _openTicketMappingDialog: function (sFileName, aHeaders, mMapping, sMode, sTargetProjectId) {
            const oModel = this.getView().getModel();
            const aCleanHeaders = (aHeaders || []).map((h) => String(h || "").trim()).filter(Boolean);
            const aHeaderOptions = [{ key: "__UNMAPPED__", text: "-- Not mapped --" }].concat(
                aCleanHeaders.map((h) => ({ key: h, text: h }))
            );
            const mCopy = createEmptyTicketMappingFields();
            TICKET_MAPPING_FIELDS.forEach((f) => {
                const val = mMapping && mMapping[f.key] ? String(mMapping[f.key]).trim() : "";
                mCopy[f.key] = aCleanHeaders.includes(val) ? val : "";
            });

            oModel.setProperty("/ticketMappingDialog", {
                mode: sMode || "project",
                targetProjectId: sTargetProjectId || "",
                fileName: sFileName || "Sample File",
                headerCount: aCleanHeaders.length,
                sampleHeaders: aCleanHeaders,
                headerOptions: aHeaderOptions,
                mapping: mCopy
            });
            this._openDialog("TicketMapping");
        },

        onAutoMatchTicketMapping: function () {
            const oModel = this.getView().getModel();
            const aHeaders = oModel.getProperty("/ticketMappingDialog/sampleHeaders") || [];
            const mCurrent = oModel.getProperty("/ticketMappingDialog/mapping") || {};
            const mMatched = this._autoMatchMappingFromHeaders(aHeaders, mCurrent);
            oModel.setProperty("/ticketMappingDialog/mapping", mMatched);
            MessageToast.show("Matched compatible headers automatically.");
        },

        onCloseTicketMappingDialog: function () {
            const oDialog = this.byId("TicketMappingDialog");
            if (oDialog) {
                oDialog.close();
            }
        },

        onSaveTicketMapping: async function () {
            const oModel = this.getView().getModel();
            const oDlgState = oModel.getProperty("/ticketMappingDialog") || {};
            const oSavedMapping = this._parseTicketMapping({
                fileName: oDlgState.fileName || "",
                sampleHeaders: oDlgState.sampleHeaders || [],
                mapping: oDlgState.mapping || {}
            });

            const bHasAnyCore = Boolean(
                oSavedMapping.mapping.ticketNo ||
                oSavedMapping.mapping.description ||
                oSavedMapping.mapping.date
            );
            if (!bHasAnyCore) {
                MessageToast.show("Please map at least Ticket No / Ref, Description, or Date.");
                return;
            }

            if (oDlgState.mode === "import" && oDlgState.targetProjectId) {
                const sProjId = oDlgState.targetProjectId;
                const sSerialized = this._serializeTicketMapping(oSavedMapping);
                try {
                    const oODataModel = this._getODataModel();
                    const oBinding = oODataModel.bindContext("/Projects('" + encodeURIComponent(sProjId) + "')");
                    await oBinding.requestObject();
                    oBinding.getBoundContext().setProperty("ticketMapping", sSerialized);
                    await oODataModel.submitBatch(BATCH_GROUP);

                    const aProjects = oModel.getProperty("/projects") || [];
                    const oProj = aProjects.find((p) => p.id === sProjId);
                    if (oProj) {
                        oProj.ticketMapping = oSavedMapping;
                    }
                    oModel.setProperty("/projects", [...aProjects]);
                    this._refreshImportDialogProjectMappingState(sProjId);
                    MessageToast.show("Ticket mapping saved to project.");
                } catch (e) {
                    console.error("Failed to save ticket mapping to project", e);
                    MessageToast.show("Failed to persist ticket mapping.");
                    return;
                }
            } else {
                const oNewProj = Object.assign({}, oModel.getProperty("/newProject") || {});
                this._applyMappingPreviewToNewProject(oNewProj, oSavedMapping);
                oModel.setProperty("/newProject", oNewProj);
                MessageToast.show("Ticket column mapping applied.");
            }

            this.onCloseTicketMappingDialog();
        },

        onAddRoleToProject: function () {
            const roles = this.getView().getModel().getProperty("/newProject/requiredRoles") || [];
            roles.push({ role: "", count: 1, budgetedHours: "", autoScoped: false });
            this.getView().getModel().setProperty("/newProject/requiredRoles", roles);
        },

        onDeleteRoleFromProject: function (oEvent) {
            const oModel = this.getView().getModel();
            const path = oEvent.getSource().getBindingContext().getPath();
            const idx = parseInt(path.split("/").pop());
            const roles = oModel.getProperty("/newProject/requiredRoles") || [];
            const removed = roles[idx];
            roles.splice(idx, 1);
            oModel.setProperty("/newProject/requiredRoles", roles);

            if (removed && removed.role && removed.autoScoped) {
                const aScopeModules = (oModel.getProperty("/newProject/scopeModules") || []).filter((m) => m !== removed.role);
                oModel.setProperty("/newProject/scopeModules", aScopeModules);
            }
        },

        onAddCustomRole: function () {
            const oModel = this.getView().getModel();
            const newRole = (oModel.getProperty("/newCustomRole") || "").trim();
            const availableRoles = oModel.getProperty("/availableRoles") || [];
            if (newRole && !availableRoles.includes(newRole)) {
                availableRoles.push(newRole);
                oModel.setProperty("/availableRoles", availableRoles);
                this._savePersistedCustomRoles(availableRoles);
            }
            oModel.setProperty("/newCustomRole", "");
        },

        onSaveProject: async function () {
            const oView = this.getView();
            const oModel = oView.getModel();
            const newProj = oModel.getProperty("/newProject");
            const editId = oModel.getProperty("/editingProjectId");

            if (!newProj.name || !newProj.startDate || !newProj.endDate) {
                MessageToast.show("Please fill required fields");
                return;
            }
            if (!newProj.budget) newProj.budget = 0;

            const oODataModel = this._getODataModel();
            const sProjectId = (newProj.id || "").toString().trim();
            const sPathProject = "/Projects('" + encodeURIComponent(sProjectId) + "')";

            try {
                const sSerializedTicketMapping = this._serializeTicketMapping(newProj.ticketMapping);
                const sScopeModules = this._serializeStringArrayField(newProj.scopeModules);
                const sScopeCoverage = this._serializeStringArrayField(newProj.scopeCoverage);
                const fBudgetedFtes = parseFloat(newProj.budgetedFtes) || 0;
                const sSupportShift = String(newProj.supportShift || "").trim();
                const sClientBusinessShift = String(newProj.clientBusinessShift || "").trim();
                const bOnCallSupport = Boolean(newProj.onCallSupport);
                const sOnCallNotes = bOnCallSupport ? String(newProj.onCallNotes || "").trim() : "";
                const fManualBudget = parseFloat(newProj.budget) || 0;

                const oProjPayload = {
                    name: newProj.name,
                    status: newProj.status || "Active",
                    projectType: newProj.projectType || "AMS",
                    engagementModel: newProj.engagementModel || "T&M",
                    billingCurrency: newProj.billingCurrency || "USD",
                    customer_ID: newProj.customerId || null,
                    owningDepartment_ID: newProj.owningDepartmentId || null,
                    projectManager_ID: newProj.projectManagerId || null,
                    ticketMandatory: Boolean(newProj.ticketMandatory),
                    warnThresholdPct: parseInt(newProj.warnThresholdPct, 10) || 80,
                    criticalThresholdPct: parseInt(newProj.criticalThresholdPct, 10) || 100,
                    budget: fManualBudget,
                    startDate: this._formatDateForOData(newProj.startDate),
                    endDate: this._formatDateForOData(newProj.endDate),
                    scopeModules: sScopeModules,
                    scopeCoverage: sScopeCoverage,
                    budgetedFtes: fBudgetedFtes,
                    supportShift: sSupportShift,
                    clientBusinessShift: sClientBusinessShift,
                    onCallSupport: bOnCallSupport,
                    onCallNotes: sOnCallNotes,
                    ticketMapping: sSerializedTicketMapping
                };

                if (editId) {
                    const oCtx = oODataModel.bindContext(sPathProject).getBoundContext();
                    Object.keys(oProjPayload).forEach(function (k) {
                        oCtx.setProperty(k, oProjPayload[k]);
                    });

                    const aExistingRoles = await this._loadProjectRolesForProject(oODataModel, sProjectId);
                    for (const oRoleCtx of aExistingRoles) {
                        if (oRoleCtx.delete) {
                            oRoleCtx.delete(BATCH_GROUP);
                        }
                    }
                    const requiredRoles = (newProj.requiredRoles || []).filter(r => r && r.role);
                    for (const r of requiredRoles) {
                        this._createEntry(oODataModel, "/ProjectRoles", {
                            project_ID: sProjectId,
                            role: r.role || "",
                            count: parseInt(r.count, 10) || 1
                        });
                    }
                } else {
                    this._createEntry(oODataModel, "/Projects", {
                        ID: sProjectId,
                        ...oProjPayload
                    });
                    const requiredRoles = (newProj.requiredRoles || []).filter(r => r && r.role);
                    for (const r of requiredRoles) {
                        this._createEntry(oODataModel, "/ProjectRoles", {
                            project_ID: sProjectId,
                            role: r.role || "",
                            count: parseInt(r.count, 10) || 1
                        });
                    }
                }

                await oODataModel.submitBatch(BATCH_GROUP);
                const mModuleBudgetedHours = {};
                (newProj.requiredRoles || []).forEach((r) => {
                    if (r && r.role && r.budgetedHours !== "" && r.budgetedHours != null) {
                        const fHrs = parseFloat(r.budgetedHours);
                        if (Number.isFinite(fHrs) && fHrs >= 0) {
                            mModuleBudgetedHours[r.role] = fHrs;
                        }
                    }
                });
                this._saveProjectUiControls(sProjectId, {
                    maxDailyHoursCap: String(newProj.maxDailyHoursCap || "12"),
                    sharedSupportPool: Boolean(newProj.sharedSupportPool),
                    moduleBudgetedHours: mModuleBudgetedHours
                });
                this.byId("CreateProjectDialog").close();
                MessageToast.show(editId ? "Project Updated" : "Project Saved");
                await this._loadBackendData();
            } catch (e) {
                MessageToast.show(editId ? "Failed to update project" : "Failed to create project");
                // eslint-disable-next-line no-console
                console.error(e);
            }
        },

        _loadProjectRolesForProject: async function (oODataModel, sProjectId) {
            const oListBinding = oODataModel.bindList("/ProjectRoles");
            const aContexts = await oListBinding.requestContexts(0, 500);
            return aContexts.filter(function (oCtx) {
                const o = oCtx.getObject ? oCtx.getObject() : {};
                return o.project_ID === sProjectId;
            });
        },

        parseCSV: function (text) {
            const lines = text.split('\n').filter(l => l.trim() !== '');
            if (lines.length < 2) return [];
            const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
            return lines.slice(1).map(line => {
                const values = line.split(',').map(v => v.trim());
                const obj = {};
                headers.forEach((h, i) => obj[h] = values[i] || '');
                return obj;
            });
        },

        onDeleteProject: function (oEvent) {
            if (!this._requirePermission("canManageProjects", "Only a Project Manager can delete projects.")) {
                return;
            }
            let oItem = oEvent.getSource();
            while (oItem && !oItem.getBindingContext) {
                oItem = oItem.getParent();
            }

            if (!oItem || !oItem.getBindingContext()) {
                MessageToast.show("Could not determine project to delete");
                return;
            }
            const oObj = oItem.getBindingContext().getObject();
            const sId = (oObj.id || oObj.ID || "").toString().trim();
            if (!sId) {
                MessageToast.show("Project ID not found");
                return;
            }

            // Store the project ID so the confirm handler can access it
            this._pendingDeleteProjectId = sId;

            const oView = this.getView();
            if (!this._pDeleteConfirmDialog) {
                this._pDeleteConfirmDialog = this.loadFragment({
                    name: "projectmanagement.view.fragments.DeleteConfirmation"
                }).then(function (oDialog) {
                    oView.addDependent(oDialog);
                    return oDialog;
                });
            }
            this._pDeleteConfirmDialog.then(function (oDialog) {
                oDialog.open();
            });
        },

        onDeleteProjectConfirm: async function () {
            // Close the dialog first
            this._pDeleteConfirmDialog.then(function (oDialog) {
                oDialog.close();
            });

            const sId = this._pendingDeleteProjectId;
            if (!sId) return;
            this._pendingDeleteProjectId = null;

            const oODataModel = this._getODataModel();
            try {
                // Delete associated Allocations
                const allocBinding = oODataModel.bindList("/Allocations");
                const allocContexts = await allocBinding.requestContexts(0, 1000);
                allocContexts.forEach(c => {
                    const o = c.getObject ? c.getObject() : {};
                    if (o.project_ID === sId && c.delete) {
                        c.delete(BATCH_GROUP);
                    }
                });

                // Delete associated WBSTasks
                const wbsBinding = oODataModel.bindList("/ProjectTasks");
                const wbsContexts = await wbsBinding.requestContexts(0, 1000);
                wbsContexts.forEach(c => {
                    const o = c.getObject ? c.getObject() : {};
                    if (o.project_ID === sId && c.delete) {
                        c.delete(BATCH_GROUP);
                    }
                });

                // Delete associated ProjectRoles
                const roleBinding = oODataModel.bindList("/ProjectRoles");
                const roleContexts = await roleBinding.requestContexts(0, 1000);
                roleContexts.forEach(c => {
                    const o = c.getObject ? c.getObject() : {};
                    if (o.project_ID === sId && c.delete) {
                        c.delete(BATCH_GROUP);
                    }
                });

                const oListBinding = oODataModel.bindList("/Projects");
                const aContexts = await oListBinding.requestContexts(0, 500);
                const oCtx = aContexts.find(function (c) {
                    const o = c.getObject ? c.getObject() : {};
                    return (o.ID || o.id) === sId;
                });
                if (!oCtx) {
                    MessageToast.show("Project not found in service");
                    return;
                }
                if (oCtx.delete) {
                    oCtx.delete(BATCH_GROUP);
                } else {
                    MessageToast.show("Delete not supported");
                    return;
                }
                await oODataModel.submitBatch(BATCH_GROUP);

                // Clear UI state if the deleted project was active in WBS or Timeline
                const oModel = this.getView().getModel();
                if (oModel.getProperty("/wbsSelectedProjectId") === sId) {
                    oModel.setProperty("/wbsSelectedProjectId", "");
                    oModel.setProperty("/wbsTasksForSelectedProject", []);
                }
                if (oModel.getProperty("/timelineSelectedProjectId") === sId) {
                    oModel.setProperty("/timelineSelectedProjectId", "");
                }

                // Immediately remove from local model so the table updates instantly
                const aProjects = oModel.getProperty("/projects") || [];
                const updatedProjects = aProjects.filter(p => p.id !== sId);
                oModel.setProperty("/projects", updatedProjects);
                this._calculateAnalytics(); // Refresh the enrichedProjects list for the table

                MessageToast.show("Project Deleted");
                await this._loadBackendData();
            } catch (e) {
                MessageToast.show("Failed to delete project");
                // eslint-disable-next-line no-console
                console.error(e);
            }
        },

        onDeleteProjectCancel: function () {
            this._pendingDeleteProjectId = null;
            this._pDeleteConfirmDialog.then(function (oDialog) {
                oDialog.close();
            });
        },

        onAddResource: function () {
            if (!this._requirePermission("canManageResources", "Resource changes are managed by the Module Lead.")) {
                return;
            }
            const oModel = this.getView().getModel();
            const count = oModel.getProperty("/resources").length;
            oModel.setProperty("/editingResourceId", null);
            oModel.setProperty("/newResource", {
                id: `R00${count + 1}`,
                name: "",
                email: "",
                type: "Full Time",
                grade: "",
                appRole: "Consultant",
                resourcePoolType: "Dedicated",
                defaultShift: "GENERAL",
                homeDepartmentId: "",
                transferRate: null,
                roles: [],
                salary: null,
                officeCost: null,
                overheadCost: null,
                hourlyRate: 0
            });
            this._openDialog("CreateResource");
        },

        onEditResource: function (oEvent) {
            if (!this._requirePermission("canManageResources", "Resource changes are managed by the Module Lead.")) {
                return;
            }
            const oItem = oEvent.getSource().getBindingContext().getObject();
            const oModel = this.getView().getModel();
            const itemCopy = JSON.parse(JSON.stringify(oItem));
            const oResUiMeta = this._getResourceUiMetaMap()[itemCopy.id] || {};
            itemCopy.resourcePoolType = itemCopy.resourcePoolType || "Dedicated";
            itemCopy.defaultShift = itemCopy.defaultShift || oResUiMeta.defaultShift || "GENERAL";
            oModel.setProperty("/editingResourceId", itemCopy.id);
            oModel.setProperty("/newResource", itemCopy);
            this._openDialog("CreateResource");
        },

        onResTypeChange: function () {
            const oModel = this.getView().getModel();
            if (oModel.getProperty("/newResource/type") === "Contract") {
                oModel.setProperty("/newResource/officeCost", 0);
                oModel.setProperty("/newResource/overheadCost", 0);
            }
            this.onCalcHourlyRate();
        },

        onCalcHourlyRate: function () {
            const oModel = this.getView().getModel();
            const res = oModel.getProperty("/newResource");
            const total = (parseFloat(res.salary) || 0) + (parseFloat(res.officeCost) || 0) + (parseFloat(res.overheadCost) || 0);
            oModel.setProperty("/newResource/hourlyRate", total > 0 ? Math.round(total / 2080) : 0);
        },


        onSaveResource: async function () {
            const oModel = this.getView().getModel();
            const newRes = oModel.getProperty("/newResource");
            const editId = oModel.getProperty("/editingResourceId");

            if (!newRes.name || !newRes.roles || newRes.roles.length === 0) {
                MessageToast.show("Please fill required fields (Name, Roles)");
                return;
            }

            const oODataModel = this._getODataModel();
            const sResId = (newRes.id || "").toString().trim();
            const sPathResource = "/Resources('" + encodeURIComponent(sResId) + "')";

            try {
                const oResPayload = {
                    name: newRes.name,
                    email: newRes.email || null,
                    type: newRes.type || "Full Time",
                    grade: newRes.grade || null,
                    appRole: newRes.appRole || "Consultant",
                    resourcePoolType: newRes.resourcePoolType || "Dedicated",
                    homeDepartment_ID: newRes.homeDepartmentId || null,
                    transferRate: parseFloat(newRes.transferRate) || 0,
                    salary: parseFloat(newRes.salary) || 0,
                    officeCost: parseFloat(newRes.officeCost) || 0,
                    overheadCost: parseFloat(newRes.overheadCost) || 0,
                    hourlyRate: parseFloat(newRes.hourlyRate) || 0
                };

                if (editId) {
                    const oCtx = oODataModel.bindContext(sPathResource).getBoundContext();
                    Object.keys(oResPayload).forEach(function (k) {
                        oCtx.setProperty(k, oResPayload[k]);
                    });

                    const aExistingRoles = await this._loadResourceRolesForResource(oODataModel, sResId);
                    for (const oRoleCtx of aExistingRoles) {
                        if (oRoleCtx.delete) {
                            oRoleCtx.delete(BATCH_GROUP);
                        }
                    }
                    const roles = (newRes.roles || []);
                    for (const role of roles) {
                        if (role) {
                            this._createEntry(oODataModel, "/ResourceRoles", {
                                resource_ID: sResId,
                                role: typeof role === "string" ? role : (role.role || "")
                            });
                        }
                    }
                } else {
                    this._createEntry(oODataModel, "/Resources", {
                        ID: sResId,
                        ...oResPayload
                    });
                    const roles = (newRes.roles || []);
                    for (const role of roles) {
                        if (role) {
                            this._createEntry(oODataModel, "/ResourceRoles", {
                                resource_ID: sResId,
                                role: typeof role === "string" ? role : (role.role || "")
                            });
                        }
                    }
                }

                await oODataModel.submitBatch(BATCH_GROUP);
                this._saveResourceUiMeta(sResId, {
                    defaultShift: newRes.defaultShift || "GENERAL"
                });
                this.byId("CreateResourceDialog").close();
                MessageToast.show(editId ? "Resource Updated" : "Resource Saved");
                await this._loadBackendData();
            } catch (e) {
                MessageToast.show(editId ? "Failed to update resource" : "Failed to create resource");
                // eslint-disable-next-line no-console
                console.error(e);
            }
        },

        _loadResourceRolesForResource: async function (oODataModel, sResourceId) {
            const oListBinding = oODataModel.bindList("/ResourceRoles");
            const aContexts = await oListBinding.requestContexts(0, 500);
            return aContexts.filter(function (oCtx) {
                const o = oCtx.getObject ? oCtx.getObject() : {};
                return o.resource_ID === sResourceId;
            });
        },

        onDeleteResource: function (oEvent) {
            if (!this._requirePermission("canManageResources", "Resource changes are managed by the Module Lead.")) {
                return;
            }
            let oItem = oEvent.getSource();
            while (oItem && !oItem.getBindingContext) {
                oItem = oItem.getParent();
            }

            if (!oItem || !oItem.getBindingContext()) {
                MessageToast.show("Could not determine resource to delete");
                return;
            }
            const oObj = oItem.getBindingContext().getObject();
            const sId = (oObj.id || oObj.ID || "").toString().trim();
            if (!sId) {
                MessageToast.show("Resource ID not found");
                return;
            }

            const sName = oObj.name || "this resource";

            // Store details for the confirm handler
            this._pendingDeleteResourceId = sId;
            this.getView().getModel().setProperty("/pendingDeleteResourceName", sName);

            const oView = this.getView();
            if (!this._pDeleteResConfirmDialog) {
                this._pDeleteResConfirmDialog = this.loadFragment({
                    name: "projectmanagement.view.fragments.DeleteResourceConfirmation"
                }).then(function (oDialog) {
                    oView.addDependent(oDialog);
                    return oDialog;
                });
            }
            this._pDeleteResConfirmDialog.then(function (oDialog) {
                oDialog.open();
            });
        },

        onDeleteResourceConfirm: async function () {
            // Close the dialog first
            if (this._pDeleteResConfirmDialog) {
                this._pDeleteResConfirmDialog.then(function (oDialog) {
                    oDialog.close();
                });
            }

            const sId = this._pendingDeleteResourceId;
            if (!sId) return;
            this._pendingDeleteResourceId = null;

            const oODataModel = this._getODataModel();
            try {
                const oListBinding = oODataModel.bindList("/Resources");
                const aContexts = await oListBinding.requestContexts(0, 500);
                const oCtx = aContexts.find(function (c) {
                    const o = c.getObject ? c.getObject() : {};
                    return (o.ID || o.id) === sId;
                });

                if (!oCtx) {
                    MessageToast.show("Resource not found in service");
                    return;
                }

                if (oCtx.delete) {
                    oCtx.delete(BATCH_GROUP);
                } else {
                    MessageToast.show("Delete not supported");
                    return;
                }

                await oODataModel.submitBatch(BATCH_GROUP);
                MessageToast.show("Resource Deleted");
                await this._loadBackendData();
            } catch (e) {
                MessageToast.show("Failed to delete resource");
                // eslint-disable-next-line no-console
                console.error(e);
            }
        },

        onDeleteResourceCancel: function () {
            this._pendingDeleteResourceId = null;
            if (this._pDeleteResConfirmDialog) {
                this._pDeleteResConfirmDialog.then(function (oDialog) {
                    oDialog.close();
                });
            }
        },

        onAddAllocation: function () {
            if (!this._requirePermission("canAllocateResources", "Resource Allocation and Changes are performed by the Module Lead.")) {
                return;
            }
            this.getView().getModel().setProperty("/newAllocation", { projectId: "" });
            this.getView().getModel().setProperty("/newAllocationSlots", []);
            this.getView().getModel().setProperty("/selectedProjectCapacity", 0);
            this._openDialog("CreateAllocation");
        },

        onAllocProjectChange: function (oEvent) {
            const oSource = oEvent.getSource();
            const oSelectedItem = oEvent.getParameter("selectedItem");

            // Be defensive: fall back to selectedKey if selectedItem is not available
            const projectId = oSelectedItem ? oSelectedItem.getKey() : oSource.getSelectedKey();

            const oModel = this.getView().getModel();
            const proj = oModel.getProperty("/projects").find(p => p.id === projectId);

            // Store the selected project on the view model so onSaveAllocation can read it
            oModel.setProperty("/newAllocation/projectId", projectId);

            if (!projectId) {
                // eslint-disable-next-line no-console
                console.error("onAllocProjectChange: No projectId resolved from ComboBox", {
                    selectedItem: oSelectedItem,
                    selectedKey: oSource.getSelectedKey()
                });
                return;
            }

            if (!proj) {
                // eslint-disable-next-line no-console
                console.error("onAllocProjectChange: Project not found for id", projectId, "Projects:", oModel.getProperty("/projects"));
                return;
            }
            const existingAllocs = oModel.getProperty("/allocations").filter(a => a.projectId === projectId);

            oModel.setProperty("/selectedProjectCapacity", this.getWorkingHours(proj.startDate, proj.endDate));
            oModel.setProperty("/selectedProjectStartDate", proj.startDate);
            oModel.setProperty("/selectedProjectEndDate", proj.endDate);

            const slots = [];
            const fulfilledRoles = {};

            existingAllocs.forEach((alloc, idx) => {
                const isCustom = !proj.requiredRoles.some(req => req.role === alloc.role);
                slots.push({
                    id: `slot_ext_${idx}`,
                    role: alloc.role || '',
                    resourceId: alloc.resourceId,
                    hours: alloc.hours,
                    allocationPercent: alloc.allocationPercent != null ? alloc.allocationPercent : 100,
                    rateOverride: alloc.rateOverride || '',
                    isBillable: alloc.isBillable !== false,
                    practiceHeadOverride: Boolean(alloc.practiceHeadOverride),
                    customRole: isCustom
                });
                if (alloc.role && !isCustom) fulfilledRoles[alloc.role] = (fulfilledRoles[alloc.role] || 0) + 1;
            });

            if (proj.requiredRoles) {
                proj.requiredRoles.forEach((req, idx) => {
                    const remaining = req.count - (fulfilledRoles[req.role] || 0);
                    for (let i = 0; i < remaining; i++) {
                        slots.push({
                            id: `slot_req_${idx}_${i}`,
                            role: req.role,
                            resourceId: "",
                            hours: null,
                            allocationPercent: 100,
                            rateOverride: "",
                            isBillable: true,
                            practiceHeadOverride: false,
                            customRole: false
                        });
                    }
                });
            }

            if (slots.length === 0) {
                slots.push({
                    id: "slot_custom_0",
                    role: "",
                    resourceId: "",
                    hours: null,
                    allocationPercent: 100,
                    rateOverride: "",
                    isBillable: true,
                    practiceHeadOverride: false,
                    customRole: true
                });
            }
            oModel.setProperty("/newAllocationSlots", slots);
        },

        onAddAllocSlot: function () {
            const slots = this.getView().getModel().getProperty("/newAllocationSlots");
            slots.push({ id: `slot_custom_${Date.now()}`, role: "", resourceId: "", hours: null, customRole: true });
            this.getView().getModel().setProperty("/newAllocationSlots", slots);
        },

        onRemoveAllocSlot: function (oEvent) {
            const path = oEvent.getSource().getBindingContext().getPath();
            const idx = parseInt(path.split("/").pop());
            const slots = this.getView().getModel().getProperty("/newAllocationSlots");
            slots.splice(idx, 1);
            this.getView().getModel().setProperty("/newAllocationSlots", slots);
        },

        onSaveAllocation: async function () {
            if (this._isSavingAllocation) return;
            this._isSavingAllocation = true;

            const oModel = this.getView().getModel();

            try {
                const projectId = oModel.getProperty("/newAllocation/projectId");
                const slots = oModel.getProperty("/newAllocationSlots");

                // 1) Must have a project
                if (!projectId) {
                    // eslint-disable-next-line no-console
                    console.error("onSaveAllocation: No projectId set on /newAllocation", oModel.getProperty("/newAllocation"));
                    MessageToast.show("Please select a project");
                    this._isSavingAllocation = false;
                    return;
                }

                // 2) Must have at least one slot row
                if (!Array.isArray(slots) || !slots.length) {
                    // eslint-disable-next-line no-console
                    console.error("onSaveAllocation: No allocation slots available", slots);
                    MessageToast.show("Please assign at least one resource with hours");
                    this._isSavingAllocation = false;
                    return;
                }

                // 3) Each saved row must have a resource + hours > 0
                const validSlots = slots.filter(s => s.resourceId && parseInt(s.hours, 10) > 0);
                if (!validSlots.length) {
                    // eslint-disable-next-line no-console
                    console.error("onSaveAllocation: No valid slots (need resourceId and hours > 0). Current slots:", slots);
                    MessageToast.show("Please assign at least one resource with hours");
                    this._isSavingAllocation = false;
                    return;
                }

                const oODataModel = this._getODataModel();
                const sProjectId = String(projectId).trim();

                // 4) Delete existing allocations for this project (in backend)
                const oAllocListBinding = oODataModel.bindList("/Allocations");
                const aAllocContexts = await oAllocListBinding.requestContexts(0, 500);
                const aExistingForProject = aAllocContexts.filter(function (c) {
                    const o = c.getObject ? c.getObject() : {};
                    return (o.project_ID || o.projectId) === sProjectId;
                });

                for (const oCtx of aExistingForProject) {
                    if (oCtx.delete) {
                        oCtx.delete(BATCH_GROUP);
                    }
                }

                // 5) Create new allocations from the current slots (in backend)
                for (const s of validSlots) {
                    const fRate = parseFloat(s.rateOverride);
                    this._createEntry(oODataModel, "/Allocations", {
                        project_ID: sProjectId,
                        resource_ID: String(s.resourceId).trim(),
                        role: (s.role || "").toString(),
                        hours: parseInt(s.hours, 10) || 0,
                        allocationPercent: parseFloat(s.allocationPercent) || 100,
                        isBillable: s.isBillable !== false,
                        rateOverride: Number.isFinite(fRate) && fRate > 0 ? fRate : null,
                        practiceHeadOverride: Boolean(s.practiceHeadOverride)
                    });
                }

                // 6) Submit the batch, close dialog, and reload data
                await oODataModel.submitBatch(BATCH_GROUP);
                this.byId("CreateAllocationDialog").close();
                MessageToast.show("Allocations Updated");
                await this._loadBackendData();

            } catch (e) {
                MessageBox.error((e && e.message) || "Failed to save allocations");
                // eslint-disable-next-line no-console
                console.error("Error in onSaveAllocation", e);
            } finally {
                this._isSavingAllocation = false;
            }
        },

        // --- WBS Logic ---
        onWbsProjectChange: function () {
            this._computeWbsTasks();
            this._computeTimelineData();
        },

        _computeWbsTasks: function () {
            const oModel = this.getView().getModel();
            const pid = oModel.getProperty("/wbsSelectedProjectId");
            const allTasks = oModel.getProperty("/wbsTasks") || [];

            const filteredTasks = allTasks.filter(t => t.projectId === pid)
                .sort((a, b) => {
                    const phaseA = a.phaseName || "";
                    const phaseB = b.phaseName || "";
                    // Group by exact phase name alphabetically
                    if (phaseA < phaseB) return -1;
                    if (phaseA > phaseB) return 1;
                    // Secondary sort by sequence integer
                    return (a.sequence || 0) - (b.sequence || 0);
                }).map((t, idx) => {
                    t.index = idx + 1;
                    t.startDateEdit = t.startDate ? t.startDate.slice(0, 10) : "";
                    t.endDateEdit = t.endDate ? t.endDate.slice(0, 10) : "";
                    return t;
                });
            oModel.setProperty("/wbsTasksForSelectedProject", filteredTasks);
        },

        calculateEndDate: function (startDateStr, hours) {
            if (!startDateStr || !hours || hours <= 0) return startDateStr;
            const sDate = new Date(startDateStr + 'T00:00:00');
            if (isNaN(sDate.getTime())) return startDateStr;

            const daysNeeded = Math.ceil(hours / 8);
            let currentDays = 0;
            const date = new Date(sDate.getTime());

            if (date.getDay() !== 0 && date.getDay() !== 6) {
                currentDays = 1;
            }

            while (currentDays < daysNeeded) {
                date.setDate(date.getDate() + 1);
                if (date.getDay() !== 0 && date.getDay() !== 6) {
                    currentDays++;
                }
            }

            const y = date.getFullYear();
            const m = String(date.getMonth() + 1).padStart(2, '0');
            const d = String(date.getDate()).padStart(2, '0');
            return `${y}-${m}-${d}`;
        },

        getNextWorkingDay: function (dateStr) {
            if (!dateStr) return '';
            const date = new Date(dateStr + 'T00:00:00');
            if (isNaN(date.getTime())) return '';

            date.setDate(date.getDate() + 1);
            while (date.getDay() === 0 || date.getDay() === 6) {
                date.setDate(date.getDate() + 1);
            }
            const y = date.getFullYear();
            const m = String(date.getMonth() + 1).padStart(2, '0');
            const d = String(date.getDate()).padStart(2, '0');
            return `${y}-${m}-${d}`;
        },

        onAddWbsTask: async function () {
            const oModel = this.getView().getModel();
            const projId = oModel.getProperty("/wbsSelectedProjectId");
            if (!projId) return;

            const projects = oModel.getProperty("/projects") || [];
            const p = projects.find(x => x.id === projId);
            const defaultHours = 8;
            const endDate = p && p.startDate ? this.calculateEndDate(p.startDate, defaultHours) : (p ? p.endDate : '');

            const oODataModel = this._getODataModel();
            try {
                this._createEntry(oODataModel, "/ProjectTasks", {
                    project_ID: projId,
                    phaseName: 'New Phase',
                    name: 'New Task',
                    role: '',
                    resource_ID: null,
                    hours: defaultHours,
                    startDate: this._formatDateForOData(p ? p.startDate : null),
                    endDate: this._formatDateForOData(endDate),
                    status: 'Not Started',
                    sequence: (oModel.getProperty("/wbsTasks") || []).filter(t => t.projectId === projId).length + 1,
                    predecessor_ID: null
                });
                await oODataModel.submitBatch(BATCH_GROUP);
                await this._loadBackendData();
                MessageToast.show("Task added");
            } catch (e) {
                MessageToast.show("Failed to add WBS task");
                console.error("Error adding WBS task", e);
            }
        },

        onDeleteAllWbsTasks: function () {
            const oModel = this.getView().getModel();
            const projId = oModel.getProperty("/wbsSelectedProjectId");

            if (!projId) return;

            sap.m.MessageBox.warning("Are you sure you want to delete ALL tasks for this project? This will permanently wipe them from the database.", {
                title: "Delete All Tasks",
                actions: [sap.m.MessageBox.Action.DELETE, sap.m.MessageBox.Action.CANCEL],
                emphasizedAction: sap.m.MessageBox.Action.CANCEL,
                onClose: async (sAction) => {
                    if (sAction === sap.m.MessageBox.Action.DELETE) {
                        try {
                            const oODataModel = this._getODataModel();
                            const oListBinding = oODataModel.bindList("/ProjectTasks");
                            const aContexts = await oListBinding.requestContexts(0, 5000);

                            let count = 0;
                            aContexts.forEach(c => {
                                const obj = c.getObject ? c.getObject() : {};
                                if (obj.project_ID === projId && c.delete) {
                                    c.delete(BATCH_GROUP);
                                    count++;
                                }
                            });

                            if (count > 0) {
                                await oODataModel.submitBatch(BATCH_GROUP);
                                sap.m.MessageToast.show(`Successfully deleted all ${count} tasks`);
                                await this._loadBackendData();
                            } else {
                                sap.m.MessageToast.show("No tasks found to delete for this project");
                            }
                        } catch (e) {
                            console.error("Error deleting all tasks", e);
                            sap.m.MessageToast.show("Failed to clear tasks from database");
                        }
                    }
                }
            });
        },

        onRemoveWbsTask: function (oEvent) {
            const oContext = oEvent.getSource().getBindingContext();
            const task = oContext.getObject();
            const sId = task.id;
            const sName = task.name || "this task";

            this._pendingDeleteWbsTaskId = sId;
            this.getView().getModel().setProperty("/pendingDeleteWbsTaskName", sName);

            const oView = this.getView();
            if (!this._pDeleteWbsTaskConfirmDialog) {
                this._pDeleteWbsTaskConfirmDialog = this.loadFragment({
                    name: "projectmanagement.view.fragments.DeleteWbsTaskConfirmation"
                }).then(function (oDialog) {
                    oView.addDependent(oDialog);
                    return oDialog;
                });
            }
            this._pDeleteWbsTaskConfirmDialog.then(function (oDialog) {
                oDialog.open();
            });
        },

        onDeleteWbsTaskConfirm: async function () {
            if (this._pDeleteWbsTaskConfirmDialog) {
                this._pDeleteWbsTaskConfirmDialog.then(function (oDialog) {
                    oDialog.close();
                });
            }

            const taskId = this._pendingDeleteWbsTaskId;
            if (!taskId) return;
            this._pendingDeleteWbsTaskId = null;

            const oODataModel = this._getODataModel();
            try {
                const oListBinding = oODataModel.bindList("/ProjectTasks");
                const aContexts = await oListBinding.requestContexts(0, 1000);
                const oTaskCtx = aContexts.find(c => {
                    const o = c.getObject ? c.getObject() : {};
                    return o.ID === taskId;
                });
                if (oTaskCtx && oTaskCtx.delete) {
                    oTaskCtx.delete(BATCH_GROUP);
                }
                await oODataModel.submitBatch(BATCH_GROUP);
                await this._loadBackendData();
                MessageToast.show("Task removed");
            } catch (e) {
                MessageToast.show("Failed to remove WBS task");
                console.error("Error removing WBS task", e);
            }
        },

        onDeleteWbsTaskCancel: function () {
            this._pendingDeleteWbsTaskId = null;
            if (this._pDeleteWbsTaskConfirmDialog) {
                this._pDeleteWbsTaskConfirmDialog.then(function (oDialog) {
                    oDialog.close();
                });
            }
        },

        onUpdateWbsTask: function (oEvent) {
            const oContext = oEvent.getSource().getBindingContext();
            const task = oContext.getObject();
            this._syncWbsTaskToMain(task);
        },

        onUpdateWbsTaskHours: function (oEvent) {
            const oContext = oEvent.getSource().getBindingContext();
            const task = oContext.getObject();
            task.hours = parseFloat(task.hours) || 0;
            task.endDate = this.calculateEndDate(task.startDate, task.hours);
            this._syncWbsTaskToMain(task);
            // Cascade to other tasks with the same resource
            if (task.resourceId) {
                this._recalculateResourceSchedule(task.projectId, task.resourceId);
            }
        },

        onUpdateWbsTaskStartDate: function (oEvent) {
            const oContext = oEvent.getSource().getBindingContext();
            const task = oContext.getObject();
            task.startDate = task.startDateEdit || "";
            task.endDate = this.calculateEndDate(task.startDate, task.hours);
            this._syncWbsTaskToMain(task);
            // Cascade to other tasks with the same resource
            if (task.resourceId) {
                this._recalculateResourceSchedule(task.projectId, task.resourceId);
            }
        },

        onUpdateWbsTaskEndDate: function (oEvent) {
            const oContext = oEvent.getSource().getBindingContext();
            const task = oContext.getObject();
            task.endDate = task.endDateEdit || "";
            task.hours = this.getWorkingHours(task.startDate, task.endDateEdit);
            this._syncWbsTaskToMain(task);
            // Cascade to other tasks with the same resource
            if (task.resourceId) {
                this._recalculateResourceSchedule(task.projectId, task.resourceId);
            }
        },

        onUpdateWbsTaskPredecessor: function (oEvent) {
            const oContext = oEvent.getSource().getBindingContext();
            const task = oContext.getObject();
            this._syncWbsTaskToMain(task);
        },

        onUpdateWbsTaskResource: function (oEvent) {
            const oContext = oEvent.getSource().getBindingContext();
            const task = oContext.getObject();
            const oModel = this.getView().getModel();
            const allTasks = oModel.getProperty("/wbsTasks") || [];

            if (task.resourceId) {
                // Find other tasks with the same resource in the same project
                const otherTasks = allTasks.filter(ot =>
                    ot.projectId === task.projectId &&
                    ot.resourceId === task.resourceId &&
                    ot.id !== task.id &&
                    ot.endDate
                );
                if (otherTasks.length > 0) {
                    const maxEndDate = otherTasks.reduce((max, ot) =>
                        ot.endDate > max ? ot.endDate : max, otherTasks[0].endDate);
                    if (maxEndDate) {
                        const nextStartDate = this.getNextWorkingDay(maxEndDate);
                        if (nextStartDate) {
                            task.startDate = nextStartDate;
                            task.startDateEdit = nextStartDate;
                            task.endDate = this.calculateEndDate(nextStartDate, task.hours);
                            task.endDateEdit = task.endDate;
                        }
                    }
                } else {
                    // Resource has no other tasks in this project; start at project start date
                    const projects = oModel.getProperty("/projects") || [];
                    const p = projects.find(x => x.id === task.projectId);
                    if (p && p.startDate) {
                        task.startDate = p.startDate;
                        task.startDateEdit = p.startDate;
                        task.endDate = this.calculateEndDate(p.startDate, task.hours);
                        task.endDateEdit = task.endDate;
                    }
                }
            }
            this._syncWbsTaskToMain(task);
            if (task.resourceId) {
                this._recalculateResourceSchedule(task.projectId, task.resourceId);
            }
        },

        /**
         * Recalculates dates for all tasks sharing the same resource in a project.
         * Tasks are sorted by start date and chained: each subsequent task starts
         * on the next working day after the previous task ends.
         */
        _recalculateResourceSchedule: function (projectId, resourceId) {
            if (!resourceId) return;
            const oModel = this.getView().getModel();
            const allTasks = oModel.getProperty("/wbsTasks") || [];

            // Get all tasks for this resource in this project
            const resourceTasks = allTasks.filter(t =>
                t.projectId === projectId && t.resourceId === resourceId
            );

            if (resourceTasks.length <= 1) return;

            // Sort by start date (earliest first)
            resourceTasks.sort((a, b) => {
                const aDate = a.startDate || "9999-12-31";
                const bDate = b.startDate || "9999-12-31";
                return aDate.localeCompare(bDate);
            });

            // Chain dates: each subsequent task starts after the previous one ends
            let changed = false;
            for (let i = 1; i < resourceTasks.length; i++) {
                const prevTask = resourceTasks[i - 1];
                const currTask = resourceTasks[i];

                if (prevTask.endDate) {
                    const nextStart = this.getNextWorkingDay(prevTask.endDate);
                    if (nextStart && currTask.startDate !== nextStart) {
                        currTask.startDate = nextStart;
                        currTask.startDateEdit = nextStart;
                        currTask.endDate = this.calculateEndDate(nextStart, currTask.hours || 0);
                        currTask.endDateEdit = currTask.endDate;

                        // Update in allTasks array
                        const idx = allTasks.findIndex(t => t.id === currTask.id);
                        if (idx > -1) {
                            allTasks[idx] = { ...currTask };
                        }
                        // Persist cascaded task to backend
                        this._syncWbsTaskToMain(currTask);
                        changed = true;
                    }
                }
            }

            if (changed) {
                oModel.setProperty("/wbsTasks", allTasks);
                this._computeWbsTasks();
                this._computeTimelineData();
                this._calculateAnalytics();
            }
        },

        _syncWbsTaskToMain: async function (taskData) {
            const oModel = this.getView().getModel();
            const allTasks = oModel.getProperty("/wbsTasks") || [];
            const idx = allTasks.findIndex(t => t.id === taskData.id);
            if (idx > -1) {
                allTasks[idx] = { ...taskData };
                oModel.setProperty("/wbsTasks", allTasks);
                this._computeWbsTasks();
                this._computeTimelineData();
                this._calculateAnalytics();
            }

            // Persist to backend
            const oODataModel = this._getODataModel();
            try {
                const oCtx = oODataModel.bindContext("/ProjectTasks(" + taskData.id + ")").getBoundContext();
                oCtx.setProperty("phaseName", taskData.phaseName || '');
                oCtx.setProperty("name", taskData.name || '');
                oCtx.setProperty("role", taskData.role || '');
                oCtx.setProperty("resource_ID", taskData.resourceId || null);
                oCtx.setProperty("hours", parseInt(taskData.hours) || 0);
                oCtx.setProperty("startDate", this._formatDateForOData(taskData.startDate));
                oCtx.setProperty("endDate", this._formatDateForOData(taskData.endDate));
                oCtx.setProperty("predecessor_ID", taskData.predecessor || null);
                await oODataModel.submitBatch(BATCH_GROUP);
            } catch (e) {
                console.error("Error syncing WBS task to backend", e);
            }
        },

        handleWbsImport: function (oEvent) {
            const file = oEvent.getParameter("files")[0];
            if (!file) return;

            const oModel = this.getView().getModel();
            const projId = oModel.getProperty("/wbsSelectedProjectId");
            if (!projId) {
                MessageToast.show("Please select a project first.");
                return;
            }

            const proj = (oModel.getProperty("/projects") || []).find(p => p.id === projId);

            const reader = new FileReader();
            reader.onload = async (e) => {
                const text = e.target.result;
                const parsedData = this.parseCSV(text);

                if (parsedData.length === 0) {
                    MessageToast.show("CSV is empty or invalid format.");
                    return;
                }

                const oODataModel = this._getODataModel();
                const existingTasks = (oModel.getProperty("/wbsTasks") || []).filter(t => t.projectId === projId);
                let seq = existingTasks.length;

                try {
                    parsedData.forEach((row) => {
                        const phase = row.phase || 'Imported Phase';
                        const taskName = row.task || row['task name'] || 'Imported Task';
                        const hoursStr = row.hours || row['default hours'] || row['hrs'];
                        const hours = parseInt(hoursStr) || 8;
                        const role = row.role || '';

                        let startDate = row['start date'] || row.startdate || row.start;
                        if (!startDate || isNaN(new Date(startDate + 'T00:00:00').getTime())) {
                            startDate = proj ? proj.startDate : '';
                        }

                        seq++;
                        this._createEntry(oODataModel, "/ProjectTasks", {
                            project_ID: projId,
                            phaseName: phase,
                            name: taskName,
                            role: role,
                            resource_ID: null,
                            hours: hours,
                            startDate: this._formatDateForOData(startDate),
                            endDate: this._formatDateForOData(this.calculateEndDate(startDate, hours)),
                            status: 'Not Started',
                            sequence: seq,
                            predecessor_ID: null
                        });
                    });

                    await oODataModel.submitBatch(BATCH_GROUP);
                    MessageToast.show("Successfully imported tasks from CSV.");
                    await this._loadBackendData();
                } catch (err) {
                    MessageToast.show("Failed to import WBS tasks from CSV.");
                    console.error("Error importing WBS from CSV", err);
                }
            };
            reader.readAsText(file);
        },

        onImportCSV: function () {
            // Trigger the hidden FileUploader's file dialog
            var oFileUploader = this.byId("wbsExcelFileUploader");
            if (oFileUploader) {
                // Access the internal file input and click it
                var oDomRef = oFileUploader.getDomRef();
                if (oDomRef) {
                    var oInput = oDomRef.querySelector("input[type='file']");
                    if (oInput) {
                        oInput.click();
                        return;
                    }
                }
                // Fallback: use FeedInput or create a temporary file input
                var oTempInput = document.createElement("input");
                oTempInput.type = "file";
                oTempInput.accept = ".xlsx,.xls,.csv";
                oTempInput.style.display = "none";
                document.body.appendChild(oTempInput);

                var that = this;
                oTempInput.addEventListener("change", function (evt) {
                    var file = evt.target.files[0];
                    if (file) {
                        that._processImportedFile(file);
                    }
                    document.body.removeChild(oTempInput);
                });
                oTempInput.click();
            }
        },

        onImportExcelFile: function (oEvent) {
            var aFiles = oEvent.getParameter("files");
            var file = aFiles && aFiles[0];
            if (!file) return;
            this._processImportedFile(file);
        },

        _loadXLSXLibrary: function () {
            // Dynamically load SheetJS if not already available
            return new Promise(function (resolve, reject) {
                if (window.XLSX) {
                    resolve(window.XLSX);
                    return;
                }
                var script = document.createElement("script");
                script.src = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";
                script.onload = function () {
                    if (window.XLSX) {
                        resolve(window.XLSX);
                    } else {
                        reject(new Error("XLSX library failed to initialize"));
                    }
                };
                script.onerror = function () {
                    reject(new Error("Failed to load XLSX library from CDN"));
                };
                document.head.appendChild(script);
            });
        },

        _processImportedFile: function (file) {
            var oModel = this.getView().getModel();
            var projId = oModel.getProperty("/wbsSelectedProjectId");
            if (!projId) {
                MessageToast.show("Please select a project first.");
                return;
            }

            var that = this;

            this._loadXLSXLibrary().then(function (XLSX) {
                var reader = new FileReader();

                reader.onload = function (e) {
                    try {
                        var data = new Uint8Array(e.target.result);
                        var workbook = XLSX.read(data, { type: "array" });
                        var sheetName = workbook.SheetNames[0];
                        var worksheet = workbook.Sheets[sheetName];
                        var jsonData = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

                        if (!jsonData || jsonData.length === 0) {
                            MessageToast.show("File is empty or has invalid format.");
                            return;
                        }

                        that._importExcelRows(jsonData, projId);
                    } catch (err) {
                        MessageToast.show("Failed to parse file. Please ensure it is a valid Excel/CSV file.");
                        console.error("Error parsing imported file", err);
                    }
                };

                reader.readAsArrayBuffer(file);
            }).catch(function (err) {
                MessageToast.show("Failed to load Excel parsing library.");
                console.error("XLSX library load error", err);
            });
        },

        _findColumnValue: function (row, candidates) {
            // Try to find a column value by checking multiple candidate header names (case-insensitive)
            var keys = Object.keys(row);
            for (var i = 0; i < candidates.length; i++) {
                var candidate = candidates[i].toLowerCase();
                for (var j = 0; j < keys.length; j++) {
                    if (keys[j].toLowerCase().trim() === candidate) {
                        return (row[keys[j]] || "").toString().trim();
                    }
                }
            }
            return "";
        },

        _importExcelRows: async function (jsonData, projId) {
            var oModel = this.getView().getModel();
            var projects = oModel.getProperty("/projects") || [];
            var resources = oModel.getProperty("/resources") || [];
            var proj = projects.find(function (p) { return p.id === projId; });

            if (!proj) {
                MessageToast.show("Selected project not found.");
                return;
            }

            var projectStartDate = proj.startDate || "";
            var oODataModel = this._getODataModel();
            var existingTasks = (oModel.getProperty("/wbsTasks") || []).filter(function (t) { return t.projectId === projId; });
            var seq = existingTasks.length;

            // Track per-resource latest end date for chaining
            var resourceEndDateMap = {};

            // First, build up the end dates from existing tasks for each resource
            existingTasks.forEach(function (t) {
                if (t.resourceId && t.endDate) {
                    if (!resourceEndDateMap[t.resourceId] || t.endDate > resourceEndDateMap[t.resourceId]) {
                        resourceEndDateMap[t.resourceId] = t.endDate;
                    }
                }
            });

            // Parse all rows first to calculate dates correctly with resource chaining
            var parsedTasks = [];
            var that = this;

            jsonData.forEach(function (row) {
                var phaseName = that._findColumnValue(row, ["phase / criticality", "phase/criticality", "phase", "criticality"]);
                var taskName = that._findColumnValue(row, ["task name", "task", "name"]);
                var hoursStr = that._findColumnValue(row, ["hrs", "hours", "hour", "default hours"]);
                var predecessorStr = that._findColumnValue(row, ["predecessor", "predecessors", "pred"]);
                var resourceName = that._findColumnValue(row, ["resource", "resource name", "assigned resource", "resources"]);

                if (!taskName) return; // Skip rows without a task name

                var hours = parseInt(hoursStr) || 8;
                var predecessor = predecessorStr ? predecessorStr.toString().trim() : "";

                // Find matching resource by name (case-insensitive)
                var matchedResource = null;
                if (resourceName) {
                    matchedResource = resources.find(function (r) {
                        return r.name.toLowerCase().trim() === resourceName.toLowerCase().trim();
                    });
                }

                var resourceId = matchedResource ? matchedResource.id : null;

                // Calculate start date based on resource chaining
                var startDate = "";
                if (resourceId && resourceEndDateMap[resourceId]) {
                    // Same resource has a previous task — chain from its end date
                    startDate = that.getNextWorkingDay(resourceEndDateMap[resourceId]);
                } else {
                    // First task for this resource or no resource — use project start date
                    startDate = projectStartDate;
                }

                // Calculate end date based on hours
                var endDate = that.calculateEndDate(startDate, hours);

                // Update the resource end date map for chaining
                if (resourceId) {
                    resourceEndDateMap[resourceId] = endDate;
                }

                seq++;
                parsedTasks.push({
                    projectId: projId,
                    phaseName: phaseName || "Imported Phase",
                    name: taskName,
                    hours: hours,
                    predecessor: predecessor,
                    resourceId: resourceId,
                    startDate: startDate,
                    endDate: endDate,
                    sequence: seq
                });
            });

            if (parsedTasks.length === 0) {
                MessageToast.show("No valid tasks found in the file. Please check column headers.");
                return;
            }

            // Create all tasks in OData backend
            try {
                parsedTasks.forEach(function (task) {
                    // Truncate strings to fit backend schema limits
                    var safeName = (task.name || "").substring(0, 100);
                    var safePhase = (task.phaseName || "").substring(0, 100);
                    var safePredecessor = (task.predecessor || "").substring(0, 100);

                    that._createEntry(oODataModel, "/ProjectTasks", {
                        project_ID: task.projectId,
                        phaseName: safePhase,
                        name: safeName,
                        role: "",
                        resource_ID: task.resourceId,
                        hours: task.hours,
                        startDate: that._formatDateForOData(task.startDate),
                        endDate: that._formatDateForOData(task.endDate),
                        status: "Not Started",
                        sequence: task.sequence,
                        predecessor_ID: safePredecessor || null
                    });
                });

                await oODataModel.submitBatch(BATCH_GROUP);
                MessageToast.show("Successfully imported " + parsedTasks.length + " tasks from file.");
                await this._loadBackendData();
            } catch (err) {
                MessageToast.show("Failed to import tasks from file.");
                console.error("Error importing tasks from Excel", err);
            }
        },

        // --- Timeline & WBS Logic ---
        onUpdateWbsTaskReallocation: async function (oEvent) {
            const oContext = oEvent.getSource().getBindingContext();
            const sTaskId = oContext.getProperty("id");
            const sStatus = oContext.getProperty("status");

            if (sStatus === "Completed") {
                sap.m.MessageBox.error("This task is already marked as 'Completed'. You cannot reallocate a completed task.");
                this._loadBackendData(); // Revert the UI to backend state
                return;
            }

            const newReallocatedToId = oEvent.getParameter("selectedItem") ? oEvent.getParameter("selectedItem").getKey() : null;

            const oODataModel = this._getODataModel();
            const oBoundCtx = oODataModel.bindContext("/ProjectTasks(" + sTaskId + ")").getBoundContext();
            oBoundCtx.setProperty("reallocatedTo_ID", newReallocatedToId || null);

            try {
                await oODataModel.submitBatch(BATCH_GROUP);
                sap.m.MessageToast.show("Task reallocation saved");
                await this._loadBackendData();
            } catch (e) {
                sap.m.MessageToast.show("Failed to assign new reallocation");
                console.error(e);
            }
        },

        onTimelineProjectChange: function () {
            this._computeTimelineData();
        },

        onSetTimelineTasks: function () {
            this.getView().getModel().setProperty("/timelineActiveSection", "tasks");
        },

        onSetTimelineResources: function () {
            this.getView().getModel().setProperty("/timelineActiveSection", "resources");
        },

        _computeTimelineData: function () {
            const oModel = this.getView().getModel();
            const pId = oModel.getProperty("/timelineSelectedProjectId");
            if (!pId) {
                oModel.setProperty("/timelineData", null);
                oModel.setProperty("/timelineResourceData", []);
                return;
            }

            const projects = oModel.getProperty("/projects") || [];
            const proj = projects.find(p => p.id === pId);
            if (!proj) return;

            const allWbsTasks = oModel.getProperty("/wbsTasks") || [];
            const tasks = allWbsTasks
                .filter(t => t.projectId === pId && t.startDate && t.endDate)
                .map(t => {
                    const startTs = this._parseDateToUtcMidnightTimestamp(t.startDate);
                    const endTs = this._parseDateToUtcMidnightTimestamp(t.endDate);
                    return Object.assign({}, t, {
                        _startTs: startTs,
                        _endTs: endTs
                    });
                })
                .filter(t => Number.isFinite(t._startTs) && Number.isFinite(t._endTs) && t._endTs >= t._startTs);

            if (tasks.length === 0) {
                oModel.setProperty("/timelineData", { proj: proj, tasks: [], weeks: [] });
                oModel.setProperty("/timelineResourceData", []);
                return;
            }

            const minTime = Math.min(...tasks.map(t => t._startTs));
            const maxTime = Math.max(...tasks.map(t => t._endTs));

            const pStart = this._parseDateToUtcMidnightTimestamp(proj.startDate);
            const pEnd = this._parseDateToUtcMidnightTimestamp(proj.endDate);
            const startTimestamp = Number.isFinite(pStart) ? Math.min(minTime, pStart) : minTime;
            const endTimestamp = Number.isFinite(pEnd) ? Math.max(maxTime, pEnd) : maxTime;

            // Calculate total days inclusive (e.g., Mar 4 to Mar 5 is 2 days)
            const msPerDay = 1000 * 3600 * 24;
            const totalDurationDays = Math.max(1, Math.floor((endTimestamp - startTimestamp) / msPerDay) + 1);

            const resources = oModel.getProperty("/resources") || [];

            // Build the full list of day timestamps for proper bar alignment
            var timelineDayTimestamps = [];
            {
                var d = new Date(startTimestamp);
                d = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
                var dEnd = new Date(endTimestamp);
                dEnd = new Date(Date.UTC(dEnd.getFullYear(), dEnd.getMonth(), dEnd.getDate()));
                while (d <= dEnd) {
                    timelineDayTimestamps.push(d.getTime());
                    d.setUTCDate(d.getUTCDate() + 1);
                }
            }
            var totalCells = timelineDayTimestamps.length;
            var cellWidthPx = 28;

            var enrichedTasks = tasks.map(function (t) {
                var startDayIndex = Math.floor((t._startTs - startTimestamp) / msPerDay);
                var endDayIndex = Math.floor((t._endTs - startTimestamp) / msPerDay);
                var safeStartDay = Math.max(0, Math.min(totalCells - 1, startDayIndex));
                var safeEndDay = Math.max(safeStartDay, Math.min(totalCells - 1, endDayIndex));
                var daySpan = Math.max(1, (safeEndDay - safeStartDay) + 1);

                var leftPct = totalCells > 0 ? (safeStartDay / totalCells) * 100 : 0;
                var widthPct = totalCells > 0 ? (daySpan / totalCells) * 100 : 100;
                if ((leftPct + widthPct) > 100) {
                    widthPct = Math.max(0, 100 - leftPct);
                }
                var leftPx = safeStartDay * cellWidthPx;
                var widthPx = daySpan * cellWidthPx;

                var res = resources.find(function (r) { return r.id === t.resourceId; });
                var taskForUi = Object.assign({}, t);
                delete taskForUi._startTs;
                delete taskForUi._endTs;
                return Object.assign(taskForUi, {
                    leftPct: Math.max(0, Math.min(100, leftPct)),
                    widthPct: Math.max(0, Math.min(100, widthPct)),
                    leftPx: leftPx,
                    widthPx: widthPx,
                    resourceName: res ? res.name : 'Unassigned'
                });
            });

            const weeks = [];
            const dayLetters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
            // Use UTC to avoid DST shifts creating duplicate/missing days
            let currentDay = new Date(startTimestamp);
            currentDay = new Date(Date.UTC(currentDay.getFullYear(), currentDay.getMonth(), currentDay.getDate()));

            let endDay = new Date(endTimestamp);
            endDay = new Date(Date.UTC(endDay.getFullYear(), endDay.getMonth(), endDay.getDate()));

            let weekIndex = 1;

            if (totalDurationDays > 0) {
                while (currentDay <= endDay) {
                    const days = [];

                    while (currentDay <= endDay) {
                        const dateObj = new Date(currentDay);
                        const dayOfWeek = dateObj.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
                        const dateNum = dateObj.getUTCDate();
                        const monthNum = dateObj.getUTCMonth() + 1;

                        days.push({
                            label: `${String(dateNum).padStart(2, '0')}/${String(monthNum).padStart(2, '0')}`,
                            fullDate: `${dateObj.getUTCMonth() + 1}/${dateNum}/${dateObj.getUTCFullYear()}`,
                            isWeekend: dayOfWeek === 0 || dayOfWeek === 6
                        });

                        // Increment by exactly 24 hours in UTC
                        currentDay.setUTCDate(currentDay.getUTCDate() + 1);

                        // Week ends on Sunday (dayOfWeek === 0) — Mon-to-Sun weeks
                        if (dayOfWeek === 0) {
                            break;
                        }
                    }

                    if (days.length > 0) {
                        weeks.push({
                            label: `Week ${weekIndex}`,
                            days: days,
                            daysCount: days.length
                        });
                        weekIndex++;
                    }
                }
            } else {
                weeks.push({ label: "Week 1", days: [], daysCount: 1 });
            }
            var gridMinWidth = totalCells * 28;
            oModel.setProperty("/timelineData", { proj: proj, tasks: enrichedTasks, weeks: weeks, totalDayCells: totalCells, gridMinWidth: gridMinWidth + 'px' });

            // Compute Resource timeline data
            const map = new Map();
            enrichedTasks.forEach(task => {
                const rId = task.resourceId || 'unassigned';
                if (!map.has(rId)) {
                    map.set(rId, {
                        resourceId: rId,
                        resourceName: task.resourceName,
                        totalHours: 0,
                        tasks: []
                    });
                }
                const group = map.get(rId);
                group.totalHours += task.hours;

                // Position sequentially
                const topPx = (group.tasks.length * 32) + 8;
                group.tasks.push({ ...task, topPx: topPx });
            });

            const rData = Array.from(map.values()).map(r => {
                r.heightPx = (r.tasks.length * 32) + 16;
                return r;
            });

            oModel.setProperty("/timelineResourceData", rData);

            // Set min-width on grid areas after SAPUI5 renders
            setTimeout(function () {
                var gridAreas = document.querySelectorAll('.timelineGridArea');
                gridAreas.forEach(function (area) {
                    area.style.minWidth = gridMinWidth + 'px';
                });
            }, 200);
        },

        formatCurrency: function (value) {
            if (value === null || value === undefined) return "";
            // Changed formatting to include .00 exactly like your images
            return parseFloat(value).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
        },

        formatDate: function (dateStr) {
            if (!dateStr) return "";
            const oDate = new Date(dateStr);
            return DateFormat.getDateInstance({ style: "medium" }).format(oDate);
        },
        onEmployeeResourceChange: function () {
            this.getView().getModel().setProperty("/onBehalfOfId", ""); // Reset on behalf when primary changes
            this._computeEmployeeTasks();
        },

        _computeEmployeeTasks: function () {
            const oModel = this.getView().getModel();
            const resourceId = oModel.getProperty("/employeeSelectedResourceId");
            if (!resourceId) {
                oModel.setProperty("/employeeTasks", []);
                oModel.setProperty("/employeeNonBillableLogs", []);
                oModel.setProperty("/employeeTimeSummary", null);
                this._stopEmployeeTimer();
                return;
            }

            const isAllResources = resourceId === "__ALL__";
            const allTasks = oModel.getProperty("/wbsTasks") || [];
            const allTickets = oModel.getProperty("/tickets") || [];
            const projects = oModel.getProperty("/projects") || [];
            const workLogs = oModel.getProperty("/workLogs") || [];
            const resources = oModel.getProperty("/resources") || [];
            const timeData = this._getTimeTrackingData();

            const wbsEmployeeTasks = allTasks
                .filter(t => isAllResources || t.resourceId === resourceId || t.reallocatedToId === resourceId)
                .map(t => {
                    const proj = projects.find(p => p.id === t.projectId);

                    let reallocationStatusText = "";
                    let isReallocatedToSomeoneElse = false;

                    if (isAllResources) {
                        if (t.reallocatedToId && t.reallocatedToId !== t.resourceId) {
                            const targetRes = resources.find(r => r.id === t.reallocatedToId);
                            reallocationStatusText = "Reallocated To: " + (targetRes ? targetRes.name : "Unknown");
                        }
                    } else if (t.resourceId === resourceId && t.reallocatedToId && t.reallocatedToId !== resourceId) {
                        const targetRes = resources.find(r => r.id === t.reallocatedToId);
                        reallocationStatusText = "Reallocated To: " + (targetRes ? targetRes.name : "Unknown");
                        isReallocatedToSomeoneElse = true;
                    } else if (t.reallocatedToId === resourceId && t.resourceId !== resourceId) {
                        const sourceRes = resources.find(r => r.id === t.resourceId);
                        reallocationStatusText = "Reallocated From: " + (sourceRes ? sourceRes.name : "Unknown");
                    }

                    // Sum previously formally logged hours from database
                    const dbHours = workLogs
                        .filter(wl => wl.task_ID === t.id && (isAllResources || wl.employee_ID === resourceId))
                        .reduce((s, wl) => s + (wl.hours || 0), 0);

                    // Add current unlogged timer time
                    const td = timeData[t.id] || {};
                    const unloggedHours = td.workedHours || 0;
                    const startedAt = td.startedAt || null;

                    let liveHours = dbHours + unloggedHours;
                    if (startedAt && t.status === "Working") {
                        liveHours += (Date.now() - startedAt) / 3600000;
                    }

                    return {
                        ...t,
                        isTicket: false,
                        ticketDescription: "",
                        projectName: proj ? proj.name : "Unknown",
                        reallocationStatusText: reallocationStatusText,
                        isReallocatedToSomeoneElse: isReallocatedToSomeoneElse,
                        workedHours: liveHours,
                        liveWorkedHours: Math.round(liveHours * 100) / 100,
                        elapsedDisplay: this._formatElapsed(liveHours),
                        startedAt: startedAt,
                        progressPercent: t.hours > 0 ? Math.min(100, Math.round((liveHours / t.hours) * 100)) : 0,
                        isOvertime: liveHours > t.hours
                    };
                });

            const ticketEmployeeTasks = allTickets
                .filter(t => isAllResources || t.resourceId === resourceId || t.onBehalfOfId === resourceId)
                .map(t => {
                    const proj = projects.find(p => p.id === t.projectId);
                    let reallocationStatusText = "";

                    if (t.onBehalfOfId && t.onBehalfOfId !== t.resourceId) {
                        const behalfRes = resources.find(r => r.id === t.onBehalfOfId);
                        const ownerRes = resources.find(r => r.id === t.resourceId);
                        if (!isAllResources && t.onBehalfOfId === resourceId && t.resourceId !== resourceId) {
                            reallocationStatusText = "Assigned To: " + (ownerRes ? ownerRes.name : (t.resourceName || "Unassigned"));
                        } else {
                            reallocationStatusText = "On Behalf Of: " + (behalfRes ? behalfRes.name : (t.onBehalfOfName || "Unknown"));
                        }
                    } else if (isAllResources && !t.resourceId && !t.onBehalfOfId) {
                        reallocationStatusText = "Unassigned";
                    }

                    const dbHours = workLogs
                        .filter(wl => wl.ticket_ID === t.id && (isAllResources || wl.employee_ID === resourceId))
                        .reduce((s, wl) => s + (wl.hours || 0), 0);

                    const td = timeData[t.id] || {};
                    const unloggedHours = td.workedHours || 0;
                    const startedAt = td.startedAt || null;
                    const ticketStatus = t.status || "Open";

                    let liveHours = dbHours + unloggedHours;
                    if (startedAt && (ticketStatus === "Working" || ticketStatus === "In Progress")) {
                        liveHours += (Date.now() - startedAt) / 3600000;
                    }

                    const plannedHrs = Number(t.plannedHours) || 0;
                    return {
                        id: t.id,
                        isTicket: true,
                        ticketNo: t.ticketNo || "",
                        ticketDescription: t.ticketNo ? (t.description || "") : "",
                        projectId: t.projectId || "",
                        projectName: proj ? proj.name : (t.projectName || "Unknown"),
                        date: t.date || "",
                        startDate: t.date || "",
                        endDate: t.date || "",
                        phaseName: t.module || "—",
                        name: t.ticketNo || t.description || "Ticket",
                        resourceId: t.resourceId || "",
                        reallocatedToId: t.onBehalfOfId || "",
                        onBehalfOfId: t.onBehalfOfId || "",
                        hours: plannedHrs,
                        status: ticketStatus,
                        reallocationStatusText: reallocationStatusText,
                        isReallocatedToSomeoneElse: false,
                        workedHours: liveHours,
                        liveWorkedHours: Math.round(liveHours * 100) / 100,
                        elapsedDisplay: this._formatElapsed(liveHours),
                        startedAt: startedAt,
                        progressPercent: plannedHrs > 0 ? Math.min(100, Math.round((liveHours / plannedHrs) * 100)) : 0,
                        isOvertime: plannedHrs > 0 && liveHours > plannedHrs
                    };
                });

            // Strictly ticket-based: only show assigned tickets in My Timesheet
            const employeeTasks = [...ticketEmployeeTasks];
            oModel.setProperty("/employeeTasks", employeeTasks);

            const isDoneStatus = (s) => s === "Completed" || s === "Resolved" || s === "Closed";
            const isActiveStatus = (s) => s === "Working" || s === "In Progress";

            // Compute summary
            const totalPlannedHours = employeeTasks.reduce((s, t) => s + (Number(t.hours) || 0), 0);
            const totalWorkedHours = employeeTasks.reduce((s, t) => s + (t.liveWorkedHours || 0), 0);
            const completedCount = employeeTasks.filter(t => isDoneStatus(t.status)).length;
            const inProgressCount = employeeTasks.filter(t => isActiveStatus(t.status)).length;
            const totalCount = employeeTasks.length;

            const nonBillableLogs = workLogs.filter(wl => (isAllResources || wl.employee_ID === resourceId) && wl.isBillable === false);
            const totalNonBillableHours = nonBillableLogs.reduce((s, wl) => s + (wl.hours || 0), 0);
            oModel.setProperty("/employeeNonBillableLogs", nonBillableLogs);

            oModel.setProperty("/employeeTimeSummary", {
                totalPlannedHours: totalPlannedHours,
                totalWorkedDisplay: this._formatElapsed(totalWorkedHours),
                completedCount: completedCount,
                inProgressCount: inProgressCount,
                totalCount: totalCount,
                completionPercent: totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0,
                totalNonBillableHours: totalNonBillableHours
            });

            if (employeeTasks.some(t => isActiveStatus(t.status))) {
                this._startEmployeeTimer();
            } else {
                this._stopEmployeeTimer();
            }

            if (typeof this._computeMyTimesheetPeriod === "function") {
                this._computeMyTimesheetPeriod();
            }
        },

        _formatElapsed: function (hours) {
            if (!hours || hours <= 0) return "0h 0m";
            const h = Math.floor(hours);
            const m = Math.round((hours - h) * 60);
            return h + "h " + m + "m";
        },

        _getTimeTrackingData: function () {
            try { return JSON.parse(localStorage.getItem("employeeTimeTracking") || "{}"); } catch (e) { return {}; }
        },

        _saveTimeTrackingData: function (data) {
            localStorage.setItem("employeeTimeTracking", JSON.stringify(data));
        },

        _startEmployeeTimer: function () {
            if (this._employeeTimerInterval) return;
            const that = this;
            this._employeeTimerInterval = setInterval(function () {
                that._computeEmployeeTasks();
            }, 60000);
        },

        _stopEmployeeTimer: function () {
            if (this._employeeTimerInterval) {
                clearInterval(this._employeeTimerInterval);
                this._employeeTimerInterval = null;
            }
        },

        _updateEmployeeTaskStatus: async function (task, sNewStatus) {
            const now = Date.now();
            const timeData = this._getTimeTrackingData();
            if (!timeData[task.id]) {
                timeData[task.id] = { workedHours: 0, startedAt: null };
            }

            const bIsTicket = Boolean(task.isTicket);
            let sEffectiveStatus = sNewStatus;
            if (bIsTicket) {
                if (sNewStatus === "Working") sEffectiveStatus = "In Progress";
                else if (sNewStatus === "Completed") sEffectiveStatus = "Resolved";
            }

            if (sNewStatus === "Working" || sNewStatus === "In Progress") {
                timeData[task.id].startedAt = now;
            } else if (sNewStatus === "Paused" || sNewStatus === "Completed" || sNewStatus === "Resolved" || sNewStatus === "Closed") {
                if (timeData[task.id].startedAt) {
                    const elapsed = (now - timeData[task.id].startedAt) / 3600000;
                    timeData[task.id].workedHours = (timeData[task.id].workedHours || 0) + elapsed;
                    timeData[task.id].startedAt = null;
                }
            }
            this._saveTimeTrackingData(timeData);

            // Update models
            const oModel = this.getView().getModel();
            const employeeTasks = oModel.getProperty("/employeeTasks") || [];
            const empIdx = employeeTasks.findIndex(t => t.id === task.id);
            if (empIdx > -1) {
                employeeTasks[empIdx].status = sEffectiveStatus;
                oModel.setProperty("/employeeTasks", [...employeeTasks]);
            }

            if (bIsTicket) {
                const allTickets = oModel.getProperty("/tickets") || [];
                const tIdx = allTickets.findIndex(t => t.id === task.id);
                if (tIdx > -1) {
                    allTickets[tIdx].status = sEffectiveStatus;
                    oModel.setProperty("/tickets", [...allTickets]);
                    this._computeTicketsData();
                }
            } else {
                const allTasks = oModel.getProperty("/wbsTasks") || [];
                const mainIdx = allTasks.findIndex(t => t.id === task.id);
                if (mainIdx > -1) {
                    allTasks[mainIdx].status = sEffectiveStatus;
                    oModel.setProperty("/wbsTasks", allTasks);
                }
            }

            const oODataModel = this._getODataModel();
            const sEntityPath = bIsTicket ? ("/Tickets(" + task.id + ")") : ("/ProjectTasks(" + task.id + ")");
            try {
                const oBinding = oODataModel.bindContext(sEntityPath);
                if (typeof oBinding.requestObject === "function") {
                    await oBinding.requestObject();
                }
                const oCtx = oBinding.getBoundContext();
                oCtx.setProperty("status", sEffectiveStatus);
                await oODataModel.submitBatch(BATCH_GROUP);
            } catch (e) {
                console.error("Error updating task/ticket status", e);
            }
            this._computeEmployeeTasks();
            this._computeTimesheetData();
        },



        onEmployeeTaskEditDialog: function (oEvent) {
            const task = Object.assign({}, oEvent.getSource().getBindingContext().getObject());
            const oModel = this.getView().getModel();
            
            const workLogs = oModel.getProperty("/workLogs") || [];
            const selectedEmployeeId = oModel.getProperty("/employeeSelectedResourceId");
            const employeeId = (selectedEmployeeId && selectedEmployeeId !== "__ALL__")
                ? selectedEmployeeId
                : (task.isTicket ? (task.resourceId || task.onBehalfOfId) : (task.reallocatedToId || task.resourceId));

            if (!employeeId) {
                sap.m.MessageToast.show("Please select a resource or assign an employee to this ticket before logging work.");
                return;
            }

            const existingLogs = workLogs.filter(wl =>
                (task.isTicket ? wl.ticket_ID === task.id : wl.task_ID === task.id) &&
                wl.employee_ID === employeeId
            );
            existingLogs.sort((a, b) => new Date(b.date) - new Date(a.date));
            const latestLog = existingLogs[0];

            task.logHours = latestLog ? latestLog.hours : "";
            task.logDescription = latestLog ? latestLog.description : "";
            task.existingLogId = latestLog ? (latestLog.ID || latestLog.id) : null;
            task.resolvedEmployeeId = employeeId;

            this.getView().getModel().setProperty("/editingEmployeeTask", task);
            this._openDialog("EditEmployeeTask");
        },

        onCloseEmployeeTaskEdit: function (oEvent) {
            oEvent.getSource().getParent().close();
        },

        onSaveEmployeeTaskEdit: async function (oEvent) {
            const oModel = this.getView().getModel();
            const editedTask = oModel.getProperty("/editingEmployeeTask");
            
            if (!editedTask.logHours || !editedTask.logDescription) {
                sap.m.MessageToast.show("Please enter hours and description");
                return;
            }

            const sEmployeeId = editedTask.resolvedEmployeeId || oModel.getProperty("/employeeSelectedResourceId");
            if (!sEmployeeId || sEmployeeId === "__ALL__") {
                sap.m.MessageToast.show("Please select a specific employee before logging work");
                return;
            }

            const oODataModel = this._getODataModel();
            try {
                if (editedTask.existingLogId) {
                    const oBinding = oODataModel.bindContext("/WorkLogs(" + editedTask.existingLogId + ")");
                    if (typeof oBinding.requestObject === "function") {
                        await oBinding.requestObject();
                    }
                    const oBoundCtx = oBinding.getBoundContext();
                    oBoundCtx.setProperty("hours", parseFloat(editedTask.logHours) || 0);
                    oBoundCtx.setProperty("description", editedTask.logDescription);
                } else {
                    this._createEntry(oODataModel, "/WorkLogs", {
                        project_ID: editedTask.projectId || null,
                        task_ID: editedTask.isTicket ? null : editedTask.id,
                        ticket_ID: editedTask.isTicket ? editedTask.id : null,
                        activityType: editedTask.isTicket ? "Ticket work" : "Project work",
                        employee_ID: sEmployeeId,
                        date: this._formatDateForOData(new Date()),
                        hours: parseFloat(editedTask.logHours) || 0,
                        isBillable: true,
                        nonBillableType: null,
                        description: editedTask.logDescription
                    });
                }
                await oODataModel.submitBatch(BATCH_GROUP);
                sap.m.MessageToast.show("Work log saved successfully");
                oEvent.getSource().getParent().close();
                await this._loadBackendData();
            } catch (e) {
                console.error("Error saving work log from task edit", e);
                sap.m.MessageToast.show("Failed to save work log");
            }
        },

        onEmployeeTaskStart: function (oEvent) {
            const task = oEvent.getSource().getBindingContext().getObject();
            this._updateEmployeeTaskStatus(task, "Working");
        },

        onEmployeeTaskPause: function (oEvent) {
            const task = oEvent.getSource().getBindingContext().getObject();
            this._updateEmployeeTaskStatus(task, "Paused");
        },

        onEmployeeTaskStop: function (oEvent) {
            const task = oEvent.getSource().getBindingContext().getObject();
            sap.m.MessageBox.confirm("Do you want to log your work?", {
                title: "Log Work",
                actions: [sap.m.MessageBox.Action.YES, sap.m.MessageBox.Action.NO],
                emphasizedAction: sap.m.MessageBox.Action.YES,
                onClose: (sAction) => {
                    if (sAction === sap.m.MessageBox.Action.YES) {
                        this._updateEmployeeTaskStatus(task, "Paused");
                        this._startLogWorkFlow(task);
                    } else {
                        // Just stop timer and keep it Paused instead of completing
                        this._updateEmployeeTaskStatus(task, "Paused");
                    }
                }
            });
        },

        _startLogWorkFlow: function (task) {
            const oModel = this.getView().getModel();

            // Check if there are any unlogged hours in local storage
            const timeData = this._getTimeTrackingData();
            const unloggedHours = (timeData[task.id] && timeData[task.id].workedHours) ? timeData[task.id].workedHours : 0;

            // Format to 2 decimal places if there's unlogged time
            const initialHours = unloggedHours > 0 ? (Math.round(unloggedHours * 100) / 100).toString() : "";

            const today = new Date();
            const todayStr = today.getFullYear() + "-" +
                String(today.getMonth() + 1).padStart(2, '0') + "-" +
                String(today.getDate()).padStart(2, '0');

            const selectedEmpId = oModel.getProperty("/employeeSelectedResourceId");
            const activeEmployeeId = (selectedEmpId && selectedEmpId !== "__ALL__")
                ? selectedEmpId
                : (task.isTicket ? (task.resourceId || task.onBehalfOfId) : (task.reallocatedToId || task.resourceId));
            const resources = oModel.getProperty("/resources") || [];
            const activeEmp = resources.find(r => r.id === activeEmployeeId);

            const allTickets = oModel.getProperty("/tickets") || [];
            oModel.setProperty("/manualTickets", allTickets.filter(t => t.projectId === task.projectId));

            oModel.setProperty("/newWorkLog", {
                taskId: task.isTicket ? null : task.id,
                isTicket: Boolean(task.isTicket),
                itemId: task.id,
                taskName: task.name,
                projectName: task.projectName,
                projectId: task.projectId,
                ticketId: task.isTicket ? task.id : "",
                activityType: task.isTicket ? "Ticket work" : "Project work",
                employeeId: activeEmployeeId,
                employeeName: activeEmp ? activeEmp.name : activeEmployeeId,
                date: todayStr,
                hours: initialHours,
                isBillable: true,
                nonBillableType: "",
                description: ""
            });

            this._openDialog("LogWork");
        },

        onSaveWorkLog: async function () {
            const oModel = this.getView().getModel();
            const wl = oModel.getProperty("/newWorkLog");

            if (!wl.date || !wl.hours || !wl.description || (!wl.isBillable && !wl.nonBillableType)) {
                MessageToast.show("Please fill all required fields");
                return;
            }

            const oODataModel = this._getODataModel();
            try {
                this._createEntry(oODataModel, "/WorkLogs", {
                    project_ID: wl.projectId,
                    task_ID: wl.isTicket ? null : wl.taskId,
                    ticket_ID: wl.isTicket ? (wl.ticketId || wl.itemId) : (wl.ticketId || null),
                    activityType: wl.activityType || (wl.isTicket ? "Ticket work" : "Project work"),
                    employee_ID: wl.employeeId,
                    date: this._formatDateForOData(wl.date),
                    hours: parseFloat(wl.hours) || 0,
                    isBillable: wl.isBillable,
                    nonBillableType: wl.isBillable ? null : wl.nonBillableType,
                    description: wl.description
                });

                await oODataModel.submitBatch(BATCH_GROUP);

                const sTimerKey = wl.itemId || wl.taskId || wl.ticketId;
                const timeData = this._getTimeTrackingData();
                if (sTimerKey && timeData[sTimerKey]) {
                    timeData[sTimerKey].workedHours = 0;
                    this._saveTimeTrackingData(timeData);
                }

                this.byId("LogWorkDialog").close();
                await this._updateEmployeeTaskStatus(
                    { id: sTimerKey, isTicket: Boolean(wl.isTicket) },
                    wl.isTicket ? "Resolved" : "Completed"
                );

                sap.m.MessageToast.show("Work entry logged successfully");
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error((e && e.message) || "Failed to save work log");
                console.error("Error saving work log", e);
            }
        },

        onCloseWorkLogDialog: function () {
            this.byId("LogWorkDialog").close();
        },

        // ============================================================
        // Manual Log Work Logic
        // ============================================================

        onOpenManualLogWork: function () {
            const oModel = this.getView().getModel();
            const resourceId = oModel.getProperty("/employeeSelectedResourceId");

            if (!resourceId || resourceId === "__ALL__") {
                sap.m.MessageToast.show("Please select an employee first");
                return;
            }

            const today = new Date();
            const todayStr = today.getFullYear() + "-" +
                String(today.getMonth() + 1).padStart(2, '0') + "-" +
                String(today.getDate()).padStart(2, '0');

            oModel.setProperty("/newManualWorkLog", {
                employeeId: resourceId,
                projectId: "",
                module: "",
                ticketId: "",
                taskId: "",
                activityType: "Ticket work",
                overtimeReason: "",
                date: todayStr,
                hours: "",
                isBillable: true,
                nonBillableType: "",
                description: ""
            });

            oModel.setProperty("/manualTasks", []);
            oModel.setProperty("/manualTickets", []);

            const allTasks = oModel.getProperty("/wbsTasks") || [];
            const allAllocs = oModel.getProperty("/allocations") || [];
            const allTickets = oModel.getProperty("/tickets") || [];
            const allProjects = oModel.getProperty("/projects") || [];

            const userProjectIds = new Set();
            allTasks.forEach(t => {
                if (t.resourceId === resourceId && t.reallocatedToId && t.reallocatedToId !== resourceId) return;
                if (t.resourceId === resourceId || t.reallocatedToId === resourceId) userProjectIds.add(t.projectId);
            });
            allAllocs.forEach(a => {
                if (a.resourceId === resourceId && a.projectId) userProjectIds.add(a.projectId);
            });
            allTickets.forEach(t => {
                if ((t.resourceId === resourceId || t.onBehalfOfId === resourceId) && t.projectId) userProjectIds.add(t.projectId);
            });

            const manualProjects = allProjects.filter(p => userProjectIds.has(p.id));
            oModel.setProperty("/manualProjects", manualProjects.length ? manualProjects : allProjects);

            this._openDialog("ManualLogWork");
        },

        onManualProjectChange: function (oEvent) {
            const oModel = this.getView().getModel();
            const sProjectId = oEvent.getSource().getSelectedKey();
            const resourceId = oModel.getProperty("/newManualWorkLog/employeeId");

            const allTasks = oModel.getProperty("/wbsTasks") || [];
            const filteredTasks = allTasks.filter(t => {
                if (t.projectId !== sProjectId) return false;
                if (t.resourceId === resourceId && t.reallocatedToId && t.reallocatedToId !== resourceId) return false;
                return t.resourceId === resourceId || t.reallocatedToId === resourceId;
            });

            const allTickets = oModel.getProperty("/tickets") || [];
            const filteredTickets = allTickets.filter(t => t.projectId === sProjectId);

            oModel.setProperty("/manualTasks", filteredTasks);
            oModel.setProperty("/manualTickets", filteredTickets);
            oModel.setProperty("/newManualWorkLog/taskId", "");
            oModel.setProperty("/newManualWorkLog/ticketId", "");
            oModel.setProperty("/newManualWorkLog/module", "");
        },

        onManualTicketChange: function (oEvent) {
            const oModel = this.getView().getModel();
            const sTicketId = oEvent.getSource().getSelectedKey();
            const aTickets = oModel.getProperty("/manualTickets") || [];
            const oTkt = aTickets.find(t => t.id === sTicketId);
            if (oTkt) {
                if (oTkt.module) oModel.setProperty("/newManualWorkLog/module", oTkt.module);
                oModel.setProperty("/newManualWorkLog/activityType", "Ticket work");
            }
        },

        onSaveManualWorkLog: async function () {
            const oModel = this.getView().getModel();
            const wl = oModel.getProperty("/newManualWorkLog");

            if (!wl.date || !wl.hours || !wl.description) {
                sap.m.MessageToast.show("Please fill all required fields");
                return;
            }
            if (wl.isBillable && (!wl.projectId || !wl.ticketId)) {
                sap.m.MessageToast.show("Please select a Project and a Ticket for billable work");
                return;
            }
            if (!wl.isBillable && !wl.nonBillableType) {
                sap.m.MessageToast.show("Please select a Non-Billable Category");
                return;
            }

            const oODataModel = this._getODataModel();
            try {
                this._createEntry(oODataModel, "/WorkLogs", {
                    project_ID: wl.isBillable ? wl.projectId : null,
                    module: wl.isBillable ? (wl.module || null) : null,
                    ticket_ID: wl.isBillable ? (wl.ticketId || null) : null,
                    task_ID: wl.isBillable ? (wl.taskId || null) : null,
                    activityType: wl.isBillable ? (wl.activityType || "Ticket work") : wl.nonBillableType,
                    overtimeReason: wl.overtimeReason || null,
                    employee_ID: wl.employeeId,
                    date: this._formatDateForOData(wl.date),
                    hours: parseFloat(wl.hours) || 0,
                    isBillable: wl.isBillable,
                    nonBillableType: wl.isBillable ? null : wl.nonBillableType,
                    description: wl.description
                });

                await oODataModel.submitBatch(BATCH_GROUP);

                if (wl.isBillable && wl.taskId) {
                    const allTasks = oModel.getProperty("/wbsTasks") || [];
                    const matchedTask = allTasks.find(t => t.id === wl.taskId);
                    if (matchedTask && matchedTask.status !== "Completed") {
                        this._updateEmployeeTaskStatus(matchedTask, "Completed");
                    }

                    const timeData = this._getTimeTrackingData();
                    if (timeData[wl.taskId]) {
                        timeData[wl.taskId].workedHours = 0;
                        timeData[wl.taskId].startedAt = null;
                        this._saveTimeTrackingData(timeData);
                    }
                }

                this.byId("ManualLogWorkDialog").close();
                sap.m.MessageToast.show("Manual work entry logged successfully");
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error((e && e.message) || "Failed to save work log");
                console.error("Error saving manual work log", e);
            }
        },

        onCloseManualWorkLogDialog: function () {
            this.byId("ManualLogWorkDialog").close();
        },

        // ============================================================
        // E-Diary (Timesheet) Logic
        // ============================================================

        _computeTimesheetData: function () {
            const oModel = this.getView().getModel();
            const eDiaryData = oModel.getProperty("/eDiaryView") || [];
            const wbsTasks = oModel.getProperty("/wbsTasks") || [];
            const tickets = oModel.getProperty("/tickets") || [];
            const projects = oModel.getProperty("/projects") || [];
            const resources = oModel.getProperty("/resources") || [];
            const filters = oModel.getProperty("/timesheetFilters") || {};

            let enriched = eDiaryData.map(log => Object.assign({}, log));

            // Strictly ticket-based: exclude WBS-task-only work logs and do not generate WBS task dummy rows
            enriched = enriched.filter(log => !(log.taskId && !log.ticketId));

            // 1. Inject status into existing logs
            enriched.forEach(log => {
                log.reallocationStatusText = "";
                if (!log.taskId && !log.ticketId) {
                    log.status = "None";
                    log.projectName = log.projectName || "NA";
                    log.taskName = "NA";
                } else if (log.ticketId) {
                    const matchedTicket = tickets.find(t => t.id === log.ticketId);
                    log.ticketNo = log.ticketNo || (matchedTicket && matchedTicket.ticketNo) || "";
                    log.ticketCategory = log.ticketCategory || (matchedTicket && matchedTicket.category) || "Incident";
                    log.module = log.module || (matchedTicket && matchedTicket.module) || "";
                    log.taskName = log.ticketNo || log.taskName || "NA";
                    log.status = matchedTicket ? (matchedTicket.status || "Open") : "Open";
                    if (matchedTicket && matchedTicket.onBehalfOfId && matchedTicket.onBehalfOfId !== matchedTicket.resourceId) {
                        const behalfRes = resources.find(r => r.id === matchedTicket.onBehalfOfId);
                        log.reallocationStatusText = "On Behalf Of: " + (behalfRes ? behalfRes.name : (matchedTicket.onBehalfOfName || "Unknown"));
                    }
                } else {
                    const matchedTask = wbsTasks.find(t => t.id === log.taskId);
                    log.status = matchedTask ? matchedTask.status : "Unknown";

                    if (matchedTask) {
                        if (matchedTask.resourceId === log.employeeId && matchedTask.reallocatedToId && matchedTask.reallocatedToId !== log.employeeId) {
                            const targetRes = resources.find(r => r.id === matchedTask.reallocatedToId);
                            log.reallocationStatusText = "Reallocated To: " + (targetRes ? targetRes.name : "Unknown");
                        } else if (matchedTask.reallocatedToId === log.employeeId && matchedTask.resourceId !== log.employeeId) {
                            const sourceRes = resources.find(r => r.id === matchedTask.resourceId);
                            log.reallocationStatusText = "Reallocated From: " + (sourceRes ? sourceRes.name : "Unknown");
                        }
                    }
                }
            });

            // 2. (Hidden — strictly ticket-based project; WBS task dummy rows are omitted)

            // 3. Add rows for imported/allocated Tickets that don't have any WorkLogs yet
            const ticketsWithLogs = new Set(enriched.map(log => log.ticketId).filter(Boolean));
            tickets.forEach(ticket => {
                if (!ticketsWithLogs.has(ticket.id)) {
                    const proj = projects.find(p => p.id === ticket.projectId);
                    const primaryResId = ticket.resourceId || ticket.onBehalfOfId || "";
                    const res = primaryResId ? resources.find(r => r.id === primaryResId) : null;

                    let ticketReallocStr = "";
                    if (ticket.onBehalfOfId && ticket.onBehalfOfId !== ticket.resourceId) {
                        const behalfRes = resources.find(r => r.id === ticket.onBehalfOfId);
                        ticketReallocStr = "On Behalf Of: " + (behalfRes ? behalfRes.name : (ticket.onBehalfOfName || "Unknown"));
                    }

                    enriched.push({
                        id: "dummy_ticket_" + ticket.id,
                        date: ticket.date || "",
                        hours: 0,
                        isBillable: true,
                        nonBillableType: "",
                        description: ticket.description || "",
                        employeeId: primaryResId,
                        employeeName: res ? res.name : (ticket.resourceName || "Unassigned"),
                        taskId: null,
                        ticketId: ticket.id,
                        ticketNo: ticket.ticketNo || "",
                        ticketCategory: ticket.category || "Incident",
                        module: ticket.module || "",
                        taskName: ticket.ticketNo || ticket.description || "",
                        phaseName: ticket.module || "",
                        projectId: ticket.projectId || "",
                        projectName: proj ? proj.name : (ticket.projectName || ticket.projectId || "NA"),
                        status: ticket.status || "Open",
                        approvalStatus: "Draft",
                        reallocationStatusText: ticketReallocStr
                    });
                }
            });

            // Apply filters (using the flattened fields from the view)
            const oAuth = oModel.getProperty("/auth");
            const bIsConsultant = Boolean(oAuth && oAuth.role === "Consultant" && oAuth.userId);
            const projFilter = filters.projectId === "__ALL__" ? "" : filters.projectId;
            const empFilter = bIsConsultant ? oAuth.userId : (filters.employeeId === "__ALL__" ? "" : filters.employeeId);
            const statusFilter = filters.status === "__ALL__" ? "" : filters.status;
            const categoryFilter = (!filters.category || filters.category === "__ALL__") ? "" : filters.category;
            const approvalBasis = filters.approvalBasis || "ALL";
            const startFilter = filters.startDate || "";
            const endFilter = filters.endDate || "";

            if (projFilter === "__NONE__") {
                enriched = enriched.filter(ts => !ts.projectId);
            } else if (projFilter) {
                enriched = enriched.filter(ts => ts.projectId === projFilter);
            }
            if (empFilter) {
                enriched = enriched.filter(ts => ts.employeeId === empFilter);
            }
            if (statusFilter) {
                enriched = enriched.filter(ts => ts.status === statusFilter);
            }
            if (categoryFilter) {
                enriched = enriched.filter(ts => (ts.ticketCategory || "Non-Ticket") === categoryFilter);
            }
            if (approvalBasis === "APPROVED") {
                const approvedSet = new Set(["PMApproved", "Released", "Invoiced"]);
                enriched = enriched.filter(ts => !ts.id.startsWith("dummy_") && approvedSet.has(ts.approvalStatus));
            }
            if (startFilter) {
                enriched = enriched.filter(ts => !ts.date || ts.date >= startFilter);
            }
            if (endFilter) {
                enriched = enriched.filter(ts => !ts.date || ts.date <= endFilter);
            }

            // Sort by date descending
            enriched.sort((a, b) => {
                // Keep the dummy rows (empty date) at the bottom or top depending, sort normal rows descending
                if (!a.date) return 1;
                if (!b.date) return -1;
                return b.date.localeCompare(a.date);
            });

            oModel.setProperty("/timesheetsForDisplay", enriched);

            // Debug: Reporting Data table columns/data check
            console.groupCollapsed("[Reporting Data] Table Data Check");
            console.log("Filters:", filters);
            console.log("Input eDiaryView rows:", eDiaryData.length);
            console.log("Output timesheetsForDisplay rows:", enriched.length);
            console.table(
                enriched.slice(0, 15).map(function (row) {
                    return {
                        Date: row.date || "",
                        Employee: row.employeeName || "",
                        Project: row.projectName || "NA",
                        "Ticket No": row.ticketNo || "",
                        "Ticket Description": row.description || "",
                        Task: row.taskName || "NA",
                        Reallocation: row.reallocationStatusText || "",
                        Status: row.status || "",
                        Hours: row.hours || 0,
                        Billable: row.isBillable ? "Yes" : "No",
                        "NB Category": row.nonBillableType || "",
                        Notes: row.description || ""
                    };
                })
            );
            console.groupEnd();

            // Compute KPIs (only summing actual numbers)
            const totalHours = enriched.reduce((s, ts) => s + (parseFloat(ts.hours) || 0), 0);
            const nonBillableHours = enriched.filter(ts => ts.id && !ts.id.startsWith("dummy_") && !ts.isBillable).reduce((s, ts) => s + (parseFloat(ts.hours) || 0), 0);
            const billableHours = enriched.filter(ts => ts.id && !ts.id.startsWith("dummy_") && ts.isBillable).reduce((s, ts) => s + (parseFloat(ts.hours) || 0), 0);
            const activeEntriesCount = enriched.filter(ts => ts.id && !ts.id.startsWith("dummy_")).length;

            oModel.setProperty("/timesheetSummary", {
                activeEntries: activeEntriesCount,
                totalDisplayedEntries: enriched.length,
                totalHours: Math.round(totalHours * 100) / 100,
                billableHours: Math.round(billableHours * 100) / 100,
                nonBillableHours: Math.round(nonBillableHours * 100) / 100
            });

            // Build Report 2 Pivot Summary (Project x Module x User x Ticket Category Split)
            const realLogs = enriched.filter(ts => ts.id && !ts.id.startsWith("dummy_"));
            const mModuleTotals = {};
            const mPivot = {};
            realLogs.forEach((row) => {
                const pName = row.projectName || "Non-Billable";
                const modName = row.module || (row.isBillable ? "General" : "Non-Billable");
                const modKey = `${pName}::${modName}`;
                const hrs = parseFloat(row.hours) || 0;
                mModuleTotals[modKey] = (mModuleTotals[modKey] || 0) + hrs;

                const pivotKey = `${modKey}::${row.employeeId || row.employeeName}`;
                if (!mPivot[pivotKey]) {
                    mPivot[pivotKey] = {
                        projectName: pName,
                        module: modName,
                        employeeId: row.employeeId,
                        employeeName: row.employeeName,
                        resourcePoolType: row.resourcePoolType || "Dedicated",
                        incidentHours: 0,
                        crHours: 0,
                        eventHours: 0,
                        problemHours: 0,
                        nonTicketHours: 0,
                        totalHours: 0,
                        billableHours: 0,
                        ticketSet: new Set()
                    };
                }
                const entry = mPivot[pivotKey];
                const cat = row.ticketCategory || "Non-Ticket";
                if (cat === "Incident") entry.incidentHours += hrs;
                else if (cat === "Change Request") entry.crHours += hrs;
                else if (cat === "Event Management") entry.eventHours += hrs;
                else if (cat === "Problem Management") entry.problemHours += hrs;
                else entry.nonTicketHours += hrs;

                entry.totalHours += hrs;
                if (row.isBillable) entry.billableHours += hrs;
                if (row.ticketNo) entry.ticketSet.add(row.ticketNo);
            });

            const aReport2Pivot = Object.keys(mPivot).map((k) => {
                const p = mPivot[k];
                const modTotal = mModuleTotals[`${p.projectName}::${p.module}`] || 0;
                return {
                    projectName: p.projectName,
                    module: p.module,
                    employeeName: p.employeeName,
                    resourcePoolType: p.resourcePoolType,
                    incidentHours: Math.round(p.incidentHours * 100) / 100,
                    crHours: Math.round(p.crHours * 100) / 100,
                    eventHours: Math.round(p.eventHours * 100) / 100,
                    problemHours: Math.round(p.problemHours * 100) / 100,
                    nonTicketHours: Math.round(p.nonTicketHours * 100) / 100,
                    totalHours: Math.round(p.totalHours * 100) / 100,
                    billableHours: Math.round(p.billableHours * 100) / 100,
                    distinctTickets: p.ticketSet.size,
                    moduleSharePct: modTotal > 0 ? Math.round((p.totalHours / modTotal) * 100) : 0
                };
            });
            oModel.setProperty("/report2PivotRows", aReport2Pivot);
        },

        onTimesheetFilterChange: function () {
            this._computeTimesheetData();
        },

        onClearTimesheetFilters: function () {
            this.getView().getModel().setProperty("/timesheetFilters", {
                projectId: "", employeeId: "", status: "", category: "__ALL__", approvalBasis: "ALL", startDate: "", endDate: ""
            });
            this._computeTimesheetData();
        },



        onDeleteSingleWorkLog: function (oEvent) {
            const oItem = oEvent.getSource().getBindingContext().getObject();
            if (!oItem.id || oItem.id.startsWith("dummy_")) return;

            sap.m.MessageBox.confirm("Are you sure you want to delete this log entry? This action cannot be undone.", {
                title: "Delete Work Log",
                onClose: async (sAction) => {
                    if (sAction === sap.m.MessageBox.Action.OK) {
                        try {
                            const oODataModel = this._getODataModel();
                            const oListBinding = oODataModel.bindList("/WorkLogs");
                            const aContexts = await oListBinding.requestContexts(0, 5000);
                            const oCtx = aContexts.find(c => {
                                const obj = c.getObject();
                                return obj && (obj.ID === oItem.id || obj.id === oItem.id);
                            });

                            if (oCtx && oCtx.delete) {
                                oCtx.delete(BATCH_GROUP);
                                await oODataModel.submitBatch(BATCH_GROUP);
                                sap.m.MessageToast.show("Work log entry deleted permanently");
                                await this._loadBackendData();
                            }
                        } catch (e) {
                            console.error("Error deleting log", e);
                            sap.m.MessageToast.show("Failed to delete log entry");
                        }
                    }
                }
            });
        },

        onDeleteAllWorkLogs: function () {
            sap.m.MessageBox.warning("WARNING: You are about to permanently delete EVERY single work log in the database. Are you absolutely sure?", {
                title: "Delete ALL Logs",
                actions: [sap.m.MessageBox.Action.DELETE, sap.m.MessageBox.Action.CANCEL],
                emphasizedAction: sap.m.MessageBox.Action.CANCEL,
                onClose: async (sAction) => {
                    if (sAction === sap.m.MessageBox.Action.DELETE) {
                        try {
                            const oODataModel = this._getODataModel();
                            const oListBinding = oODataModel.bindList("/WorkLogs");
                            const aContexts = await oListBinding.requestContexts(0, 5000);

                            let count = 0;
                            aContexts.forEach(c => {
                                if (c && c.delete) {
                                    c.delete(BATCH_GROUP);
                                    count++;
                                }
                            });

                            if (count > 0) {
                                await oODataModel.submitBatch(BATCH_GROUP);
                                sap.m.MessageToast.show(`Successfully deleted all ${count} log entries`);
                                await this._loadBackendData();
                            } else {
                                sap.m.MessageToast.show("No entries to delete");
                            }
                        } catch (e) {
                            console.error("Error deleting all logs", e);
                            sap.m.MessageToast.show("Failed to wipe database entries");
                        }
                    }
                }
            });
        },

        // --- Tickets Allocation Logic ---
        _getSelectedTicketProjectId: function () {
            const oModel = this.getView() && this.getView().getModel();
            const rawProjId = oModel && oModel.getProperty ? oModel.getProperty("/ticketSelectedProjectId") : "";
            const sProjId = typeof rawProjId === "string" ? rawProjId.trim() : "";
            return !sProjId || sProjId === "__ALL__" ? "" : sProjId;
        },

        _getProjectUiControlsMap: function () {
            try {
                const raw = localStorage.getItem("pm_project_ui_controls");
                return raw ? JSON.parse(raw) : {};
            } catch (e) {
                return {};
            }
        },

        _saveProjectUiControls: function (sProjectId, oControls) {
            if (!sProjectId) return;
            try {
                const mAll = this._getProjectUiControlsMap();
                mAll[sProjectId] = oControls;
                localStorage.setItem("pm_project_ui_controls", JSON.stringify(mAll));
            } catch (e) {
                // ignore storage errors
            }
        },

        _getResourceUiMetaMap: function () {
            try {
                const raw = localStorage.getItem("pm_resource_ui_meta");
                return raw ? JSON.parse(raw) : {};
            } catch (e) {
                return {};
            }
        },

        _saveResourceUiMeta: function (sResourceId, oMeta) {
            if (!sResourceId) return;
            try {
                const mAll = this._getResourceUiMetaMap();
                mAll[sResourceId] = oMeta;
                localStorage.setItem("pm_resource_ui_meta", JSON.stringify(mAll));
            } catch (e) {
                // ignore storage errors
            }
        },

        _getItsmUploadMetaMap: function () {
            try {
                const raw = localStorage.getItem("pm_itsm_upload_meta");
                return raw ? JSON.parse(raw) : {};
            } catch (e) {
                return {};
            }
        },

        _recordItsmUploadMeta: function (sProjectId, sProjectName, sFileName, iTicketCount) {
            try {
                const mAll = this._getItsmUploadMetaMap();
                const sKey = sProjectId || "__GLOBAL__";
                const oEntry = {
                    projectId: sProjectId || "",
                    projectName: sProjectName || "All Projects",
                    fileName: sFileName || "ITSM_Tickets_Upload",
                    ticketCount: Number(iTicketCount) || 0,
                    uploadedAt: new Date().toISOString()
                };
                mAll[sKey] = oEntry;
                mAll.__LATEST__ = oEntry;
                localStorage.setItem("pm_itsm_upload_meta", JSON.stringify(mAll));
            } catch (e) {
                // ignore storage errors
            }
        },

        _updateItsmUploadBanner: function () {
            const oModel = this.getView() && this.getView().getModel ? this.getView().getModel() : null;
            if (!oModel || typeof oModel.setProperty !== "function") return;
            const sProjId = this._getSelectedTicketProjectId();
            const mAll = this._getItsmUploadMetaMap();
            const oRec = sProjId ? mAll[sProjId] : mAll.__LATEST__;

            if (!oRec) {
                oModel.setProperty("/itsmUploadBanner", {
                    title: "ITSM Upload Interval:",
                    detail: sProjId
                        ? "No ITSM ticket file uploaded yet for this project. Use Import to sync."
                        : "No ITSM ticket file uploaded yet. Use Import to sync tickets.",
                    statusText: "No Upload Yet",
                    hasUpload: false
                });
                return;
            }

            const oDate = new Date(oRec.uploadedAt);
            const sWhen = isNaN(oDate.getTime())
                ? oRec.uploadedAt
                : oDate.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
            const sScope = oRec.projectName ? ` (${oRec.projectName})` : "";
            oModel.setProperty("/itsmUploadBanner", {
                title: `Last ITSM Upload${sScope}:`,
                detail: `${oRec.fileName} • ${oRec.ticketCount} ticket(s) synced on ${sWhen}`,
                statusText: "Synced",
                hasUpload: true
            });
        },

        _normalizeImportedCategory: function (sRawCategory, sTicketNo) {
            const sCat = String(sRawCategory || "").trim().toLowerCase();
            if (sCat) {
                if (sCat.includes("change") || sCat === "cr" || sCat.startsWith("chg")) return "Change Request";
                if (sCat.includes("event") || sCat === "evt") return "Event Management";
                if (sCat.includes("problem") || sCat === "prb") return "Problem Management";
                if (sCat.includes("incident") || sCat === "inc") return "Incident";
            }
            const sNo = String(sTicketNo || "").trim().toUpperCase();
            if (sNo.startsWith("CR") || sNo.startsWith("CHG")) return "Change Request";
            if (sNo.startsWith("EVT") || sNo.startsWith("EV-")) return "Event Management";
            if (sNo.startsWith("PRB") || sNo.startsWith("PB-")) return "Problem Management";
            return "Incident";
        },

        _computeTicketsData: function () {
            const oModel = this.getView().getModel();
            const aTickets = oModel.getProperty("/tickets") || [];
            const sProjId = this._getSelectedTicketProjectId();
            const sCategory = oModel.getProperty("/ticketSelectedCategory") || "__ALL__";
            const oAuth = oModel.getProperty("/auth");
            const bIsConsultant = Boolean(oAuth && oAuth.role === "Consultant" && oAuth.userId);

            let aFiltered = sProjId
                ? aTickets.filter((t) => t.projectId === sProjId)
                : [...aTickets];

            if (sCategory && sCategory !== "__ALL__") {
                aFiltered = aFiltered.filter((t) => (t.category || "Incident") === sCategory);
            }

            if (bIsConsultant) {
                aFiltered = aFiltered.filter((t) => t.resourceId === oAuth.userId || t.onBehalfOfId === oAuth.userId);
            }

            oModel.setProperty("/ticketsForDisplay", aFiltered);
            this._updateItsmUploadBanner();
        },

        onTicketProjectChange: function () {
            this._computeTicketsData();
        },

        onTicketCategoryChange: function () {
            this._computeTicketsData();
        },

        onClearTicketProjectFilter: function () {
            const oModel = this.getView().getModel();
            oModel.setProperty("/ticketSelectedProjectId", "");
            oModel.setProperty("/ticketSelectedCategory", "__ALL__");
            this._computeTicketsData();
        },

        onOpenAddTicketDialog: function () {
            if (!this._requirePermission("canManageTickets", "Ticket creation is restricted to Module Leads and Project Managers.")) {
                return;
            }
            const oModel = this.getView().getModel();
            const sPreselectedProjectId = this._getSelectedTicketProjectId();
            oModel.setProperty("/newTicket", {
                date: this._formatDateForOData(new Date()),
                category: "Incident",
                severity: "P3",
                slaDueDate: "",
                projectId: sPreselectedProjectId,
                priority: "Medium",
                plannedHours: "",
                status: "Open",
                module: "",
                ticketNo: "",
                description: "",
                resourceId: "",
                onBehalfOfId: ""
            });

            if (!this._pAddTicketDialog) {
                this._pAddTicketDialog = this.loadFragment({
                    name: "projectmanagement.view.fragments.AddTicket"
                }).then(function (oDialog) {
                    this._oAddTicketDialog = oDialog;
                    this.getView().addDependent(this._oAddTicketDialog);
                    return oDialog;
                }.bind(this));
            }
            this._pAddTicketDialog.then(function (oDialog) {
                oDialog.open();
            });
        },

        onCloseAddTicketDialog: function () {
            if (this._oAddTicketDialog) {
                this._oAddTicketDialog.close();
            }
        },

        onSaveTicket: async function () {
            const oModel = this.getView().getModel();
            const oNewTicket = Object.assign({}, oModel.getProperty("/newTicket"));

            if (!oNewTicket.date || !oNewTicket.module || !oNewTicket.ticketNo || !oNewTicket.description || !oNewTicket.resourceId || !oNewTicket.projectId || !oNewTicket.priority) {
                MessageToast.show("Please fill all required fields");
                return;
            }

            try {
                const oODataModel = this._getODataModel();
                const oPayload = {
                    project_ID: oNewTicket.projectId,
                    date: oNewTicket.date,
                    category: oNewTicket.category || "Incident",
                    severity: oNewTicket.severity || "P3",
                    slaDueDate: oNewTicket.slaDueDate || null,
                    module: oNewTicket.module,
                    ticketNo: oNewTicket.ticketNo,
                    description: oNewTicket.description,
                    priority: oNewTicket.priority,
                    plannedHours: parseFloat(oNewTicket.plannedHours) || 0,
                    status: oNewTicket.status || "Open",
                    resource_ID: oNewTicket.resourceId
                };

                this._createEntry(oODataModel, "/Tickets", oPayload);
                await oODataModel.submitBatch(BATCH_GROUP);

                MessageToast.show("Ticket saved successfully");
                this.onCloseAddTicketDialog();
                await this._loadBackendData();
            } catch (e) {
                console.error("Error saving ticket", e);
                MessageToast.show("Failed to save ticket");
            }
        },

        onTicketOnBehalfOfChange: async function(oEvent) {
            const oComboBox = oEvent.getSource();
            const sSelectedKey = oComboBox.getSelectedKey();
            const oContext = oComboBox.getBindingContext();
            const sPath = oContext.getPath();
            
            const oModel = this.getView().getModel();
            const oTicket = oModel.getProperty(sPath);
            const aResources = oModel.getProperty("/resources") || [];
            const res = aResources.find(r => r.id === sSelectedKey);
            
            const sNewOnBehalfName = res ? res.name : "";
            oModel.setProperty(sPath + "/onBehalfOfName", sNewOnBehalfName);

            if (oTicket && oTicket.id) {
                const aAllTickets = oModel.getProperty("/tickets") || [];
                const oMasterTicket = aAllTickets.find(t => t.id === oTicket.id);
                if (oMasterTicket) {
                    oMasterTicket.onBehalfOfId = sSelectedKey || "";
                    oMasterTicket.onBehalfOfName = sNewOnBehalfName;
                }
            }

            if (oTicket && oTicket.id) {
                try {
                    const oODataModel = this._getODataModel();
                    const oBinding = oODataModel.bindContext("/Tickets(" + oTicket.id + ")");
                    await oBinding.requestObject();
                    const oBoundCtx = oBinding.getBoundContext();
                    oBoundCtx.setProperty("onBehalfOf_ID", sSelectedKey || null);
                    await oODataModel.submitBatch(BATCH_GROUP);
                    this._computeTimesheetData();
                    if (oModel.getProperty("/employeeSelectedResourceId")) {
                        this._computeEmployeeTasks();
                    }
                    MessageToast.show("Ticket updated");
                } catch (e) {
                    console.error("Error updating ticket onBehalfOf", e);
                    MessageToast.show("Failed to update ticket");
                }
            }
        },

        onDeleteTicket: async function (oEvent) {
            if (!this._requirePermission("canManageTickets", "Ticket deletion is restricted to Module Leads and Project Managers.")) {
                return;
            }
            const oItem = oEvent.getSource().getParent();
            const sPath = oItem.getBindingContext().getPath();
            const oModel = this.getView().getModel();
            const oTicket = oModel.getProperty(sPath);

            if (!oTicket || !oTicket.id) {
                // Fallback for local-only tickets (e.g. imported but not yet persisted)
                const iIndex = sPath.split("/").pop();
                const aTickets = oModel.getProperty("/tickets");
                aTickets.splice(iIndex, 1);
                oModel.setProperty("/tickets", [...aTickets]);
                oModel.refresh(true);
                return;
            }

            try {
                const oODataModel = this._getODataModel();
                const oBinding = oODataModel.bindContext("/Tickets(" + oTicket.id + ")");
                await oBinding.requestObject();
                const oContext = oBinding.getBoundContext();
                oContext.delete(BATCH_GROUP);
                await oODataModel.submitBatch(BATCH_GROUP);
                MessageToast.show("Ticket deleted");
                await this._loadBackendData();
            } catch (e) {
                console.error("Error deleting ticket", e);
                MessageToast.show("Failed to delete ticket");
            }
        },

        _promptFilePicker: function (sAccept, fnOnFile) {
            const oTempInput = document.createElement("input");
            oTempInput.type = "file";
            oTempInput.accept = sAccept || ".xlsx,.xls,.csv";
            oTempInput.style.display = "none";
            document.body.appendChild(oTempInput);

            oTempInput.addEventListener("change", (evt) => {
                const file = evt.target.files && evt.target.files[0];
                if (file && typeof fnOnFile === "function") {
                    fnOnFile(file);
                }
                if (oTempInput.parentNode) {
                    oTempInput.parentNode.removeChild(oTempInput);
                }
            });
            oTempInput.click();
        },

        onImportTicketsCSV: function () {
            if (!this._requirePermission("canManageTickets", "Ticket import is restricted to Module Leads and Project Managers.")) {
                return;
            }
            const oFileUploader = this.byId("ticketsExcelFileUploader");
            if (oFileUploader) {
                const oDomRef = oFileUploader.getDomRef();
                if (oDomRef) {
                    const oInput = oDomRef.querySelector("input[type='file']");
                    if (oInput) {
                        oInput.value = "";
                        oInput.click();
                        return;
                    }
                }
            }

            this._promptFilePicker(".xlsx,.xls,.csv", (file) => {
                this._processTicketsFile(file);
            });
        },

        onImportTicketsExcelFile: function(oEvent) {
            const oFile = oEvent.getParameter("files") && oEvent.getParameter("files")[0];
            if (!oFile) {
                MessageToast.show("No file selected.");
                return;
            }
            this._processTicketsFile(oFile);
            const oUploader = oEvent.getSource();
            if (oUploader && typeof oUploader.clear === "function") {
                oUploader.clear();
            }
        },

        _parseCSVHeadersAndRows: function (text) {
            const rows = [];
            let current = "";
            let row = [];
            let inQuotes = false;

            for (let i = 0; i < text.length; i++) {
                const ch = text[i];
                const next = text[i + 1];
                if (inQuotes) {
                    if (ch === '"' && next === '"') {
                        current += '"';
                        i++;
                    } else if (ch === '"') {
                        inQuotes = false;
                    } else {
                        current += ch;
                    }
                } else if (ch === '"') {
                    inQuotes = true;
                } else if (ch === ",") {
                    row.push(current.trim());
                    current = "";
                } else if (ch === "\r" && next === "\n") {
                    row.push(current.trim());
                    rows.push(row);
                    row = [];
                    current = "";
                    i++;
                } else if (ch === "\n" || ch === "\r") {
                    row.push(current.trim());
                    rows.push(row);
                    row = [];
                    current = "";
                } else {
                    current += ch;
                }
            }
            if (current.length > 0 || row.length > 0) {
                row.push(current.trim());
                rows.push(row);
            }

            const nonEmptyRows = rows.filter(r => r.some(cell => cell !== ""));
            if (nonEmptyRows.length === 0) return { headers: [], rows: [] };

            const rawHeaders = nonEmptyRows[0];
            const headers = rawHeaders
                .map((h) => String(h || "").trim())
                .filter((h, idx, arr) => h !== "" && arr.indexOf(h) === idx);
            if (nonEmptyRows.length < 2) return { headers: headers, rows: [] };

            const dataRows = nonEmptyRows.slice(1).map(vals => {
                const obj = {};
                rawHeaders.forEach((h, idx) => {
                    if (h) obj[h] = vals[idx] !== undefined ? vals[idx] : "";
                });
                return obj;
            });
            return { headers: headers, rows: dataRows };
        },

        _parseCSVWithQuotes: function (text) {
            return this._parseCSVHeadersAndRows(text).rows;
        },

        _extractSpreadsheetData: function (oFile) {
            const sName = (oFile && oFile.name) || "";
            const isCsv = /\.csv$/i.test(sName);

            return this._loadXLSXLibrary().then((XLSX) => {
                return new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = (e) => {
                        try {
                            const data = new Uint8Array(e.target.result);
                            const workbook = XLSX.read(data, { type: "array" });
                            const firstSheetName = workbook.SheetNames[0];
                            const worksheet = workbook.Sheets[firstSheetName];
                            const aoa = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "" });
                            const headerRow = aoa.find((r) => Array.isArray(r) && r.some((c) => String(c || "").trim() !== "")) || [];
                            const headers = headerRow
                                .map((c) => String(c || "").trim())
                                .filter((h, idx, arr) => h !== "" && arr.indexOf(h) === idx);
                            const rows = XLSX.utils.sheet_to_json(worksheet, { defval: "" });
                            resolve({ fileName: sName, headers: headers, rows: rows || [] });
                        } catch (error) {
                            reject(error);
                        }
                    };
                    reader.onerror = () => reject(reader.error || new Error("File read failed"));
                    reader.readAsArrayBuffer(oFile);
                });
            }).catch((error) => {
                if (!isCsv) {
                    return Promise.reject(error);
                }
                return new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = (e) => {
                        const parsed = this._parseCSVHeadersAndRows(e.target.result || "");
                        resolve({ fileName: sName, headers: parsed.headers, rows: parsed.rows });
                    };
                    reader.onerror = () => reject(reader.error || new Error("CSV read failed"));
                    reader.readAsText(oFile);
                });
            });
        },

        _findColumnRawValue: function (row, candidates) {
            const keys = Object.keys(row || {});
            for (let i = 0; i < candidates.length; i++) {
                const candidate = candidates[i].toLowerCase();
                for (let j = 0; j < keys.length; j++) {
                    if (keys[j].toLowerCase().trim() === candidate) {
                        const val = row[keys[j]];
                        if (val !== undefined && val !== null && String(val).trim() !== "") {
                            return val;
                        }
                    }
                }
            }
            return "";
        },

        _findMappedColumnRawValue: function (row, mappedHeader, fallbackCandidates) {
            if (mappedHeader) {
                const target = String(mappedHeader).trim().toLowerCase();
                const keys = Object.keys(row || {});
                for (let i = 0; i < keys.length; i++) {
                    if (keys[i].trim().toLowerCase() === target) {
                        const val = row[keys[i]];
                        return val !== undefined && val !== null ? val : "";
                    }
                }
            }
            return this._findColumnRawValue(row, fallbackCandidates || []);
        },

        _findMappedColumnString: function (row, mappedHeader, fallbackCandidates) {
            const raw = this._findMappedColumnRawValue(row, mappedHeader, fallbackCandidates);
            return raw !== undefined && raw !== null ? String(raw).trim() : "";
        },

        _hasAnyColumnKey: function (row, candidates) {
            const keys = Object.keys(row || {}).map((k) => k.trim().toLowerCase());
            return (candidates || []).some((c) => keys.includes(c.toLowerCase()));
        },

        _normalizeImportedPriority: function (rawPriority) {
            const s = String(rawPriority || "").trim().toLowerCase();
            if (!s) return "Medium";
            if (s.includes("high") || s.includes("critical") || s.includes("urgent") || /^1\b/.test(s) || s === "p1") {
                return "High";
            }
            if (s.includes("low") || s.includes("minor") || /^[34]\b/.test(s) || s === "p3" || s === "p4") {
                return "Low";
            }
            return "Medium";
        },

        _resolveMatchingResource: function (rawResourceStr, aResources) {
            const s = String(rawResourceStr || "").trim();
            if (!s) return null;
            const lower = s.toLowerCase();
            const stripped = s.replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
            return (aResources || []).find((r) =>
                (r.id && r.id.toLowerCase() === lower) ||
                (r.name && (r.name.toLowerCase() === lower || r.name.toLowerCase() === stripped))
            ) || null;
        },

        _parseImportedTicketDate: function (rawVal) {
            if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
                const y = rawVal.getFullYear();
                const m = String(rawVal.getMonth() + 1).padStart(2, "0");
                const d = String(rawVal.getDate()).padStart(2, "0");
                return `${y}-${m}-${d}`;
            }
            if (typeof rawVal === "number" && Number.isFinite(rawVal) && rawVal > 1) {
                const utcMs = Math.round((rawVal - 25569) * 86400 * 1000);
                const dt = new Date(utcMs);
                if (!isNaN(dt.getTime())) {
                    return dt.toISOString().slice(0, 10);
                }
            }
            if (typeof rawVal === "string") {
                let s = rawVal.trim();
                if (!s) return this._formatDateForOData(new Date());

                // Excel serial exported/converted to numeric string
                if (/^\d+(\.\d+)?$/.test(s)) {
                    const serial = parseFloat(s);
                    if (serial > 1 && serial < 100000) {
                        const utcMs = Math.round((serial - 25569) * 86400 * 1000);
                        const dt = new Date(utcMs);
                        if (!isNaN(dt.getTime())) {
                            return dt.toISOString().slice(0, 10);
                        }
                    }
                }

                // Strip trailing timestamp if present (e.g. "18.03.2026 10:30:00" or ISO "2026-03-18T10:30:00Z")
                s = s.replace(/[T ]\d{1,2}:\d{2}(:\d{2})?(\.\d+)?(\s*(AM|PM|Z))?$/i, "").trim();

                const ymd = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
                if (ymd) {
                    return `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`;
                }

                const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
                if (dmy) {
                    const first = parseInt(dmy[1], 10);
                    const second = parseInt(dmy[2], 10);
                    // Prefer DD/MM/YYYY or DD.MM.YYYY unless second part > 12 (MM/DD/YYYY)
                    const month = second > 12 ? first : second;
                    const day = second > 12 ? second : first;
                    return `${dmy[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                }

                const parsed = new Date(s);
                if (!isNaN(parsed.getTime())) {
                    return parsed.toISOString().slice(0, 10);
                }
            }
            return this._formatDateForOData(new Date());
        },

        _findProjectsMatchingHeaders: function (aHeaders, aProjects) {
            const lowerHeaderSet = new Set((aHeaders || []).map((h) => String(h || "").trim().toLowerCase()));
            const coreKeys = ["ticketNo", "description", "date", "module", "resource", "priority", "status", "plannedHours"];
            const scored = [];

            (aProjects || []).forEach((p) => {
                const parsedMap = this._parseTicketMapping(p.ticketMapping);
                let hits = 0;
                coreKeys.forEach((k) => {
                    const mappedHeader = parsedMap.mapping[k];
                    if (mappedHeader && lowerHeaderSet.has(mappedHeader.trim().toLowerCase())) {
                        hits++;
                    }
                });
                if (hits > 0) {
                    scored.push({ project: p, ticketMapping: parsedMap, score: hits });
                }
            });

            scored.sort((a, b) => b.score - a.score);
            return scored;
        },

        _refreshImportDialogProjectMappingState: function (sProjectId) {
            const oModel = this.getView().getModel();
            const aProjects = oModel.getProperty("/projects") || [];
            const oProj = aProjects.find((p) => p.id === sProjectId);
            const oMappingState = this._buildMappingPreviewState(oProj && oProj.ticketMapping);

            let sStatusText = "No custom ticket mapping saved for this project — standard headers will be used unless you configure one.";
            if (oMappingState.ticketMappingPreviewItems.length > 0) {
                sStatusText = `Saved mapping (${oMappingState.ticketMappingPreviewItems.length} fields) will translate your Excel headers for this project.`;
            }

            oModel.setProperty("/ticketImportDialog/selectedProjectId", sProjectId || "");
            oModel.setProperty("/ticketImportDialog/mappingStatusText", sStatusText);
            oModel.setProperty("/ticketImportDialog/previewItems", oMappingState.ticketMappingPreviewItems);
        },

        _openSelectImportProjectDialog: function (sFileName, aHeaders, aRows, aMatchedEntries) {
            const oModel = this.getView().getModel();
            const aProjects = oModel.getProperty("/projects") || [];
            if (aProjects.length === 0) {
                MessageToast.show("Please create a project first before importing tickets.");
                return;
            }

            const mMatchedById = {};
            (aMatchedEntries || []).forEach((m) => { mMatchedById[m.project.id] = m; });

            const aProjectOptions = aProjects.map((p) => {
                const bHasMap = this._buildMappingPreviewState(p.ticketMapping).ticketMappingPreviewItems.length > 0;
                const sMatchTag = mMatchedById[p.id] ? " [Headers Matched]" : (bHasMap ? " [Mapping Configured]" : "");
                return { id: p.id, label: `${p.id} - ${p.name}${sMatchTag}` };
            });

            const sActiveTabProjId = this._getSelectedTicketProjectId();
            const sDefaultProjId = (sActiveTabProjId && aProjects.some((p) => p.id === sActiveTabProjId) ? sActiveTabProjId : "")
                || (aMatchedEntries && aMatchedEntries[0] && aMatchedEntries[0].project.id)
                || aProjects[0].id;

            let sHelper = "Select which project should receive these imported tickets.";
            if (aMatchedEntries && aMatchedEntries.length > 1) {
                sHelper = "Multiple projects match these Excel headers. Select the target project to apply its mapping.";
            } else if (!aMatchedEntries || aMatchedEntries.length === 0) {
                sHelper = "No project mapping matched these headers automatically. Choose a target project and configure its column mapping if needed.";
            }

            oModel.setProperty("/ticketImportDialog", {
                fileName: sFileName || "tickets.xlsx",
                rowCount: (aRows || []).length,
                helperText: sHelper,
                selectedProjectId: sDefaultProjId,
                mappingStatusText: "",
                previewItems: [],
                projectOptions: aProjectOptions,
                headers: aHeaders || [],
                rows: aRows || []
            });
            this._refreshImportDialogProjectMappingState(sDefaultProjId);
            this._openDialog("SelectImportProject");
        },

        onImportTargetProjectChange: function (oEvent) {
            const sProjId = oEvent.getParameter("selectedItem") && oEvent.getParameter("selectedItem").getKey();
            this._refreshImportDialogProjectMappingState(sProjId);
        },

        onConfigureMappingFromImportDialog: function () {
            const oModel = this.getView().getModel();
            const oImportDlg = oModel.getProperty("/ticketImportDialog") || {};
            const sProjId = oImportDlg.selectedProjectId;
            if (!sProjId) {
                MessageToast.show("Select a target project first.");
                return;
            }
            const aProjects = oModel.getProperty("/projects") || [];
            const oProj = aProjects.find((p) => p.id === sProjId);
            const oExisting = this._parseTicketMapping(oProj && oProj.ticketMapping);
            const aHeaders = oImportDlg.headers || [];

            const mInitial = createEmptyTicketMappingFields();
            TICKET_MAPPING_FIELDS.forEach((f) => {
                const prev = oExisting.mapping[f.key];
                if (prev && aHeaders.includes(prev)) {
                    mInitial[f.key] = prev;
                }
            });

            this._openTicketMappingDialog(oImportDlg.fileName, aHeaders, mInitial, "import", sProjId);
        },

        onCloseSelectImportProjectDialog: function () {
            const oDialog = this.byId("SelectImportProjectDialog");
            if (oDialog) {
                oDialog.close();
            }
        },

        onConfirmImportTicketsToProject: async function () {
            const oModel = this.getView().getModel();
            const oImportDlg = oModel.getProperty("/ticketImportDialog") || {};
            const sProjId = oImportDlg.selectedProjectId;
            if (!sProjId) {
                MessageToast.show("Please select a target project.");
                return;
            }
            const aProjects = oModel.getProperty("/projects") || [];
            const oProj = aProjects.find((p) => p.id === sProjId);
            const oMapping = oProj ? oProj.ticketMapping : null;

            this.onCloseSelectImportProjectDialog();
            this._lastTicketImportFileName = oImportDlg.fileName || "ITSM_Tickets_Upload";
            await this._reviewOrProcessImportedTickets(oImportDlg.rows || [], sProjId, oMapping);
        },

        _handleImportedTicketsSpreadsheet: async function (oParsed) {
            if (!oParsed || !oParsed.rows || oParsed.rows.length === 0) {
                MessageToast.show("The file is empty or could not be parsed.");
                return;
            }
            this._lastTicketImportFileName = oParsed.fileName || "ITSM_Tickets_Upload";

            const oModel = this.getView().getModel();
            const aProjects = oModel.getProperty("/projects") || [];
            const aRows = oParsed.rows;
            const aHeaders = oParsed.headers && oParsed.headers.length > 0
                ? oParsed.headers
                : Object.keys(aRows[0] || {});

            const sActiveTabProjId = this._getSelectedTicketProjectId();
            const bHasExplicitProject = aRows.some((r) =>
                this._findColumnValue(r, ["project name", "project", "project id", "project_id", "projectname"]) !== ""
            );
            if (bHasExplicitProject) {
                await this._reviewOrProcessImportedTickets(aRows, sActiveTabProjId || undefined);
                return;
            }

            const aMatched = this._findProjectsMatchingHeaders(aHeaders, aProjects);
            if (aMatched.length === 1 && (!sActiveTabProjId || aMatched[0].project.id === sActiveTabProjId)) {
                await this._reviewOrProcessImportedTickets(aRows, aMatched[0].project.id, aMatched[0].ticketMapping);
                return;
            }

            this._openSelectImportProjectDialog(oParsed.fileName, aHeaders, aRows, aMatched);
        },

        _processTicketsFile: function (oFile) {
            this._extractSpreadsheetData(oFile).then((oParsed) => {
                return this._handleImportedTicketsSpreadsheet(oParsed);
            }).catch((error) => {
                MessageBox.error("Error reading file. Ensure it's a valid Excel or CSV file.");
                console.error("Ticket import parse error", error);
            });
        },

        _buildTicketImportPlan: function (dataArray, sDefaultProjectId, oExplicitMapping) {
            const oModel = this.getView().getModel();
            const aProjects = oModel.getProperty("/projects") || [];
            const aResources = oModel.getProperty("/resources") || [];
            const oDefaultProj = sDefaultProjectId ? aProjects.find((p) => p.id === sDefaultProjectId) : null;
            const oExplicitParsed = oExplicitMapping ? this._parseTicketMapping(oExplicitMapping) : null;

            const mExistingRolesByProject = {};
            aProjects.forEach((p) => {
                const roleSet = new Set();
                (p.requiredRoles || []).forEach((r) => {
                    const roleName = (r && typeof r === "object" ? r.role : r) || "";
                    const norm = String(roleName).trim().toLowerCase();
                    if (norm) {
                        roleSet.add(norm);
                    }
                });
                mExistingRolesByProject[p.id] = roleSet;
            });

            const aItems = [];
            const mNewModules = new Map();
            const mUnmatchedResources = new Map();

            const trackUnmatched = (rawStr, matchObj, seenInRow) => {
                const clean = String(rawStr || "").trim();
                if (!clean || matchObj) {
                    return "";
                }
                const norm = clean.toLowerCase();
                if (!mUnmatchedResources.has(norm)) {
                    mUnmatchedResources.set(norm, {
                        normKey: norm,
                        rawName: clean,
                        ticketCount: 0,
                        mappedResourceId: "",
                        comboValue: ""
                    });
                }
                if (!seenInRow.has(norm)) {
                    mUnmatchedResources.get(norm).ticketCount += 1;
                    seenInRow.add(norm);
                }
                return norm;
            };

            (dataArray || []).forEach((row) => {
                const projectStr = this._findColumnValue(row, ["project name", "project", "project id", "project_id", "projectname"]);
                const projMatch = projectStr
                    ? aProjects.find((p) =>
                        (p.id && p.id.toLowerCase() === projectStr.toLowerCase()) ||
                        (p.name && p.name.toLowerCase() === projectStr.toLowerCase()))
                    : oDefaultProj;

                const oActiveMapping = oExplicitParsed
                    || (projMatch && projMatch.ticketMapping ? this._parseTicketMapping(projMatch.ticketMapping) : null);
                const mMap = (oActiveMapping && oActiveMapping.mapping) || {};

                const dateRaw = this._findMappedColumnRawValue(row, mMap.date, ["date", "ticket date", "created date", "logged date"]);
                const module = this._findMappedColumnString(row, mMap.module, ["module", "module name", "roles", "role", "area"]);
                const categoryRaw = this._findMappedColumnString(row, mMap.category, ["ticket category", "ticket type", "type", "in type", "issue type", "classification"]);
                const ticketNo = this._findMappedColumnString(row, mMap.ticketNo, ["ticket no / ref", "ticket no/ref", "ticket no", "ticket ref", "ticketno", "ticket number", "ticket #", "ticket", "ref", "reference"]);
                const desc = this._findMappedColumnString(row, mMap.description, ["description", "ticket description", "desc", "summary", "details"]);
                const priorityRaw = this._findMappedColumnString(row, mMap.priority, ["priority", "prio", "severity"]);
                const resourceStr = this._findMappedColumnString(row, mMap.resource, ["resource", "resource name", "assigned resource", "assigned to", "assign", "employee", "assignee"]);
                const onBehalfStr = this._findMappedColumnString(row, mMap.onBehalfOf, ["on behalf of", "onbehalfof", "on behalf", "behalf of", "behalf"]);
                const plannedHoursRaw = this._findMappedColumnRawValue(row, mMap.plannedHours, ["planned hours", "planned hrs", "est hours", "estimated hours"]);
                const statusStr = this._findMappedColumnString(row, mMap.status, ["status", "ticket status"]);

                if (!ticketNo && !desc) {
                    return;
                }

                const resMatch = this._resolveMatchingResource(resourceStr, aResources);
                const behalfMatch = this._resolveMatchingResource(onBehalfStr, aResources);
                const priority = this._normalizeImportedPriority(priorityRaw);
                const cleanModule = String(module || "").trim().substring(0, 100);
                const targetProj = projMatch || oDefaultProj;

                const oPayload = {
                    project_ID: targetProj ? targetProj.id : (sDefaultProjectId || null),
                    date: this._parseImportedTicketDate(dateRaw),
                    module: cleanModule,
                    ticketNo: String(ticketNo || "").substring(0, 50),
                    description: String(desc || "").substring(0, 500),
                    priority: priority,
                    resource_ID: resMatch ? resMatch.id : null,
                    onBehalfOf_ID: behalfMatch ? behalfMatch.id : null
                };

                if (mMap.category || this._hasAnyColumnKey(row, ["ticket category", "ticket type", "type", "in type", "issue type", "classification"])) {
                    oPayload.category = this._normalizeImportedCategory(categoryRaw, ticketNo);
                }
                if (mMap.plannedHours || this._hasAnyColumnKey(row, ["planned hours", "planned hrs", "est hours", "estimated hours"])) {
                    const parsedHours = parseFloat(String(plannedHoursRaw || "0").replace(/[^0-9.\-]/g, ""));
                    oPayload.plannedHours = Number.isFinite(parsedHours) && parsedHours >= 0 ? parsedHours : 0;
                }
                if (mMap.status || this._hasAnyColumnKey(row, ["status", "ticket status"])) {
                    oPayload.status = String(statusStr || "Open").substring(0, 40);
                }

                if (targetProj && cleanModule) {
                    const normMod = cleanModule.toLowerCase();
                    const existingSet = mExistingRolesByProject[targetProj.id] || new Set();
                    if (!existingSet.has(normMod)) {
                        const modKey = targetProj.id + "::" + normMod;
                        if (!mNewModules.has(modKey)) {
                            mNewModules.set(modKey, {
                                key: modKey,
                                projectId: targetProj.id,
                                projectName: targetProj.name || targetProj.id,
                                module: cleanModule,
                                ticketCount: 0,
                                selected: true
                            });
                        }
                        mNewModules.get(modKey).ticketCount += 1;
                    }
                }

                const seenInRow = new Set();
                const rawResourceNorm = trackUnmatched(resourceStr, resMatch, seenInRow);
                const rawOnBehalfNorm = trackUnmatched(onBehalfStr, behalfMatch, seenInRow);

                aItems.push({
                    payload: oPayload,
                    rawResourceNorm: rawResourceNorm,
                    rawOnBehalfNorm: rawOnBehalfNorm
                });
            });

            return {
                items: aItems,
                defaultProject: oDefaultProj,
                newModules: Array.from(mNewModules.values()),
                unmatchedResources: Array.from(mUnmatchedResources.values())
            };
        },

        _reviewOrProcessImportedTickets: async function (dataArray, sDefaultProjectId, oExplicitMapping) {
            const oPlan = this._buildTicketImportPlan(dataArray, sDefaultProjectId, oExplicitMapping);
            if (oPlan.items.length === 0) {
                MessageToast.show("No valid tickets found in the file. Please check column headers or project ticket mapping.");
                return;
            }

            const bNeedsReview = oPlan.newModules.length > 0 || oPlan.unmatchedResources.length > 0;
            const bCanShowDialog = typeof this.loadFragment === "function";
            if (bNeedsReview && bCanShowDialog) {
                this._openTicketImportReviewDialog(oPlan);
                return;
            }

            await this._executeTicketImportPlan(oPlan);
        },

        _openTicketImportReviewDialog: function (oPlan) {
            const oModel = this.getView().getModel();
            const aResources = oModel.getProperty("/resources") || [];
            const aEmployeeOptions = [
                { id: "__BLANK__", label: "— Keep Blank (Unassigned) —" },
                ...aResources.map((r) => ({
                    id: r.id,
                    label: r.roles && r.roles.length > 0
                        ? `${r.name} (${r.id} • ${r.roles.join(", ")})`
                        : `${r.name} (${r.id})`
                }))
            ];

            const bMultiProjectModules = new Set(oPlan.newModules.map((m) => m.projectId)).size > 1;
            const sProjLabel = oPlan.defaultProject ? ` into ${oPlan.defaultProject.name}` : "";

            this._pendingTicketImportPlan = oPlan;
            oModel.setProperty("/ticketImportReviewDialog", {
                summaryTitle: `${oPlan.items.length} ticket(s) ready to import${sProjLabel}`,
                hasNewModules: oPlan.newModules.length > 0,
                multiProjectModules: bMultiProjectModules,
                addModulesDecision: "add",
                newModules: oPlan.newModules.map((m) => Object.assign({}, m)),
                hasUnmatchedResources: oPlan.unmatchedResources.length > 0,
                unmatchedResources: oPlan.unmatchedResources.map((u) => Object.assign({}, u)),
                employeeOptions: aEmployeeOptions
            });

            this._openDialog("TicketImportReview");
        },

        onUnmatchedTicketResourceChange: function (oEvent) {
            const oCombo = oEvent.getSource();
            const sSelectedKey = oCombo.getSelectedKey();
            const sValue = (oCombo.getValue() || "").trim();
            const oCtx = oCombo.getBindingContext();
            const oModel = this.getView().getModel();
            const sPath = oCtx && oCtx.getPath();

            if (sSelectedKey === "__BLANK__" || !sValue) {
                if (sPath) {
                    oModel.setProperty(sPath + "/mappedResourceId", "");
                    oModel.setProperty(sPath + "/comboValue", "");
                }
                if (typeof oCombo.setSelectedKey === "function") oCombo.setSelectedKey("");
                if (typeof oCombo.setValue === "function") oCombo.setValue("");
                if (typeof oCombo.setValueState === "function") oCombo.setValueState("None");
                return;
            }

            if (sSelectedKey) {
                if (typeof oCombo.setValueState === "function") oCombo.setValueState("None");
                return;
            }

            const aResources = oModel.getProperty("/resources") || [];
            const oMatched = this._resolveMatchingResource(sValue, aResources);
            if (oMatched) {
                if (sPath) {
                    oModel.setProperty(sPath + "/mappedResourceId", oMatched.id);
                }
                if (typeof oCombo.setSelectedKey === "function") oCombo.setSelectedKey(oMatched.id);
                if (typeof oCombo.setValueState === "function") oCombo.setValueState("None");
            } else if (typeof oCombo.setValueState === "function") {
                oCombo.setValueState("Warning");
                oCombo.setValueStateText("Select an existing employee from the list or clear to keep blank.");
            }
        },

        onCloseTicketImportReviewDialog: function () {
            this._pendingTicketImportPlan = null;
            const oDialog = this.byId && this.byId("TicketImportReviewDialog");
            if (oDialog) {
                oDialog.close();
            }
        },

        onConfirmTicketImportReview: async function () {
            const oPlan = this._pendingTicketImportPlan;
            if (!oPlan) {
                this.onCloseTicketImportReviewDialog();
                return;
            }

            const oModel = this.getView().getModel();
            const oReview = oModel.getProperty("/ticketImportReviewDialog") || {};
            const aResources = oModel.getProperty("/resources") || [];
            const mResourceOverrides = {};

            const aUnmatched = oReview.unmatchedResources || [];
            for (let i = 0; i < aUnmatched.length; i++) {
                const u = aUnmatched[i];
                const sMappedId = (u.mappedResourceId || "").trim();
                const sTyped = (u.comboValue || "").trim();

                if (sMappedId && sMappedId !== "__BLANK__") {
                    mResourceOverrides[u.normKey] = sMappedId;
                } else if (!sTyped || sTyped === "— Keep Blank (Unassigned) —") {
                    mResourceOverrides[u.normKey] = null;
                } else {
                    const oFallbackMatch = this._resolveMatchingResource(sTyped, aResources);
                    if (oFallbackMatch) {
                        mResourceOverrides[u.normKey] = oFallbackMatch.id;
                    } else {
                        MessageToast.show(`Please select an existing employee for "${u.rawName}" or clear the field to keep it blank.`);
                        return;
                    }
                }
            }

            const aModulesToAdd = oReview.addModulesDecision === "add"
                ? (oReview.newModules || []).filter((m) => m.selected && m.projectId && m.module)
                : [];

            this.onCloseTicketImportReviewDialog();
            await this._executeTicketImportPlan(oPlan, {
                modulesToAdd: aModulesToAdd,
                resourceOverrides: mResourceOverrides
            });
        },

        _executeTicketImportPlan: async function (oPlan, oOptions) {
            if (!oPlan || !oPlan.items || oPlan.items.length === 0) {
                MessageToast.show("No valid tickets found in the file. Please check column headers or project ticket mapping.");
                return;
            }

            const oModel = this.getView().getModel();
            const aProjects = oModel.getProperty("/projects") || [];
            const oODataModel = this._getODataModel();
            const aModulesToAdd = (oOptions && oOptions.modulesToAdd) || [];
            const mResourceOverrides = (oOptions && oOptions.resourceOverrides) || {};

            let iAddedModulesCount = 0;
            const aAddedRoleNames = [];

            if (aModulesToAdd.length > 0) {
                const seenProjModule = new Set();
                aModulesToAdd.forEach((m) => {
                    const oProj = aProjects.find((p) => p.id === m.projectId);
                    const bAlreadyOnProj = oProj && (oProj.requiredRoles || []).some(
                        (r) => String((r && r.role) || "").trim().toLowerCase() === String(m.module).trim().toLowerCase()
                    );
                    const dedupKey = m.projectId + "::" + String(m.module).trim().toLowerCase();
                    if (!bAlreadyOnProj && !seenProjModule.has(dedupKey)) {
                        seenProjModule.add(dedupKey);
                        this._createEntry(oODataModel, "/ProjectRoles", {
                            project_ID: m.projectId,
                            role: String(m.module).trim().substring(0, 50),
                            count: 1
                        });
                        aAddedRoleNames.push(String(m.module).trim());
                        iAddedModulesCount++;
                    }
                });

                if (aAddedRoleNames.length > 0) {
                    const aPersisted = this._getPersistedCustomRoles();
                    this._savePersistedCustomRoles(aPersisted.concat(aAddedRoleNames));
                }
            }

            oPlan.items.forEach((item) => {
                const oPayload = Object.assign({}, item.payload);
                if (item.rawResourceNorm && Object.prototype.hasOwnProperty.call(mResourceOverrides, item.rawResourceNorm)) {
                    oPayload.resource_ID = mResourceOverrides[item.rawResourceNorm] || null;
                }
                if (item.rawOnBehalfNorm && Object.prototype.hasOwnProperty.call(mResourceOverrides, item.rawOnBehalfNorm)) {
                    oPayload.onBehalfOf_ID = mResourceOverrides[item.rawOnBehalfNorm] || null;
                }
                this._createEntry(oODataModel, "/Tickets", oPayload);
            });

            const iCount = oPlan.items.length;

            try {
                await oODataModel.submitBatch(BATCH_GROUP);
                const sProjIdForMeta = oPlan.defaultProject ? oPlan.defaultProject.id : "";
                const sProjNameForMeta = oPlan.defaultProject ? oPlan.defaultProject.name : "All Projects";
                this._recordItsmUploadMeta(sProjIdForMeta, sProjNameForMeta, this._lastTicketImportFileName || "ITSM_Tickets_Upload", iCount);
                this._updateItsmUploadBanner();
                const sProjLabel = oPlan.defaultProject ? ` into ${oPlan.defaultProject.name}` : "";
                const sModuleSuffix = iAddedModulesCount > 0 ? ` and added ${iAddedModulesCount} module(s) to project` : "";
                MessageToast.show(`Successfully imported ${iCount} tickets${sProjLabel}${sModuleSuffix}.`);
                await this._loadBackendData();
            } catch (e) {
                console.error("Error persisting imported tickets", e);
                MessageToast.show("Failed to import tickets to backend service.");
            }
        },

        _processImportedTickets: async function(dataArray, sDefaultProjectId, oExplicitMapping, oOptions) {
            const oPlan = this._buildTicketImportPlan(dataArray, sDefaultProjectId, oExplicitMapping);
            if (oPlan.items.length === 0) {
                MessageToast.show("No valid tickets found in the file. Please check column headers or project ticket mapping.");
                return;
            }
            await this._executeTicketImportPlan(oPlan, oOptions);
        },

        // ============================================================
        // 23 Dec Dashboards & 28 Dec Governance / Reports Engine
        // ============================================================

        _round2: function (val) {
            return Math.round((Number(val) || 0) * 100) / 100;
        },

        _getDashboardPeriodBounds: function (oModel) {
            const df = oModel.getProperty("/dashboardFilters") || {};
            const preset = df.periodPreset || "ALL";
            if (preset === "CUSTOM") {
                return { start: df.startDate || "", end: df.endDate || "" };
            }
            if (/^\d{4}-\d{2}$/.test(preset)) {
                return { start: `${preset}-01`, end: `${preset}-31` };
            }
            return { start: "", end: "" };
        },

        _computeDashboardsAndGovernance: function () {
            const oModel = this.getView().getModel();
            const d = oModel.getData() || {};
            const projects = d.projects || [];
            const resources = d.resources || [];
            const allocations = d.allocations || [];
            const workLogs = d.workLogs || [];
            const eDiary = d.eDiaryView || [];
            const tickets = d.tickets || [];
            const timesheets = d.timesheets || [];
            const approvalTasks = d.approvalTasks || [];
            const approverInbox = d.approverInboxRows || [];
            const rawModBudget = d.rawReportModuleBudget || [];
            const idbRows = d.interDeptBillableRows || [];
            const filters = d.filters || {};

            const projFilter = filters.projectId === "__ALL__" ? "" : (filters.projectId || "");
            const resFilter = filters.resourceId === "__ALL__" ? "" : (filters.resourceId || "");
            const bounds = this._getDashboardPeriodBounds(oModel);

            const inPeriod = (dt) => {
                if (!dt) return !bounds.start && !bounds.end;
                if (bounds.start && dt < bounds.start) return false;
                if (bounds.end && dt > bounds.end) return false;
                return true;
            };

            const filteredLogs = eDiary.filter((l) => {
                if (projFilter && l.projectId !== projFilter) return false;
                if (resFilter && l.employeeId !== resFilter) return false;
                return inPeriod(l.date);
            });

            const filteredTickets = tickets.filter((t) => {
                if (projFilter && t.projectId !== projFilter) return false;
                if (resFilter && t.resourceId !== resFilter && t.onBehalfOfId !== resFilter) return false;
                return inPeriod(t.date);
            });

            // Ticket Category KPI counts (always separated)
            const catSummary = { Incident: 0, ChangeRequest: 0, EventManagement: 0, ProblemManagement: 0 };
            tickets.forEach((t) => {
                const cat = t.category || "Incident";
                if (cat === "Change Request") catSummary.ChangeRequest += 1;
                else if (cat === "Event Management") catSummary.EventManagement += 1;
                else if (cat === "Problem Management") catSummary.ProblemManagement += 1;
                else catSummary.Incident += 1;
            });
            oModel.setProperty("/ticketCategorySummary", catSummary);

            // Report 5: Module Budget vs Actual (RAG)
            const modRows = rawModBudget
                .filter((m) => !projFilter || m.projectId === projFilter)
                .map((m) => {
                    const proj = projects.find((p) => p.id === m.projectId);
                    const warnPct = (proj && proj.warnThresholdPct) || 80;
                    const critPct = (proj && proj.criticalThresholdPct) || 100;
                    const bud = Number(m.budgetedHours) || 0;
                    const act = Number(m.actualHours) || 0;
                    const pct = bud > 0 ? Math.round((act / bud) * 100) : 0;
                    const ragState = pct >= critPct ? "Error" : (pct >= warnPct ? "Warning" : "Success");
                    return {
                        ...m,
                        budgetedHours: this._round2(bud),
                        actualHours: this._round2(act),
                        billableHours: this._round2(m.billableHours),
                        varianceHours: this._round2(act - bud),
                        consumedPct: pct,
                        ragState
                    };
                });
            oModel.setProperty("/analytics/moduleBudgetRows", modRows);

            // 1. Consultant Dashboard
            const curDash = d.dashboards || {};
            const selEmpId = resFilter || curDash.consultantId || (resources[0] && resources[0].id) || "";
            if (curDash.consultantId !== selEmpId && selEmpId) {
                oModel.setProperty("/dashboards/consultantId", selEmpId);
            }
            const cLogs = eDiary.filter((l) => l.employeeId === selEmpId && inPeriod(l.date));
            const cSheets = timesheets.filter((s) => s.employee_ID === selEmpId);
            const cLatestSheet = cSheets[cSheets.length - 1];
            const cBillable = this._round2(cLogs.filter((l) => l.isBillable).reduce((s, l) => s + (l.hours || 0), 0));
            const cNonBill = this._round2(cLogs.filter((l) => !l.isBillable).reduce((s, l) => s + (l.hours || 0), 0));
            const cTotal = this._round2(cBillable + cNonBill);
            const cExpected = (cLatestSheet && Number(cLatestSheet.expectedHours)) || 40;
            const cUtilPct = cExpected > 0 ? Math.round((cTotal / cExpected) * 100) : 0;

            const cTicketStats = {
                Incident: { tickets: new Set(), hrs: 0 },
                "Change Request": { tickets: new Set(), hrs: 0 },
                "Event Management": { tickets: new Set(), hrs: 0 },
                "Problem Management": { tickets: new Set(), hrs: 0 }
            };
            const hoursByTicketId = {};
            eDiary.forEach((l) => {
                if (l.ticketId) hoursByTicketId[l.ticketId] = (hoursByTicketId[l.ticketId] || 0) + (l.hours || 0);
            });
            cLogs.forEach((l) => {
                const cat = l.ticketCategory;
                if (cTicketStats[cat] && l.ticketId) {
                    cTicketStats[cat].tickets.add(l.ticketId);
                    cTicketStats[cat].hrs += l.hours || 0;
                }
            });

            const todayMs = Date.now();
            const calcAgeDays = (dtStr) => {
                if (!dtStr) return 0;
                const ms = Date.parse(dtStr);
                return isNaN(ms) ? 0 : Math.max(0, Math.round((todayMs - ms) / 86400000));
            };
            const cMyTickets = tickets
                .filter((t) => t.resourceId === selEmpId || t.onBehalfOfId === selEmpId)
                .map((t) => ({
                    ...t,
                    ageDays: calcAgeDays(t.createdDate || t.date),
                    loggedHours: this._round2(hoursByTicketId[t.id] || 0)
                }));
            const cResolvedHrs = cMyTickets.filter((t) => t.status === "Closed" || t.status === "Resolved").map((t) => t.loggedHours);
            const pResolvedHrs = tickets.filter((t) => t.status === "Closed" || t.status === "Resolved").map((t) => hoursByTicketId[t.id] || 0);
            const avg = (arr) => (arr.length ? this._round2(arr.reduce((a, b) => a + b, 0) / arr.length) : 0);

            const cAllocs = allocations
                .filter((a) => a.resourceId === selEmpId)
                .map((a) => {
                    const proj = projects.find((p) => p.id === a.projectId);
                    const modMatch = modRows.find((m) => m.projectId === a.projectId && m.moduleCode === a.role);
                    const remHrs = modMatch ? this._round2(modMatch.budgetedHours - modMatch.actualHours) : a.hours;
                    return {
                        projectName: proj ? proj.name : a.projectId,
                        role: a.role,
                        allocationPercent: a.allocationPercent || 100,
                        hours: a.hours,
                        remainingModuleHours: remHrs
                    };
                });

            oModel.setProperty("/dashboards/consultant", {
                timesheetStatus: (cLatestSheet && cLatestSheet.status) || "Draft",
                utilizationDisplay: `${cUtilPct}% (${cTotal}h / ${cExpected}h)`,
                billableHours: cBillable,
                nonBillableHours: cNonBill,
                catIncidentCount: cTicketStats.Incident.tickets.size,
                catIncidentHours: this._round2(cTicketStats.Incident.hrs),
                catCRCount: cTicketStats["Change Request"].tickets.size,
                catCRHours: this._round2(cTicketStats["Change Request"].hrs),
                catEventCount: cTicketStats["Event Management"].tickets.size,
                catEventHours: this._round2(cTicketStats["Event Management"].hrs),
                catProblemCount: cTicketStats["Problem Management"].tickets.size,
                catProblemHours: this._round2(cTicketStats["Problem Management"].hrs),
                avgResolutionHours: avg(cResolvedHrs),
                practiceAvgResolutionHours: avg(pResolvedHrs),
                myTickets: cMyTickets,
                myAllocations: cAllocs
            });

            // 2. Project & Module Dashboard
            const approvedStates = new Set(["PMApproved", "Released", "Invoiced"]);
            const billableApproved = this._round2(
                filteredLogs.filter((l) => l.isBillable && approvedStates.has(l.approvalStatus)).reduce((s, l) => s + (l.hours || 0), 0)
            );
            const unreleasedBillable = this._round2(
                filteredLogs.filter((l) => l.isBillable && l.approvalStatus === "PMApproved").reduce((s, l) => s + (l.hours || 0), 0)
            );
            const pendingTasksCount = approverInbox.filter((t) => t.decision === "Pending" && (!projFilter || t.projectId === projFilter)).length;
            const overThresholdCount = modRows.filter((m) => m.ragState === "Warning" || m.ragState === "Error").length;

            const categories = ["Incident", "Change Request", "Event Management", "Problem Management"];
            const catAgeingRows = categories.map((cat) => {
                const sub = filteredTickets.filter((t) => (t.category || "Incident") === cat);
                const row = {
                    category: cat,
                    openCount: 0,
                    inProgressCount: 0,
                    closedCount: 0,
                    b0_2: 0,
                    b3_7: 0,
                    b8_15: 0,
                    b15Plus: 0,
                    loggedHours: 0
                };
                sub.forEach((t) => {
                    const st = t.status || "Open";
                    if (st === "Closed" || st === "Resolved") row.closedCount += 1;
                    else if (st === "In Progress") row.inProgressCount += 1;
                    else row.openCount += 1;

                    const age = calcAgeDays(t.createdDate || t.date);
                    if (age <= 2) row.b0_2 += 1;
                    else if (age <= 7) row.b3_7 += 1;
                    else if (age <= 15) row.b8_15 += 1;
                    else row.b15Plus += 1;

                    row.loggedHours += hoursByTicketId[t.id] || 0;
                });
                row.loggedHours = this._round2(row.loggedHours);
                return row;
            });

            oModel.setProperty("/dashboards/pm", {
                billableApprovedHours: billableApproved,
                pendingApprovalsCount: pendingTasksCount,
                unreleasedBillableHours: unreleasedBillable,
                overThresholdModulesCount: overThresholdCount,
                categoryAgeingRows: catAgeingRows
            });

            // 3. Practice / PMO Dashboard
            const poolRiskRows = resources.map((r) => {
                const rAllocs = allocations.filter((a) => a.resourceId === r.id);
                const totalAllocPct = rAllocs.reduce((s, a) => s + (Number(a.allocationPercent) || 100), 0);
                const projNames = Array.from(new Set(rAllocs.map((a) => {
                    const p = projects.find((pr) => pr.id === a.projectId);
                    return p ? p.name : a.projectId;
                })));
                return {
                    id: r.id,
                    name: r.name,
                    appRole: r.appRole || "Consultant",
                    homeDepartmentId: r.homeDepartmentId || "—",
                    resourcePoolType: r.resourcePoolType || "Dedicated",
                    projectsAssigned: projNames.join(", ") || "Bench",
                    totalAllocPercent: this._round2(totalAllocPct)
                };
            });

            let ragGreen = 0, ragAmber = 0, ragRed = 0;
            const projCatMatrix = projects.map((p) => {
                const pLogs = eDiary.filter((l) => l.projectId === p.id && inPeriod(l.date));
                const acc = {
                    projectId: p.id,
                    projectName: p.name,
                    owningDepartmentId: p.owningDepartmentId || "—",
                    incidentHours: 0,
                    crHours: 0,
                    eventHours: 0,
                    problemHours: 0,
                    nonTicketHours: 0,
                    billableHours: 0
                };
                pLogs.forEach((l) => {
                    const h = l.hours || 0;
                    const c = l.ticketCategory || "Non-Ticket";
                    if (c === "Incident") acc.incidentHours += h;
                    else if (c === "Change Request") acc.crHours += h;
                    else if (c === "Event Management") acc.eventHours += h;
                    else if (c === "Problem Management") acc.problemHours += h;
                    else acc.nonTicketHours += h;
                    if (l.isBillable) acc.billableHours += h;
                });
                const pMods = modRows.filter((m) => m.projectId === p.id);
                const maxPct = pMods.length ? Math.max(...pMods.map((m) => m.consumedPct)) : 0;
                if (maxPct >= (p.criticalThresholdPct || 100)) ragRed += 1;
                else if (maxPct >= (p.warnThresholdPct || 80)) ragAmber += 1;
                else ragGreen += 1;
                return {
                    ...acc,
                    incidentHours: this._round2(acc.incidentHours),
                    crHours: this._round2(acc.crHours),
                    eventHours: this._round2(acc.eventHours),
                    problemHours: this._round2(acc.problemHours),
                    nonTicketHours: this._round2(acc.nonTicketHours),
                    billableHours: this._round2(acc.billableHours)
                };
            });

            const totalPracHours = eDiary.reduce((s, l) => s + (l.hours || 0), 0);
            const totalPracBillable = eDiary.filter((l) => l.isBillable).reduce((s, l) => s + (l.hours || 0), 0);
            const pracCap = Math.max(1, resources.length * 40);
            const crossDeptRows = idbRows.filter((r) => r.homeDepartmentId && r.projectDepartmentId && r.homeDepartmentId !== r.projectDepartmentId);
            const idbCharge = this._round2(crossDeptRows.reduce((s, r) => s + (Number(r.internalChargeAmount) || 0), 0));
            const idbHrs = this._round2(crossDeptRows.reduce((s, r) => s + (Number(r.billableHours) || 0), 0));

            oModel.setProperty("/dashboards/practice", {
                utilizationPct: Math.round((totalPracHours / pracCap) * 100),
                billablePct: Math.round((totalPracBillable / pracCap) * 100),
                ragGreen,
                ragAmber,
                ragRed,
                overAllocatedCount: poolRiskRows.filter((r) => r.totalAllocPercent > 100).length,
                pendingSheetsCount: timesheets.filter((s) => s.status === "Draft" || s.status === "Rejected").length,
                interDeptChargeTotal: idbCharge,
                interDeptHoursTotal: idbHrs,
                poolRiskRows,
                projectCategoryMatrix: projCatMatrix
            });

            this._refreshApproverAndBillingViews(workLogs, resources, projects);
        },

        _refreshApproverAndBillingViews: function (workLogs, resources, projects) {
            const oModel = this.getView().getModel();
            const inbox = oModel.getProperty("/approverInboxRows") || [];
            const af = oModel.getProperty("/approvalFilters") || {};
            const inboxScoped = inbox.filter((t) => {
                if (af.approverId && af.approverId !== "__ALL__" && t.approverId !== af.approverId && t.delegatedToId !== af.approverId) return false;
                if (af.projectId && af.projectId !== "__ALL__" && t.projectId !== af.projectId) return false;
                return true;
            });
            const inboxFiltered = inboxScoped.filter((t) => {
                if (af.decision && af.decision !== "__ALL__" && t.decision !== af.decision) return false;
                return true;
            });
            oModel.setProperty("/approverInboxForDisplay", inboxFiltered);

            const isModuleLevel = (lvl) => /module|ml|l1/i.test(String(lvl || ""));
            const pendingTasks = inboxScoped.filter((t) => t.decision === "Pending");
            const pendingModuleCount = pendingTasks.filter((t) => isModuleLevel(t.level)).length;
            const pendingPmCount = pendingTasks.length - pendingModuleCount;
            oModel.setProperty("/approvalSummary", {
                pendingModuleCount: pendingModuleCount,
                pendingPmCount: pendingPmCount,
                approvedCount: inboxScoped.filter((t) => t.decision === "Approved").length,
                rejectedCount: inboxScoped.filter((t) => t.decision === "Rejected").length,
                pendingVisibleCount: inboxFiltered.filter((t) => t.decision === "Pending").length
            });

            const idbRows = oModel.getProperty("/interDeptBillableRows") || [];
            const crossOnly = oModel.getProperty("/idbCrossDeptOnly");
            const idbFiltered = crossOnly
                ? idbRows.filter((r) => r.homeDepartmentId && r.projectDepartmentId && r.homeDepartmentId !== r.projectDepartmentId)
                : idbRows;
            oModel.setProperty("/interDeptForDisplay", idbFiltered);

            const bc = oModel.getProperty("/billingControl") || {};
            const eligibleLogs = (workLogs || []).filter((l) => {
                if (bc.projectId && l.project_ID !== bc.projectId) return false;
                if (bc.periodMonth && !String(l.date || "").startsWith(bc.periodMonth)) return false;
                return l.isBillable && l.approvalStatus === "PMApproved" && !l.billingBatch_ID;
            });
            const eligHours = this._round2(eligibleLogs.reduce((s, l) => s + (l.hours || 0), 0));
            const eligAmt = this._round2(eligibleLogs.reduce((s, l) => {
                const res = (resources || []).find((r) => r.id === l.employee_ID);
                return s + (l.hours || 0) * ((res && res.hourlyRate) || 0);
            }, 0));
            oModel.setProperty("/billingControl/eligibleHours", eligHours);
            oModel.setProperty("/billingControl/eligibleAmount", eligAmt);
            oModel.setProperty("/billingControl/eligibleCount", eligibleLogs.length);
            if (!bc.projectId && projects && projects[0]) {
                oModel.setProperty("/billingControl/projectId", projects[0].id);
            }
        },

        onDashboardPeriodPresetChange: function () {
            this._calculateAnalytics();
        },

        onConsultantDashChange: function () {
            this._computeDashboardsAndGovernance();
        },

        onNavigateToMyTimesheet: function () {
            const oModel = this.getView().getModel();
            const cId = oModel.getProperty("/dashboards/consultantId");
            if (cId) {
                oModel.setProperty("/employeeSelectedResourceId", cId);
                this._computeEmployeeTasks();
            }
            const oTabBar = this.byId("idIconTabBar");
            if (oTabBar) oTabBar.setSelectedKey("employees");
        },

        _computeMyTimesheetPeriod: function () {
            const oModel = this.getView().getModel();
            const empId = oModel.getProperty("/employeeSelectedResourceId");
            if (!empId || empId === "__ALL__") return;

            const period = oModel.getProperty("/myTimesheetPeriod") || {};
            const start = period.periodStart || "2026-03-23";
            const end = period.periodEnd || "2026-03-29";
            const eDiary = oModel.getProperty("/eDiaryView") || [];
            const timesheets = oModel.getProperty("/timesheets") || [];

            const periodLogs = eDiary.filter((l) => l.employeeId === empId && l.date >= start && l.date <= end);
            const matchedSheet = timesheets.find((s) => s.employee_ID === empId && s.periodStart === start && s.periodEnd === end)
                || timesheets.find((s) => s.employee_ID === empId && s.periodStart <= end && s.periodEnd >= start);
            const entered = this._round2(periodLogs.reduce((s, l) => s + (l.hours || 0), 0));
            const expected = (matchedSheet && Number(matchedSheet.expectedHours)) || 40;

            oModel.setProperty("/myTimesheetPeriod/expectedHours", expected);
            oModel.setProperty("/myTimesheetPeriod/enteredHours", entered);
            oModel.setProperty("/myTimesheetPeriod/varianceHours", this._round2(entered - expected));
            oModel.setProperty("/myTimesheetPeriod/timesheetStatus", (matchedSheet && matchedSheet.status) || "Draft");
            oModel.setProperty("/myTimesheetPeriod/timesheetId", (matchedSheet && matchedSheet.ID) || "");
            oModel.setProperty("/myTimesheetPeriod/draftCount", periodLogs.filter((l) => !l.approvalStatus || l.approvalStatus === "Draft").length);
            oModel.setProperty("/myTimesheetPeriod/rejectedCount", periodLogs.filter((l) => l.approvalStatus === "Rejected").length);
            oModel.setProperty("/myTimesheetPeriod/logs", periodLogs);

            // Compute Mon-Fri daily coverage strip for missing-time visibility
            const dayCoverage = [];
            const hoursByDate = {};
            periodLogs.forEach((l) => {
                if (l.date) {
                    hoursByDate[l.date] = this._round2((hoursByDate[l.date] || 0) + (Number(l.hours) || 0));
                }
            });
            const startTs = this._parseDateToUtcMidnightTimestamp(start);
            const endTs = this._parseDateToUtcMidnightTimestamp(end);
            if (Number.isFinite(startTs) && Number.isFinite(endTs) && endTs >= startTs) {
                const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
                const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
                const weekdays = [];
                const cur = new Date(startTs);
                const endDt = new Date(endTs);
                let guard = 0;
                while (cur <= endDt && guard < 31) {
                    const dow = cur.getUTCDay();
                    if (dow !== 0 && dow !== 6) {
                        const iso = cur.toISOString().slice(0, 10);
                        weekdays.push({
                            iso: iso,
                            label: `${weekdayNames[dow]} ${String(cur.getUTCDate()).padStart(2, "0")} ${monthNames[cur.getUTCMonth()]}`
                        });
                    }
                    cur.setUTCDate(cur.getUTCDate() + 1);
                    guard++;
                }
                const dailyExpected = weekdays.length > 0 ? this._round2(expected / weekdays.length) : 8;
                weekdays.forEach((wd) => {
                    const hrs = hoursByDate[wd.iso] || 0;
                    const st = hrs >= dailyExpected ? "complete" : (hrs > 0 ? "partial" : "missing");
                    dayCoverage.push({
                        date: wd.iso,
                        label: wd.label,
                        hours: hrs,
                        expected: dailyExpected,
                        status: st
                    });
                });
            }
            const missingDaysCount = dayCoverage.filter((d) => d.status === "missing").length;
            const partialDaysCount = dayCoverage.filter((d) => d.status === "partial").length;
            let missingSummaryText = "All weekdays complete";
            if (missingDaysCount > 0 || partialDaysCount > 0) {
                const parts = [];
                if (missingDaysCount > 0) parts.push(`${missingDaysCount} missing`);
                if (partialDaysCount > 0) parts.push(`${partialDaysCount} partial`);
                missingSummaryText = `${parts.join(", ")} day(s)`;
            }
            oModel.setProperty("/myTimesheetPeriod/dayCoverage", dayCoverage);
            oModel.setProperty("/myTimesheetPeriod/missingDaysCount", missingDaysCount);
            oModel.setProperty("/myTimesheetPeriod/partialDaysCount", partialDaysCount);
            oModel.setProperty("/myTimesheetPeriod/missingSummaryText", missingSummaryText);
        },

        _callServiceAction: async function (sActionName, oPayload) {
            if (typeof fetch !== "function") {
                throw new Error("Fetch API unavailable in this environment");
            }
            const oODataModel = this._getODataModel();
            const sServiceUrl = (oODataModel && oODataModel.getServiceUrl && oODataModel.getServiceUrl()) || "/browse/";
            const sUrl = sServiceUrl.replace(/\/$/, "") + "/" + sActionName;
            const oResp = await fetch(sUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify(oPayload || {})
            });
            const oJson = await oResp.json().catch(() => ({}));
            if (!oResp.ok) {
                const sMsg = (oJson && oJson.error && oJson.error.message) || ("Action " + sActionName + " failed (" + oResp.status + ")");
                throw new Error(sMsg);
            }
            return oJson;
        },

        onSubmitMyTimesheet: async function () {
            const oModel = this.getView().getModel();
            const empId = oModel.getProperty("/employeeSelectedResourceId");
            const p = oModel.getProperty("/myTimesheetPeriod") || {};
            if (!empId || empId === "__ALL__") {
                MessageToast.show("Select a specific employee first.");
                return;
            }
            try {
                await this._callServiceAction("submitTimesheet", {
                    employeeId: empId,
                    periodStart: p.periodStart,
                    periodEnd: p.periodEnd,
                    periodType: "Weekly"
                });
                MessageToast.show("Timesheet submitted for Module Lead / PM approval.");
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(e.message || "Failed to submit timesheet");
            }
        },

        onRecallMyTimesheet: async function () {
            const oModel = this.getView().getModel();
            const empId = oModel.getProperty("/employeeSelectedResourceId");
            const p = oModel.getProperty("/myTimesheetPeriod") || {};
            if (!p.timesheetId) {
                MessageToast.show("No active submitted timesheet in selected period.");
                return;
            }
            try {
                await this._callServiceAction("recallTimesheet", {
                    timesheetId: p.timesheetId,
                    employeeId: empId,
                    reason: "Consultant recalled for edit"
                });
                MessageToast.show("Timesheet recalled to Draft.");
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(e.message || "Failed to recall timesheet");
            }
        },

        onApprovalFilterChange: function () {
            const oModel = this.getView().getModel();
            this._refreshApproverAndBillingViews(
                oModel.getProperty("/workLogs"),
                oModel.getProperty("/resources"),
                oModel.getProperty("/projects")
            );
        },

        onApproveTask: async function (oEvent) {
            const oTask = oEvent.getSource().getBindingContext().getObject();
            const oModel = this.getView().getModel();
            const selApprover = oModel.getProperty("/approvalFilters/approverId");
            const actorId = (selApprover && selApprover !== "__ALL__") ? selApprover : (oTask.approverId || "R004");
            try {
                await this._callServiceAction("decideApprovalTask", {
                    taskId: oTask.ID,
                    approverId: actorId,
                    decision: "Approved",
                    reason: "Approved via Approver Inbox"
                });
                MessageToast.show("Entry approved.");
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(e.message || "Approval failed");
            }
        },

        onBulkApprovePendingTasks: function () {
            const oModel = this.getView().getModel();
            const aVisible = oModel.getProperty("/approverInboxForDisplay") || [];
            const aPending = aVisible.filter((t) => t.decision === "Pending");
            if (aPending.length === 0) {
                MessageToast.show("No pending entries to approve.");
                return;
            }
            const selApprover = oModel.getProperty("/approvalFilters/approverId");

            MessageBox.confirm(`Approve all ${aPending.length} pending timesheet entry/entries currently shown?`, {
                title: "Bulk Approve Pending Entries",
                onClose: async (sAction) => {
                    if (sAction !== MessageBox.Action.OK && sAction !== "OK") return;
                    let iApproved = 0;
                    let iFailed = 0;
                    for (const oTask of aPending) {
                        const actorId = (selApprover && selApprover !== "__ALL__") ? selApprover : (oTask.approverId || "R004");
                        try {
                            await this._callServiceAction("decideApprovalTask", {
                                taskId: oTask.ID,
                                approverId: actorId,
                                decision: "Approved",
                                reason: "Bulk approved via Approver Inbox"
                            });
                            iApproved++;
                        } catch (e) {
                            iFailed++;
                            console.error("Bulk approve failed for task", oTask.ID, e);
                        }
                    }
                    if (iFailed > 0) {
                        MessageToast.show(`Approved ${iApproved} entries (${iFailed} failed).`);
                    } else {
                        MessageToast.show(`Successfully approved ${iApproved} pending entries.`);
                    }
                    await this._loadBackendData();
                }
            });
        },

        _openGovernanceDialog: function (oConfig) {
            const oModel = this.getView().getModel();
            oModel.setProperty("/governanceDialog", Object.assign({
                mode: "",
                title: "Confirm Action",
                subtitle: "",
                confirmText: "Confirm",
                destructive: false,
                showInput: false,
                inputLabel: "",
                inputValue: "",
                inputPlaceholder: "",
                showReason: true,
                reasonLabel: "Reason",
                reasonRequired: true,
                reasonPlaceholder: "Enter reason...",
                reason: "",
                contextData: null
            }, oConfig));
            this._openDialog("GovernanceActionDialog");
        },

        onOpenRejectTaskDialog: function (oEvent) {
            const oTask = oEvent.getSource().getBindingContext().getObject();
            this._openGovernanceDialog({
                mode: "rejectTask",
                title: "Reject Timesheet Entry",
                subtitle: `${oTask.employeeName} · ${oTask.projectName} (${oTask.workLogHours}h)`,
                confirmText: "Reject Entry",
                destructive: true,
                showInput: false,
                showReason: true,
                reasonLabel: "Rejection Reason (Mandatory)",
                reasonRequired: true,
                reasonPlaceholder: "Specify missing ticket notes or corrections needed...",
                contextData: oTask
            });
        },

        onOpenInvoiceBatchDialog: function (oEvent) {
            const oBatch = oEvent.getSource().getBindingContext().getObject();
            this._openGovernanceDialog({
                mode: "invoiceBatch",
                title: `Mark Billing Batch ${oBatch.batchNumber} Invoiced`,
                subtitle: `${oBatch.projectName} · ${oBatch.totalHours}h (${oBatch.currency} ${oBatch.totalAmount})`,
                confirmText: "Mark Invoiced",
                destructive: false,
                showInput: true,
                inputLabel: "ERP Invoice Number",
                inputPlaceholder: "e.g. INV-2026-901",
                showReason: false,
                reasonRequired: false,
                contextData: oBatch
            });
        },

        onOpenReturnBatchDialog: function (oEvent) {
            const oBatch = oEvent.getSource().getBindingContext().getObject();
            this._openGovernanceDialog({
                mode: "returnBatch",
                title: `Return Batch ${oBatch.batchNumber} to PM`,
                subtitle: `${oBatch.projectName} · Unlocks hours back to PMApproved`,
                confirmText: "Return to PM",
                destructive: true,
                showInput: false,
                showReason: true,
                reasonLabel: "Return Reason (Mandatory)",
                reasonRequired: true,
                reasonPlaceholder: "Explain invoice adjustment needed...",
                contextData: oBatch
            });
        },

        onOpenUnlockPeriodDialog: function (oEvent) {
            const oLock = oEvent.getSource().getBindingContext().getObject();
            this._openGovernanceDialog({
                mode: "unlockPeriod",
                title: `Unlock Closed Period (${oLock.periodMonth})`,
                subtitle: "Reopening a closed month is audit-logged.",
                confirmText: "Unlock Period",
                destructive: false,
                showInput: false,
                showReason: true,
                reasonLabel: "Audit Reason for Reopening",
                reasonRequired: true,
                reasonPlaceholder: "e.g. Approved retrospective client adjustment",
                contextData: oLock
            });
        },

        onConfirmGovernanceAction: async function () {
            const oModel = this.getView().getModel();
            const g = oModel.getProperty("/governanceDialog") || {};
            if (g.reasonRequired && (!g.reason || !g.reason.trim())) {
                MessageToast.show("Please enter a reason.");
                return;
            }
            if (g.showInput && (!g.inputValue || !g.inputValue.trim())) {
                MessageToast.show("Please fill the required field.");
                return;
            }
            try {
                if (g.mode === "rejectTask") {
                    const selApp = oModel.getProperty("/approvalFilters/approverId");
                    const actorId = (selApp && selApp !== "__ALL__") ? selApp : (g.contextData.approverId || "R004");
                    await this._callServiceAction("decideApprovalTask", {
                        taskId: g.contextData.ID,
                        approverId: actorId,
                        decision: "Rejected",
                        reason: g.reason.trim()
                    });
                    MessageToast.show("Entry rejected and consultant notified.");
                } else if (g.mode === "invoiceBatch") {
                    await this._callServiceAction("updateBillingBatchStatus", {
                        batchId: g.contextData.id,
                        status: "Invoiced",
                        invoiceNumber: g.inputValue.trim(),
                        actorId: "PMO"
                    });
                    MessageToast.show("Batch marked Invoiced.");
                } else if (g.mode === "returnBatch") {
                    await this._callServiceAction("updateBillingBatchStatus", {
                        batchId: g.contextData.id,
                        status: "ReturnedToPM",
                        reason: g.reason.trim(),
                        actorId: "PMO"
                    });
                    MessageToast.show("Batch returned to PM.");
                } else if (g.mode === "unlockPeriod") {
                    await this._callServiceAction("unlockPeriod", {
                        periodMonth: g.contextData.periodMonth,
                        actorId: "R005",
                        reason: g.reason.trim()
                    });
                    MessageToast.show(`Period ${g.contextData.periodMonth} unlocked.`);
                }
                this.onCloseGovernanceActionDialog();
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(e.message || "Operation failed");
            }
        },

        onCloseGovernanceActionDialog: function () {
            const oDlg = this.byId("GovernanceActionDialog");
            if (oDlg) oDlg.close();
        },

        onRunMissingTimesheetCheck: async function () {
            const oModel = this.getView().getModel();
            const scan = oModel.getProperty("/defaulterScan") || {};
            try {
                const res = await this._callServiceAction("runMissingTimesheetCheck", {
                    periodStart: scan.periodStart,
                    periodEnd: scan.periodEnd,
                    minExpectedHours: parseFloat(scan.minExpectedHours) || 40,
                    actorId: "PMO"
                });
                oModel.setProperty("/defaulterScan/defaulters", res.defaulters || []);
                MessageToast.show(`Missing timesheet check completed: ${res.defaulterCount || 0} defaulter(s) notified.`);
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(e.message || "Failed to check defaulters");
            }
        },

        onBillingFilterChange: function () {
            const oModel = this.getView().getModel();
            this._refreshApproverAndBillingViews(
                oModel.getProperty("/workLogs"),
                oModel.getProperty("/resources"),
                oModel.getProperty("/projects")
            );
        },

        onToggleIdbFilter: function () {
            this.onBillingFilterChange();
        },

        onReleaseBillingBatch: async function () {
            const oModel = this.getView().getModel();
            const bc = oModel.getProperty("/billingControl") || {};
            if (!bc.projectId || !bc.periodMonth) {
                MessageToast.show("Select Project and Period (YYYY-MM) first.");
                return;
            }
            try {
                const res = await this._callServiceAction("releaseBillingBatch", {
                    projectId: bc.projectId,
                    periodMonth: bc.periodMonth,
                    releasedById: "R004",
                    workLogIds: []
                });
                MessageToast.show(`Released batch ${res.batchNumber} (${res.totalHours}h).`);
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(e.message || "Failed to release billing batch");
            }
        },

        _exportDataset: async function (sFormat, sFileBase, sTitle, aColumns, aRows) {
            if (typeof document === "undefined") return;
            const rows = aRows || [];
            if (!rows.length) {
                MessageToast.show("No rows to export.");
                return;
            }

            if (sFormat === "pdf") {
                const ths = aColumns.map((c) => `<th style="border:1px solid #d1d5db;padding:6px;background:#f3f4f6;text-align:left;">${c.label}</th>`).join("");
                const trs = rows.map((r) => `<tr>${aColumns.map((c) => `<td style="border:1px solid #e5e7eb;padding:6px;">${r[c.key] ?? ""}</td>`).join("")}</tr>`).join("");
                const win = window.open("", "_blank");
                if (win) {
                    win.document.write(`<html><head><title>${sTitle}</title></head><body style="font-family:Arial,sans-serif;padding:24px;"><h2>${sTitle}</h2><p style="color:#6b7280;font-size:12px;">Generated: ${new Date().toLocaleString()}</p><table style="width:100%;border-collapse:collapse;font-size:12px;"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></body></html>`);
                    win.document.close();
                    win.print();
                } else {
                    MessageToast.show("Pop-up blocked; allow pop-ups to print/save PDF.");
                }
                return;
            }

            const aPlain = rows.map((r) => {
                const obj = {};
                aColumns.forEach((c) => { obj[c.label] = r[c.key] != null ? r[c.key] : ""; });
                return obj;
            });

            if (sFormat === "xlsx" && typeof window !== "undefined") {
                try {
                    const XLSX = await this._loadXLSXLibrary();
                    const ws = XLSX.utils.json_to_sheet(aPlain);
                    const wb = XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(wb, ws, "Report");
                    XLSX.writeFile(wb, `${sFileBase}.xlsx`);
                    return;
                } catch (_) {
                    // Fall back to CSV if offline
                }
            }

            const esc = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
            const header = aColumns.map((c) => esc(c.label)).join(",");
            const body = rows.map((r) => aColumns.map((c) => esc(r[c.key])).join(",")).join("\n");
            const blob = new Blob([`${header}\n${body}`], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `${sFileBase}.csv`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        },

        _getReportSpec: function (sKey) {
            const d = this.getView().getModel().getData() || {};
            const specs = {
                resProj: {
                    file: "resource-projections",
                    title: "Resource Projections",
                    cols: [
                        { key: "id", label: "ID" }, { key: "name", label: "Resource" }, { key: "type", label: "Type" },
                        { key: "resourcePoolType", label: "Pool" }, { key: "projectsAssigned", label: "Projects" },
                        { key: "totalHours", label: "Allocated Hours" }
                    ],
                    rows: (d.analytics && d.analytics.projectionsByResource) || []
                },
                projProj: {
                    file: "project-projections",
                    title: "Project Projections",
                    cols: [
                        { key: "id", label: "ID" }, { key: "name", label: "Project" }, { key: "status", label: "Status" },
                        { key: "resourceCount", label: "Resources" }, { key: "budget", label: "Budget" },
                        { key: "allocatedCost", label: "Consumed Cost" }, { key: "remaining", label: "Remaining" }
                    ],
                    rows: (d.analytics && d.analytics.projectionsByProject) || []
                },
                consultDash: {
                    file: "consultant-dashboard-tickets",
                    title: "Consultant Dashboard - Tickets & Allocations",
                    cols: [
                        { key: "ticketNo", label: "Ticket No" }, { key: "category", label: "Category" },
                        { key: "projectName", label: "Project" }, { key: "module", label: "Module" },
                        { key: "status", label: "Status" }, { key: "ageDays", label: "Age (Days)" }, { key: "loggedHours", label: "Logged Hrs" }
                    ],
                    rows: (d.dashboards && d.dashboards.consultant && d.dashboards.consultant.myTickets) || []
                },
                pmDash: {
                    file: "pm-dashboard-category-ageing",
                    title: "Project & Module Dashboard - Category Ageing",
                    cols: [
                        { key: "category", label: "Category" }, { key: "openCount", label: "Open" },
                        { key: "inProgressCount", label: "In Progress" }, { key: "closedCount", label: "Closed" },
                        { key: "b0_2", label: "0-2d" }, { key: "b3_7", label: "3-7d" }, { key: "b8_15", label: "8-15d" },
                        { key: "b15Plus", label: ">15d" }, { key: "loggedHours", label: "Logged Hrs" }
                    ],
                    rows: (d.dashboards && d.dashboards.pm && d.dashboards.pm.categoryAgeingRows) || []
                },
                practiceDash: {
                    file: "practice-dashboard-category-matrix",
                    title: "Practice / PMO Dashboard - Category Effort Matrix",
                    cols: [
                        { key: "projectName", label: "Project" }, { key: "owningDepartmentId", label: "Dept" },
                        { key: "incidentHours", label: "Incident Hrs" }, { key: "crHours", label: "CR Hrs" },
                        { key: "eventHours", label: "Event Hrs" }, { key: "problemHours", label: "Problem Hrs" },
                        { key: "nonTicketHours", label: "Non-Ticket Hrs" }, { key: "billableHours", label: "Billable Total" }
                    ],
                    rows: (d.dashboards && d.dashboards.practice && d.dashboards.practice.projectCategoryMatrix) || []
                },
                report1: {
                    file: "report1-user-timesheet",
                    title: "Report 1: User-Wise Timesheet Report",
                    cols: [
                        { key: "date", label: "Date" }, { key: "employeeName", label: "Employee" },
                        { key: "projectName", label: "Project" }, { key: "module", label: "Module" },
                        { key: "ticketCategory", label: "Ticket Category" }, { key: "ticketNo", label: "Ticket No" },
                        { key: "activityType", label: "Activity" }, { key: "hours", label: "Hours" },
                        { key: "approvalStatus", label: "Approval Status" }, { key: "description", label: "Notes" }
                    ],
                    rows: (d.myTimesheetPeriod && d.myTimesheetPeriod.logs) || []
                },
                ediary: {
                    file: "report2-ediary-worklogs",
                    title: "Report 2: E-Diary & Recorded Time Ledger",
                    cols: [
                        { key: "date", label: "Date" }, { key: "employeeName", label: "Employee" },
                        { key: "projectName", label: "Project" }, { key: "module", label: "Module" },
                        { key: "ticketNo", label: "Ticket No" }, { key: "ticketCategory", label: "Category" },
                        { key: "approvalStatus", label: "Approval" }, { key: "hours", label: "Hours" },
                        { key: "isBillable", label: "Billable" }, { key: "description", label: "Description" }
                    ],
                    rows: d.timesheetsForDisplay || []
                },
                report2Matrix: {
                    file: "report2-module-user-matrix",
                    title: "Report 2 Matrix: Project x Module x User",
                    cols: [
                        { key: "projectName", label: "Project" }, { key: "module", label: "Module" },
                        { key: "employeeName", label: "Consultant" }, { key: "resourcePoolType", label: "Pool" },
                        { key: "incidentHours", label: "Incident Hrs" }, { key: "crHours", label: "CR Hrs" },
                        { key: "eventHours", label: "Event Hrs" }, { key: "problemHours", label: "Problem Hrs" },
                        { key: "nonTicketHours", label: "Non-Ticket Hrs" }, { key: "totalHours", label: "Total Hrs" },
                        { key: "billableHours", label: "Billable Hrs" }, { key: "distinctTickets", label: "Tickets Worked" },
                        { key: "moduleSharePct", label: "Module Share %" }
                    ],
                    rows: d.report2PivotRows || []
                },
                tickets: {
                    file: "tickets-allocation",
                    title: "Tickets Allocation",
                    cols: [
                        { key: "date", label: "Date" }, { key: "category", label: "Category" },
                        { key: "projectName", label: "Project" }, { key: "module", label: "Module" },
                        { key: "ticketNo", label: "Ticket No" }, { key: "priority", label: "Priority" },
                        { key: "severity", label: "Severity" }, { key: "status", label: "Status" },
                        { key: "plannedHours", label: "Planned Hrs" }, { key: "resourceName", label: "Resource" }
                    ],
                    rows: d.tickets || []
                },
                approvals: {
                    file: "approver-inbox",
                    title: "Approver Inbox",
                    cols: [
                        { key: "level", label: "Level" }, { key: "employeeName", label: "Consultant" },
                        { key: "projectName", label: "Project" }, { key: "moduleCode", label: "Module" },
                        { key: "workLogDate", label: "Date" }, { key: "workLogHours", label: "Hours" },
                        { key: "approverName", label: "Approver" }, { key: "decision", label: "Decision" }
                    ],
                    rows: d.approverInboxForDisplay || []
                },
                defaulters: {
                    file: "missing-timesheets-defaulters",
                    title: "Missing Timesheets Defaulters",
                    cols: [
                        { key: "employeeId", label: "Employee ID" }, { key: "employeeName", label: "Consultant" },
                        { key: "expectedHours", label: "Expected Hrs" }, { key: "loggedHours", label: "Logged Hrs" },
                        { key: "missingHours", label: "Missing Hrs" }
                    ],
                    rows: (d.defaulterScan && d.defaulterScan.defaulters) || []
                },
                report3: {
                    file: "report3-billing-batches",
                    title: "Report 3: Released & Invoiced Billing Batches",
                    cols: [
                        { key: "batchNumber", label: "Batch #" }, { key: "projectName", label: "Project" },
                        { key: "periodMonth", label: "Month" }, { key: "totalHours", label: "Hours" },
                        { key: "totalAmount", label: "Amount" }, { key: "currency", label: "Currency" },
                        { key: "status", label: "Status" }, { key: "invoiceNumber", label: "Invoice #" }
                    ],
                    rows: d.billingBatches || []
                },
                report4: {
                    file: "report4-interdept-billable",
                    title: "Report 4: Inter-Departmental Billable Hours (IDB)",
                    cols: [
                        { key: "employeeName", label: "Employee" }, { key: "resourcePoolType", label: "Pool" },
                        { key: "homeDepartmentName", label: "Home Dept" }, { key: "projectName", label: "Billable Project" },
                        { key: "projectDepartmentName", label: "Owner Dept" }, { key: "billableHours", label: "Billable Hrs" },
                        { key: "transferRate", label: "Transfer Rate" }, { key: "internalChargeAmount", label: "Internal Charge" }
                    ],
                    rows: d.interDeptForDisplay || []
                },
                report5: {
                    file: "report5-module-budget-actual",
                    title: "Report 5: Module Budgeted vs. Actual Hours",
                    cols: [
                        { key: "projectName", label: "Project" }, { key: "moduleCode", label: "Module" },
                        { key: "moduleLeadName", label: "Module Lead" }, { key: "budgetedHours", label: "Budgeted Hrs" },
                        { key: "actualHours", label: "Actual Hrs" }, { key: "billableHours", label: "Billable Hrs" },
                        { key: "varianceHours", label: "Variance Hrs" }, { key: "consumedPct", label: "Consumed %" }
                    ],
                    rows: (d.analytics && d.analytics.moduleBudgetRows) || []
                }
            };
            return specs[sKey];
        },

        _exportReport: function (sKey, sFormat) {
            const spec = this._getReportSpec(sKey);
            if (spec) {
                this._exportDataset(sFormat, spec.file, spec.title, spec.cols, spec.rows);
            }
        },

        onExportResourceProjections: function () { this._exportReport("resProj", "csv"); },
        onExportProjectProjections: function () { this._exportReport("projProj", "csv"); },
        onExportConsultantDashboardCSV: function () { this._exportReport("consultDash", "csv"); },
        onExportConsultantDashboardPDF: function () { this._exportReport("consultDash", "pdf"); },
        onExportPmDashboardCSV: function () { this._exportReport("pmDash", "csv"); },
        onExportPmDashboardPDF: function () { this._exportReport("pmDash", "pdf"); },
        onExportPracticeDashboardCSV: function () { this._exportReport("practiceDash", "csv"); },
        onExportPracticeDashboardPDF: function () { this._exportReport("practiceDash", "pdf"); },
        onExportReport1CSV: function () { this._exportReport("report1", "csv"); },
        onExportReport1PDF: function () { this._exportReport("report1", "pdf"); },
        onExportEDiaryCSV: function () { this._exportReport("ediary", "csv"); },
        onExportEDiaryPDF: function () { this._exportReport("ediary", "pdf"); },
        onExportReport2MatrixCSV: function () { this._exportReport("report2Matrix", "csv"); },
        onExportTicketsCSV: function () { this._exportReport("tickets", "csv"); },
        onExportApprovalsCSV: function () { this._exportReport("approvals", "csv"); },
        onExportDefaultersCSV: function () { this._exportReport("defaulters", "csv"); },
        onExportBillingBatchesCSV: function () { this._exportReport("report3", "csv"); },
        onExportBillingBatchesPDF: function () { this._exportReport("report3", "pdf"); },
        onExportIdbCSV: function () { this._exportReport("report4", "csv"); },
        onExportIdbPDF: function () { this._exportReport("report4", "pdf"); },
        onExportReport5CSV: function () { this._exportReport("report5", "csv"); },
        onExportReport5PDF: function () { this._exportReport("report5", "pdf"); },

        formatDecimal: function (value) {
            if (value === null || value === undefined) return "0.00";
            return parseFloat(value).toFixed(2);
        }
    });
});
