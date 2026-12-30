sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "sap/ui/core/format/DateFormat",
    "../config/apiConfig",
    "./TimesheetGrid.helper",
    "./ApprovalsBilling.helper",
    "./AnalyticsReports.helper"
], (Controller, JSONModel, Filter, FilterOperator, MessageToast, MessageBox, DateFormat, apiConfig, TimesheetGridHelper, ApprovalsBillingHelper, AnalyticsReportsHelper) => {
    "use strict";

    const BATCH_GROUP = "changesGroup";
    const TICKET_MAPPING_FIELDS = [
        { key: "date", label: "Date", aliases: ["date", "ticket date", "created date", "logged date", "in created on", "created on", "created"] },
        { key: "ticketNo", label: "Ticket No / Ref", aliases: ["ticket no / ref", "ticket no/ref", "ticket no", "ticket ref", "ticketno", "ticket number", "ticket #", "ticket", "ref", "reference", "in id", "incident id", "cr id", "id"] },
        { key: "module", label: "Module", aliases: ["module", "module name", "roles", "role", "area", "in category", "category", "component"] },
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

    const MASTER_MAPPING_SCHEMAS = {
        resources: [
            { key: "emplId", label: "EMPLID", required: true, aliases: ["emplid", "emp id", "employee id", "emp code", "emp no", "staff id", "id"] },
            { key: "name", label: "Employee Name", required: true, aliases: ["employee name", "resource name", "full name", "consultant name", "staff name", "name"] },
            { key: "supervisorName", label: "Supervisor Name", aliases: ["supervisor name", "supervisor", "reporting manager", "manager name", "manager", "line manager", "supv"] },
            { key: "emplContr", label: "Empl / Contr (EMP / CWR)", aliases: ["empl/contr", "empl contr", "emp/contr", "employment type", "worker type", "emp type", "contract type", "type"] },
            { key: "dateOfJoining", label: "Date of Joining", aliases: ["date of joining", "joining date", "join date", "doj", "hire date"] },
            { key: "contactNumber", label: "Contact Number", aliases: ["contact number", "contact no", "phone number", "phone", "mobile", "mobile no", "contact"] },
            { key: "location", label: "Location", aliases: ["location", "work location", "base location", "office location", "city", "site"] },
            { key: "jobId", label: "Job ID", aliases: ["job id", "job code", "position id"] },
            { key: "jobTitle", label: "Job Title", aliases: ["job title", "designation", "job role", "position", "title"] },
            { key: "deptId", label: "DEPT_ID", aliases: ["dept_id", "dept id", "department id", "dept code", "cost center", "costcenter"] },
            { key: "deptName", label: "Dept_Name", aliases: ["dept_name", "dept name", "department name", "department", "home department", "org unit"] },
            { key: "module", label: "Module", aliases: ["module", "modules", "sap module", "practice", "skill", "primary skill", "roles", "role"] },
            { key: "flc", label: "FLC / Hourly Rate", aliases: ["flc", "hourly rate", "rate", "cost rate", "fully loaded cost", "loaded rate"] },
            { key: "email", label: "Email", aliases: ["email", "email id", "email address", "mail", "e-mail"] },
            { key: "grade", label: "Grade", aliases: ["grade", "level", "band", "seniority"] }
        ],
        projects: [
            { key: "ID", label: "Project ID", required: true, aliases: ["project id", "id", "proj id", "project code", "code"] },
            { key: "name", label: "Project Name", required: true, aliases: ["project name", "name", "project title", "title"] },
            { key: "startDate", label: "Start Date", required: true, aliases: ["start date", "project start", "kickoff date", "begin date"] },
            { key: "endDate", label: "End Date", required: true, aliases: ["end date", "project end", "finish date", "completion date"] },
            { key: "budget", label: "Budget", aliases: ["budget", "total budget", "budget amount", "contract value"] },
            { key: "status", label: "Status", aliases: ["status", "project status", "state"] },
            { key: "customer_ID", label: "Customer ID", aliases: ["customer id", "customer", "client id", "client"] },
            { key: "owningDepartment_ID", label: "Owning Department", aliases: ["owning department", "department id", "dept id", "department"] },
            { key: "projectManager_ID", label: "Project Manager ID", aliases: ["project manager", "pm id", "pm", "manager id"] },
            { key: "deliveryHead_ID", label: "Delivery Head ID", aliases: ["delivery head", "practice head", "head id"] },
            { key: "projectType", label: "Project Type", aliases: ["project type", "type", "engagement type"] },
            { key: "engagementModel", label: "Engagement Model", aliases: ["engagement model", "billing model", "model"] },
            { key: "sapLandscape", label: "SAP Landscape", aliases: ["sap landscape", "landscape", "system"] },
            { key: "billingBasis", label: "Billing Basis", aliases: ["billing basis", "billable", "billing"] },
            { key: "currency", label: "Currency", aliases: ["currency", "curr"] },
            { key: "supportShift", label: "Support Shift", aliases: ["support shift", "shift", "shift code"] }
        ],
        modules: [
            { key: "project_ID", label: "Project ID", required: true, aliases: ["project id", "project_id", "project", "proj id"] },
            { key: "moduleCode", label: "Module Code", required: true, aliases: ["module code", "module", "module id", "code"] },
            { key: "moduleName", label: "Module Name", aliases: ["module name", "name", "description"] },
            { key: "moduleLead_ID", label: "Module Lead ID", aliases: ["module lead", "module manager", "lead id", "lead"] },
            { key: "budgetedHours", label: "Budgeted Hours", aliases: ["budgeted hours", "budget hours", "planned hours", "hours"] },
            { key: "scopeDescription", label: "Scope Description", aliases: ["scope description", "scope", "notes", "details"] },
            { key: "isBillable", label: "Billable", aliases: ["is billable", "billable"] }
        ],
        allocations: [
            { key: "project_ID", label: "Project ID", required: true, aliases: ["project id", "project_id", "project", "proj id"] },
            { key: "resource_ID", label: "Resource ID / EMPLID", required: true, aliases: ["resource id", "resource_id", "emplid", "emp id", "employee id", "resource"] },
            { key: "moduleCode", label: "Module Code", aliases: ["module code", "module", "role", "area"] },
            { key: "role", label: "Role", aliases: ["role", "module", "position"] },
            { key: "allocationPct", label: "Allocation %", aliases: ["allocation %", "allocation pct", "allocation", "pct", "percentage"] },
            { key: "hours", label: "Allocated Hours", aliases: ["hours", "allocated hours", "planned hours"] },
            { key: "startDate", label: "Start Date", aliases: ["start date", "from date", "assign start"] },
            { key: "endDate", label: "End Date", aliases: ["end date", "to date", "assign end"] },
            { key: "shift_code", label: "Shift Code", aliases: ["shift code", "shift", "shift_code"] },
            { key: "rosterPattern", label: "Roster Pattern", aliases: ["roster pattern", "pattern", "work days"] },
            { key: "isBillable", label: "Billable", aliases: ["is billable", "billable"] }
        ],
        rosters: [
            { key: "resource_ID", label: "Resource ID / EMPLID", required: true, aliases: ["resource id", "resource_id", "emplid", "emp id", "employee id", "resource"] },
            { key: "shift_code", label: "Shift Code", required: true, aliases: ["shift code", "shift_code", "shift"] },
            { key: "rosterDate", label: "Roster Date", required: true, aliases: ["roster date", "date", "work date", "schedule date"] },
            { key: "project_ID", label: "Project ID", aliases: ["project id", "project_id", "project"] },
            { key: "isWorkingDay", label: "Working Day", aliases: ["is working day", "working day", "working"] },
            { key: "notes", label: "Notes", aliases: ["notes", "remarks", "comment"] }
        ]
    };

    const STOP_WORDS = new Set(["of", "the", "a", "an", "in", "on", "for", "to", "and", "by"]);
    const TOKEN_SYNONYMS = {
        dt: "date",
        doj: "joining",
        no: "number",
        num: "number",
        ph: "phone",
        mob: "mobile",
        dept: "department",
        emp: "employee",
        empl: "employee",
        supv: "supervisor",
        mgr: "manager",
        loc: "location",
        hrs: "hours",
        pct: "percentage",
        contr: "contract"
    };

    function normalizeCompact(str) {
        return String(str || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    }

    function tokenizeHeader(str) {
        return String(str || "")
            .toLowerCase()
            .replace(/([a-z])([A-Z])/g, "$1 $2")
            .split(/[^a-z0-9]+/)
            .map((t) => {
                const s = t.trim();
                return TOKEN_SYNONYMS[s] || s;
            })
            .filter((t) => t && !STOP_WORDS.has(t));
    }

    function computeDiceCoefficient(a, b) {
        if (!a || !b) return 0;
        if (a === b) return 1;
        if (a.length < 2 || b.length < 2) return 0;
        const bigrams = new Map();
        for (let i = 0; i < a.length - 1; i++) {
            const bg = a.slice(i, i + 2);
            bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
        }
        let overlap = 0;
        for (let j = 0; j < b.length - 1; j++) {
            const bg = b.slice(j, j + 2);
            const cnt = bigrams.get(bg) || 0;
            if (cnt > 0) {
                bigrams.set(bg, cnt - 1);
                overlap++;
            }
        }
        return (2 * overlap) / (a.length + b.length - 2);
    }

    function scoreFieldAgainstHeader(field, rawHeader) {
        const hdrNorm = String(rawHeader || "").trim().toLowerCase();
        const hdrCompact = normalizeCompact(rawHeader);
        if (!hdrCompact) return { score: 0, matchType: "" };

        const labelCompact = normalizeCompact(field.label);
        const keyCompact = normalizeCompact(field.key);
        if (hdrCompact === labelCompact || hdrCompact === keyCompact || hdrNorm === String(field.label || "").toLowerCase()) {
            return { score: 1.0, matchType: "Exact" };
        }

        const aliases = field.aliases || [];
        for (let i = 0; i < aliases.length; i++) {
            const aliasNorm = String(aliases[i] || "").trim().toLowerCase();
            const aliasCompact = normalizeCompact(aliasNorm);
            if (hdrNorm === aliasNorm || (aliasCompact && hdrCompact === aliasCompact)) {
                return { score: 0.95, matchType: "Exact" };
            }
        }

        const hdrTokens = new Set(tokenizeHeader(rawHeader));
        let bestSimilar = 0;
        const candidates = [field.label, field.key, ...aliases];

        for (let i = 0; i < candidates.length; i++) {
            const cand = candidates[i];
            const candCompact = normalizeCompact(cand);
            if (!candCompact) continue;

            if (candCompact.length >= 3 && hdrCompact.length >= 3) {
                if (hdrCompact.includes(candCompact) || candCompact.includes(hdrCompact)) {
                    const ratio = Math.min(hdrCompact.length, candCompact.length) / Math.max(hdrCompact.length, candCompact.length);
                    if (ratio >= 0.55) {
                        bestSimilar = Math.max(bestSimilar, 0.8 + ratio * 0.12);
                    }
                }
            }

            const candTokens = tokenizeHeader(cand);
            let inter = 0;
            candTokens.forEach((t) => {
                if (hdrTokens.has(t)) inter++;
            });
            const union = new Set([...hdrTokens, ...candTokens]).size || 1;
            const jaccard = inter / union;
            const dice = computeDiceCoefficient(hdrCompact, candCompact);
            const blended = 0.65 * jaccard + 0.35 * dice;
            if (blended > bestSimilar) bestSimilar = blended;
        }

        if (bestSimilar >= 0.55) {
            return { score: bestSimilar, matchType: "Similar" };
        }
        return { score: 0, matchType: "" };
    }

    function autoMatchSchemaFields(schemaFields, aHeaders, mPreserveMap) {
        const cleanHeaders = (aHeaders || []).map((h) => String(h || "").trim()).filter(Boolean);
        const usedHeaders = new Set();
        const resultByKey = {};

        // Keep any existing valid manual selections first
        (schemaFields || []).forEach((f) => {
            const prev = mPreserveMap && mPreserveMap[f.key];
            if (prev && prev !== "__UNMAPPED__" && cleanHeaders.includes(prev)) {
                resultByKey[f.key] = { header: prev, matchType: "Matched" };
                usedHeaders.add(prev);
            }
        });

        // Score all remaining (field, header) pairs and assign greedily highest score first
        const pairs = [];
        (schemaFields || []).forEach((f) => {
            if (resultByKey[f.key]) return;
            cleanHeaders.forEach((h) => {
                if (usedHeaders.has(h)) return;
                const s = scoreFieldAgainstHeader(f, h);
                if (s.score > 0) {
                    pairs.push({ key: f.key, header: h, score: s.score, matchType: s.matchType });
                }
            });
        });
        pairs.sort((a, b) => b.score - a.score);

        for (const p of pairs) {
            if (resultByKey[p.key] || usedHeaders.has(p.header)) continue;
            resultByKey[p.key] = { header: p.header, matchType: p.matchType };
            usedHeaders.add(p.header);
        }

        return (schemaFields || []).map((f) => {
            const match = resultByKey[f.key];
            const selectedHeader = match ? match.header : "__UNMAPPED__";
            const matchStatus = match ? (match.matchType === "Exact" ? "Auto-matched" : (match.matchType === "Similar" ? "Similar match" : "Mapped")) : (f.required ? "Required" : "");
            const matchState = match ? (match.matchType === "Similar" ? "Information" : "Success") : (f.required ? "Warning" : "None");
            return {
                key: f.key,
                label: f.label,
                required: Boolean(f.required),
                selectedHeader,
                matchStatus,
                matchState
            };
        });
    }

    const oControllerDef = Object.assign(
        {},
        TimesheetGridHelper || {},
        ApprovalsBillingHelper || {},
        AnalyticsReportsHelper || {},
        {

        _getODataModel: function () {
            const oComp = this.getOwnerComponent();
            // Use getModel() with no args to avoid "sModelName must be a string or omitted" when "" is not accepted
            return oComp.getModel();
        },

        _createEntry: function (oODataModel, sPath, oPayload) {
            const oListBinding = oODataModel.bindList(sPath, undefined, undefined, undefined, { $$updateGroupId: BATCH_GROUP });
            return oListBinding.create(oPayload ? Object.assign({}, oPayload) : undefined);
        },

        _formatDateForOData: function (dateVal) {
            if (!dateVal) return null;
            if (dateVal instanceof Date) {
                if (isNaN(dateVal.getTime())) return null;
                return dateVal.getFullYear() + "-" +
                    String(dateVal.getMonth() + 1).padStart(2, "0") + "-" +
                    String(dateVal.getDate()).padStart(2, "0");
            }
            const s = String(dateVal).trim();
            if (!s) return null;
            const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
            if (ymd) return ymd[0];
            const dmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
            if (dmy) return dmy[3] + "-" + dmy[2] + "-" + dmy[1];
            const d = new Date(s);
            if (isNaN(d.getTime())) return null;
            return d.getFullYear() + "-" +
                String(d.getMonth() + 1).padStart(2, "0") + "-" +
                String(d.getDate()).padStart(2, "0");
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
            const oData = {
                activeTab: "projects",
                availableRoles: [],

                auth: {
                    authenticated: false,
                    authMode: "mocked",
                    userId: "",
                    displayName: "Signing in...",
                    initials: "?",
                    roles: [],
                    rolesText: "",
                    welcomeSubtitle: "Manage project scope, budgets, live ticket timers, approvals, and reporting seamlessly.",
                    workspaceBadge: "SAP Practice Workspace",
                    resourceId: "",
                    departmentId: "",
                    personas: [],
                    loginUsername: "",
                    loginPassword: "",
                    loginError: "",
                    isConsultant: false,
                    isModuleManager: false,
                    isModuleLead: false,
                    isPM: false,
                    isHead: false,
                    isPracticeHead: false,
                    isFinance: false,
                    isDeptMgr: false,
                    isAdmin: false,
                    canManageProjects: false,
                    canManageResources: false,
                    canAllocate: false,
                    canManageTickets: false,
                    canViewAdmin: false,
                    canViewAudit: false
                },

                departments: [],
                customers: [],
                holidayCalendars: [],
                shifts: [],
                modules: [],
                rateCards: [],
                projectModules: [],
                budgetVersions: [],
                userRoles: [],
                auditLogs: [],
                homeProjects: [],

                newUserRole: { userId: "", displayName: "", email: "", roleName: "Consultant", resourceId: "", departmentId: "" },
                masterDataDialog: { entity: "", title: "", isEdit: false, originalKey: "", data: {} },
                cloneProject: { sourceId: "", sourceName: "", newProjectId: "", newName: "", newStartDate: "", newEndDate: "" },
                bulkUpload: {
                    uploadType: "resources",
                    lockedTarget: false,
                    fileName: "",
                    sheets: [],
                    sheetOptions: [],
                    selectedSheetName: "",
                    activeSheetName: "",
                    headers: [],
                    headerOptions: [{ key: "__UNMAPPED__", text: "-- Not mapped --" }],
                    headerCount: 0,
                    parsedRowCount: 0,
                    parsedRows: [],
                    mappingFields: [],
                    mappedCount: 0,
                    totalFieldCount: 0,
                    report: [],
                    successCount: 0,
                    errorCount: 0
                },
                auditHistory: { title: "", entityName: "", entityKey: "", items: [] },

                weeklyGrid: {
                    timesheetId: "",
                    employeeId: "",
                    employeeName: "",
                    isSharedPool: false,
                    weekStart: "",
                    weekEnd: "",
                    status: "Draft",
                    expectedTotal: 40,
                    loggedTotal: 0,
                    dailyTotals: [0, 0, 0, 0, 0, 0, 0],
                    dayHeaders: [],
                    rows: [],
                    availableProjects: [],
                    availableTickets: [],
                    activityTypes: [],
                    favorites: []
                },
                weeklyRowEdit: {},
                unlockRequestForm: { employeeId: "", projectId: "", periodStart: "", periodEnd: "", reason: "" },
                approvals: {
                    filters: { projectId: "__ALL__", category: "__ALL__", status: "Pending" },
                    inbox: [],
                    pendingCount: 0,
                    exceptionCount: 0,
                    delegation: { delegatorId: "", delegateId: "", startDate: "", endDate: "", reason: "" },
                    delegations: [],
                    unlockRequests: [],
                    periodLock: { periodMonth: "2026-12", status: "Closed for Entry", cutoffDate: "", reason: "" },
                    periodLocks: [],
                    rejectDialog: { taskId: "", employeeName: "", hours: "", isBillable: true, mode: "Reject", reason: "" }
                },
                billing: {
                    releaseForm: { projectId: "P001", periodStart: "2026-01-01", periodEnd: "2026-12-31", overrideReason: "" },
                    readyLines: [],
                    batches: []
                },
                insights: {
                    filters: { scope: "Practice", startDate: "2026-01-01", endDate: "2026-12-31", projectId: "__ALL__", departmentId: "__ALL__", includePending: false },
                    dashboard: { totalApprovedHours: 0, billableHours: 0, nonBillableHours: 0, billableMixPct: 0, utilizationPct: 0, targetUtilizationPct: 80, compliancePct: 100, pendingApprovalCount: 0, overAllocatedCount: 0, ticketCategories: [], projectHealthRows: [] },
                    reportType: "REPORT_2",
                    reportTitle: "",
                    reportRows: [],
                    reportMatrix: [],
                    kpis: [],
                    defaulters: [],
                    notifications: [],
                    unreadNotificationCount: 0,
                    drilldown: { title: "", rows: [] }
                },
                adminConfigs: [],
                integrationSyncLogs: [],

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
                    id: "",
                    name: "",
                    status: "Active",
                    customerId: "",
                    sapLandscape: "S/4HANA",
                    projectType: "Implementation",
                    engagementModel: "Time and Material",
                    owningDepartmentId: "",
                    isHomeProject: false,
                    projectManagerId: "",
                    deliveryHeadId: "",
                    startDate: "",
                    endDate: "",
                    billingBasis: "Billable",
                    rateModel: "Rate Card",
                    blendedRate: 0,
                    currency: "USD",
                    workingCalendarId: "",
                    ticketToolRef: "Manual / Excel",
                    ticketPrefix: "",
                    ticketMandatory: false,
                    reportingTimeZone: "UTC",
                    midnightRule: "Shift Start Date",
                    amberThresholdPct: 80,
                    redThresholdPct: 100,
                    requiredRoles: [],
                    scopeModules: [],
                    scopeCoverage: [],
                    projectModules: [],
                    budgetVersions: [],
                    revisionReason: "",
                    revisionAmount: "",
                    budget: "",
                    estimatedBudget: 0,
                    estimatedBudgetDisplay: "$0.00",
                    estimatedBudgetFormula: "Set Start Date, End Date & Roles/FTEs to calculate",
                    budgetedFtes: "",
                    supportShift: "",
                    clientBusinessShift: "",
                    onCallSupport: false,
                    onCallNotes: "",
                    ticketMapping: { fileName: "", sheetName: "", sampleHeaders: [], mapping: createEmptyTicketMappingFields() },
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
                    sheets: [],
                    sheetOptions: [],
                    selectedSheetName: "",
                    activeSheetName: "",
                    sheetMappings: {},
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
                newResource: {
                    id: "",
                    emplId: "",
                    name: "",
                    email: "",
                    contactNumber: "",
                    supervisorName: "",
                    managerId: "",
                    emplContr: "EMP",
                    type: "Full Time",
                    dateOfJoining: "",
                    location: "",
                    jobId: "",
                    jobTitle: "",
                    grade: "Consultant",
                    deptId: "",
                    deptName: "",
                    homeDepartmentId: "",
                    homeProjectId: "P_HOME",
                    defaultShiftCode: "8/5",
                    status: "Active",
                    poolType: "Dedicated",
                    roles: [],
                    salary: null,
                    officeCost: null,
                    overheadCost: null,
                    flc: null,
                    hourlyRate: 0
                },
                resourceFilters: { search: "", departmentId: "__ALL__", location: "__ALL__", module: "__ALL__", emplContr: "__ALL__" },
                resourceDepartmentFilterOptions: [{ ID: "__ALL__", name: "All" }],
                resourceLocationFilterOptions: [{ key: "__ALL__", text: "All" }],
                resourceModuleFilterOptions: [{ key: "__ALL__", text: "All" }],
                newAllocation: { projectId: "" },
                newAllocationSlots: [],
                selectedProjectCapacity: 0,

                filters: { projectId: "", resourceId: "" },

                tickets: [],
                ticketsForDisplay: [],
                ticketFilters: { category: "__ALL__", dashboardStatus: "__ALL__" },
                newTicket: {
                    date: "",
                    category: "Incident",
                    projectId: "",
                    module: "",
                    moduleOptions: [],
                    resourceOptions: [],
                    ticketNo: "",
                    description: "",
                    priority: "Medium",
                    plannedHours: "",
                    status: "Open",
                    resourceId: "",
                    onBehalfOfId: "",
                    slaClockStatus: "",
                    resolutionCode: "",
                    changeType: "Normal",
                    effortPhase: "Build",
                    alertSource: "",
                    eventType: "System Alert",
                    actionTaken: "",
                    linkedIncidents: "",
                    rcaStage: "Investigation"
                },

                analytics: {
                    enrichedProjects: [],
                    enrichedResources: [],
                    filteredResources: [],
                    resourceFilterSummaryText: "",
                    projectionsByProject: [],
                    projectionsByResource: [],
                    summary: {},
                    ticketCategorySummary: {
                        Incident: { total: 0, open: 0, inProgress: 0, closed: 0 },
                        CR: { total: 0, open: 0, inProgress: 0, closed: 0 },
                        Event: { total: 0, open: 0, inProgress: 0, closed: 0 },
                        Problem: { total: 0, open: 0, inProgress: 0, closed: 0 }
                    }
                },

                uiState: {
                    showNewTemplate: false,
                    newTemplateName: "New Custom Template",
                    editingTemplatePath: null,
                    editingTemplateId: null
                },

                templates: [],

                wbsTasks: [],
                wbsTasksForSelectedProject: [],
                wbsSelectedProjectId: "",
                wbsImportTemplateId: "",

                timelineSelectedProjectId: "",
                timelineActiveSection: "tasks",
                timelineData: { tasks: [], weeks: [] },
                timelineResourceData: [],
                employeeSelectedResourceId: "",
                onBehalfOfId: "",
                employeeTasks: [],
                employeeTickets: [],
                employeeCompletedTickets: [],
                completedTicketsFilters: { projectId: "__ALL__", period: "__ALL__", startDate: "", endDate: "" },
                completedTicketProjectOptions: [{ id: "__ALL__", name: "All Assigned Projects" }],
                employeeTicketSummary: {
                    activeCount: 0,
                    runningCount: 0,
                    completedCount: 0,
                    totalCount: 0,
                    totalPlannedHours: 0,
                    totalWorkedDisplay: "0h 0m"
                },

                timesheets: [], // actually EDiaryView now
                timesheetsForDisplay: [],
                timesheetFilters: { projectId: "", employeeId: "", status: "", taskId: "" },
                timesheetSummary: { totalEntries: 0, totalHours: 0, billableHours: 0, nonBillableHours: 0 },
                newWorkLog: {},
                newManualWorkLog: {},
                manualProjects: [],
                manualModules: [],
                manualTasks: [],
                manualTickets: []
            };

            const oModel = new JSONModel(oData);
            if (typeof oModel.setSizeLimit === "function") {
                oModel.setSizeLimit(10000);
            }
            this.getView().setModel(oModel);
            if (typeof window !== "undefined" && typeof fetch === "function") {
                this._initAuthSession();
            }
        },

        _extractErrorMessage: function (e, sFallback) {
            if (!e) return sFallback || "Operation failed";
            if (e.error && Array.isArray(e.error.details) && e.error.details[0] && e.error.details[0].message) {
                return e.error.details[0].message;
            }
            if (e.error && e.error.message) return e.error.message;
            if (e.cause && e.cause.error && e.cause.error.message) return e.cause.error.message;
            if (e.cause && e.cause.message) return e.cause.message;
            if (e.message) return e.message;
            return sFallback || "Operation failed";
        },

        _fetchCsrfToken: async function (bForceRefresh) {
            if (this._csrfToken && !bForceRefresh) return this._csrfToken;
            try {
                const res = await fetch(apiConfig.serviceUrl("/"), {
                    method: "HEAD",
                    credentials: "same-origin",
                    headers: { "X-CSRF-Token": "Fetch" }
                });
                const token = res.headers.get("X-CSRF-Token") || res.headers.get("x-csrf-token");
                if (token && token.toLowerCase() !== "required") {
                    this._csrfToken = token;
                    return token;
                }
            } catch (_ignore) {
                // Local CAP server without AppRouter CSRF gate does not require CSRF tokens
            }
            return null;
        },

        _serviceFetch: async function (sUrl, oOptions) {
            const opts = Object.assign({ credentials: "same-origin" }, oOptions || {});
            opts.headers = Object.assign(
                { "X-Requested-With": "XMLHttpRequest", "Accept": "application/json" },
                opts.headers || {}
            );
            const sMethod = String(opts.method || "GET").toUpperCase();
            const bNeedsCsrf = apiConfig.isServiceUrl(sUrl) && !["GET", "HEAD", "OPTIONS"].includes(sMethod);

            if (bNeedsCsrf) {
                const sToken = await this._fetchCsrfToken(false);
                if (sToken) {
                    opts.headers["X-CSRF-Token"] = sToken;
                }
            }

            let res;
            try {
                res = await fetch(sUrl, opts);
            } catch (networkErr) {
                throw new Error("Unable to reach CAPM backend service. Check network connectivity or backend status. (" + (networkErr && networkErr.message ? networkErr.message : "Network error") + ")");
            }

            if (bNeedsCsrf && res.status === 403 && String(res.headers.get("X-CSRF-Token") || res.headers.get("x-csrf-token") || "").toLowerCase() === "required") {
                const sFresh = await this._fetchCsrfToken(true);
                if (sFresh) {
                    opts.headers["X-CSRF-Token"] = sFresh;
                    res = await fetch(sUrl, opts);
                }
            }

            const text = await res.text();
            const contentType = String(res.headers.get("content-type") || "").toLowerCase();
            if (res.ok && contentType.includes("text/html") && text.includes("/oauth/authorize")) {
                const authErr = new Error("Session expired or unauthenticated. Please sign in through SAP BTP AppRouter.");
                authErr.status = 401;
                throw authErr;
            }
            let parsed = null;
            if (text) {
                try {
                    parsed = JSON.parse(text);
                } catch (_ignore) {
                    parsed = null;
                }
            }
            if (!res.ok) {
                const msg = (parsed && parsed.error && (parsed.error.message || parsed.error)) || text || ("HTTP " + res.status);
                const err = new Error(msg);
                err.status = res.status;
                throw err;
            }
            return parsed;
        },

        _buildAuthFlags: function (oUserCtx, sAuthMode, aPersonas) {
            const normalizeRoles = (raw) => {
                if (Array.isArray(raw)) return raw;
                if (raw && typeof raw === "object") return Object.keys(raw);
                return raw ? [String(raw)] : [];
            };
            const ROLE_LABELS = {
                Consultant: "Consultant",
                ProjectManager: "Project Manager",
                ModuleManager: "Module Manager",
                PMOFinance: "PMO",
                ResourceDeptManager: "Head (Resource / Dept Mgr)"
            };
            const aRoles = normalizeRoles(oUserCtx && oUserCtx.roles);
            const has = (r) => aRoles.includes(r);
            const isConsultant = has("Consultant");
            const isModuleManager = has("ModuleManager");
            const isPM = has("ProjectManager");
            const isFinance = has("PMOFinance");
            const isHead = has("ResourceDeptManager");

            let sBadge = "SAP Practice Workspace";
            let sWelcome = "Manage time tracking, approvals, budgets, and operational reports seamlessly.";
            if (isHead) {
                sBadge = "Head Governance & Approvals Hub";
                sWelcome = "Approve PM & Module Manager entries, oversee portfolio capacity, >100% allocations & system governance.";
            } else if (isPM) {
                sBadge = "Project Manager Hub";
                sWelcome = "Complete Level 2 commercial approvals after Module Lead review, manage projects & allocations, and release approved billing batches.";
            } else if (isModuleManager) {
                sBadge = "Module Manager Workspace";
                sWelcome = "Review Level 1 Consultant timesheets first, manage module tickets & allocations, and monitor module budgets.";
            } else if (isFinance) {
                sBadge = "PMO Billing & Control Hub";
                sWelcome = "Audit released billing batches, issue invoices, manage accounting period locks, and export IDB & KPI reports.";
            } else if (isConsultant) {
                sBadge = "Consultant Time & Ticket Hub";
                sWelcome = "Start & stop ticket timers, update your work progress, and submit weekly timesheets for Module Lead & Project Manager approval.";
            }

            const sName = (oUserCtx && (oUserCtx.displayName || oUserCtx.userId || oUserCtx.id)) || "User";
            const aParts = String(sName).trim().split(/[\s._-]+/).filter(Boolean);
            const sInitials = aParts.length >= 2
                ? (aParts[0][0] + aParts[aParts.length - 1][0]).toUpperCase()
                : String(sName).slice(0, 2).toUpperCase();

            return {
                authenticated: Boolean(oUserCtx),
                authMode: sAuthMode || "mocked",
                userId: (oUserCtx && (oUserCtx.userId || oUserCtx.id)) || "",
                displayName: sName,
                initials: sInitials || "?",
                roles: aRoles,
                rolesText: aRoles.map((r) => ROLE_LABELS[r] || r).join(", ") || "No roles assigned",
                welcomeSubtitle: sWelcome,
                workspaceBadge: sBadge,
                resourceId: (oUserCtx && oUserCtx.resourceId) || "",
                departmentId: (oUserCtx && oUserCtx.departmentId) || "",
                personas: (aPersonas || []).map((p) => {
                    const pRoles = normalizeRoles(p && p.roles);
                    const pLabels = pRoles.map((r) => ROLE_LABELS[r] || r);
                    return {
                        id: p.id,
                        roles: pRoles,
                        label: `${p.id} — ${pLabels.join(" + ")}`
                    };
                }),
                loginUsername: "",
                loginPassword: "",
                loginError: "",
                isConsultant,
                isModuleManager,
                isModuleLead: isModuleManager,
                isPM,
                isHead,
                isPracticeHead: isHead,
                isFinance,
                isDeptMgr: isHead,
                isAdmin: isHead,
                canManageProjects: isPM || isHead,
                canManageResources: isHead || isPM,
                canAllocate: isPM || isModuleManager || isHead,
                canManageTickets: isPM || isModuleManager || isHead,
                canViewAdmin: isHead || isFinance,
                canViewAudit: isHead || isFinance || isPM
            };
        },

        _applyDefaultLandingForRole: function (oAuth) {
            if (!oAuth || !oAuth.authenticated) return;
            const oModel = this.getView().getModel();
            if (oAuth.isHead) {
                oModel.setProperty("/activeTab", "projections");
                oModel.setProperty("/insights/filters/scope", "Practice");
            } else if (oAuth.isPM || oAuth.isModuleManager || oAuth.isFinance) {
                oModel.setProperty("/activeTab", "approvals");
                oModel.setProperty("/insights/filters/scope", oAuth.isFinance ? "Practice" : "Project");
            } else if (oAuth.isConsultant) {
                oModel.setProperty("/activeTab", "employees");
                oModel.setProperty("/insights/filters/scope", "User");
            }
        },

        _initAuthSession: async function () {
            const oModel = this.getView().getModel();
            const oView = this.getView();
            oView.setBusy(true);
            try {
                let oSession = null;
                try {
                    oSession = await this._serviceFetch(apiConfig.authUrl("/session"));
                } catch (oSessErr) {
                    // Deployed AppRouter/backend may require falling back directly to authenticated OData context
                    if (oSessErr && (oSessErr.status === 401 || oSessErr.status === 404)) {
                        oSession = { authenticated: false, authMode: "xsuaa", user: null, personas: [] };
                    } else {
                        throw oSessErr;
                    }
                }

                let aPersonas = oSession && Array.isArray(oSession.personas) ? oSession.personas : [];
                let sAuthMode = (oSession && oSession.authMode) || "mocked";

                // Workaround for deployed XSUAA backend where /auth/session runs before CAP JWT auth middleware
                if ((!oSession || !oSession.authenticated || !oSession.user) && sAuthMode !== "mocked") {
                    try {
                        const oXsuaaCtx = await this._serviceFetch(apiConfig.serviceUrl("/getCurrentUserContext()"));
                        if (oXsuaaCtx && oXsuaaCtx.userId) {
                            oSession = { authenticated: true, authMode: sAuthMode, user: oXsuaaCtx, personas: [] };
                        }
                    } catch (_ignoreCtxErr) { }
                }

                if (oSession && oSession.authenticated && oSession.user) {
                    const oFlags = this._buildAuthFlags(oSession.user, sAuthMode, aPersonas);
                    oModel.setProperty("/auth", oFlags);
                    this._applyDefaultLandingForRole(oFlags);
                    await this._loadBackendData();
                } else {
                    oModel.setProperty("/auth", this._buildAuthFlags(null, sAuthMode, aPersonas));
                    if (sAuthMode === "mocked") {
                        this.onOpenAuthDialog();
                    } else {
                        MessageBox.error("Authentication session required. Please sign in through the SAP BTP AppRouter URL.");
                    }
                }
            } catch (e) {
                oModel.setProperty("/auth", this._buildAuthFlags(null, "xsuaa", []));
                MessageBox.error(this._extractErrorMessage(e, "Failed to verify authentication session with the CAPM backend."));
                // eslint-disable-next-line no-console
                console.error("Session init error", e);
            } finally {
                oView.setBusy(false);
            }
        },

        onOpenAuthDialog: function () {
            const oModel = this.getView().getModel();
            oModel.setProperty("/auth/loginError", "");
            this._openDialog("AuthLogin");
        },

        onPreventAuthClose: function (oEvent) {
            const oModel = this.getView().getModel();
            if (!oModel.getProperty("/auth/authenticated")) {
                oEvent.preventDefault();
            }
        },

        onQuickSelectPersona: function (oEvent) {
            const oPersona = oEvent.getSource().getBindingContext().getObject();
            if (!oPersona || !oPersona.id) return;
            const oModel = this.getView().getModel();
            oModel.setProperty("/auth/loginUsername", oPersona.id);
            oModel.setProperty("/auth/loginPassword", oPersona.id);
            this.onAuthLoginSubmit();
        },

        onAuthLoginSubmit: async function () {
            const oModel = this.getView().getModel();
            const sUsername = String(oModel.getProperty("/auth/loginUsername") || "").trim();
            const sPassword = String(oModel.getProperty("/auth/loginPassword") || "");

            if (!sUsername) {
                oModel.setProperty("/auth/loginError", "Username is required.");
                return;
            }

            try {
                const oResp = await this._serviceFetch(apiConfig.authUrl("/login"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ username: sUsername, password: sPassword })
                });
                this._csrfToken = null;
                const aPersonas = oModel.getProperty("/auth/personas") || [];
                const oAuthFlags = this._buildAuthFlags(oResp.user, oResp.authMode || "mocked", aPersonas);
                oModel.setProperty("/auth", oAuthFlags);

                const oDialog = this.byId("AuthLoginDialog");
                if (oDialog) oDialog.close();

                const oODataModel = this._getODataModel();
                if (oODataModel && typeof oODataModel.refresh === "function") {
                    oODataModel.refresh();
                }
                oModel.setProperty("/employeeSelectedResourceId", "");
                this._applyDefaultLandingForRole(oAuthFlags);
                await this._loadBackendData();
                MessageToast.show(`Signed in as ${sUsername}`);
            } catch (e) {
                oModel.setProperty("/auth/loginError", this._extractErrorMessage(e, "Invalid username or password."));
            }
        },

        onAuthLogout: async function () {
            const oModel = this.getView().getModel();
            const aPersonas = oModel.getProperty("/auth/personas") || [];
            const sMode = oModel.getProperty("/auth/authMode") || "mocked";
            this._csrfToken = null;
            if (sMode !== "mocked") {
                window.location.assign(apiConfig.getLogoutUrl());
                return;
            }
            try {
                await this._serviceFetch(apiConfig.authUrl("/logout"), { method: "POST" });
            } catch (_ignore) { }

            oModel.setProperty("/auth", this._buildAuthFlags(null, sMode, aPersonas));
            oModel.setProperty("/projects", []);
            oModel.setProperty("/resources", []);
            oModel.setProperty("/allocations", []);
            oModel.setProperty("/tickets", []);
            oModel.setProperty("/ticketsForDisplay", []);
            oModel.setProperty("/eDiaryView", []);
            oModel.setProperty("/auditLogs", []);
            oModel.setProperty("/userRoles", []);
            this._calculateAnalytics();
            this.onOpenAuthDialog();
        },

        _formatAuditLogRow: function (row) {
            return Object.assign({}, row, {
                changedAtDisplay: row && row.changedAt ? new Date(row.changedAt).toLocaleString() : ""
            });
        },

        _loadBackendData: async function () {
            const oODataModel = this._getODataModel();
            const oViewModel = this.getView().getModel();

            const loadList = async (sPath) => {
                const oListBinding = oODataModel.bindList(sPath);
                const iPageSize = 500;
                const aAll = [];
                let iSkip = 0;
                while (true) {
                    const aContexts = await oListBinding.requestContexts(iSkip, iPageSize);
                    const aBatch = aContexts.map((oCtx) => oCtx.getObject());
                    aAll.push(...aBatch);
                    if (aBatch.length < iPageSize) break;
                    iSkip += iPageSize;
                }
                return aAll;
            };

            const oView = this.getView();
            oView.setBusy(true);
            try {
                let oUserCtx = null;
                try {
                    oUserCtx = await this._serviceFetch(apiConfig.serviceUrl("/getCurrentUserContext()"));
                } catch (_ignore) {
                    oUserCtx = null;
                }

                if (oUserCtx) {
                    const oPrevAuth = oViewModel.getProperty("/auth") || {};
                    const aPrevPersonas = Array.isArray(oPrevAuth.personas) ? oPrevAuth.personas : [];
                    oViewModel.setProperty("/auth", this._buildAuthFlags(oUserCtx, oPrevAuth.authMode || "mocked", aPrevPersonas));
                }

                const oAuthState = oViewModel.getProperty("/auth") || {};

                const [
                    aProjectsRaw,
                    aRolesRaw,
                    aDepartmentsRaw,
                    aCustomersRaw,
                    aHolidayCalendarsRaw,
                    aShiftsRaw,
                    aModulesRaw,
                    aRateCardsRaw,
                    aProjectModulesRaw,
                    aBudgetVersionsRaw,
                    aResourcesRaw,
                    aAllocationsRaw,
                    aProjectRolesRaw,
                    aResourceRolesRaw,
                    aTemplatesRaw,
                    aTemplatePhasesRaw,
                    aTemplateTasksRaw,
                    aWbsTasksRaw,
                    aWorkLogsRaw,
                    aEDiaryViewRaw,
                    aTicketsRaw,
                    aUserRolesRaw,
                    aAuditLogsRaw
                ] = await Promise.all([
                    loadList("/Projects"),
                    loadList("/Roles").catch(() => []),
                    loadList("/Departments").catch(() => []),
                    loadList("/Customers").catch(() => []),
                    loadList("/HolidayCalendars").catch(() => []),
                    loadList("/Shifts").catch(() => []),
                    loadList("/Modules").catch(() => []),
                    loadList("/RateCards").catch(() => []),
                    loadList("/ProjectModules").catch(() => []),
                    loadList("/BudgetVersions").catch(() => []),
                    loadList("/Resources"),
                    loadList("/Allocations"),
                    loadList("/ProjectRoles"),
                    loadList("/ResourceRoles"),
                    loadList("/Templates"),
                    loadList("/TemplatePhases"),
                    loadList("/TemplateTasks"),
                    loadList("/WBSTasks"),
                    loadList("/WorkLogs"),
                    loadList("/EDiaryView"),
                    loadList("/Tickets").catch(() => []),
                    (oAuthState.isHead || oAuthState.isFinance) ? loadList("/UserRoles").catch(() => []) : Promise.resolve([]),
                    oAuthState.canViewAudit ? loadList("/AuditLogs").catch(() => []) : Promise.resolve([])
                ]);

                const mDeptById = {};
                aDepartmentsRaw.forEach((d) => { if (d && d.ID) mDeptById[d.ID] = d; });
                const mCustById = {};
                aCustomersRaw.forEach((c) => { if (c && c.ID) mCustById[c.ID] = c; });
                const mResNameById = {};
                aResourcesRaw.forEach((r) => { if (r && r.ID) mResNameById[r.ID] = r.name; });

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

                const mProjModulesByProject = {};
                aProjectModulesRaw.forEach((pm) => {
                    const sPid = pm.project_ID;
                    if (!sPid) return;
                    if (!mProjModulesByProject[sPid]) mProjModulesByProject[sPid] = [];
                    mProjModulesByProject[sPid].push({
                        id: pm.ID,
                        projectId: sPid,
                        moduleCode: pm.moduleCode || "",
                        moduleName: pm.moduleName || pm.moduleCode || "",
                        scopeDescription: pm.scopeDescription || "",
                        moduleLeadId: pm.moduleLead_ID || "",
                        budgetedHours: Number(pm.budgetedHours) || 0,
                        allowIncident: pm.allowIncident !== false,
                        allowCR: pm.allowCR !== false,
                        allowEvent: pm.allowEvent !== false,
                        allowProblem: pm.allowProblem !== false,
                        isBillable: pm.isBillable !== false
                    });
                });

                const mBudgetVersionsByProject = {};
                aBudgetVersionsRaw.forEach((bv) => {
                    const sPid = bv.project_ID;
                    if (!sPid) return;
                    if (!mBudgetVersionsByProject[sPid]) mBudgetVersionsByProject[sPid] = [];
                    mBudgetVersionsByProject[sPid].push({
                        id: bv.ID,
                        projectId: sPid,
                        versionNo: Number(bv.versionNo) || 0,
                        versionLabel: bv.versionLabel || "Baseline",
                        status: bv.status || "Draft",
                        reason: bv.reason || "",
                        approvedById: bv.approvedBy_ID || "",
                        approvedAt: bv.approvedAt || "",
                        totalHours: Number(bv.totalHours) || 0,
                        totalAmount: Number(bv.totalAmount) || 0
                    });
                });
                Object.keys(mBudgetVersionsByProject).forEach((sPid) => {
                    mBudgetVersionsByProject[sPid].sort((a, b) => b.versionNo - a.versionNo);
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
                    const oCust = p.customer_ID ? mCustById[p.customer_ID] : null;
                    const oDept = p.owningDepartment_ID ? mDeptById[p.owningDepartment_ID] : null;
                    return {
                        id: p.ID,
                        name: p.name,
                        status: p.status || "Active",
                        customerId: p.customer_ID || "",
                        customerName: oCust ? oCust.name : "",
                        sapLandscape: p.sapLandscape || "S/4HANA",
                        projectType: p.projectType || "Implementation",
                        engagementModel: p.engagementModel || "Time and Material",
                        owningDepartmentId: p.owningDepartment_ID || "",
                        owningDepartmentName: oDept ? oDept.name : "",
                        isHomeProject: Boolean(p.isHomeProject),
                        projectManagerId: p.projectManager_ID || "",
                        projectManagerName: p.projectManager_ID ? (mResNameById[p.projectManager_ID] || p.projectManager_ID) : "",
                        deliveryHeadId: p.deliveryHead_ID || "",
                        deliveryHeadName: p.deliveryHead_ID ? (mResNameById[p.deliveryHead_ID] || p.deliveryHead_ID) : "",
                        billingBasis: p.billingBasis || "Billable",
                        rateModel: p.rateModel || "Rate Card",
                        blendedRate: Number(p.blendedRate) || 0,
                        currency: p.currency || "USD",
                        ticketToolRef: p.ticketToolRef || "Manual / Excel",
                        ticketPrefix: p.ticketPrefix || "",
                        ticketMandatory: Boolean(p.ticketMandatory),
                        workingCalendarId: p.workingCalendar_ID || "",
                        reportingTimeZone: p.reportingTimeZone || "UTC",
                        midnightRule: p.midnightRule || "Shift Start Date",
                        amberThresholdPct: p.amberThresholdPct != null ? Number(p.amberThresholdPct) : 80,
                        redThresholdPct: p.redThresholdPct != null ? Number(p.redThresholdPct) : 100,
                        budget: Number(p.budget) || 0,
                        estimatedBudget: Number(p.estimatedBudget) || 0,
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
                        templateId: p.template_ID || "",
                        ticketMapping: this._parseTicketMapping(p.ticketMapping),
                        requiredRoles: mProjRolesByProject[p.ID] || [],
                        projectModules: mProjModulesByProject[p.ID] || [],
                        budgetVersions: mBudgetVersionsByProject[p.ID] || []
                    };
                });

                const aResources = aResourcesRaw.map((r) => {
                    const sDeptId = r.homeDepartment_ID || r.deptId || "";
                    const oDept = sDeptId ? mDeptById[sDeptId] : null;
                    const sMgrId = r.manager_ID || "";
                    const sSupervisor = r.supervisorName || (sMgrId ? (mResNameById[sMgrId] || sMgrId) : "");
                    const fRate = Number(r.hourlyRate) || Number(r.flc) || 0;
                    const fFlc = r.flc != null ? Number(r.flc) : fRate;
                    return {
                        id: r.ID,
                        emplId: r.emplId || r.ID,
                        name: r.name,
                        email: r.email || "",
                        contactNumber: r.contactNumber || "",
                        supervisorName: sSupervisor,
                        managerId: sMgrId,
                        emplContr: r.emplContr || (r.type === "Contract" ? "CWR" : "EMP"),
                        type: r.type || (r.emplContr === "CWR" ? "Contract" : "Full Time"),
                        dateOfJoining: r.dateOfJoining || "",
                        location: r.location || "",
                        jobId: r.jobId || "",
                        jobTitle: r.jobTitle || r.grade || "Consultant",
                        grade: r.grade || "Consultant",
                        deptId: r.deptId || sDeptId,
                        deptName: r.deptName || (oDept ? oDept.name : ""),
                        homeDepartmentId: sDeptId,
                        homeDepartmentName: (oDept ? oDept.name : "") || r.deptName || "",
                        homeProjectId: r.homeProject_ID || "",
                        status: r.status || "Active",
                        poolType: r.poolType || "Dedicated",
                        defaultShiftCode: r.defaultShift_code || "8/5",
                        salary: Number(r.salary) || 0,
                        officeCost: Number(r.officeCost) || 0,
                        overheadCost: Number(r.overheadCost) || 0,
                        flc: fFlc,
                        hourlyRate: fRate,
                        roles: mResRolesByResource[r.ID] || []
                    };
                });

                const aAllocations = aAllocationsRaw.map((a) => {
                    return {
                        id: a.ID,
                        projectId: a.project_ID,
                        projectModuleId: a.projectModule_ID || "",
                        moduleCode: a.moduleCode || a.role || "",
                        resourceId: a.resource_ID,
                        role: a.role,
                        allocationPct: a.allocationPct != null ? Number(a.allocationPct) : 100,
                        hours: Number(a.hours) || 0,
                        startDate: a.startDate || "",
                        endDate: a.endDate || "",
                        isBillable: a.isBillable !== false,
                        billingRate: Number(a.billingRate) || 0,
                        ticketAccess: a.ticketAccess || "All in Module",
                        shiftCode: a.shift_code || "8/5",
                        rosterPattern: a.rosterPattern || "Mon-Fri",
                        practiceHeadOverride: Boolean(a.practiceHeadOverride),
                        overrideReason: a.overrideReason || ""
                    };
                });

                const oRoleSet = new Set();
                aRolesRaw.forEach((roleRow) => {
                    if (roleRow && roleRow.name) {
                        oRoleSet.add(roleRow.name);
                    }
                });
                aModulesRaw.forEach((modRow) => {
                    if (modRow && modRow.code) {
                        oRoleSet.add(modRow.code);
                    }
                });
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

                // --- Assemble Templates with nested phases and tasks ---
                const mTasksByPhase = {};
                aTemplateTasksRaw.forEach((tt) => {
                    const sPhaseId = tt.phase_ID;
                    if (!sPhaseId) return;
                    if (!mTasksByPhase[sPhaseId]) mTasksByPhase[sPhaseId] = [];
                    mTasksByPhase[sPhaseId].push({
                        id: tt.ID,
                        name: tt.name,
                        role: tt.role,
                        defaultHours: tt.defaultHours,
                        sequence: tt.sequence
                    });
                });

                const mPhasesByTemplate = {};
                aTemplatePhasesRaw.forEach((tp) => {
                    const sTplId = tp.template_ID;
                    if (!sTplId) return;
                    if (!mPhasesByTemplate[sTplId]) mPhasesByTemplate[sTplId] = [];
                    const phaseTasks = (mTasksByPhase[tp.ID] || []).sort((a, b) => (a.sequence || 0) - (b.sequence || 0));
                    mPhasesByTemplate[sTplId].push({
                        id: tp.ID,
                        name: tp.name,
                        sequence: tp.sequence,
                        tasks: phaseTasks
                    });
                });

                const aTemplates = aTemplatesRaw.map((t) => {
                    const phases = (mPhasesByTemplate[t.ID] || []).sort((a, b) => (a.sequence || 0) - (b.sequence || 0));
                    return {
                        id: t.ID,
                        name: t.name,
                        phases: phases
                    };
                });

                // --- Map WBSTasks to local format ---
                const aWbsTasks = aWbsTasksRaw.map((w) => {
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
                        reallocatedToId: w.reallocatedTo_ID || '',
                        fromTemplate: Boolean(w.fromTemplate),
                        timerStartedAt: w.timerStartedAt || null,
                        unloggedHours: Number(w.unloggedHours) || 0
                    };
                });

                // --- Map WorkLogs ---
                const aWorkLogs = aWorkLogsRaw.map(wl => ({
                    id: wl.ID,
                    project_ID: wl.project_ID || null,
                    wbs_ID: wl.wbs_ID || null,
                    ticket_ID: wl.ticket_ID || null,
                    employee_ID: wl.employee_ID,
                    homeDepartment_ID: wl.homeDepartment_ID || null,
                    module: wl.module || "",
                    ticketCategory: wl.ticketCategory || "",
                    date: wl.date,
                    hours: Number(wl.hours) || 0,
                    isBillable: wl.isBillable,
                    nonBillableType: wl.nonBillableType,
                    description: wl.description,
                    approvalStatus: wl.approvalStatus || "Draft",
                    billingBatchId: wl.billingBatchId || ""
                }));

                // --- Map EDiaryView ---
                const aEDiaryView = aEDiaryViewRaw.map(ed => ({
                    id: ed.ID,
                    date: ed.date,
                    hours: Number(ed.hours) || 0,
                    isBillable: ed.isBillable,
                    nonBillableType: ed.nonBillableType,
                    description: ed.description,
                    approvalStatus: ed.approvalStatus || "Draft",
                    billingBatchId: ed.billingBatchId || "",
                    employeeId: ed.employeeId,
                    employeeName: ed.employeeName,
                    homeDepartmentId: ed.homeDepartmentId || "",
                    homeDepartmentName: ed.homeDepartmentName || "",
                    wbsId: ed.wbsId,
                    taskName: ed.taskName,
                    phaseName: ed.phaseName,
                    ticketId: ed.ticketId || null,
                    ticketNo: ed.ticketNo || "",
                    ticketDescription: ed.ticketDescription || "",
                    ticketCategory: ed.ticketCategory || "Non-Ticket",
                    moduleName: ed.moduleName || "",
                    projectId: ed.projectId,
                    projectName: ed.projectName,
                    isHomeProject: Boolean(ed.isHomeProject)
                }));

                // --- Map Tickets ---
                const aTickets = aTicketsRaw.map(t => {
                    const proj = aProjects.find(p => p.id === t.project_ID);
                    const res = aResources.find(r => r.id === t.resource_ID);
                    const onBehalf = aResources.find(r => r.id === t.onBehalfOf_ID);
                    const sRawStatus = t.status || "Open";
                    const sLowerStatus = String(sRawStatus).toLowerCase();
                    const sDash = t.dashboardStatus || (["completed", "closed", "resolved", "done", "cancelled"].includes(sLowerStatus) ? "Closed" : (sRawStatus === "In Progress" ? "In Progress" : "Open"));
                    return {
                        id: t.ID,
                        projectId: t.project_ID || '',
                        projectName: proj ? proj.name : '',
                        date: t.date,
                        createdDate: t.createdDate || t.date || '',
                        resolvedDate: t.resolvedDate || '',
                        category: t.category || 'Incident',
                        module: t.module,
                        ticketNo: t.ticketNo,
                        description: t.description,
                        priority: t.priority || 'Medium',
                        plannedHours: Number(t.plannedHours) || 0,
                        status: sRawStatus,
                        dashboardStatus: sDash,
                        sourceSystem: t.sourceSystem || 'Manual',
                        slaClockStatus: t.slaClockStatus || '',
                        resolutionCode: t.resolutionCode || '',
                        changeType: t.changeType || '',
                        effortPhase: t.effortPhase || '',
                        alertSource: t.alertSource || '',
                        eventType: t.eventType || '',
                        actionTaken: t.actionTaken || '',
                        linkedIncidents: t.linkedIncidents || '',
                        rcaStage: t.rcaStage || '',
                        timerStartedAt: t.timerStartedAt || null,
                        unloggedHours: Number(t.unloggedHours) || 0,
                        resourceId: t.resource_ID || '',
                        resourceName: res ? res.name : '',
                        onBehalfOfId: t.onBehalfOf_ID || '',
                        onBehalfOfName: onBehalf ? onBehalf.name : ''
                    };
                });

                oViewModel.setProperty("/departments", aDepartmentsRaw);
                oViewModel.setProperty("/customers", aCustomersRaw);
                oViewModel.setProperty("/holidayCalendars", aHolidayCalendarsRaw);
                oViewModel.setProperty("/shifts", aShiftsRaw);
                oViewModel.setProperty("/modules", aModulesRaw);
                oViewModel.setProperty("/rateCards", aRateCardsRaw);
                oViewModel.setProperty("/projectModules", aProjectModulesRaw);
                oViewModel.setProperty("/budgetVersions", aBudgetVersionsRaw);
                oViewModel.setProperty("/userRoles", aUserRolesRaw);
                oViewModel.setProperty("/auditLogs", (aAuditLogsRaw || []).map((row) => this._formatAuditLogRow(row)));
                oViewModel.setProperty("/projects", aProjects);
                oViewModel.setProperty("/homeProjects", aProjects.filter((p) => p.isHomeProject));
                oViewModel.setProperty("/resources", aResources);
                const aSortedDepts = (aDepartmentsRaw || []).slice().sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
                oViewModel.setProperty("/resourceDepartmentFilterOptions", [
                    { ID: "__ALL__", name: "All" },
                    ...aSortedDepts.map((d) => ({ ID: d.ID, name: `${d.ID} • ${d.name}` }))
                ]);
                const aUniqueLocs = Array.from(new Set(aResources.map((r) => r.location).filter(Boolean))).sort();
                oViewModel.setProperty("/resourceLocationFilterOptions", [
                    { key: "__ALL__", text: "All" },
                    ...aUniqueLocs.map((loc) => ({ key: loc, text: loc }))
                ]);
                const aUniqueResMods = Array.from(new Set(aResources.flatMap((r) => r.roles || []).filter(Boolean))).sort();
                oViewModel.setProperty("/resourceModuleFilterOptions", [
                    { key: "__ALL__", text: "All" },
                    ...aUniqueResMods.map((mod) => ({ key: mod, text: mod }))
                ]);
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
                oViewModel.setProperty("/allocations", aAllocations);
                oViewModel.setProperty("/availableRoles", Array.from(oRoleSet));
                oViewModel.setProperty("/templates", aTemplates);
                oViewModel.setProperty("/wbsTasks", aWbsTasks);
                oViewModel.setProperty("/workLogs", aWorkLogs);
                oViewModel.setProperty("/eDiaryView", aEDiaryView);
                oViewModel.setProperty("/tickets", aTickets);

                if (!oViewModel.getProperty("/employeeSelectedResourceId") && oAuthState.resourceId) {
                    oViewModel.setProperty("/employeeSelectedResourceId", oAuthState.resourceId);
                }

                this._calculateAnalytics();
                this._computeEmployeeTickets();
                this._computeTicketFilters();
                this._computeWbsTasks();
                this._computeTimelineData();
                this._computeTimesheetData(); // This will just format and filter EDiaryView
                if (this.getView().getModel().getProperty("/employeeSelectedResourceId")) {
                    this._computeEmployeeTasks();
                }
                if (typeof this.onLoadInsightsData === "function") {
                    this.onLoadInsightsData();
                }
                if (typeof this.onLoadWeeklyGrid === "function") {
                    this.onLoadWeeklyGrid();
                }
                if (typeof this.onLoadApprovalsWorkspace === "function") {
                    this.onLoadApprovalsWorkspace();
                }
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to load data from CAPM backend service."));
                // eslint-disable-next-line no-console
                console.error("Error loading data from CAP service", e);
            } finally {
                oView.setBusy(false);
            }
        },

        getWorkingHours: function (startStr, endStr) {
            const startMs = this._parseDateToUtcMidnightTimestamp(startStr);
            const endMs = this._parseDateToUtcMidnightTimestamp(endStr);
            if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return 0;
            let count = 0;
            const cur = new Date(startMs);
            while (cur.getTime() <= endMs) {
                const day = cur.getUTCDay();
                if (day !== 0 && day !== 6) count++;
                cur.setUTCDate(cur.getUTCDate() + 1);
            }
            return count * 8;
        },

        _calculateAnalytics: function () {
            const oModel = this.getView().getModel();
            const data = oModel.getData();
            const MAX_HOURS = 2080;
            const aDepts = data.departments || [];
            const aCusts = data.customers || [];
            const mDeptName = {};
            aDepts.forEach((d) => { if (d && d.ID) mDeptName[d.ID] = d.name; });
            const mCustName = {};
            aCusts.forEach((c) => { if (c && c.ID) mCustName[c.ID] = c.name; });
            const mResName = {};
            (data.resources || []).forEach((r) => { if (r && r.id) mResName[r.id] = r.name; });

            const computeHealth = (fBudget, fCost, fAmber, fRed) => {
                const amber = Number(fAmber) > 0 ? Number(fAmber) : 80;
                const red = Number(fRed) > 0 ? Number(fRed) : 100;
                const pct = fBudget > 0 ? Math.round((fCost / fBudget) * 100) : 0;
                let label = "Green";
                let state = "Success";
                if (fBudget > 0 && (fCost > fBudget || pct >= red)) {
                    label = "Red";
                    state = "Error";
                } else if (fBudget > 0 && pct >= amber) {
                    label = "Amber";
                    state = "Warning";
                }
                return { budgetConsumedPct: pct, budgetHealthLabel: label, budgetHealthState: state };
            };

            const enrichedProjects = (data.projects || []).map(p => {
                let actualCost = 0;
                const workingHoursPerResource = this.getWorkingHours(p.startDate, p.endDate);
                const assignedResources = (data.allocations || [])
                    .filter(a => a.projectId === p.id && a.resourceId)
                    .map(a => {
                        const res = (data.resources || []).find(r => r.id === a.resourceId);
                        if (res) actualCost += a.hours * res.hourlyRate;
                        const weekendHrs = Math.max(0, a.hours - workingHoursPerResource);
                        return { name: res?.name || 'Unknown', role: a.role || 'Unassigned', hours: a.hours, weekendHrs: weekendHrs };
                    });

                const standardCapacity = workingHoursPerResource * (assignedResources.length || 1);
                const template = (data.templates || []).find(t => t.id === p.templateId);
                const templateName = template ? template.name : "None";
                const oHealth = computeHealth(Number(p.budget) || 0, actualCost, p.amberThresholdPct, p.redThresholdPct);

                return {
                    ...p,
                    customerName: p.customerName || (p.customerId ? (mCustName[p.customerId] || "") : ""),
                    owningDepartmentName: p.owningDepartmentName || (p.owningDepartmentId ? (mDeptName[p.owningDepartmentId] || "") : ""),
                    projectManagerName: p.projectManagerName || (p.projectManagerId ? (mResName[p.projectManagerId] || "") : ""),
                    assignedResources,
                    actualCost,
                    standardCapacity,
                    templateName,
                    ...oHealth
                };
            });

            const mTotalPctByRes = {};
            (data.allocations || []).forEach((a) => {
                if (!a.resourceId) return;
                const fPct = a.allocationPct != null ? Number(a.allocationPct) : 100;
                mTotalPctByRes[a.resourceId] = (mTotalPctByRes[a.resourceId] || 0) + fPct;
            });

            const enrichedResources = (data.resources || []).map(r => {
                const assignedProjects = new Set();
                (data.allocations || []).filter(a => a.resourceId === r.id).forEach(a => {
                    const p = (data.projects || []).find(proj => proj.id === a.projectId);
                    if (p) assignedProjects.add(p.name);
                });
                const fAllocPct = Math.round(mTotalPctByRes[r.id] || 0);
                const sDeptName = r.homeDepartmentName || r.deptName || (r.homeDepartmentId ? (mDeptName[r.homeDepartmentId] || "") : "");
                const fRate = Number(r.hourlyRate) || Number(r.flc) || 0;
                const fFlc = r.flc != null ? Number(r.flc) : fRate;
                return {
                    ...r,
                    emplId: r.emplId || r.id,
                    emplContr: r.emplContr || (r.type === "Contract" ? "CWR" : "EMP"),
                    deptId: r.deptId || r.homeDepartmentId || "",
                    deptName: sDeptName,
                    homeDepartmentName: sDeptName,
                    poolType: r.poolType || "Dedicated",
                    flc: fFlc,
                    hourlyRate: fRate,
                    totalAllocationPct: fAllocPct,
                    assignedProjects: Array.from(assignedProjects).join(', ') || 'None'
                };
            });

            const oResFilters = data.resourceFilters || {};
            const sResSearch = String(oResFilters.search || "").trim().toLowerCase();
            const sResDept = oResFilters.departmentId && oResFilters.departmentId !== "__ALL__" ? oResFilters.departmentId : "";
            const sResLoc = oResFilters.location && oResFilters.location !== "__ALL__" ? oResFilters.location : "";
            const sResMod = oResFilters.module && oResFilters.module !== "__ALL__" ? oResFilters.module : "";
            const sResContr = oResFilters.emplContr && oResFilters.emplContr !== "__ALL__" ? oResFilters.emplContr : "";

            const filteredResources = enrichedResources.filter((r) => {
                if (sResDept && r.homeDepartmentId !== sResDept && r.deptId !== sResDept) return false;
                if (sResLoc && r.location !== sResLoc) return false;
                if (sResMod && !(r.roles || []).includes(sResMod)) return false;
                if (sResContr && r.emplContr !== sResContr) return false;
                if (sResSearch) {
                    const hay = [
                        r.name, r.emplId, r.id, r.email, r.supervisorName,
                        r.contactNumber, r.location, r.jobId, r.jobTitle,
                        r.deptId, r.homeDepartmentName, ...(r.roles || [])
                    ].filter(Boolean).join(" ").toLowerCase();
                    if (!hay.includes(sResSearch)) return false;
                }
                return true;
            });

            let projectionsByProject = enrichedProjects.map(p => {
                let allocatedCost = 0;
                const activeResources = new Set();
                (data.allocations || []).filter(a => a.projectId === p.id).forEach(alloc => {
                    const res = (data.resources || []).find(r => r.id === alloc.resourceId);
                    if (res) {
                        allocatedCost += alloc.hours * res.hourlyRate;
                        activeResources.add(res.name);
                    }
                });

                const allocatedPlanHours = (data.wbsTasks || [])
                    .filter(t => t.projectId === p.id)
                    .reduce((sum, t) => sum + (t.hours || 0), 0);

                const remaining = p.budget - allocatedCost;
                const oHealth = computeHealth(Number(p.budget) || 0, allocatedCost, p.amberThresholdPct, p.redThresholdPct);
                let statusState = "Success";
                if (remaining < 0) statusState = "Error"; else if (remaining < 10000) statusState = "Warning";
                return {
                    ...p,
                    allocatedCost,
                    remaining,
                    resourceCount: activeResources.size,
                    statusState,
                    allocatedPlanHours,
                    ...oHealth
                };
            });

            let projectionsByResource = enrichedResources.map(r => {
                let totalHours = 0, totalStandardHours = 0, totalWeekendHours = 0;
                const projectNames = new Set();
                const allocationsBreakdown = [];
                let colorIndex = 0;

                (data.allocations || []).filter(a => a.resourceId === r.id).forEach(alloc => {
                    totalHours += alloc.hours;
                    const proj = (data.projects || []).find(p => p.id === alloc.projectId);
                    if (proj) projectNames.add(proj.name);

                    const projCapacity = proj ? this.getWorkingHours(proj.startDate, proj.endDate) : 0;
                    totalStandardHours += Math.min(alloc.hours, projCapacity);
                    totalWeekendHours += Math.max(0, alloc.hours - projCapacity);

                    allocationsBreakdown.push({
                        projectName: proj ? proj.name : 'Unknown',
                        hours: alloc.hours,
                        percentage: ((alloc.hours / MAX_HOURS) * 100) + "%",
                        colorKey: String(colorIndex++ % 4)
                    });
                });

                allocationsBreakdown.forEach(ab => {
                    if (totalHours > MAX_HOURS) ab.percentage = ((ab.hours / totalHours) * 100) + "%";
                });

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

            const totalBudget = (data.projects || []).reduce((sum, p) => sum + p.budget, 0);
            const totalCost = projectionsByProject.reduce((sum, p) => sum + p.allocatedCost, 0);
            const totalCapacity = enrichedProjects.reduce((sum, p) => sum + (p.standardCapacity || 0), 0);
            const totalAllocatedHours = projectionsByProject.reduce((sum, p) => sum + (p.allocatedPlanHours || 0), 0);

            const summary = {
                totalBudget, totalCost,
                budgetConsumption: totalBudget ? (totalCost / totalBudget) * 100 : 0,
                totalCapacity, totalAllocatedHours,
                hoursUtilization: totalCapacity ? (totalAllocatedHours / totalCapacity) * 100 : 0
            };

            const projFilter = data.filters && data.filters.projectId === "__ALL__" ? "" : (data.filters && data.filters.projectId);
            const resFilter = data.filters && data.filters.resourceId === "__ALL__" ? "" : (data.filters && data.filters.resourceId);

            if (projFilter) {
                projectionsByProject = projectionsByProject.filter(p => p.id === projFilter);
                projectionsByResource = projectionsByResource.filter(r => (data.allocations || []).some(a => a.resourceId === r.id && a.projectId === projFilter));
            }
            if (resFilter) {
                projectionsByProject = projectionsByProject.filter(p => (data.allocations || []).some(a => a.projectId === p.id && a.resourceId === resFilter));
                projectionsByResource = projectionsByResource.filter(r => r.id === resFilter);
            }

            // Strictly separate ticket categories (Workstream 1): Incident, CR, Event, Problem are never merged
            const oTicketSummary = {
                Incident: { total: 0, open: 0, inProgress: 0, closed: 0 },
                CR: { total: 0, open: 0, inProgress: 0, closed: 0 },
                Event: { total: 0, open: 0, inProgress: 0, closed: 0 },
                Problem: { total: 0, open: 0, inProgress: 0, closed: 0 }
            };
            (data.tickets || []).forEach((t) => {
                if (projFilter && t.projectId !== projFilter) return;
                if (resFilter && t.resourceId !== resFilter && t.onBehalfOfId !== resFilter) return;
                const sCat = oTicketSummary[t.category] ? t.category : "Incident";
                oTicketSummary[sCat].total++;
                const sDash = t.dashboardStatus || ((t.status === "Closed" || t.status === "Resolved") ? "Closed" : (t.status === "In Progress" ? "In Progress" : "Open"));
                if (sDash === "Closed") oTicketSummary[sCat].closed++;
                else if (sDash === "In Progress") oTicketSummary[sCat].inProgress++;
                else oTicketSummary[sCat].open++;
            });

            oModel.setProperty("/analytics/enrichedProjects", enrichedProjects);
            oModel.setProperty("/analytics/enrichedResources", enrichedResources);
            oModel.setProperty("/analytics/filteredResources", filteredResources);
            oModel.setProperty("/analytics/resourceFilterSummaryText", `Showing ${filteredResources.length} of ${enrichedResources.length} resources`);
            oModel.setProperty("/analytics/projectionsByProject", projectionsByProject);
            oModel.setProperty("/analytics/projectionsByResource", projectionsByResource);
            oModel.setProperty("/analytics/summary", summary);
            oModel.setProperty("/analytics/ticketCategorySummary", oTicketSummary);
        },

        _computeTicketFilters: function () {
            const oModel = this.getView().getModel();
            const aTickets = oModel.getProperty("/tickets") || [];
            const aWorkLogs = oModel.getProperty("/workLogs") || [];
            const oFilters = oModel.getProperty("/ticketFilters") || { category: "__ALL__", dashboardStatus: "__ALL__" };
            const sCat = oFilters.category && oFilters.category !== "__ALL__" ? oFilters.category : "";
            const sDash = oFilters.dashboardStatus && oFilters.dashboardStatus !== "__ALL__" ? oFilters.dashboardStatus : "";

            const aFiltered = aTickets.filter((t) => {
                if (sCat && (t.category || "Incident") !== sCat) return false;
                if (sDash && (t.dashboardStatus || "Open") !== sDash) return false;
                return true;
            }).map((t) => {
                const dbHours = aWorkLogs.filter((wl) => wl.ticket_ID === t.id).reduce((s, wl) => s + (Number(wl.hours) || 0), 0);
                const unlogged = Number(t.unloggedHours) || 0;
                const startedMs = t.timerStartedAt ? Number(t.timerStartedAt) : NaN;
                const isRunning = Number.isFinite(startedMs) && startedMs > 0 && t.status === "In Progress";
                const liveHours = dbHours + unlogged + (isRunning ? Math.max(0, (Date.now() - startedMs) / 3600000) : 0);
                return Object.assign({}, t, {
                    isTimerRunning: isRunning,
                    liveWorkedHours: Math.round(liveHours * 100) / 100,
                    elapsedDisplay: this._formatElapsed(liveHours),
                    canStartTimer: !isRunning && t.dashboardStatus !== "Closed",
                    canPauseTimer: isRunning,
                    canStopTimer: isRunning || unlogged > 0 || t.status === "Paused"
                });
            });
            oModel.setProperty("/ticketsForDisplay", aFiltered);
        },

        onTicketFilterChange: function () { this._computeTicketFilters(); },

        onClearTicketFilters: function () {
            this.getView().getModel().setProperty("/ticketFilters", { category: "__ALL__", dashboardStatus: "__ALL__" });
            this._computeTicketFilters();
        },

        onFilterChange: function () { this._calculateAnalytics(); },
        onClearFilters: function () {
            this.getView().getModel().setProperty("/filters", { projectId: "", resourceId: "" });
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
                sheetName: "",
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
                sheetName: obj.sheetName ? String(obj.sheetName) : "",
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
            const aCleanBase = {};
            Object.keys(nextMapping).forEach((k) => {
                if (nextMapping[k] && nextMapping[k] !== "__UNMAPPED__") {
                    aCleanBase[k] = nextMapping[k];
                }
            });
            const aMatched = autoMatchSchemaFields(TICKET_MAPPING_FIELDS, aHeaders, aCleanBase);
            aMatched.forEach((item) => {
                nextMapping[item.key] = item.selectedHeader === "__UNMAPPED__" ? "" : item.selectedHeader;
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

        _getShiftHoursForTimeline: function (sStartDate, sEndDate, sSupportShift) {
            const weekdaysHours = this.getWorkingHours(sStartDate, sEndDate);
            const weekdays = weekdaysHours / 8;
            if (weekdays <= 0) return { hours: 0, label: sSupportShift || "8/5" };

            const sShift = (sSupportShift || "8/5").trim();
            if (sShift === "16/5") {
                return { hours: weekdays * 16, label: "16/5" };
            }
            if (sShift === "24/5") {
                return { hours: weekdays * 24, label: "24/5" };
            }
            if (sShift === "24/7") {
                const startMs = this._parseDateToUtcMidnightTimestamp(sStartDate);
                const endMs = this._parseDateToUtcMidnightTimestamp(sEndDate);
                const calDays = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
                    ? Math.floor((endMs - startMs) / 86400000) + 1
                    : weekdays;
                return { hours: calDays * 24, label: "24/7" };
            }
            return { hours: weekdays * 8, label: "8/5" };
        },

        _computeEstimatedProjectBudget: function (oProjDraft, aResources) {
            const oStart = oProjDraft && oProjDraft.startDate;
            const oEnd = oProjDraft && oProjDraft.endDate;
            const oShiftInfo = this._getShiftHoursForTimeline(oStart, oEnd, oProjDraft && oProjDraft.supportShift);
            if (!oShiftInfo.hours) {
                return {
                    estimatedBudget: 0,
                    estimatedBudgetDisplay: "$0.00",
                    estimatedBudgetFormula: "Set Start Date, End Date & Roles/FTEs to calculate"
                };
            }

            const aResList = aResources || [];
            const aRates = aResList.map((r) => Number(r.hourlyRate) || 0).filter((v) => v > 0);
            const avgOverallRate = aRates.length > 0
                ? aRates.reduce((acc, v) => acc + v, 0) / aRates.length
                : 75;

            const getAvgRateForRole = (sRole) => {
                const normRole = String(sRole || "").trim().toLowerCase();
                if (!normRole) return avgOverallRate;
                const matching = aResList.filter((r) =>
                    Array.isArray(r.roles) && r.roles.some((rr) => String(rr || "").trim().toLowerCase() === normRole)
                );
                const mRates = matching.map((r) => Number(r.hourlyRate) || 0).filter((v) => v > 0);
                if (mRates.length > 0) {
                    return mRates.reduce((acc, v) => acc + v, 0) / mRates.length;
                }
                return avgOverallRate;
            };

            const aValidRoles = (oProjDraft.requiredRoles || []).filter((r) => r && r.role && (parseFloat(r.count) || 0) > 0);
            const fBudgetedFtes = parseFloat(oProjDraft.budgetedFtes) || 0;
            let baseCost = 0;
            let basisDesc = "";

            if (aValidRoles.length > 0) {
                aValidRoles.forEach((r) => {
                    const count = parseFloat(r.count) || 0;
                    baseCost += count * getAvgRateForRole(r.role) * oShiftInfo.hours;
                });
                const totalRoleHeads = aValidRoles.reduce((acc, r) => acc + (parseFloat(r.count) || 0), 0);
                basisDesc = `${totalRoleHeads} req resource${totalRoleHeads === 1 ? "" : "s"}`;
            } else if (fBudgetedFtes > 0) {
                baseCost = fBudgetedFtes * avgOverallRate * oShiftInfo.hours;
                basisDesc = `${fBudgetedFtes} FTE @ $${Math.round(avgOverallRate)}/hr`;
            } else {
                return {
                    estimatedBudget: 0,
                    estimatedBudgetDisplay: "$0.00",
                    estimatedBudgetFormula: "Select Modules in Scope / Req. Resources or enter Budgeted FTEs"
                };
            }

            const bOnCall = Boolean(oProjDraft.onCallSupport);
            const finalCost = Math.round((bOnCall ? baseCost * 1.15 : baseCost) * 100) / 100;
            const onCallSuffix = bOnCall ? " + 15% On-Call" : "";
            return {
                estimatedBudget: finalCost,
                estimatedBudgetDisplay: this.formatCurrency(finalCost),
                estimatedBudgetFormula: `${basisDesc} × ${oShiftInfo.hours}h (${oShiftInfo.label})${onCallSuffix}`
            };
        },

        _recalculateProjectEstimatedBudget: function () {
            const oModel = this.getView().getModel();
            const oProj = oModel.getProperty("/newProject") || {};
            const aResources = oModel.getProperty("/resources") || [];
            const oCalc = this._computeEstimatedProjectBudget(oProj, aResources);
            oModel.setProperty("/newProject/estimatedBudget", oCalc.estimatedBudget);
            oModel.setProperty("/newProject/estimatedBudgetDisplay", oCalc.estimatedBudgetDisplay);
            oModel.setProperty("/newProject/estimatedBudgetFormula", oCalc.estimatedBudgetFormula);
        },

        onRecalcProjectEstimatedBudget: function (oEvent) {
            if (oEvent && oEvent.getParameter && oEvent.getSource && oEvent.getSource().isA && oEvent.getSource().isA("sap.m.CheckBox")) {
                const bSelected = oEvent.getParameter("selected");
                this.getView().getModel().setProperty("/newProject/onCallSupport", Boolean(bSelected));
            }
            this._recalculateProjectEstimatedBudget();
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
                    autoScoped: true
                };
            });

            oModel.setProperty("/newProject/requiredRoles", aSyncedScopeRoles.concat(aManualRoles));
            this._recalculateProjectEstimatedBudget();
        },

        onApplyEstimatedBudget: function () {
            const oModel = this.getView().getModel();
            const fEst = Number(oModel.getProperty("/newProject/estimatedBudget")) || 0;
            oModel.setProperty("/newProject/budget", String(fEst));
            MessageToast.show("Applied calculated estimate to Project Budget Scope.");
        },

        onAddProject: function () {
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
                    status: "Draft",
                    customerId: "",
                    sapLandscape: "S/4HANA",
                    projectType: "Implementation",
                    engagementModel: "Time and Material",
                    owningDepartmentId: "",
                    isHomeProject: false,
                    projectManagerId: "",
                    deliveryHeadId: "",
                    budget: "",
                    estimatedBudget: 0,
                    estimatedBudgetDisplay: "$0.00",
                    estimatedBudgetFormula: "Set Start Date, End Date & Roles/FTEs to calculate",
                    startDate: "",
                    endDate: "",
                    billingBasis: "Billable",
                    rateModel: "Rate Card",
                    blendedRate: 0,
                    currency: "USD",
                    workingCalendarId: "",
                    ticketToolRef: "Manual / Excel",
                    ticketPrefix: "",
                    ticketMandatory: false,
                    reportingTimeZone: "UTC",
                    midnightRule: "Shift Start Date",
                    amberThresholdPct: 80,
                    redThresholdPct: 100,
                    scopeModules: [],
                    scopeCoverage: [],
                    budgetedFtes: "",
                    supportShift: "",
                    clientBusinessShift: "",
                    onCallSupport: false,
                    onCallNotes: "",
                    requiredRoles: [],
                    projectModules: [],
                    budgetVersions: [],
                    revisionReason: "",
                    revisionAmount: "",
                    templateId: ""
                },
                null
            );
            oModel.setProperty("/newProject", oDraft);
            this._openDialog("CreateProject");
        },

        onEditProject: function (oEvent) {
            const oItem = oEvent.getSource().getBindingContext().getObject();
            const oModel = this.getView().getModel();
            const itemCopy = JSON.parse(JSON.stringify(oItem));
            itemCopy.templateId = itemCopy.templateId || "";
            itemCopy.status = itemCopy.status || "Active";
            itemCopy.customerId = itemCopy.customerId || "";
            itemCopy.sapLandscape = itemCopy.sapLandscape || "S/4HANA";
            itemCopy.projectType = itemCopy.projectType || "Implementation";
            itemCopy.engagementModel = itemCopy.engagementModel || "Time and Material";
            itemCopy.owningDepartmentId = itemCopy.owningDepartmentId || "";
            itemCopy.isHomeProject = Boolean(itemCopy.isHomeProject);
            itemCopy.projectManagerId = itemCopy.projectManagerId || "";
            itemCopy.deliveryHeadId = itemCopy.deliveryHeadId || "";
            itemCopy.billingBasis = itemCopy.billingBasis || "Billable";
            itemCopy.rateModel = itemCopy.rateModel || "Rate Card";
            itemCopy.blendedRate = itemCopy.blendedRate || 0;
            itemCopy.currency = itemCopy.currency || "USD";
            itemCopy.workingCalendarId = itemCopy.workingCalendarId || "";
            itemCopy.ticketToolRef = itemCopy.ticketToolRef || "Manual / Excel";
            itemCopy.ticketPrefix = itemCopy.ticketPrefix || "";
            itemCopy.ticketMandatory = Boolean(itemCopy.ticketMandatory);
            itemCopy.reportingTimeZone = itemCopy.reportingTimeZone || "UTC";
            itemCopy.midnightRule = itemCopy.midnightRule || "Shift Start Date";
            itemCopy.amberThresholdPct = itemCopy.amberThresholdPct != null ? itemCopy.amberThresholdPct : 80;
            itemCopy.redThresholdPct = itemCopy.redThresholdPct != null ? itemCopy.redThresholdPct : 100;
            itemCopy.scopeModules = this._parseStringArrayField(itemCopy.scopeModules);
            itemCopy.scopeCoverage = this._parseStringArrayField(itemCopy.scopeCoverage);
            itemCopy.budget = itemCopy.budget ? String(itemCopy.budget) : "";
            itemCopy.budgetedFtes = itemCopy.budgetedFtes ? String(itemCopy.budgetedFtes) : "";
            itemCopy.supportShift = itemCopy.supportShift || "";
            itemCopy.clientBusinessShift = itemCopy.clientBusinessShift || "";
            itemCopy.onCallSupport = Boolean(itemCopy.onCallSupport);
            itemCopy.onCallNotes = itemCopy.onCallNotes || "";
            itemCopy.revisionReason = "";
            itemCopy.revisionAmount = "";
            itemCopy.projectModules = Array.isArray(itemCopy.projectModules) ? itemCopy.projectModules : [];
            itemCopy.budgetVersions = Array.isArray(itemCopy.budgetVersions) ? itemCopy.budgetVersions : [];
            itemCopy.requiredRoles = (itemCopy.requiredRoles || []).map((r) => ({
                ...r,
                autoScoped: itemCopy.scopeModules.includes(r.role)
            }));

            this._applyMappingPreviewToNewProject(itemCopy, itemCopy.ticketMapping);
            const oCalc = this._computeEstimatedProjectBudget(itemCopy, oModel.getProperty("/resources") || []);
            itemCopy.estimatedBudget = oCalc.estimatedBudget;
            itemCopy.estimatedBudgetDisplay = oCalc.estimatedBudgetDisplay;
            itemCopy.estimatedBudgetFormula = oCalc.estimatedBudgetFormula;

            // Store original template ID to detect changes on save
            oModel.setProperty("/editingOriginalTemplateId", itemCopy.templateId || "");
            oModel.setProperty("/editingProjectId", itemCopy.id);
            oModel.setProperty("/newProject", itemCopy);
            this._openDialog("CreateProject");
        },

        onProjectTypeChange: function (oEvent) {
            const oModel = this.getView().getModel();
            const sType = oEvent.getSource().getSelectedKey();
            if (sType === "Home") {
                oModel.setProperty("/newProject/isHomeProject", true);
                oModel.setProperty("/newProject/billingBasis", "Non-Billable");
            }
        },

        onHomeProjectToggle: function (oEvent) {
            const oModel = this.getView().getModel();
            const bHome = Boolean(oEvent.getParameter("selected"));
            if (bHome) {
                oModel.setProperty("/newProject/projectType", "Home");
                oModel.setProperty("/newProject/billingBasis", "Non-Billable");
            }
        },

        onAddProjectModuleRow: function () {
            const oModel = this.getView().getModel();
            const aMods = oModel.getProperty("/newProject/projectModules") || [];
            aMods.push({
                id: "",
                moduleCode: "",
                moduleName: "",
                scopeDescription: "",
                moduleLeadId: "",
                budgetedHours: 0,
                allowIncident: true,
                allowCR: true,
                allowEvent: true,
                allowProblem: true,
                isBillable: true
            });
            oModel.setProperty("/newProject/projectModules", [...aMods]);
        },

        onDeleteProjectModuleRow: function (oEvent) {
            const oModel = this.getView().getModel();
            const sPath = oEvent.getSource().getBindingContext().getPath();
            const idx = parseInt(sPath.split("/").pop(), 10);
            const aMods = oModel.getProperty("/newProject/projectModules") || [];
            aMods.splice(idx, 1);
            oModel.setProperty("/newProject/projectModules", [...aMods]);
        },

        onCreateBudgetRevisionFromProject: async function () {
            const oModel = this.getView().getModel();
            const sProjectId = oModel.getProperty("/editingProjectId");
            if (!sProjectId) {
                MessageToast.show("Please save the project first before creating a budget revision.");
                return;
            }
            const sReason = String(oModel.getProperty("/newProject/revisionReason") || "").trim();
            const fAmount = parseFloat(oModel.getProperty("/newProject/revisionAmount"));
            if (!sReason || !Number.isFinite(fAmount) || fAmount <= 0) {
                MessageToast.show("Enter a revision reason and positive budget amount.");
                return;
            }
            try {
                const aMods = oModel.getProperty("/newProject/projectModules") || [];
                const fTotalHrs = aMods.reduce((sum, m) => sum + (Number(m.budgetedHours) || 0), 0) || 100;
                const aLines = [{
                    moduleCode: (aMods[0] && aMods[0].moduleCode) || "ALL",
                    role: (aMods[0] && aMods[0].moduleCode) || "Team",
                    plannedHeadcount: parseFloat(oModel.getProperty("/newProject/budgetedFtes")) || 1,
                    plannedHoursPerMonth: fTotalHrs,
                    totalPlannedHours: fTotalHrs,
                    rate: Math.round((fAmount / fTotalHrs) * 100) / 100,
                    plannedAmount: fAmount
                }];
                const oResp = await this._serviceFetch(apiConfig.serviceUrl("/createBudgetRevision"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        projectId: sProjectId,
                        reason: sReason,
                        linesJson: JSON.stringify(aLines),
                        approveImmediate: false
                    })
                });
                MessageToast.show(`Budget revision "${oResp.versionLabel}" created (${oResp.status}).`);
                await this._loadBackendData();
                const oUpdatedProj = (oModel.getProperty("/projects") || []).find((p) => p.id === sProjectId);
                if (oUpdatedProj) {
                    oModel.setProperty("/newProject/budgetVersions", oUpdatedProj.budgetVersions || []);
                    oModel.setProperty("/newProject/budget", String(oUpdatedProj.budget || 0));
                    oModel.setProperty("/newProject/revisionReason", "");
                    oModel.setProperty("/newProject/revisionAmount", "");
                }
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to create budget revision."));
            }
        },

        onApproveBudgetRevision: async function (oEvent) {
            const oBv = oEvent.getSource().getBindingContext().getObject();
            if (!oBv || !oBv.id) return;
            const oModel = this.getView().getModel();
            const sProjectId = oModel.getProperty("/editingProjectId");
            try {
                const oResp = await this._serviceFetch(apiConfig.serviceUrl("/approveBudgetRevision"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        budgetVersionId: oBv.id,
                        reason: "Approved via Practice Head governance action"
                    })
                });
                MessageToast.show(`Approved ${oResp.versionLabel}. Project budget updated.`);
                await this._loadBackendData();
                const oUpdatedProj = (oModel.getProperty("/projects") || []).find((p) => p.id === sProjectId);
                if (oUpdatedProj) {
                    oModel.setProperty("/newProject/budgetVersions", oUpdatedProj.budgetVersions || []);
                    oModel.setProperty("/newProject/budget", String(oUpdatedProj.budget || 0));
                }
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to approve budget revision."));
            }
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
            this._openTicketMappingDialog(oCurrent.fileName || "Saved Sample", oCurrent.sampleHeaders, oCurrent.mapping, "project", "", [], oCurrent.sheetName);
        },

        _loadSampleHeadersAndOpenMapping: async function (oFile, sMode, sTargetProjectId) {
            try {
                const oParsed = await this._extractSpreadsheetData(oFile);
                const aSheetList = oParsed.sheets || [];
                const aAllHeaders = aSheetList.reduce((all, sheet) => all.concat(sheet.headers || []), oParsed.headers || []);
                if (aAllHeaders.length === 0) {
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
                    if (prevHeader && aAllHeaders.includes(prevHeader)) {
                        mInitial[f.key] = prevHeader;
                    }
                });

                const oInitialSheet = aSheetList.find((sheet) => sheet.name === oExisting.sheetName && sheet.headers.length > 0)
                    || aSheetList.find((sheet) => sheet.headers.length > 0)
                    || aSheetList[0];
                this._openTicketMappingDialog(
                    oParsed.fileName,
                    (oInitialSheet && oInitialSheet.headers) || oParsed.headers,
                    mInitial,
                    sMode,
                    sTargetProjectId,
                    aSheetList,
                    oInitialSheet && oInitialSheet.name
                );
            } catch (e) {
                MessageBox.error("Error reading sample file. Ensure it is a valid Excel or CSV file.");
                console.error("Sample header read error", e);
            }
        },

        _openTicketMappingDialog: function (sFileName, aHeaders, mMapping, sMode, sTargetProjectId, aSheets, sSelectedSheetName) {
            const oModel = this.getView().getModel();
            const aCleanHeaders = (aHeaders || []).map((h) => String(h || "").trim()).filter(Boolean);
            const aSheetList = Array.isArray(aSheets) && aSheets.length > 0
                ? aSheets.map((sheet) => ({
                    name: sheet.name,
                    headers: (sheet.headers || []).map((h) => String(h || "").trim()).filter(Boolean),
                    rowCount: Number(sheet.rowCount) || 0
                }))
                : [{ name: sSelectedSheetName || "", headers: aCleanHeaders, rowCount: 0 }];
            const sActiveSheetName = aSheetList.some((sheet) => sheet.name === sSelectedSheetName)
                ? sSelectedSheetName
                : aSheetList[0].name;
            const oActiveSheet = aSheetList.find((sheet) => sheet.name === sActiveSheetName);
            const aActiveHeaders = oActiveSheet ? oActiveSheet.headers : aCleanHeaders;
            const aHeaderOptions = [{ key: "__UNMAPPED__", text: "-- Not mapped --" }].concat(
                aActiveHeaders.map((h) => ({ key: h, text: h }))
            );
            const aSheetOptions = aSheetList.map((sheet) => ({
                key: sheet.name,
                text: `${sheet.name} (${sheet.headers.length} cols, ${sheet.rowCount} rows)`
            }));
            const mSheetMappings = {};
            aSheetList.forEach((sheet) => {
                const mSheetMapping = createEmptyTicketMappingFields();
                TICKET_MAPPING_FIELDS.forEach((f) => {
                    const val = mMapping && mMapping[f.key] ? String(mMapping[f.key]).trim() : "";
                    mSheetMapping[f.key] = sheet.headers.includes(val) ? val : "";
                });
                mSheetMappings["sheet:" + sheet.name] = mSheetMapping;
            });
            const mCopy = mSheetMappings["sheet:" + sActiveSheetName] || createEmptyTicketMappingFields();

            oModel.setProperty("/ticketMappingDialog", {
                mode: sMode || "project",
                targetProjectId: sTargetProjectId || "",
                fileName: sFileName || "Sample File",
                sheetName: sActiveSheetName,
                headerCount: aActiveHeaders.length,
                sampleHeaders: aActiveHeaders,
                headerOptions: aHeaderOptions,
                sheets: aSheetList,
                sheetOptions: aSheetOptions,
                selectedSheetName: sActiveSheetName,
                activeSheetName: sActiveSheetName,
                sheetMappings: mSheetMappings,
                mapping: mCopy
            });
            this._openDialog("TicketMapping");
        },

        onTicketMappingSheetChange: function (oEvent) {
            const sSheetName = oEvent.getParameter("selectedItem") && oEvent.getParameter("selectedItem").getKey();
            if (!sSheetName) return;

            const oModel = this.getView().getModel();
            const oState = oModel.getProperty("/ticketMappingDialog") || {};
            const sCurrentSheetName = oState.activeSheetName || oState.selectedSheetName;
            const oNextSheet = (oState.sheets || []).find((sheet) => sheet.name === sSheetName);
            if (!oNextSheet) return;

            const mSheetMappings = Object.assign({}, oState.sheetMappings || {});
            mSheetMappings["sheet:" + sCurrentSheetName] = Object.assign({}, oState.mapping || {});
            const mNextMapping = Object.assign(createEmptyTicketMappingFields(), mSheetMappings["sheet:" + sSheetName] || {});
            TICKET_MAPPING_FIELDS.forEach((field) => {
                if (mNextMapping[field.key] && !oNextSheet.headers.includes(mNextMapping[field.key])) {
                    mNextMapping[field.key] = "";
                }
            });
            mSheetMappings["sheet:" + sSheetName] = mNextMapping;

            const aHeaderOptions = [{ key: "__UNMAPPED__", text: "-- Not mapped --" }].concat(
                oNextSheet.headers.map((header) => ({ key: header, text: header }))
            );
            oModel.setProperty("/ticketMappingDialog/selectedSheetName", sSheetName);
            oModel.setProperty("/ticketMappingDialog/activeSheetName", sSheetName);
            oModel.setProperty("/ticketMappingDialog/sheetName", sSheetName);
            oModel.setProperty("/ticketMappingDialog/sampleHeaders", oNextSheet.headers);
            oModel.setProperty("/ticketMappingDialog/headerCount", oNextSheet.headers.length);
            oModel.setProperty("/ticketMappingDialog/headerOptions", aHeaderOptions);
            oModel.setProperty("/ticketMappingDialog/sheetMappings", mSheetMappings);
            oModel.setProperty("/ticketMappingDialog/mapping", mNextMapping);
        },

        onAutoMatchTicketMapping: function () {
            const oModel = this.getView().getModel();
            const aHeaders = oModel.getProperty("/ticketMappingDialog/sampleHeaders") || [];
            const mCurrent = oModel.getProperty("/ticketMappingDialog/mapping") || {};
            const mMatched = this._autoMatchMappingFromHeaders(aHeaders, mCurrent);
            oModel.setProperty("/ticketMappingDialog/mapping", mMatched);
            const mSheetMappings = Object.assign({}, oModel.getProperty("/ticketMappingDialog/sheetMappings") || {});
            const sActiveSheetName = oModel.getProperty("/ticketMappingDialog/activeSheetName") || oModel.getProperty("/ticketMappingDialog/selectedSheetName");
            mSheetMappings["sheet:" + sActiveSheetName] = mMatched;
            oModel.setProperty("/ticketMappingDialog/sheetMappings", mSheetMappings);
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
                sheetName: oDlgState.activeSheetName || oDlgState.selectedSheetName || "",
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
            roles.push({ role: "", count: 1, autoScoped: false });
            this.getView().getModel().setProperty("/newProject/requiredRoles", roles);
            this._recalculateProjectEstimatedBudget();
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
            this._recalculateProjectEstimatedBudget();
        },

        onAddCustomRole: async function () {
            const oModel = this.getView().getModel();
            const newRole = (oModel.getProperty("/newCustomRole") || "").trim();
            const availableRoles = oModel.getProperty("/availableRoles") || [];
            if (newRole && !availableRoles.includes(newRole)) {
                availableRoles.push(newRole);
                oModel.setProperty("/availableRoles", [...availableRoles]);

                const oODataModel = this.getOwnerComponent && this.getOwnerComponent() ? this._getODataModel() : null;
                if (oODataModel) {
                    try {
                        this._createEntry(oODataModel, "/Roles", {
                            name: newRole,
                            isCustom: true
                        });
                        await oODataModel.submitBatch(BATCH_GROUP);
                    } catch (e) {
                        // eslint-disable-next-line no-console
                        console.error("Failed to persist custom role", e);
                    }
                }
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
                const fEstimatedBudget = this._computeEstimatedProjectBudget(newProj, oModel.getProperty("/resources") || []).estimatedBudget || 0;
                const sTemplateId = newProj.templateId ? String(newProj.templateId).trim() : null;
                const oAuth = oModel.getProperty("/auth") || {};
                const aCreatedPromises = [];

                const oProjectMetaPayload = {
                    name: newProj.name,
                    status: newProj.status || "Active",
                    customer_ID: newProj.customerId || null,
                    sapLandscape: newProj.sapLandscape || "S/4HANA",
                    projectType: newProj.isHomeProject ? "Home" : (newProj.projectType || "Implementation"),
                    engagementModel: newProj.engagementModel || "Time and Material",
                    owningDepartment_ID: newProj.owningDepartmentId || null,
                    projectManager_ID: newProj.projectManagerId || null,
                    deliveryHead_ID: newProj.deliveryHeadId || null,
                    isHomeProject: Boolean(newProj.isHomeProject),
                    billingBasis: newProj.isHomeProject ? "Non-Billable" : (newProj.billingBasis || "Billable"),
                    rateModel: newProj.rateModel || "Rate Card",
                    blendedRate: parseFloat(newProj.blendedRate) || 0,
                    currency: newProj.currency || "USD",
                    workingCalendar_ID: newProj.workingCalendarId || null,
                    ticketToolRef: newProj.ticketToolRef || "Manual / Excel",
                    ticketPrefix: String(newProj.ticketPrefix || "").trim(),
                    ticketMandatory: Boolean(newProj.ticketMandatory),
                    reportingTimeZone: String(newProj.reportingTimeZone || "UTC").trim() || "UTC",
                    midnightRule: newProj.midnightRule || "Shift Start Date",
                    amberThresholdPct: parseFloat(newProj.amberThresholdPct) || 80,
                    redThresholdPct: parseFloat(newProj.redThresholdPct) || 100,
                    estimatedBudget: fEstimatedBudget,
                    startDate: this._formatDateForOData(newProj.startDate),
                    endDate: this._formatDateForOData(newProj.endDate),
                    scopeModules: sScopeModules,
                    scopeCoverage: sScopeCoverage,
                    budgetedFtes: fBudgetedFtes,
                    supportShift: sSupportShift,
                    clientBusinessShift: sClientBusinessShift,
                    onCallSupport: bOnCallSupport,
                    onCallNotes: sOnCallNotes,
                    ticketMapping: sSerializedTicketMapping,
                    template_ID: sTemplateId
                };

                if (!editId || newProj.status !== "Active" || oAuth.isPracticeHead || oAuth.isAdmin) {
                    oProjectMetaPayload.budget = fManualBudget;
                }

                if (editId) {
                    const oBinding = oODataModel.bindContext(sPathProject);
                    await oBinding.requestObject();
                    const oCtx = oBinding.getBoundContext();
                    Object.keys(oProjectMetaPayload).forEach((k) => {
                        oCtx.setProperty(k, oProjectMetaPayload[k]);
                    });

                    const aExistingRoles = await this._loadProjectRolesForProject(oODataModel, sProjectId);
                    for (const oRoleCtx of aExistingRoles) {
                        if (oRoleCtx.delete) {
                            oRoleCtx.delete(BATCH_GROUP);
                        }
                    }
                    const requiredRoles = (newProj.requiredRoles || []).filter(r => r && r.role);
                    for (const r of requiredRoles) {
                        const oRoleCtx = this._createEntry(oODataModel, "/ProjectRoles", {
                            project_ID: sProjectId,
                            role: r.role || "",
                            count: parseInt(r.count, 10) || 1
                        });
                        if (oRoleCtx && oRoleCtx.created) aCreatedPromises.push(oRoleCtx.created());
                    }

                    const oModListBinding = oODataModel.bindList("/ProjectModules", undefined, undefined, [new Filter("project_ID", FilterOperator.EQ, sProjectId)]);
                    const aExistingModContexts = await oModListBinding.requestContexts(0, 500);
                    for (const oModCtx of aExistingModContexts) {
                        if (oModCtx.delete) oModCtx.delete(BATCH_GROUP);
                    }
                    const aProjMods = (newProj.projectModules || []).filter((pm) => pm && pm.moduleCode);
                    for (const pm of aProjMods) {
                        const oModCtx = this._createEntry(oODataModel, "/ProjectModules", {
                            project_ID: sProjectId,
                            moduleCode: pm.moduleCode,
                            moduleName: pm.moduleName || pm.moduleCode,
                            scopeDescription: pm.scopeDescription || "",
                            moduleLead_ID: pm.moduleLeadId || null,
                            budgetedHours: parseFloat(pm.budgetedHours) || 0,
                            allowIncident: pm.allowIncident !== false,
                            allowCR: pm.allowCR !== false,
                            allowEvent: pm.allowEvent !== false,
                            allowProblem: pm.allowProblem !== false,
                            isBillable: pm.isBillable !== false
                        });
                        if (oModCtx && oModCtx.created) aCreatedPromises.push(oModCtx.created());
                    }
                } else {
                    const oProjCtx = this._createEntry(oODataModel, "/Projects", Object.assign({ ID: sProjectId }, oProjectMetaPayload));
                    if (oProjCtx && oProjCtx.created) aCreatedPromises.push(oProjCtx.created());

                    const requiredRoles = (newProj.requiredRoles || []).filter(r => r && r.role);
                    for (const r of requiredRoles) {
                        const oRoleCtx = this._createEntry(oODataModel, "/ProjectRoles", {
                            project_ID: sProjectId,
                            role: r.role || "",
                            count: parseInt(r.count, 10) || 1
                        });
                        if (oRoleCtx && oRoleCtx.created) aCreatedPromises.push(oRoleCtx.created());
                    }

                    const aProjMods = (newProj.projectModules || []).filter((pm) => pm && pm.moduleCode);
                    for (const pm of aProjMods) {
                        const oModCtx = this._createEntry(oODataModel, "/ProjectModules", {
                            project_ID: sProjectId,
                            moduleCode: pm.moduleCode,
                            moduleName: pm.moduleName || pm.moduleCode,
                            scopeDescription: pm.scopeDescription || "",
                            moduleLead_ID: pm.moduleLeadId || null,
                            budgetedHours: parseFloat(pm.budgetedHours) || 0,
                            allowIncident: pm.allowIncident !== false,
                            allowCR: pm.allowCR !== false,
                            allowEvent: pm.allowEvent !== false,
                            allowProblem: pm.allowProblem !== false,
                            isBillable: pm.isBillable !== false
                        });
                        if (oModCtx && oModCtx.created) aCreatedPromises.push(oModCtx.created());
                    }
                }

                await Promise.all([oODataModel.submitBatch(BATCH_GROUP), ...aCreatedPromises]);
                this.byId("CreateProjectDialog").close();
                MessageToast.show(editId ? "Project Updated" : "Project Saved");
                await this._loadBackendData();

                // Auto-import template tasks into WBS
                if (!editId && newProj.templateId) {
                    // New project: import template tasks
                    await this._autoImportTemplateToWBS(sProjectId, newProj.templateId, newProj.startDate, false);
                } else if (editId) {
                    // Edit: check if template changed
                    const sOldTemplateId = oModel.getProperty("/editingOriginalTemplateId") || "";
                    const sNewTemplateId = newProj.templateId || "";
                    if (sNewTemplateId !== sOldTemplateId) {
                        // Template changed — delete old WBS tasks and import new ones
                        await this._autoImportTemplateToWBS(sProjectId, sNewTemplateId, newProj.startDate, true);
                    }
                }
            } catch (e) {
                try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageBox.error(this._extractErrorMessage(e, editId ? "Failed to update project" : "Failed to create project"));
                // eslint-disable-next-line no-console
                console.error(e);
            }
        },

        onCloneProject: function (oEvent) {
            const oItem = oEvent.getSource().getBindingContext().getObject();
            const oModel = this.getView().getModel();
            const aProjects = oModel.getProperty("/projects") || [];
            let maxId = 0;
            aProjects.forEach((p) => {
                if (p.id && p.id.startsWith("P")) {
                    const num = parseInt(p.id.substring(1), 10);
                    if (num > maxId) maxId = num;
                }
            });
            const sNewId = `P${String(maxId + 1).padStart(3, "0")}`;
            oModel.setProperty("/cloneProject", {
                sourceId: oItem.id,
                sourceName: oItem.name,
                newProjectId: sNewId,
                newName: `${oItem.name} (Copy)`,
                newStartDate: oItem.startDate || "",
                newEndDate: oItem.endDate || ""
            });
            this._openDialog("CloneProject");
        },

        onCloseCloneProjectDialog: function () {
            const oDialog = this.byId("CloneProjectDialog");
            if (oDialog) oDialog.close();
        },

        onConfirmCloneProject: async function () {
            const oModel = this.getView().getModel();
            const oClone = oModel.getProperty("/cloneProject") || {};
            if (!oClone.newProjectId || !oClone.newName) {
                MessageToast.show("New Project ID and Name are required.");
                return;
            }
            try {
                await this._serviceFetch(apiConfig.serviceUrl("/cloneProject"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        projectId: oClone.sourceId,
                        newProjectId: oClone.newProjectId,
                        newName: oClone.newName,
                        newStartDate: this._formatDateForOData(oClone.newStartDate),
                        newEndDate: this._formatDateForOData(oClone.newEndDate)
                    })
                });
                this.onCloseCloneProjectDialog();
                MessageToast.show(`Project cloned as ${oClone.newProjectId} (Draft).`);
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to clone project."));
            }
        },

        _buildEmptyBulkUploadState: function (sUploadType, bLockedTarget) {
            return {
                uploadType: sUploadType || "projects",
                lockedTarget: Boolean(bLockedTarget),
                fileName: "",
                sheets: [],
                sheetOptions: [],
                selectedSheetName: "",
                activeSheetName: "",
                headers: [],
                headerOptions: [{ key: "__UNMAPPED__", text: "-- Not mapped --" }],
                headerCount: 0,
                parsedRowCount: 0,
                parsedRows: [],
                mappingFields: [],
                mappedCount: 0,
                totalFieldCount: 0,
                report: [],
                successCount: 0,
                errorCount: 0
            };
        },

        onOpenBulkUploadDialog: function () {
            this.getView().getModel().setProperty("/bulkUpload", this._buildEmptyBulkUploadState("projects", false));
            this._openDialog("BulkUpload");
        },

        onOpenBulkUploadRosters: function () {
            this.getView().getModel().setProperty("/bulkUpload", this._buildEmptyBulkUploadState("rosters", false));
            this._openDialog("BulkUpload");
        },

        onOpenBulkUploadResources: function () {
            const oFileUploader = this.byId("resourcesExcelFileUploader");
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
            this._promptFilePicker(".xlsx,.xls,.csv", (oFile) => {
                this._parseAndOpenBulkMapping(oFile, "resources", true);
            });
        },

        onImportResourcesExcelFile: function (oEvent) {
            const oFile = oEvent.getParameter("files") && oEvent.getParameter("files")[0];
            if (!oFile) return;
            this._parseAndOpenBulkMapping(oFile, "resources", true);
            const oUploader = oEvent.getSource();
            if (oUploader && typeof oUploader.clear === "function") oUploader.clear();
        },

        onResourceFilterChange: function () {
            this._calculateAnalytics();
        },

        onClearResourceFilters: function () {
            this.getView().getModel().setProperty("/resourceFilters", {
                search: "",
                departmentId: "__ALL__",
                location: "__ALL__",
                module: "__ALL__",
                emplContr: "__ALL__"
            });
            this._calculateAnalytics();
        },

        onCloseBulkUploadDialog: function () {
            const oDialog = this.byId("BulkUploadDialog");
            if (oDialog) oDialog.close();
        },

        onTriggerBulkMasterUpload: function () {
            const oFileUploader = this.byId("bulkMasterFileUploader");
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
            this._promptFilePicker(".xlsx,.xls,.csv", (oFile) => {
                const oModel = this.getView().getModel();
                const sType = oModel.getProperty("/bulkUpload/uploadType") || "resources";
                const bLocked = Boolean(oModel.getProperty("/bulkUpload/lockedTarget"));
                this._parseAndOpenBulkMapping(oFile, sType, bLocked);
            });
        },

        onBulkMasterFileSelected: function (oEvent) {
            const oFile = oEvent.getParameter("files") && oEvent.getParameter("files")[0];
            if (!oFile) return;
            const oModel = this.getView().getModel();
            const sType = oModel.getProperty("/bulkUpload/uploadType") || "resources";
            const bLocked = Boolean(oModel.getProperty("/bulkUpload/lockedTarget"));
            this._parseAndOpenBulkMapping(oFile, sType, bLocked);
            const oUploader = oEvent.getSource();
            if (oUploader && typeof oUploader.clear === "function") oUploader.clear();
        },

        _recomputeBulkMappingCounts: function (aMappingFields) {
            const oModel = this.getView().getModel();
            const aFields = aMappingFields || oModel.getProperty("/bulkUpload/mappingFields") || [];
            const iMapped = aFields.filter((f) => f.selectedHeader && f.selectedHeader !== "__UNMAPPED__").length;
            oModel.setProperty("/bulkUpload/mappedCount", iMapped);
            oModel.setProperty("/bulkUpload/totalFieldCount", aFields.length);
        },

        _runBulkAutoMatch: function (aHeaders, sUploadType, bPreserveExisting) {
            const oModel = this.getView().getModel();
            const aSchema = MASTER_MAPPING_SCHEMAS[sUploadType] || MASTER_MAPPING_SCHEMAS.resources;
            const mPreserve = {};
            if (bPreserveExisting) {
                (oModel.getProperty("/bulkUpload/mappingFields") || []).forEach((f) => {
                    if (f.selectedHeader && f.selectedHeader !== "__UNMAPPED__") {
                        mPreserve[f.key] = f.selectedHeader;
                    }
                });
            }
            const aMatched = autoMatchSchemaFields(aSchema, aHeaders, mPreserve);
            oModel.setProperty("/bulkUpload/mappingFields", aMatched);
            this._recomputeBulkMappingCounts(aMatched);
            return aMatched;
        },

        _parseAndOpenBulkMapping: function (oFile, sUploadType, bLockedTarget) {
            const oModel = this.getView().getModel();
            this._extractSpreadsheetData(oFile).then((oParsed) => {
                const aSheets = (oParsed && Array.isArray(oParsed.sheets) && oParsed.sheets.length > 0)
                    ? oParsed.sheets
                    : [{
                        name: "Sheet1",
                        headers: (oParsed && oParsed.headers) || [],
                        rowCount: ((oParsed && oParsed.rows) || []).length,
                        rows: (oParsed && oParsed.rows) || []
                    }];
                const oFirstPopulated = aSheets.find((s) => Array.isArray(s.headers) && s.headers.length > 0) || aSheets[0];
                const aHeaders = (oFirstPopulated && oFirstPopulated.headers) || [];
                const aRows = (oFirstPopulated && oFirstPopulated.rows) || (oParsed && oParsed.rows) || [];
                const aSheetOptions = aSheets.map((s) => ({
                    key: s.name,
                    text: `${s.name} (${(s.headers || []).length} cols, ${s.rowCount || 0} rows)`
                }));
                const aHeaderOptions = [{ key: "__UNMAPPED__", text: "-- Not mapped --" }].concat(
                    aHeaders.map((h) => ({ key: h, text: h }))
                );

                oModel.setProperty("/bulkUpload", {
                    uploadType: sUploadType || "resources",
                    lockedTarget: Boolean(bLockedTarget),
                    fileName: (oParsed && oParsed.fileName) || (oFile && oFile.name) || "upload.xlsx",
                    sheets: aSheets,
                    sheetOptions: aSheetOptions,
                    selectedSheetName: (oFirstPopulated && oFirstPopulated.name) || "",
                    activeSheetName: (oFirstPopulated && oFirstPopulated.name) || "",
                    headers: aHeaders,
                    headerOptions: aHeaderOptions,
                    headerCount: aHeaders.length,
                    parsedRowCount: aRows.length,
                    parsedRows: aRows,
                    mappingFields: [],
                    mappedCount: 0,
                    totalFieldCount: 0,
                    report: [],
                    successCount: 0,
                    errorCount: 0
                });

                const aMatched = this._runBulkAutoMatch(aHeaders, sUploadType || "resources", false);
                const iMapped = aMatched.filter((f) => f.selectedHeader !== "__UNMAPPED__").length;
                this._openDialog("BulkUpload");
                MessageToast.show(`Loaded ${aRows.length} rows and auto-matched ${iMapped} of ${aMatched.length} fields.`);
            }).catch((err) => {
                MessageBox.error("Could not parse Excel/CSV file.");
                // eslint-disable-next-line no-console
                console.error(err);
            });
        },

        onBulkUploadTargetChange: function () {
            const oModel = this.getView().getModel();
            const sType = oModel.getProperty("/bulkUpload/uploadType") || "resources";
            const aHeaders = oModel.getProperty("/bulkUpload/headers") || [];
            if (aHeaders.length > 0) {
                this._runBulkAutoMatch(aHeaders, sType, false);
            }
            oModel.setProperty("/bulkUpload/report", []);
        },

        onBulkUploadSheetChange: function (oEvent) {
            const sSheetName = oEvent.getParameter("selectedItem") && oEvent.getParameter("selectedItem").getKey();
            if (!sSheetName) return;
            const oModel = this.getView().getModel();
            const aSheets = oModel.getProperty("/bulkUpload/sheets") || [];
            const oSheet = aSheets.find((s) => s.name === sSheetName);
            if (!oSheet) return;
            const aHeaders = oSheet.headers || [];
            const aRows = oSheet.rows || [];
            const aHeaderOptions = [{ key: "__UNMAPPED__", text: "-- Not mapped --" }].concat(
                aHeaders.map((h) => ({ key: h, text: h }))
            );
            oModel.setProperty("/bulkUpload/selectedSheetName", sSheetName);
            oModel.setProperty("/bulkUpload/activeSheetName", sSheetName);
            oModel.setProperty("/bulkUpload/headers", aHeaders);
            oModel.setProperty("/bulkUpload/headerOptions", aHeaderOptions);
            oModel.setProperty("/bulkUpload/headerCount", aHeaders.length);
            oModel.setProperty("/bulkUpload/parsedRows", aRows);
            oModel.setProperty("/bulkUpload/parsedRowCount", aRows.length);
            oModel.setProperty("/bulkUpload/report", []);
            this._runBulkAutoMatch(aHeaders, oModel.getProperty("/bulkUpload/uploadType") || "resources", false);
        },

        onAutoMatchBulkUploadFields: function () {
            const oModel = this.getView().getModel();
            const aHeaders = oModel.getProperty("/bulkUpload/headers") || [];
            const sType = oModel.getProperty("/bulkUpload/uploadType") || "resources";
            const aMatched = this._runBulkAutoMatch(aHeaders, sType, false);
            const iMapped = aMatched.filter((f) => f.selectedHeader !== "__UNMAPPED__").length;
            MessageToast.show(`Auto-matched ${iMapped} of ${aMatched.length} fields.`);
        },

        onBulkMappingFieldChange: function (oEvent) {
            const oCtx = oEvent.getSource().getBindingContext();
            if (!oCtx) return;
            const oModel = this.getView().getModel();
            const sPath = oCtx.getPath();
            const oItem = oModel.getProperty(sPath);
            if (!oItem) return;
            const bMapped = oItem.selectedHeader && oItem.selectedHeader !== "__UNMAPPED__";
            oModel.setProperty(sPath + "/matchStatus", bMapped ? "Mapped" : (oItem.required ? "Required" : ""));
            oModel.setProperty(sPath + "/matchState", bMapped ? "Success" : (oItem.required ? "Warning" : "None"));
            this._recomputeBulkMappingCounts();
        },

        _buildMappedUploadRows: function (aRawRows, aMappingFields) {
            const aFields = (aMappingFields || []).filter((f) => f.selectedHeader && f.selectedHeader !== "__UNMAPPED__");
            if (aFields.length === 0) return aRawRows || [];
            const out = [];
            (aRawRows || []).forEach((row) => {
                const mapped = {};
                let hasAnyVal = false;
                aFields.forEach((f) => {
                    const val = row && Object.prototype.hasOwnProperty.call(row, f.selectedHeader) ? row[f.selectedHeader] : undefined;
                    if (val !== undefined) {
                        mapped[f.key] = val;
                        if (String(val).trim() !== "") hasAnyVal = true;
                    }
                });
                if (hasAnyVal) out.push(mapped);
            });
            return out;
        },

        onExecuteBulkUpload: async function () {
            const oModel = this.getView().getModel();
            const oBulk = oModel.getProperty("/bulkUpload") || {};
            const aRawRows = oBulk.parsedRows || [];
            if (aRawRows.length === 0) {
                MessageToast.show("Please upload a file with at least one row first.");
                return;
            }

            const aMappingFields = oBulk.mappingFields || [];
            const aMissingReq = aMappingFields.filter((f) => f.required && (!f.selectedHeader || f.selectedHeader === "__UNMAPPED__"));
            if (aMissingReq.length > 0) {
                MessageToast.show("Please map required field(s): " + aMissingReq.map((f) => f.label).join(", "));
                return;
            }

            const aMappedRows = this._buildMappedUploadRows(aRawRows, aMappingFields);
            if (aMappedRows.length === 0) {
                MessageToast.show("No non-empty rows found for the selected column mappings.");
                return;
            }

            try {
                const oResp = await this._serviceFetch(apiConfig.serviceUrl("/bulkUploadMaster"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        uploadType: oBulk.uploadType || "resources",
                        rowsJson: JSON.stringify(aMappedRows)
                    })
                });
                const aReport = oResp && oResp.resultsJson ? JSON.parse(oResp.resultsJson) : [];
                const iSuccess = Number(oResp.successCount) || 0;
                const iErrors = Number(oResp.errorCount) || 0;
                oModel.setProperty("/bulkUpload/report", aReport);
                oModel.setProperty("/bulkUpload/successCount", iSuccess);
                oModel.setProperty("/bulkUpload/errorCount", iErrors);

                if (iSuccess > 0) {
                    await this._loadBackendData();
                }
                if (iErrors === 0 && iSuccess > 0) {
                    this.onCloseBulkUploadDialog();
                    MessageToast.show(`Successfully imported ${iSuccess} record(s).`);
                } else {
                    MessageToast.show(`Import completed: ${iSuccess} succeeded, ${iErrors} error(s).`);
                }
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Import execution failed."));
            }
        },

        onViewProjectHistory: async function (oEvent) {
            const oProj = oEvent.getSource().getBindingContext().getObject();
            if (!oProj || !oProj.id) return;
            const oModel = this.getView().getModel();
            await this.onRefreshAuditLogs();
            const aAllLogs = oModel.getProperty("/auditLogs") || [];
            const aFiltered = aAllLogs.filter((l) =>
                (l.entityName === "Projects" && l.entityKey === oProj.id) ||
                String(l.newValue || "").includes(oProj.id) ||
                String(l.oldValue || "").includes(oProj.id) ||
                String(l.reason || "").includes(oProj.id)
            );
            oModel.setProperty("/auditHistory", {
                title: `Project Audit Trail — ${oProj.id}: ${oProj.name}`,
                entityName: "Projects",
                entityKey: oProj.id,
                items: aFiltered
            });
            this._openDialog("AuditHistory");
        },

        onCloseAuditHistoryDialog: function () {
            const oDialog = this.byId("AuditHistoryDialog");
            if (oDialog) oDialog.close();
        },

        onRefreshAuditLogs: async function () {
            const oModel = this.getView().getModel();
            const oODataModel = this._getODataModel();
            try {
                const oListBinding = oODataModel.bindList("/AuditLogs");
                const aContexts = await oListBinding.requestContexts(0, 500);
                const aLogs = aContexts.map((c) => this._formatAuditLogRow(c.getObject()));
                oModel.setProperty("/auditLogs", aLogs);
            } catch (e) {
                MessageToast.show(this._extractErrorMessage(e, "Unable to refresh audit logs."));
            }
        },

        onAssignUserRole: async function () {
            const oModel = this.getView().getModel();
            const oForm = oModel.getProperty("/newUserRole") || {};
            const sUserId = String(oForm.userId || "").trim();
            const sRoleName = String(oForm.roleName || "").trim();
            if (!sUserId || !sRoleName) {
                MessageToast.show("User ID and Role are required.");
                return;
            }
            const oODataModel = this._getODataModel();
            const aRes = oModel.getProperty("/resources") || [];
            const oLinked = aRes.find((r) => r.id === oForm.resourceId);
            try {
                const oCtx = this._createEntry(oODataModel, "/UserRoles", {
                    userId: sUserId,
                    displayName: (oLinked && oLinked.name) || sUserId,
                    email: (oLinked && oLinked.email) || "",
                    roleName: sRoleName,
                    resource_ID: oForm.resourceId || null,
                    department_ID: (oLinked && oLinked.homeDepartmentId) || oForm.departmentId || null,
                    active: true
                });
                const aWait = [oODataModel.submitBatch(BATCH_GROUP)];
                if (oCtx && oCtx.created) aWait.push(oCtx.created());
                await Promise.all(aWait);
                oModel.setProperty("/newUserRole", { userId: "", displayName: "", email: "", roleName: "Consultant", resourceId: "", departmentId: "" });
                MessageToast.show(`Role ${sRoleName} assigned to ${sUserId}`);
                await this._loadBackendData();
            } catch (e) {
                try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageBox.error(this._extractErrorMessage(e, "Failed to assign user role."));
            }
        },

        onDeleteUserRole: async function (oEvent) {
            const oRow = oEvent.getSource().getBindingContext().getObject();
            if (!oRow || !oRow.ID) return;
            const oODataModel = this._getODataModel();
            try {
                const oBinding = oODataModel.bindContext("/UserRoles(" + oRow.ID + ")");
                await oBinding.requestObject();
                oBinding.getBoundContext().delete(BATCH_GROUP);
                await oODataModel.submitBatch(BATCH_GROUP);
                MessageToast.show("User role revoked");
                await this._loadBackendData();
            } catch (e) {
                try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageBox.error(this._extractErrorMessage(e, "Failed to revoke user role."));
            }
        },

        onAddMasterData: function (oEvent) {
            const sEntity = oEvent.getSource().data("entity") || "Departments";
            const oDefaults = {
                Departments: { ID: "", name: "", costCenter: "", internalTransferRate: "0", head_ID: "" },
                Customers: { ID: "", name: "", contractRef: "", poNumber: "", country: "" },
                Shifts: { code: "", name: "", startTime: "09:00", endTime: "18:00", standardHoursPerDay: "8", breakMinutes: "60", timeZone: "UTC", overtimeThresholdHours: "8", crossesMidnight: false },
                RateCards: { ID: "", name: "", rateType: "Customer", currency: "USD", grade: "Senior Consultant", role: "", hourlyRate: "0" }
            };
            const oLabels = { Departments: "Department", Customers: "Customer", Shifts: "Shift", RateCards: "Rate Card" };
            this.getView().getModel().setProperty("/masterDataDialog", {
                entity: sEntity,
                title: "Add " + (oLabels[sEntity] || sEntity),
                isEdit: false,
                originalKey: "",
                data: Object.assign({}, oDefaults[sEntity] || {})
            });
            this._openDialog("MasterDataDialog");
        },

        onEditMasterData: function (oEvent) {
            const sEntity = oEvent.getSource().data("entity") || "Departments";
            const oRow = oEvent.getSource().getBindingContext().getObject() || {};
            const sKey = sEntity === "Shifts" ? oRow.code : oRow.ID;
            const oLabels = { Departments: "Department", Customers: "Customer", Shifts: "Shift", RateCards: "Rate Card" };
            this.getView().getModel().setProperty("/masterDataDialog", {
                entity: sEntity,
                title: "Edit " + (oLabels[sEntity] || sEntity) + " (" + sKey + ")",
                isEdit: true,
                originalKey: String(sKey || ""),
                data: Object.assign({}, oRow)
            });
            this._openDialog("MasterDataDialog");
        },

        onCloseMasterDataDialog: function () {
            const oDlg = this.byId("MasterDataDialog");
            if (oDlg) oDlg.close();
        },

        onSaveMasterData: async function () {
            const oModel = this.getView().getModel();
            const oDlgState = oModel.getProperty("/masterDataDialog") || {};
            const sEntity = oDlgState.entity;
            const d = oDlgState.data || {};
            const bEdit = Boolean(oDlgState.isEdit);
            const sKey = String(bEdit ? oDlgState.originalKey : (sEntity === "Shifts" ? d.code : d.ID) || "").trim();

            if (!sKey || !String(d.name || "").trim()) {
                MessageToast.show("ID/Code and Name are required.");
                return;
            }

            let oPayload;
            if (sEntity === "Departments") {
                oPayload = {
                    ID: sKey,
                    name: String(d.name || "").trim(),
                    costCenter: String(d.costCenter || "").trim(),
                    internalTransferRate: parseFloat(d.internalTransferRate) || 0,
                    head_ID: d.head_ID || null
                };
            } else if (sEntity === "Customers") {
                oPayload = {
                    ID: sKey,
                    name: String(d.name || "").trim(),
                    contractRef: String(d.contractRef || "").trim(),
                    poNumber: String(d.poNumber || "").trim(),
                    country: String(d.country || "").trim()
                };
            } else if (sEntity === "Shifts") {
                oPayload = {
                    code: sKey,
                    name: String(d.name || "").trim(),
                    startTime: String(d.startTime || "09:00").trim(),
                    endTime: String(d.endTime || "18:00").trim(),
                    standardHoursPerDay: parseFloat(d.standardHoursPerDay) || 8,
                    breakMinutes: parseInt(d.breakMinutes, 10) || 60,
                    timeZone: String(d.timeZone || "UTC").trim(),
                    overtimeThresholdHours: parseFloat(d.overtimeThresholdHours) || 8,
                    crossesMidnight: Boolean(d.crossesMidnight)
                };
            } else if (sEntity === "RateCards") {
                oPayload = {
                    ID: sKey,
                    name: String(d.name || "").trim(),
                    rateType: d.rateType || "Customer",
                    currency: String(d.currency || "USD").trim(),
                    grade: String(d.grade || "").trim(),
                    role: String(d.role || "").trim(),
                    hourlyRate: parseFloat(d.hourlyRate) || 0
                };
            } else {
                return;
            }

            const oODataModel = this._getODataModel();
            const oView = this.getView();
            oView.setBusy(true);
            try {
                if (bEdit) {
                    const oBinding = oODataModel.bindContext("/" + sEntity + "('" + encodeURIComponent(sKey) + "')", null, { $$updateGroupId: BATCH_GROUP });
                    await oBinding.requestObject();
                    const oCtx = oBinding.getBoundContext();
                    const sKeyProp = sEntity === "Shifts" ? "code" : "ID";
                    Object.keys(oPayload).forEach((k) => {
                        if (k !== sKeyProp) oCtx.setProperty(k, oPayload[k]);
                    });
                    await oODataModel.submitBatch(BATCH_GROUP);
                } else {
                    const oCtx = this._createEntry(oODataModel, "/" + sEntity, oPayload);
                    const aWait = [oODataModel.submitBatch(BATCH_GROUP)];
                    if (oCtx && oCtx.created) aWait.push(oCtx.created());
                    await Promise.all(aWait);
                }
                this.onCloseMasterDataDialog();
                MessageToast.show(sEntity + (bEdit ? " record updated" : " record created"));
                await this._loadBackendData();
            } catch (e) {
                try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageBox.error(this._extractErrorMessage(e, "Failed to save " + sEntity + " record."));
            } finally {
                oView.setBusy(false);
            }
        },

        onDeleteMasterData: function (oEvent) {
            const sEntity = oEvent.getSource().data("entity") || "Departments";
            const oRow = oEvent.getSource().getBindingContext().getObject() || {};
            const sKey = String((sEntity === "Shifts" ? oRow.code : oRow.ID) || "").trim();
            if (!sKey) return;

            MessageBox.confirm(`Delete ${sEntity} record "${oRow.name || sKey}" (${sKey})?`, {
                title: "Confirm Delete",
                onClose: async (sAction) => {
                    if (sAction !== MessageBox.Action.OK) return;
                    const oODataModel = this._getODataModel();
                    const oView = this.getView();
                    oView.setBusy(true);
                    try {
                        const oBinding = oODataModel.bindContext("/" + sEntity + "('" + encodeURIComponent(sKey) + "')", null, { $$updateGroupId: BATCH_GROUP });
                        await oBinding.requestObject();
                        oBinding.getBoundContext().delete(BATCH_GROUP);
                        await oODataModel.submitBatch(BATCH_GROUP);
                        MessageToast.show(sEntity + " record deleted");
                        await this._loadBackendData();
                    } catch (e) {
                        try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                        MessageBox.error(this._extractErrorMessage(e, "Failed to delete " + sEntity + " record."));
                    } finally {
                        oView.setBusy(false);
                    }
                }
            });
        },

        _loadProjectRolesForProject: async function (oODataModel, sProjectId) {
            const oListBinding = oODataModel.bindList("/ProjectRoles");
            const aContexts = await oListBinding.requestContexts(0, 500);
            return aContexts.filter(function (oCtx) {
                const o = oCtx.getObject ? oCtx.getObject() : {};
                return o.project_ID === sProjectId;
            });
        },

        // --- Template UI Logic ---
        onAddNewTemplate: function () {
            const oModel = this.getView().getModel();
            oModel.setProperty("/uiState/editingTemplatePath", null);
            oModel.setProperty("/uiState/editingTemplateId", null);
            oModel.setProperty("/uiState/newTemplateName", "New Custom Template");
            oModel.setProperty("/uiState/editingTemplatePhases", []);
            oModel.setProperty("/uiState/showNewTemplate", true);
        },

        onEditTemplate: function (oEvent) {
            const oContext = oEvent.getSource().getBindingContext();
            if (!oContext) return;
            const oTemplate = oContext.getObject();
            const sPath = oContext.getPath();

            this.getView().getModel().setProperty("/uiState/editingTemplatePath", sPath);
            this.getView().getModel().setProperty("/uiState/editingTemplateId", oTemplate.id);
            this.getView().getModel().setProperty("/uiState/newTemplateName", oTemplate.name);
            this.getView().getModel().setProperty("/uiState/editingTemplatePhases", JSON.parse(JSON.stringify(oTemplate.phases || [])));
            this.getView().getModel().setProperty("/uiState/showNewTemplate", true);
        },

        onSaveTemplate: async function () {
            const oModel = this.getView().getModel();
            const sName = oModel.getProperty("/uiState/newTemplateName") || "Untitled Template";
            const sEditPath = oModel.getProperty("/uiState/editingTemplatePath");
            const aPhases = oModel.getProperty("/uiState/editingTemplatePhases") || [];
            const oODataModel = this._getODataModel();

            try {
                if (sEditPath) {
                    // --- Editing existing template ---
                    const oTemplate = oModel.getProperty(sEditPath);
                    const sTemplateId = oTemplate.id;

                    // Update template name
                    const oTplCtx = oODataModel.bindContext("/Templates('" + encodeURIComponent(sTemplateId) + "')").getBoundContext();
                    oTplCtx.setProperty("name", sName);

                    // Delete existing phases and tasks
                    const aExistingPhases = await this._loadTemplatePhasesForTemplate(oODataModel, sTemplateId);
                    for (const oPhaseCtx of aExistingPhases) {
                        const phaseObj = oPhaseCtx.getObject ? oPhaseCtx.getObject() : {};
                        // Delete tasks belonging to this phase
                        const aExistingTasks = await this._loadTemplateTasksForPhase(oODataModel, phaseObj.ID);
                        for (const oTaskCtx of aExistingTasks) {
                            if (oTaskCtx.delete) oTaskCtx.delete(BATCH_GROUP);
                        }
                        if (oPhaseCtx.delete) oPhaseCtx.delete(BATCH_GROUP);
                    }

                    // Re-create phases and tasks
                    aPhases.forEach((phase, pIdx) => {
                        const oPhaseCtx = this._createEntry(oODataModel, "/TemplatePhases", {
                            template_ID: sTemplateId,
                            name: phase.name,
                            sequence: pIdx + 1
                        });
                        // We need to submit phases first to get IDs, so we use a simpler approach:
                        // Create tasks referencing phase via a temporary approach
                    });

                    await oODataModel.submitBatch(BATCH_GROUP);

                    // Now load the newly created phases to get their IDs, then create tasks
                    const aNewPhaseCtxs = await this._loadTemplatePhasesForTemplate(oODataModel, sTemplateId);
                    const sortedNewPhases = aNewPhaseCtxs.map(c => c.getObject()).sort((a, b) => (a.sequence || 0) - (b.sequence || 0));

                    for (let pIdx = 0; pIdx < aPhases.length && pIdx < sortedNewPhases.length; pIdx++) {
                        const phase = aPhases[pIdx];
                        const backendPhase = sortedNewPhases[pIdx];
                        if (phase.tasks) {
                            phase.tasks.forEach((task, tIdx) => {
                                this._createEntry(oODataModel, "/TemplateTasks", {
                                    phase_ID: backendPhase.ID,
                                    name: task.name,
                                    role: task.role || '',
                                    defaultHours: parseInt(task.defaultHours) || 8,
                                    sequence: tIdx + 1
                                });
                            });
                        }
                    }

                    await oODataModel.submitBatch(BATCH_GROUP);
                    MessageToast.show("Template Updated successfully");
                } else {
                    // --- Creating new template ---
                    const sNewId = "TPL_" + Date.now();
                    this._createEntry(oODataModel, "/Templates", {
                        ID: sNewId,
                        name: sName
                    });
                    await oODataModel.submitBatch(BATCH_GROUP);

                    // Create phases
                    aPhases.forEach((phase, pIdx) => {
                        this._createEntry(oODataModel, "/TemplatePhases", {
                            template_ID: sNewId,
                            name: phase.name,
                            sequence: pIdx + 1
                        });
                    });
                    await oODataModel.submitBatch(BATCH_GROUP);

                    // Load phases to get their IDs, then create tasks
                    const aNewPhaseCtxs = await this._loadTemplatePhasesForTemplate(oODataModel, sNewId);
                    const sortedNewPhases = aNewPhaseCtxs.map(c => c.getObject()).sort((a, b) => (a.sequence || 0) - (b.sequence || 0));

                    for (let pIdx = 0; pIdx < aPhases.length && pIdx < sortedNewPhases.length; pIdx++) {
                        const phase = aPhases[pIdx];
                        const backendPhase = sortedNewPhases[pIdx];
                        if (phase.tasks) {
                            phase.tasks.forEach((task, tIdx) => {
                                this._createEntry(oODataModel, "/TemplateTasks", {
                                    phase_ID: backendPhase.ID,
                                    name: task.name,
                                    role: task.role || '',
                                    defaultHours: parseInt(task.defaultHours) || 8,
                                    sequence: tIdx + 1
                                });
                            });
                        }
                    }

                    await oODataModel.submitBatch(BATCH_GROUP);
                    MessageToast.show("Template Saved successfully");
                }

                oModel.setProperty("/uiState/editingTemplatePath", null);
                oModel.setProperty("/uiState/showNewTemplate", false);
                await this._loadBackendData();
            } catch (e) {
                MessageToast.show("Failed to save template");
                console.error("Error saving template", e);
            }
        },

        onDeleteTemplate: function () {
            const oModel = this.getView().getModel();
            const sEditPath = oModel.getProperty("/uiState/editingTemplatePath");
            if (!sEditPath) return;

            const oTemplate = oModel.getProperty(sEditPath);
            if (!oTemplate || !oTemplate.id) return;

            oModel.setProperty("/pendingDeleteTemplateName", oTemplate.name || "this template");

            const oView = this.getView();
            if (!this._pDeleteTemplateConfirmDialog) {
                this._pDeleteTemplateConfirmDialog = this.loadFragment({
                    name: "projectmanagement.view.fragments.DeleteTemplateConfirmation"
                }).then(function (oDialog) {
                    oView.addDependent(oDialog);
                    return oDialog;
                });
            }
            this._pDeleteTemplateConfirmDialog.then(function (oDialog) {
                oDialog.open();
            });
        },

        onDeleteTemplateConfirm: async function () {
            if (this._pDeleteTemplateConfirmDialog) {
                this._pDeleteTemplateConfirmDialog.then(function (oDialog) {
                    oDialog.close();
                });
            }

            const oModel = this.getView().getModel();
            const sEditPath = oModel.getProperty("/uiState/editingTemplatePath");
            if (!sEditPath) return;

            const oTemplate = oModel.getProperty(sEditPath);
            if (!oTemplate || !oTemplate.id) return;

            const oODataModel = this._getODataModel();
            const sTemplateId = oTemplate.id;

            try {
                // Delete all tasks and phases belonging to this template
                const aPhaseCtxs = await this._loadTemplatePhasesForTemplate(oODataModel, sTemplateId);
                for (const oPhaseCtx of aPhaseCtxs) {
                    const phaseObj = oPhaseCtx.getObject ? oPhaseCtx.getObject() : {};
                    const aTaskCtxs = await this._loadTemplateTasksForPhase(oODataModel, phaseObj.ID);
                    for (const oTaskCtx of aTaskCtxs) {
                        if (oTaskCtx.delete) oTaskCtx.delete(BATCH_GROUP);
                    }
                    if (oPhaseCtx.delete) oPhaseCtx.delete(BATCH_GROUP);
                }

                // Delete the template itself
                const oTplBinding = oODataModel.bindList("/Templates");
                const aTplCtxs = await oTplBinding.requestContexts(0, 500);
                const oTplCtx = aTplCtxs.find(c => {
                    const o = c.getObject ? c.getObject() : {};
                    return o.ID === sTemplateId;
                });
                if (oTplCtx && oTplCtx.delete) {
                    oTplCtx.delete(BATCH_GROUP);
                }

                await oODataModel.submitBatch(BATCH_GROUP);
                MessageToast.show("Template deleted");
                oModel.setProperty("/uiState/editingTemplatePath", null);
                oModel.setProperty("/uiState/showNewTemplate", false);
                await this._loadBackendData();
            } catch (e) {
                MessageToast.show("Failed to delete template");
                console.error("Error deleting template", e);
            }
        },

        onDeleteTemplateCancel: function () {
            if (this._pDeleteTemplateConfirmDialog) {
                this._pDeleteTemplateConfirmDialog.then(function (oDialog) {
                    oDialog.close();
                });
            }
        },

        _loadTemplatePhasesForTemplate: async function (oODataModel, sTemplateId) {
            const oListBinding = oODataModel.bindList("/TemplatePhases");
            const aContexts = await oListBinding.requestContexts(0, 500);
            return aContexts.filter(function (oCtx) {
                const o = oCtx.getObject ? oCtx.getObject() : {};
                return o.template_ID === sTemplateId;
            });
        },

        _loadTemplateTasksForPhase: async function (oODataModel, sPhaseId) {
            const oListBinding = oODataModel.bindList("/TemplateTasks");
            const aContexts = await oListBinding.requestContexts(0, 500);
            return aContexts.filter(function (oCtx) {
                const o = oCtx.getObject ? oCtx.getObject() : {};
                return o.phase_ID === sPhaseId;
            });
        },

        onAddTemplatePhase: function () {
            const oModel = this.getView().getModel();
            const aPhases = oModel.getProperty("/uiState/editingTemplatePhases") || [];
            aPhases.push({ id: "ph_" + Date.now(), name: "New Phase", tasks: [] });
            oModel.setProperty("/uiState/editingTemplatePhases", aPhases);
        },

        onRemovePhaseFromTemplate: function (oEvent) {
            const oContext = oEvent.getSource().getBindingContext();
            const path = oContext.getPath();
            const idx = parseInt(path.split("/").pop());
            const oModel = this.getView().getModel();
            const aPhases = oModel.getProperty("/uiState/editingTemplatePhases");
            aPhases.splice(idx, 1);
            oModel.setProperty("/uiState/editingTemplatePhases", aPhases);
        },

        onAddTaskToPhase: function (oEvent) {
            const oContext = oEvent.getSource().getBindingContext();
            const path = oContext.getPath();
            const oModel = this.getView().getModel();
            const oPhase = oModel.getProperty(path);
            oPhase.tasks = oPhase.tasks || [];
            oPhase.tasks.push({ id: "tk_" + Date.now(), name: "New Task", role: "", defaultHours: 8 });
            oModel.setProperty(path, oPhase);
        },

        onRemoveTaskFromPhase: function (oEvent) {
            const oContext = oEvent.getSource().getBindingContext();
            const taskPath = oContext.getPath();
            const parts = taskPath.split("/");
            const taskIdx = parseInt(parts.pop());
            parts.pop(); // remove 'tasks'
            const phasePath = parts.join("/");

            const oModel = this.getView().getModel();
            const oPhase = oModel.getProperty(phasePath);
            oPhase.tasks.splice(taskIdx, 1);
            oModel.setProperty(phasePath, oPhase);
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

        handleTemplateImport: function (oEvent) {
            const file = oEvent.getParameter("files")[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = async (e) => {
                const text = e.target.result;
                const parsedData = this.parseCSV(text);

                if (parsedData.length === 0) {
                    MessageToast.show("CSV is empty or invalid format.");
                    return;
                }

                const phasesMap = new Map();
                parsedData.forEach((row) => {
                    const phaseName = row.phase || 'Imported Phase';
                    const taskName = row.task || row['task name'] || 'Imported Task';
                    const role = row.role || '';
                    const hoursStr = row.hours || row['default hours'] || row['hrs'];
                    const hours = parseInt(hoursStr) || 8;

                    if (!phasesMap.has(phaseName)) {
                        phasesMap.set(phaseName, []);
                    }
                    phasesMap.get(phaseName).push({
                        name: taskName,
                        role: role,
                        defaultHours: hours
                    });
                });

                const oODataModel = this._getODataModel();
                const sNewId = "TPL_" + Date.now();

                try {
                    // Create template
                    this._createEntry(oODataModel, "/Templates", {
                        ID: sNewId,
                        name: file.name.replace('.csv', '') || 'Imported Template'
                    });
                    await oODataModel.submitBatch(BATCH_GROUP);

                    // Create phases
                    const phaseEntries = Array.from(phasesMap.entries());
                    phaseEntries.forEach(([name], pIdx) => {
                        this._createEntry(oODataModel, "/TemplatePhases", {
                            template_ID: sNewId,
                            name: name,
                            sequence: pIdx + 1
                        });
                    });
                    await oODataModel.submitBatch(BATCH_GROUP);

                    // Load phases to get IDs, then create tasks
                    const aNewPhaseCtxs = await this._loadTemplatePhasesForTemplate(oODataModel, sNewId);
                    const sortedPhases = aNewPhaseCtxs.map(c => c.getObject()).sort((a, b) => (a.sequence || 0) - (b.sequence || 0));

                    for (let pIdx = 0; pIdx < phaseEntries.length && pIdx < sortedPhases.length; pIdx++) {
                        const tasks = phaseEntries[pIdx][1];
                        const backendPhase = sortedPhases[pIdx];
                        tasks.forEach((task, tIdx) => {
                            this._createEntry(oODataModel, "/TemplateTasks", {
                                phase_ID: backendPhase.ID,
                                name: task.name,
                                role: task.role || '',
                                defaultHours: task.defaultHours || 8,
                                sequence: tIdx + 1
                            });
                        });
                    }

                    await oODataModel.submitBatch(BATCH_GROUP);
                    MessageToast.show("Template imported successfully.");
                    await this._loadBackendData();
                } catch (err) {
                    MessageToast.show("Failed to import template.");
                    console.error("Error importing template", err);
                }
            };
            reader.readAsText(file);
        },

        onDeleteProject: function (oEvent) {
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
            const oView = this.getView();
            oView.setBusy(true);
            try {
                const oProjFilter = [new Filter("project_ID", FilterOperator.EQ, sId)];

                // Delete associated Allocations
                const allocContexts = await oODataModel.bindList("/Allocations", undefined, undefined, oProjFilter).requestContexts(0, 1000);
                allocContexts.forEach((c) => { if (c.delete) c.delete(BATCH_GROUP); });

                // Delete associated WBSTasks
                const wbsContexts = await oODataModel.bindList("/WBSTasks", undefined, undefined, oProjFilter).requestContexts(0, 1000);
                wbsContexts.forEach((c) => { if (c.delete) c.delete(BATCH_GROUP); });

                // Delete associated ProjectRoles
                const roleContexts = await oODataModel.bindList("/ProjectRoles", undefined, undefined, oProjFilter).requestContexts(0, 1000);
                roleContexts.forEach((c) => { if (c.delete) c.delete(BATCH_GROUP); });

                // Delete associated ProjectModules
                const modContexts = await oODataModel.bindList("/ProjectModules", undefined, undefined, oProjFilter).requestContexts(0, 1000);
                modContexts.forEach((c) => { if (c.delete) c.delete(BATCH_GROUP); });

                const oBinding = oODataModel.bindContext("/Projects('" + encodeURIComponent(sId) + "')", null, { $$updateGroupId: BATCH_GROUP });
                await oBinding.requestObject();
                const oCtx = oBinding.getBoundContext();
                if (!oCtx || !oCtx.delete) {
                    MessageToast.show("Project not found in service");
                    return;
                }
                oCtx.delete(BATCH_GROUP);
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
                this._calculateAnalytics();

                MessageToast.show("Project Deleted");
                await this._loadBackendData();
            } catch (e) {
                try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageBox.error(this._extractErrorMessage(e, "Failed to delete project"));
                // eslint-disable-next-line no-console
                console.error(e);
            } finally {
                oView.setBusy(false);
            }
        },

        onDeleteProjectCancel: function () {
            this._pendingDeleteProjectId = null;
            this._pDeleteConfirmDialog.then(function (oDialog) {
                oDialog.close();
            });
        },

        onAddResource: function () {
            const oModel = this.getView().getModel();
            const aResources = oModel.getProperty("/resources") || [];
            let maxId = 0;
            aResources.forEach((r) => {
                if (r.id && r.id.startsWith("R")) {
                    const num = parseInt(r.id.substring(1), 10);
                    if (num > maxId) maxId = num;
                }
            });
            const nextId = `R${String(maxId + 1).padStart(3, "0")}`;
            oModel.setProperty("/editingResourceId", null);
            oModel.setProperty("/newResource", {
                id: nextId,
                emplId: "",
                name: "",
                email: "",
                contactNumber: "",
                supervisorName: "",
                managerId: "",
                emplContr: "EMP",
                type: "Full Time",
                dateOfJoining: "",
                location: "",
                jobId: "",
                jobTitle: "",
                grade: "Consultant",
                deptId: "",
                deptName: "",
                homeDepartmentId: "",
                homeProjectId: "P_HOME",
                defaultShiftCode: "8/5",
                status: "Active",
                poolType: "Dedicated",
                roles: [],
                salary: null,
                officeCost: null,
                overheadCost: null,
                flc: null,
                hourlyRate: 0
            });
            this._openDialog("CreateResource");
        },

        onEditResource: function (oEvent) {
            const oItem = oEvent.getSource().getBindingContext().getObject();
            const oModel = this.getView().getModel();
            const itemCopy = JSON.parse(JSON.stringify(oItem));
            itemCopy.emplId = itemCopy.emplId || itemCopy.id || "";
            itemCopy.email = itemCopy.email || "";
            itemCopy.contactNumber = itemCopy.contactNumber || "";
            itemCopy.supervisorName = itemCopy.supervisorName || "";
            itemCopy.managerId = itemCopy.managerId || "";
            itemCopy.emplContr = itemCopy.emplContr || (itemCopy.type === "Contract" ? "CWR" : "EMP");
            itemCopy.type = itemCopy.type || (itemCopy.emplContr === "CWR" ? "Contract" : "Full Time");
            itemCopy.dateOfJoining = itemCopy.dateOfJoining || "";
            itemCopy.location = itemCopy.location || "";
            itemCopy.jobId = itemCopy.jobId || "";
            itemCopy.jobTitle = itemCopy.jobTitle || "";
            itemCopy.grade = itemCopy.grade || "Consultant";
            itemCopy.status = itemCopy.status || "Active";
            itemCopy.homeDepartmentId = itemCopy.homeDepartmentId || itemCopy.deptId || "";
            itemCopy.homeProjectId = itemCopy.homeProjectId || "";
            itemCopy.defaultShiftCode = itemCopy.defaultShiftCode || "8/5";
            itemCopy.flc = itemCopy.flc != null ? itemCopy.flc : (itemCopy.hourlyRate || 0);
            itemCopy.hourlyRate = itemCopy.hourlyRate != null ? itemCopy.hourlyRate : itemCopy.flc;
            oModel.setProperty("/editingResourceId", itemCopy.id);
            oModel.setProperty("/newResource", itemCopy);
            this._openDialog("CreateResource");
        },

        onResEmplContrChange: function () {
            const oModel = this.getView().getModel();
            const sEc = String(oModel.getProperty("/newResource/emplContr") || "EMP").toUpperCase();
            oModel.setProperty("/newResource/type", sEc === "CWR" ? "Contract" : "Full Time");
            this.onResTypeChange();
        },

        onResTypeChange: function () {
            const oModel = this.getView().getModel();
            const isContract = oModel.getProperty("/newResource/type") === "Contract";
            oModel.setProperty("/newResource/emplContr", isContract ? "CWR" : "EMP");
            if (isContract) {
                oModel.setProperty("/newResource/officeCost", 0);
                oModel.setProperty("/newResource/overheadCost", 0);
            }
            this.onCalcHourlyRate();
        },

        onResSupervisorChange: function (oEvent) {
            const oModel = this.getView().getModel();
            const oSource = oEvent.getSource();
            const oSelectedItem = oEvent.getParameter("selectedItem");
            if (oSelectedItem) {
                oModel.setProperty("/newResource/managerId", oSelectedItem.getKey());
                oModel.setProperty("/newResource/supervisorName", oSelectedItem.getText());
                return;
            }
            const sTyped = typeof oSource.getValue === "function" ? String(oSource.getValue() || "").trim() : "";
            oModel.setProperty("/newResource/supervisorName", sTyped);
            const aRes = oModel.getProperty("/resources") || [];
            const oMatch = aRes.find((r) => String(r.name || "").trim().toLowerCase() === sTyped.toLowerCase());
            oModel.setProperty("/newResource/managerId", oMatch ? oMatch.id : "");
        },

        onResFlcChange: function () {
            const oModel = this.getView().getModel();
            const fFlc = parseFloat(oModel.getProperty("/newResource/flc"));
            oModel.setProperty("/newResource/hourlyRate", Number.isFinite(fFlc) ? fFlc : 0);
        },

        onCalcHourlyRate: function () {
            const oModel = this.getView().getModel();
            const res = oModel.getProperty("/newResource") || {};
            const total = (parseFloat(res.salary) || 0) + (parseFloat(res.officeCost) || 0) + (parseFloat(res.overheadCost) || 0);
            if (total > 0) {
                const fCalc = Math.round(total / 2080);
                oModel.setProperty("/newResource/hourlyRate", fCalc);
                oModel.setProperty("/newResource/flc", fCalc);
            } else {
                const fFlc = parseFloat(res.flc);
                oModel.setProperty("/newResource/hourlyRate", Number.isFinite(fFlc) ? fFlc : 0);
            }
        },


        onSaveResource: async function () {
            const oModel = this.getView().getModel();
            const newRes = oModel.getProperty("/newResource");
            const editId = oModel.getProperty("/editingResourceId");

            if (!newRes.name || !newRes.roles || newRes.roles.length === 0) {
                MessageToast.show("Please fill required fields (Name, Modules / Roles)");
                return;
            }

            const oODataModel = this._getODataModel();
            const sManualEmplId = String(newRes.emplId || "").trim();
            const sResId = editId ? String(editId).trim() : (sManualEmplId ? sManualEmplId.slice(0, 10) : String(newRes.id || "").trim());
            if (!sResId) {
                MessageToast.show("Please enter an Employee ID (EMPLID).");
                return;
            }
            const sFinalEmplId = sManualEmplId || sResId;
            const sPathResource = "/Resources('" + encodeURIComponent(sResId) + "')";
            const aCreatedPromises = [];

            const aDepts = oModel.getProperty("/departments") || [];
            const oSelectedDept = newRes.homeDepartmentId ? aDepts.find((d) => d.ID === newRes.homeDepartmentId) : null;
            const sEc = newRes.emplContr === "CWR" || newRes.type === "Contract" ? "CWR" : "EMP";
            const sType = sEc === "CWR" ? "Contract" : "Full Time";
            const fSalary = parseFloat(newRes.salary) || 0;
            const fOffice = sType === "Contract" ? 0 : (parseFloat(newRes.officeCost) || 0);
            const fOverhead = sType === "Contract" ? 0 : (parseFloat(newRes.overheadCost) || 0);
            const fExplicitFlc = parseFloat(newRes.flc);
            const fExplicitRate = parseFloat(newRes.hourlyRate);
            const fFlc = Number.isFinite(fExplicitFlc) ? fExplicitFlc : (Number.isFinite(fExplicitRate) ? fExplicitRate : 0);
            const fRate = Number.isFinite(fExplicitRate) && fExplicitRate > 0 ? fExplicitRate : fFlc;

            try {
                const oResPayload = {
                    emplId: sFinalEmplId,
                    name: String(newRes.name || "").trim(),
                    email: String(newRes.email || "").trim(),
                    contactNumber: String(newRes.contactNumber || "").trim(),
                    supervisorName: String(newRes.supervisorName || "").trim(),
                    manager_ID: newRes.managerId || null,
                    emplContr: sEc,
                    type: sType,
                    dateOfJoining: this._formatDateForOData(newRes.dateOfJoining),
                    location: String(newRes.location || "").trim(),
                    jobId: String(newRes.jobId || "").trim(),
                    jobTitle: String(newRes.jobTitle || "").trim(),
                    grade: newRes.grade || "Consultant",
                    status: newRes.status || "Active",
                    deptId: newRes.homeDepartmentId || newRes.deptId || "",
                    deptName: (oSelectedDept && oSelectedDept.name) || newRes.deptName || "",
                    homeDepartment_ID: newRes.homeDepartmentId || null,
                    homeProject_ID: newRes.homeProjectId || null,
                    defaultShift_code: newRes.defaultShiftCode || "8/5",
                    salary: fSalary,
                    officeCost: fOffice,
                    overheadCost: fOverhead,
                    flc: fFlc,
                    hourlyRate: fRate
                };

                if (editId) {
                    const oBinding = oODataModel.bindContext(sPathResource);
                    await oBinding.requestObject();
                    const oCtx = oBinding.getBoundContext();
                    Object.keys(oResPayload).forEach((k) => oCtx.setProperty(k, oResPayload[k]));

                    const aExistingRoles = await this._loadResourceRolesForResource(oODataModel, sResId);
                    for (const oRoleCtx of aExistingRoles) {
                        if (oRoleCtx.delete) {
                            oRoleCtx.delete(BATCH_GROUP);
                        }
                    }
                    const roles = (newRes.roles || []);
                    for (const role of roles) {
                        if (role) {
                            const oRoleCtx = this._createEntry(oODataModel, "/ResourceRoles", {
                                resource_ID: sResId,
                                role: typeof role === "string" ? role : (role.role || "")
                            });
                            if (oRoleCtx && oRoleCtx.created) aCreatedPromises.push(oRoleCtx.created());
                        }
                    }
                } else {
                    const oResCtx = this._createEntry(oODataModel, "/Resources", Object.assign({ ID: sResId }, oResPayload));
                    if (oResCtx && oResCtx.created) aCreatedPromises.push(oResCtx.created());
                    const roles = (newRes.roles || []);
                    for (const role of roles) {
                        if (role) {
                            const oRoleCtx = this._createEntry(oODataModel, "/ResourceRoles", {
                                resource_ID: sResId,
                                role: typeof role === "string" ? role : (role.role || "")
                            });
                            if (oRoleCtx && oRoleCtx.created) aCreatedPromises.push(oRoleCtx.created());
                        }
                    }
                }

                await Promise.all([oODataModel.submitBatch(BATCH_GROUP), ...aCreatedPromises]);
                this.byId("CreateResourceDialog").close();
                MessageToast.show(editId ? "Resource Updated" : "Resource Saved");
                await this._loadBackendData();
            } catch (e) {
                try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageBox.error(this._extractErrorMessage(e, editId ? "Failed to update resource" : "Failed to create resource"));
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
            const oView = this.getView();
            oView.setBusy(true);
            try {
                const oBinding = oODataModel.bindContext("/Resources('" + encodeURIComponent(sId) + "')", null, { $$updateGroupId: BATCH_GROUP });
                await oBinding.requestObject();
                const oCtx = oBinding.getBoundContext();
                if (!oCtx || !oCtx.delete) {
                    MessageToast.show("Resource not found in service");
                    return;
                }
                oCtx.delete(BATCH_GROUP);
                await oODataModel.submitBatch(BATCH_GROUP);
                MessageToast.show("Resource Deleted");
                await this._loadBackendData();
            } catch (e) {
                try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageBox.error(this._extractErrorMessage(e, "Failed to delete resource"));
                // eslint-disable-next-line no-console
                console.error(e);
            } finally {
                oView.setBusy(false);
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

        _getFilteredResourcesForModule: function (sModule, aAllResources, sKeepResourceId) {
            const aList = Array.isArray(aAllResources) ? aAllResources : [];
            const sNormMod = String(sModule || "").trim().toLowerCase();
            if (!sNormMod) {
                return aList.slice();
            }
            const aModTokens = sNormMod.split("/").map(function (t) { return t.trim(); }).filter(Boolean);
            const aFiltered = aList.filter(function (r) {
                if (!r || !Array.isArray(r.roles)) return false;
                return r.roles.some(function (rr) {
                    const sNormRole = String(rr || "").trim().toLowerCase();
                    if (!sNormRole) return false;
                    if (sNormRole === sNormMod) return true;
                    const aRoleTokens = sNormRole.split("/").map(function (t) { return t.trim(); }).filter(Boolean);
                    return aModTokens.some(function (mt) { return aRoleTokens.includes(mt); });
                });
            });
            if (sKeepResourceId && !aFiltered.some(function (r) { return r.id === sKeepResourceId; })) {
                const oKept = aList.find(function (r) { return r.id === sKeepResourceId; });
                if (oKept) aFiltered.unshift(oKept);
            }
            return aFiltered;
        },

        onAddAllocation: function () {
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
            const aAllResources = oModel.getProperty("/resources") || [];

            // Store the selected project on the view model so onSaveAllocation can read it
            oModel.setProperty("/newAllocation/projectId", projectId);

            if (!projectId || !proj) {
                return;
            }
            const existingAllocs = oModel.getProperty("/allocations").filter(a => a.projectId === projectId);
            const iCap = this.getWorkingHours(proj.startDate, proj.endDate);

            oModel.setProperty("/selectedProjectCapacity", iCap);
            oModel.setProperty("/selectedProjectStartDate", proj.startDate);
            oModel.setProperty("/selectedProjectEndDate", proj.endDate);

            const slots = [];
            const fulfilledRoles = {};

            existingAllocs.forEach((alloc, idx) => {
                const isCustom = !proj.requiredRoles.some(req => req.role === alloc.role);
                const sRole = alloc.role || "";
                slots.push({
                    id: `slot_ext_${idx}`,
                    role: sRole,
                    resourceId: alloc.resourceId,
                    availableResources: this._getFilteredResourcesForModule(sRole, aAllResources, alloc.resourceId),
                    allocationPct: alloc.allocationPct != null ? alloc.allocationPct : 100,
                    hours: alloc.hours,
                    startDate: alloc.startDate || proj.startDate || "",
                    endDate: alloc.endDate || proj.endDate || "",
                    shiftCode: alloc.shiftCode || proj.supportShift || "8/5",
                    ticketAccess: alloc.ticketAccess || "All in Module",
                    isBillable: alloc.isBillable !== undefined ? alloc.isBillable : !proj.isHomeProject,
                    practiceHeadOverride: Boolean(alloc.practiceHeadOverride),
                    overrideReason: alloc.overrideReason || "",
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
                            availableResources: this._getFilteredResourcesForModule(req.role, aAllResources),
                            allocationPct: 100,
                            hours: iCap || null,
                            startDate: proj.startDate || "",
                            endDate: proj.endDate || "",
                            shiftCode: proj.supportShift || "8/5",
                            ticketAccess: "All in Module",
                            isBillable: !proj.isHomeProject,
                            practiceHeadOverride: false,
                            overrideReason: "",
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
                    availableResources: this._getFilteredResourcesForModule("", aAllResources),
                    allocationPct: 100,
                    hours: iCap || null,
                    startDate: proj.startDate || "",
                    endDate: proj.endDate || "",
                    shiftCode: proj.supportShift || "8/5",
                    ticketAccess: "All in Module",
                    isBillable: !proj.isHomeProject,
                    practiceHeadOverride: false,
                    overrideReason: "",
                    customRole: true
                });
            }
            oModel.setProperty("/newAllocationSlots", slots);
        },

        onAllocSlotRoleChange: function (oEvent) {
            const oSource = oEvent.getSource();
            const oCtx = oSource.getBindingContext();
            if (!oCtx) return;
            const oModel = this.getView().getModel();
            const sPath = oCtx.getPath();
            const oSlot = oModel.getProperty(sPath);
            if (!oSlot) return;

            const oSelectedItem = oEvent.getParameter("selectedItem");
            const sNewRole = oSelectedItem
                ? oSelectedItem.getKey()
                : (oSource.getSelectedKey() || (typeof oSource.getValue === "function" ? oSource.getValue() : oSlot.role) || "");
            const aAllResources = oModel.getProperty("/resources") || [];
            const aFiltered = this._getFilteredResourcesForModule(sNewRole, aAllResources);

            oModel.setProperty(sPath + "/role", sNewRole);
            oModel.setProperty(sPath + "/availableResources", aFiltered);
            if (oSlot.resourceId && !aFiltered.some(function (r) { return r.id === oSlot.resourceId; })) {
                oModel.setProperty(sPath + "/resourceId", "");
            }
        },

        onAllocSlotFieldChange: function (oEvent) {
            const oCtx = oEvent.getSource().getBindingContext();
            if (!oCtx) return;
            const oModel = this.getView().getModel();
            const sPath = oCtx.getPath();
            const oSlot = oModel.getProperty(sPath);
            if (!oSlot) return;

            const fPct = parseFloat(oSlot.allocationPct);
            const iCap = Number(oModel.getProperty("/selectedProjectCapacity")) || 0;
            if (Number.isFinite(fPct) && fPct > 0 && iCap > 0) {
                const sStart = oSlot.startDate || oModel.getProperty("/selectedProjectStartDate");
                const sEnd = oSlot.endDate || oModel.getProperty("/selectedProjectEndDate");
                const iSlotCap = (sStart && sEnd) ? this.getWorkingHours(sStart, sEnd) : iCap;
                if (iSlotCap > 0) {
                    oModel.setProperty(sPath + "/hours", Math.round(iSlotCap * (fPct / 100)));
                }
            }
        },

        onAddAllocSlot: function () {
            const oModel = this.getView().getModel();
            const slots = oModel.getProperty("/newAllocationSlots");
            const iCap = Number(oModel.getProperty("/selectedProjectCapacity")) || null;
            const sProjId = oModel.getProperty("/newAllocation/projectId");
            const oProj = (oModel.getProperty("/projects") || []).find((p) => p.id === sProjId);
            const aAllResources = oModel.getProperty("/resources") || [];
            slots.push({
                id: `slot_custom_${Date.now()}`,
                role: "",
                resourceId: "",
                availableResources: this._getFilteredResourcesForModule("", aAllResources),
                allocationPct: 100,
                hours: iCap,
                startDate: (oProj && oProj.startDate) || oModel.getProperty("/selectedProjectStartDate") || "",
                endDate: (oProj && oProj.endDate) || oModel.getProperty("/selectedProjectEndDate") || "",
                shiftCode: (oProj && oProj.supportShift) || "8/5",
                ticketAccess: "All in Module",
                isBillable: !(oProj && oProj.isHomeProject),
                practiceHeadOverride: false,
                overrideReason: "",
                customRole: true
            });
            oModel.setProperty("/newAllocationSlots", [...slots]);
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
            const oODataModel = this._getODataModel();

            try {
                const projectId = oModel.getProperty("/newAllocation/projectId");
                const slots = oModel.getProperty("/newAllocationSlots");

                if (!projectId) {
                    MessageToast.show("Please select a project");
                    this._isSavingAllocation = false;
                    return;
                }

                if (!Array.isArray(slots) || !slots.length) {
                    MessageToast.show("Please assign at least one resource with hours or %");
                    this._isSavingAllocation = false;
                    return;
                }

                const validSlots = slots.filter(s => s.resourceId && (parseInt(s.hours, 10) > 0 || parseFloat(s.allocationPct) > 0));
                if (!validSlots.length) {
                    MessageToast.show("Please assign at least one resource with valid % or hours");
                    this._isSavingAllocation = false;
                    return;
                }

                const sProjectId = String(projectId).trim();

                const oAllocListBinding = oODataModel.bindList("/Allocations", undefined, undefined, [new Filter("project_ID", FilterOperator.EQ, sProjectId)]);
                const aExistingForProject = await oAllocListBinding.requestContexts(0, 1000);

                for (const oCtx of aExistingForProject) {
                    if (oCtx.delete) {
                        oCtx.delete(BATCH_GROUP);
                    }
                }

                const aCreatedPromises = [];
                for (const s of validSlots) {
                    const oCreatedCtx = this._createEntry(oODataModel, "/Allocations", {
                        project_ID: sProjectId,
                        moduleCode: (s.role || "").toString(),
                        resource_ID: String(s.resourceId).trim(),
                        role: (s.role || "").toString(),
                        allocationPct: parseFloat(s.allocationPct) || 100,
                        hours: parseInt(s.hours, 10) || 0,
                        startDate: this._formatDateForOData(s.startDate),
                        endDate: this._formatDateForOData(s.endDate),
                        isBillable: s.isBillable !== false,
                        ticketAccess: s.ticketAccess || "All in Module",
                        shift_code: s.shiftCode || "8/5",
                        practiceHeadOverride: Boolean(s.practiceHeadOverride),
                        overrideReason: String(s.overrideReason || "").trim()
                    });
                    if (oCreatedCtx && oCreatedCtx.created) {
                        aCreatedPromises.push(oCreatedCtx.created());
                    }
                }

                await Promise.all([oODataModel.submitBatch(BATCH_GROUP), ...aCreatedPromises]);
                this.byId("CreateAllocationDialog").close();
                MessageToast.show("Allocations Updated");
                await this._loadBackendData();

            } catch (e) {
                try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageBox.error(this._extractErrorMessage(e, "Failed to save allocations"));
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
                this._createEntry(oODataModel, "/WBSTasks", {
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

            MessageBox.warning("Are you sure you want to delete ALL tasks for this project? This will permanently wipe them from the database.", {
                title: "Delete All Tasks",
                actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
                emphasizedAction: MessageBox.Action.CANCEL,
                onClose: async (sAction) => {
                    if (sAction === MessageBox.Action.DELETE) {
                        try {
                            const oODataModel = this._getODataModel();
                            const oListBinding = oODataModel.bindList("/WBSTasks");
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
                                MessageToast.show(`Successfully deleted all ${count} tasks`);
                                await this._loadBackendData();
                            } else {
                                MessageToast.show("No tasks found to delete for this project");
                            }
                        } catch (e) {
                            console.error("Error deleting all tasks", e);
                            MessageToast.show("Failed to clear tasks from database");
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
                const oListBinding = oODataModel.bindList("/WBSTasks");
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
                const oBinding = oODataModel.bindContext("/WBSTasks(" + taskData.id + ")", null, { $$updateGroupId: BATCH_GROUP });
                await oBinding.requestObject();
                const oCtx = oBinding.getBoundContext();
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
                try { if (oODataModel && oODataModel.resetChanges) oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                console.error("Error syncing WBS task to backend", e);
            }
        },

        _autoImportTemplateToWBS: async function (sProjectId, sTemplateId, sProjectStartDate, bDeleteExisting) {
            const oModel = this.getView().getModel();
            const oODataModel = this._getODataModel();

            try {
                // Step 1: Delete ONLY old template-originated tasks (not manually added ones)
                if (bDeleteExisting) {
                    const oListBinding = oODataModel.bindList("/WBSTasks");
                    const aContexts = await oListBinding.requestContexts(0, 5000);
                    for (const oCtx of aContexts) {
                        const o = oCtx.getObject ? oCtx.getObject() : {};
                        if (o.project_ID === sProjectId && o.fromTemplate && oCtx.delete) {
                            oCtx.delete(BATCH_GROUP);
                        }
                    }
                    await oODataModel.submitBatch(BATCH_GROUP);
                    await this._loadBackendData();
                }

                // Step 2: If no new template selected, we're done (user cleared the template)
                if (!sTemplateId) {
                    if (bDeleteExisting) {
                        MessageToast.show("Old template tasks removed from WBS");
                    }
                    return;
                }

                // Step 3: Create template tasks marked with fromTemplate = true
                const existingTasksCount = (oModel.getProperty("/wbsTasks") || [])
                    .filter(t => t.projectId === sProjectId).length;

                const tpl = (oModel.getProperty("/templates") || []).find(t => t.id === sTemplateId);
                if (!tpl || !tpl.phases) return;

                const resources = oModel.getProperty("/resources") || [];
                let seq = existingTasksCount;

                tpl.phases.forEach(phase => {
                    if (phase.tasks) {
                        phase.tasks.forEach(task => {
                            seq++;
                            const matchedResource = resources.find(r => r.name === task.role);
                            this._createEntry(oODataModel, "/WBSTasks", {
                                project_ID: sProjectId,
                                phaseName: phase.name,
                                name: task.name,
                                role: task.role || '',
                                resource_ID: matchedResource ? matchedResource.id : null,
                                hours: task.defaultHours || 8,
                                startDate: this._formatDateForOData(sProjectStartDate),
                                endDate: this._formatDateForOData(this.calculateEndDate(sProjectStartDate, task.defaultHours || 8)),
                                status: 'Not Started',
                                sequence: seq,
                                predecessor_ID: null,
                                fromTemplate: true
                            });
                        });
                    }
                });

                await oODataModel.submitBatch(BATCH_GROUP);
                await this._loadBackendData();
                MessageToast.show("Template tasks imported into WBS");
            } catch (e) {
                MessageToast.show("Project saved but failed to import template tasks");
                console.error("Error auto-importing template to WBS", e);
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
                        this._createEntry(oODataModel, "/WBSTasks", {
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
            // Dynamically load locally served SheetJS if not already available
            return new Promise(function (resolve, reject) {
                if (window.XLSX) {
                    resolve(window.XLSX);
                    return;
                }
                var script = document.createElement("script");
                var localSrc = (typeof sap !== "undefined" && sap.ui && sap.ui.require && sap.ui.require.toUrl)
                    ? sap.ui.require.toUrl("projectmanagement/thirdparty/xlsx.full.min.js")
                    : "thirdparty/xlsx.full.min.js";
                script.src = localSrc;
                script.onload = function () {
                    if (window.XLSX) {
                        resolve(window.XLSX);
                    } else {
                        reject(new Error("XLSX library failed to initialize"));
                    }
                };
                script.onerror = function () {
                    reject(new Error("Failed to load local XLSX library"));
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

                    that._createEntry(oODataModel, "/WBSTasks", {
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
                MessageBox.error("This task is already marked as 'Completed'. You cannot reallocate a completed task.");
                this._loadBackendData(); // Revert the UI to backend state
                return;
            }

            const newReallocatedToId = oEvent.getParameter("selectedItem") ? oEvent.getParameter("selectedItem").getKey() : null;

            const oODataModel = this._getODataModel();
            try {
                const oBinding = oODataModel.bindContext("/WBSTasks(" + sTaskId + ")", null, { $$updateGroupId: BATCH_GROUP });
                await oBinding.requestObject();
                const oBoundCtx = oBinding.getBoundContext();
                oBoundCtx.setProperty("reallocatedTo_ID", newReallocatedToId || null);
                await oODataModel.submitBatch(BATCH_GROUP);
                MessageToast.show("Task reallocation saved");
                await this._loadBackendData();
            } catch (e) {
                try { if (oODataModel && oODataModel.resetChanges) oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageToast.show("Failed to assign new reallocation");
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

        formatSumExtraCost: function (vOffice, vOverhead) {
            const nTotal = (parseFloat(vOffice) || 0) + (parseFloat(vOverhead) || 0);
            return nTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        },

        formatDate: function (dateStr) {
            if (!dateStr) return "";
            const s = String(dateStr).trim();
            const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
            const oDate = ymd
                ? new Date(parseInt(ymd[1], 10), parseInt(ymd[2], 10) - 1, parseInt(ymd[3], 10))
                : new Date(s);
            if (isNaN(oDate.getTime())) return s;
            return DateFormat.getDateInstance({ style: "medium" }).format(oDate);
        },
        onEmployeeResourceChange: function () {
            this.getView().getModel().setProperty("/onBehalfOfId", ""); // Reset on behalf when primary changes
            this._computeEmployeeTickets();
            this._computeEmployeeTasks();
        },

        _isCompletedTicket: function (t) {
            if (!t) return false;
            if (t.dashboardStatus === "Closed") return true;
            const st = String(t.status || "").trim().toLowerCase();
            return ["completed", "resolved", "closed", "done", "cancelled"].includes(st);
        },

        _resolvePeriodDateRange: function (oFilters) {
            const period = (oFilters && oFilters.period) || "__ALL__";
            if (period === "__ALL__") return null;
            const pad2 = (n) => String(n).padStart(2, "0");
            const toLocalIso = (d) => d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
            const now = new Date();
            const todayIso = toLocalIso(now);

            if (period === "TODAY") {
                return { start: todayIso, end: todayIso };
            }
            if (period === "THIS_WEEK") {
                const dow = now.getDay();
                const diffMon = dow === 0 ? -6 : (1 - dow);
                const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffMon);
                const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
                return { start: toLocalIso(mon), end: toLocalIso(sun) };
            }
            if (period === "LAST_7") {
                const start7 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
                return { start: toLocalIso(start7), end: todayIso };
            }
            if (period === "THIS_MONTH") {
                const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
                const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
                return { start: toLocalIso(monthStart), end: toLocalIso(monthEnd) };
            }
            if (period === "LAST_30") {
                const start30 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
                return { start: toLocalIso(start30), end: todayIso };
            }
            if (period === "CUSTOM") {
                const start = this._formatDateForOData(oFilters.startDate) || "";
                const end = this._formatDateForOData(oFilters.endDate) || "";
                return (start || end) ? { start, end } : null;
            }
            return null;
        },

        onCompletedTicketFilterChange: function () {
            this._computeEmployeeTickets();
        },

        onClearCompletedTicketFilters: function () {
            this.getView().getModel().setProperty("/completedTicketsFilters", {
                projectId: "__ALL__",
                period: "__ALL__",
                startDate: "",
                endDate: ""
            });
            this._computeEmployeeTickets();
        },

        _computeEmployeeTickets: function () {
            const oModel = this.getView().getModel();
            const resourceId = oModel.getProperty("/employeeSelectedResourceId");
            if (!resourceId) {
                oModel.setProperty("/employeeTickets", []);
                oModel.setProperty("/employeeCompletedTickets", []);
                oModel.setProperty("/completedTicketProjectOptions", [{ id: "__ALL__", name: "All Assigned Projects" }]);
                oModel.setProperty("/employeeTicketSummary", {
                    activeCount: 0,
                    runningCount: 0,
                    completedCount: 0,
                    totalCount: 0,
                    totalPlannedHours: 0,
                    totalWorkedDisplay: "0h 0m"
                });
                return;
            }
            const isAll = resourceId === "__ALL__";
            const allTickets = oModel.getProperty("/tickets") || [];
            const allProjects = oModel.getProperty("/projects") || [];
            const allAllocs = oModel.getProperty("/allocations") || [];
            const allTasks = oModel.getProperty("/wbsTasks") || [];
            const workLogs = oModel.getProperty("/workLogs") || [];

            const allocModKeys = new Set(
                allAllocs.filter((a) => a.resourceId === resourceId && a.ticketAccess !== "Named Tickets Only")
                    .map((a) => `${a.projectId}::${a.moduleCode || a.role || ""}`)
            );

            const matchingTickets = allTickets.filter((t) => {
                if (isAll) return true;
                if (t.resourceId === resourceId || t.onBehalfOfId === resourceId) return true;
                if (!t.resourceId && t.projectId && allocModKeys.has(`${t.projectId}::${t.module || ""}`)) return true;
                return false;
            });

            // Assigned Project filter options (scoped to projects this resource is assigned to)
            const assignedProjectIds = new Set();
            allAllocs.filter((a) => isAll || a.resourceId === resourceId).forEach((a) => {
                if (a.projectId) assignedProjectIds.add(a.projectId);
            });
            allTasks.filter((tk) => isAll || tk.resourceId === resourceId || tk.reallocatedToId === resourceId).forEach((tk) => {
                if (tk.projectId) assignedProjectIds.add(tk.projectId);
            });
            matchingTickets.forEach((t) => {
                if (t.projectId) assignedProjectIds.add(t.projectId);
            });
            const assignedProjectOpts = allProjects
                .filter((p) => assignedProjectIds.has(p.id))
                .map((p) => ({ id: p.id, name: p.name || p.id }));
            oModel.setProperty("/completedTicketProjectOptions", [
                { id: "__ALL__", name: "All Assigned Projects" },
                ...assignedProjectOpts
            ]);

            const enrichedTickets = matchingTickets.map((t) => {
                const tkLogs = workLogs.filter((wl) => wl.ticket_ID === t.id && (isAll || wl.employee_ID === resourceId));
                const dbHours = tkLogs.reduce((s, wl) => s + (Number(wl.hours) || 0), 0);
                const latestLogDate = tkLogs.reduce((latest, wl) => {
                    const d = wl.date ? String(wl.date).slice(0, 10) : "";
                    return d && d > latest ? d : latest;
                }, "");
                const unlogged = Number(t.unloggedHours) || 0;
                const startedMs = t.timerStartedAt ? Number(t.timerStartedAt) : NaN;
                const isCompleted = this._isCompletedTicket(t);
                const isRunning = !isCompleted && Number.isFinite(startedMs) && startedMs > 0 && t.status === "In Progress";
                const liveHours = dbHours + unlogged + (isRunning ? Math.max(0, (Date.now() - startedMs) / 3600000) : 0);
                const completedDate = t.resolvedDate || latestLogDate || t.date || "";

                return Object.assign({}, t, {
                    isCompleted,
                    completedDate,
                    dbLoggedHours: Math.round(dbHours * 100) / 100,
                    unloggedHours: unlogged,
                    liveWorkedHours: Math.round(liveHours * 100) / 100,
                    elapsedDisplay: this._formatElapsed(liveHours),
                    isTimerRunning: isRunning,
                    canStartTimer: !isCompleted && !isRunning,
                    canPauseTimer: !isCompleted && isRunning,
                    canStopTimer: !isCompleted && (isRunning || unlogged > 0 || t.status === "Paused" || t.status === "In Progress")
                });
            });

            const activeTickets = enrichedTickets.filter((t) => !t.isCompleted);
            const allCompletedTickets = enrichedTickets.filter((t) => t.isCompleted);

            const oCompFilters = oModel.getProperty("/completedTicketsFilters") || { projectId: "__ALL__", period: "__ALL__", startDate: "", endDate: "" };
            const sProjFilter = oCompFilters.projectId && oCompFilters.projectId !== "__ALL__" ? oCompFilters.projectId : "";
            const oPeriodRange = this._resolvePeriodDateRange(oCompFilters);

            const filteredCompleted = allCompletedTickets
                .filter((t) => {
                    if (sProjFilter && t.projectId !== sProjFilter) return false;
                    if (oPeriodRange) {
                        const cDate = t.completedDate ? String(t.completedDate).slice(0, 10) : "";
                        if (!cDate) return false;
                        if (oPeriodRange.start && cDate < oPeriodRange.start) return false;
                        if (oPeriodRange.end && cDate > oPeriodRange.end) return false;
                    }
                    return true;
                })
                .sort((a, b) => String(b.completedDate || "").localeCompare(String(a.completedDate || "")));

            const totalPlannedHours = Math.round(enrichedTickets.reduce((s, t) => s + (Number(t.plannedHours) || 0), 0) * 100) / 100;
            const totalWorkedHours = enrichedTickets.reduce((s, t) => s + (t.liveWorkedHours || 0), 0);

            oModel.setProperty("/employeeTickets", activeTickets);
            oModel.setProperty("/employeeCompletedTickets", filteredCompleted);
            oModel.setProperty("/employeeTicketSummary", {
                activeCount: activeTickets.length,
                runningCount: activeTickets.filter((t) => t.isTimerRunning).length,
                completedCount: allCompletedTickets.length,
                totalCount: enrichedTickets.length,
                totalPlannedHours,
                totalWorkedDisplay: this._formatElapsed(totalWorkedHours)
            });

            if (activeTickets.some((tk) => tk.isTimerRunning)) {
                this._startEmployeeTimer();
            }
        },

        _updateEmployeeTicketStatus: async function (ticket, sNewStatus, bResetTimer, sResolvedDate) {
            const now = Date.now();
            const oModel = this.getView().getModel();
            const allTickets = oModel.getProperty("/tickets") || [];
            const idx = allTickets.findIndex((t) => t.id === ticket.id);
            const current = idx > -1 ? allTickets[idx] : ticket;

            let nextUnlogged = Number(current.unloggedHours) || 0;
            let nextStartedAt = current.timerStartedAt || null;

            const isCompletedStatus = ["completed", "resolved", "closed", "done", "cancelled"].includes(String(sNewStatus || "").trim().toLowerCase());

            if (bResetTimer) {
                nextUnlogged = 0;
                nextStartedAt = null;
            } else if (sNewStatus === "In Progress") {
                nextStartedAt = String(now);
            } else if (sNewStatus === "Paused" || isCompletedStatus) {
                const startedMs = nextStartedAt ? Number(nextStartedAt) : NaN;
                if (Number.isFinite(startedMs) && startedMs > 0) {
                    const elapsed = Math.max(0, (now - startedMs) / 3600000);
                    nextUnlogged = Math.round((nextUnlogged + elapsed) * 10000) / 10000;
                }
                nextStartedAt = null;
            }

            const dashStatus = isCompletedStatus ? "Closed" : (sNewStatus === "In Progress" ? "In Progress" : (current.dashboardStatus === "Closed" ? "Open" : (current.dashboardStatus || "Open")));
            const dNow = new Date(now);
            const todayIso = dNow.getFullYear() + "-" + String(dNow.getMonth() + 1).padStart(2, "0") + "-" + String(dNow.getDate()).padStart(2, "0");
            const nextResolvedDate = isCompletedStatus ? (sResolvedDate || current.resolvedDate || todayIso) : (current.resolvedDate || "");

            if (idx > -1) {
                allTickets[idx].status = sNewStatus;
                allTickets[idx].dashboardStatus = dashStatus;
                allTickets[idx].unloggedHours = nextUnlogged;
                allTickets[idx].timerStartedAt = nextStartedAt;
                if (nextResolvedDate) allTickets[idx].resolvedDate = nextResolvedDate;
                oModel.setProperty("/tickets", [...allTickets]);
            }

            const hasCustomODataMock = Object.prototype.hasOwnProperty.call(this, "_getODataModel");
            if (ticket.id) {
                try {
                    const patchBody = {
                        status: sNewStatus,
                        unloggedHours: Math.round(nextUnlogged * 100) / 100,
                        timerStartedAt: nextStartedAt
                    };
                    if (isCompletedStatus && nextResolvedDate) {
                        patchBody.resolvedDate = nextResolvedDate;
                    }
                    if (!hasCustomODataMock && typeof this._serviceFetch === "function") {
                        await this._serviceFetch(apiConfig.serviceUrl("/Tickets(" + encodeURIComponent(ticket.id) + ")"), {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify(patchBody)
                        });
                    } else {
                        const oODataModel = this.getOwnerComponent && this.getOwnerComponent() ? this._getODataModel() : null;
                        if (oODataModel) {
                            const oBinding = oODataModel.bindContext("/Tickets(" + ticket.id + ")", null, { $$updateGroupId: BATCH_GROUP });
                            await oBinding.requestObject();
                            const oCtx = oBinding.getBoundContext();
                            oCtx.setProperty("status", sNewStatus);
                            oCtx.setProperty("unloggedHours", Math.round(nextUnlogged * 100) / 100);
                            oCtx.setProperty("timerStartedAt", nextStartedAt);
                            if (patchBody.resolvedDate) oCtx.setProperty("resolvedDate", patchBody.resolvedDate);
                            await oODataModel.submitBatch(BATCH_GROUP);
                        }
                    }
                } catch (e) {
                    console.error("Error updating ticket status", e);
                    MessageToast.show(this._extractErrorMessage(e, "Failed to update ticket timer"));
                }
            }
            this._computeEmployeeTickets();
            this._computeTicketFilters();
            return nextUnlogged;
        },

        onTicketStart: async function (oEvent) {
            const ticket = oEvent.getSource().getBindingContext().getObject();
            if (!ticket) return;
            await this._updateEmployeeTicketStatus(ticket, "In Progress", false);
            MessageToast.show(`Timer started for ${ticket.ticketNo}`);
        },

        onTicketPause: async function (oEvent) {
            const ticket = oEvent.getSource().getBindingContext().getObject();
            if (!ticket) return;
            await this._updateEmployeeTicketStatus(ticket, "Paused", false);
            MessageToast.show(`Timer paused for ${ticket.ticketNo}`);
        },

        onTicketStop: async function (oEvent) {
            const ticket = oEvent.getSource().getBindingContext().getObject();
            if (!ticket) return;
            const accumulated = await this._updateEmployeeTicketStatus(ticket, "Paused", false);
            const rawHrs = Number(accumulated) || 0;
            const snapped = Math.max(0.25, Math.ceil(rawHrs * 4) / 4);
            this._openTicketLogWorkDialog(ticket, snapped, "Completed");
        },

        onTicketUpdateWork: function (oEvent) {
            const ticket = oEvent.getSource().getBindingContext().getObject();
            if (!ticket) return;
            const rawHrs = Number(ticket.unloggedHours) || 0;
            const suggested = rawHrs > 0 ? Math.max(0.25, Math.ceil(rawHrs * 4) / 4) : 1;
            const sDefault = this._isCompletedTicket(ticket) ? "Completed" : (ticket.status === "Paused" ? "Paused" : "In Progress");
            this._openTicketLogWorkDialog(ticket, suggested, sDefault);
        },

        _openTicketLogWorkDialog: function (ticket, fHours, sDefaultStatus) {
            const oModel = this.getView().getModel();
            const oAuth = oModel.getProperty("/auth") || {};
            const selectedEmpId = oModel.getProperty("/employeeSelectedResourceId");
            const activeEmployeeId = (selectedEmpId && selectedEmpId !== "__ALL__")
                ? selectedEmpId
                : (oAuth.resourceId || ticket.onBehalfOfId || ticket.resourceId);
            const resources = oModel.getProperty("/resources") || [];
            const activeEmp = resources.find((r) => r.id === activeEmployeeId);
            const today = new Date();
            const todayStr = today.getFullYear() + "-" +
                String(today.getMonth() + 1).padStart(2, "0") + "-" +
                String(today.getDate()).padStart(2, "0");

            oModel.setProperty("/newWorkLog", {
                taskId: "",
                ticketId: ticket.id,
                ticketNo: ticket.ticketNo || "",
                ticketCategory: ticket.category || "Incident",
                module: ticket.module || "",
                nextTicketStatus: sDefaultStatus || (this._isCompletedTicket(ticket) ? "Completed" : "In Progress"),
                taskName: `${ticket.ticketNo || "Ticket"} — ${ticket.description || ""}`,
                projectName: ticket.projectName || "Project",
                projectId: ticket.projectId || "",
                employeeId: activeEmployeeId,
                employeeName: activeEmp ? activeEmp.name : activeEmployeeId,
                date: todayStr,
                hours: String(fHours || 0.25),
                isBillable: true,
                nonBillableType: "",
                description: ""
            });
            this._openDialog("LogWork");
        },

        onSubmitCurrentWeekFromMyTimesheet: async function () {
            const oModel = this.getView().getModel();
            const oAuth = oModel.getProperty("/auth") || {};
            const empId = oModel.getProperty("/employeeSelectedResourceId") || oAuth.resourceId;
            if (!empId || empId === "__ALL__") {
                MessageToast.show("Select an employee resource first.");
                return;
            }
            const todayIso = new Date().toISOString().slice(0, 10);
            try {
                const resRaw = await this._serviceFetch(apiConfig.serviceUrl("/submitTimesheet"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        employeeId: empId,
                        weekStartDate: todayIso
                    })
                });
                const parsed = typeof resRaw === "string" ? JSON.parse(resRaw) : (resRaw && resRaw.value ? JSON.parse(resRaw.value) : resRaw);
                MessageToast.show(`Submitted ${(parsed && parsed.submittedLines) || 0} entry line(s) for Module Lead / PM approval.`);
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Could not submit week for approval."));
            }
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
            const projects = oModel.getProperty("/projects") || [];
            const workLogs = oModel.getProperty("/workLogs") || [];
            const resources = oModel.getProperty("/resources") || [];

            const employeeTasks = allTasks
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
                        .filter(wl => wl.wbs_ID === t.id && (isAllResources || wl.employee_ID === resourceId))
                        .reduce((s, wl) => s + (wl.hours || 0), 0);

                    // Add current unlogged timer time persisted on the backend task
                    const unloggedHours = Number(t.unloggedHours) || 0;
                    const startedAtMs = t.timerStartedAt ? Number(t.timerStartedAt) : null;

                    let liveHours = dbHours + unloggedHours;
                    if (Number.isFinite(startedAtMs) && startedAtMs > 0 && t.status === "Working") {
                        liveHours += Math.max(0, (Date.now() - startedAtMs) / 3600000);
                    }

                    return {
                        ...t,
                        projectName: proj ? proj.name : "Unknown",
                        reallocationStatusText: reallocationStatusText,
                        isReallocatedToSomeoneElse: isReallocatedToSomeoneElse,
                        workedHours: liveHours,
                        liveWorkedHours: Math.round(liveHours * 100) / 100,
                        elapsedDisplay: this._formatElapsed(liveHours),
                        startedAt: startedAtMs,
                        progressPercent: t.hours > 0 ? Math.min(100, Math.round((liveHours / t.hours) * 100)) : 0,
                        isOvertime: liveHours > t.hours
                    };
                });

            oModel.setProperty("/employeeTasks", employeeTasks);

            // Compute summary
            const totalPlannedHours = employeeTasks.reduce((s, t) => s + (t.hours || 0), 0);
            const totalWorkedHours = employeeTasks.reduce((s, t) => s + (t.liveWorkedHours || 0), 0);
            const completedCount = employeeTasks.filter(t => t.status === "Completed").length;
            const inProgressCount = employeeTasks.filter(t => t.status === "Working").length;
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

            const hasRunningTask = employeeTasks.some(t => t.status === "Working");
            const empTickets = oModel.getProperty("/employeeTickets") || [];
            const hasRunningTicket = empTickets.some(tk => tk.isTimerRunning);
            if (hasRunningTask || hasRunningTicket) {
                this._startEmployeeTimer();
            } else {
                this._stopEmployeeTimer();
            }
        },

        _formatElapsed: function (hours) {
            if (!hours || hours <= 0) return "0h 0m";
            const h = Math.floor(hours);
            const m = Math.round((hours - h) * 60);
            return h + "h " + m + "m";
        },

        _startEmployeeTimer: function () {
            if (this._employeeTimerInterval) return;
            const that = this;
            this._employeeTimerInterval = setInterval(function () {
                that._computeEmployeeTickets();
                that._computeEmployeeTasks();
                that._computeTicketFilters();
            }, 15000);
        },

        _stopEmployeeTimer: function () {
            if (this._employeeTimerInterval) {
                clearInterval(this._employeeTimerInterval);
                this._employeeTimerInterval = null;
            }
        },

        _updateEmployeeTaskStatus: async function (task, sNewStatus, bResetTimer) {
            const now = Date.now();
            const oModel = this.getView().getModel();
            const allTasks = oModel.getProperty("/wbsTasks") || [];
            const mainIdx = allTasks.findIndex(t => t.id === task.id);
            const currentTask = mainIdx > -1 ? allTasks[mainIdx] : task;

            let nextUnloggedHours = Number(currentTask.unloggedHours) || 0;
            let nextTimerStartedAt = currentTask.timerStartedAt || null;

            if (bResetTimer) {
                nextUnloggedHours = 0;
                nextTimerStartedAt = null;
            } else if (sNewStatus === "Working") {
                nextTimerStartedAt = String(now);
            } else if (sNewStatus === "Paused" || sNewStatus === "Completed") {
                const startedMs = nextTimerStartedAt ? Number(nextTimerStartedAt) : NaN;
                if (Number.isFinite(startedMs) && startedMs > 0) {
                    const elapsed = Math.max(0, (now - startedMs) / 3600000);
                    nextUnloggedHours = Math.round((nextUnloggedHours + elapsed) * 10000) / 10000;
                }
                nextTimerStartedAt = null;
            }

            if (mainIdx > -1) {
                allTasks[mainIdx].status = sNewStatus;
                allTasks[mainIdx].unloggedHours = nextUnloggedHours;
                allTasks[mainIdx].timerStartedAt = nextTimerStartedAt;
                oModel.setProperty("/wbsTasks", allTasks);
            }

            const employeeTasks = oModel.getProperty("/employeeTasks") || [];
            const empIdx = employeeTasks.findIndex(t => t.id === task.id);
            if (empIdx > -1) {
                employeeTasks[empIdx].status = sNewStatus;
                employeeTasks[empIdx].unloggedHours = nextUnloggedHours;
                employeeTasks[empIdx].timerStartedAt = nextTimerStartedAt;
                oModel.setProperty("/employeeTasks", [...employeeTasks]);
            }

            const hasCustomODataMock = Object.prototype.hasOwnProperty.call(this, "_getODataModel");
            if (task.id) {
                try {
                    if (!hasCustomODataMock && typeof this._serviceFetch === "function") {
                        await this._serviceFetch(apiConfig.serviceUrl("/WBSTasks(" + encodeURIComponent(task.id) + ")"), {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                status: sNewStatus,
                                unloggedHours: nextUnloggedHours,
                                timerStartedAt: nextTimerStartedAt
                            })
                        });
                    } else {
                        const oODataModel = this.getOwnerComponent && this.getOwnerComponent() ? this._getODataModel() : null;
                        if (oODataModel) {
                            const oBinding = oODataModel.bindContext("/WBSTasks(" + task.id + ")", null, { $$updateGroupId: BATCH_GROUP });
                            await oBinding.requestObject();
                            const oCtx = oBinding.getBoundContext();
                            oCtx.setProperty("status", sNewStatus);
                            oCtx.setProperty("unloggedHours", nextUnloggedHours);
                            oCtx.setProperty("timerStartedAt", nextTimerStartedAt);
                            await oODataModel.submitBatch(BATCH_GROUP);
                        }
                    }
                } catch (e) {
                    console.error("Error updating task status", e);
                    MessageToast.show(this._extractErrorMessage(e, "Failed to update task status"));
                }
            }
            this._computeEmployeeTasks();
            this._computeTimesheetData();
        },



        onEmployeeTaskEditDialog: function (oEvent) {
            const task = oEvent.getSource().getBindingContext().getObject();
            const oModel = this.getView().getModel();
            
            // Find existing work log for this task
            const workLogs = oModel.getProperty("/workLogs") || [];
            const selectedEmployeeId = oModel.getProperty("/employeeSelectedResourceId");
            const employeeId = (selectedEmployeeId && selectedEmployeeId !== "__ALL__")
                ? selectedEmployeeId
                : (task.reallocatedToId || task.resourceId);
            const existingLogs = workLogs.filter(wl => wl.wbs_ID === task.id && wl.employee_ID === employeeId);
            existingLogs.sort((a, b) => new Date(b.date) - new Date(a.date));
            const latestLog = existingLogs[0];

            task.logHours = latestLog ? latestLog.hours : "";
            task.logDescription = latestLog ? latestLog.description : "";
            task.existingLogId = latestLog ? (latestLog.ID || latestLog.id) : null;
            task.resolvedEmployeeId = employeeId;

            this.getView().getModel().setProperty("/editingEmployeeTask", Object.assign({}, task));
            this._openDialog("EditEmployeeTask");
        },

        onCloseEmployeeTaskEdit: function (oEvent) {
            oEvent.getSource().getParent().close();
        },

        onSaveEmployeeTaskEdit: async function (oEvent) {
            const oModel = this.getView().getModel();
            const editedTask = oModel.getProperty("/editingEmployeeTask");
            
            if (!editedTask.logHours || !editedTask.logDescription) {
                MessageToast.show("Please enter hours and description");
                return;
            }

            const oODataModel = this._getODataModel();
            try {
                if (editedTask.existingLogId) {
                    const oBinding = oODataModel.bindContext("/WorkLogs(" + editedTask.existingLogId + ")", null, { $$updateGroupId: BATCH_GROUP });
                    await oBinding.requestObject();
                    const oBoundCtx = oBinding.getBoundContext();
                    oBoundCtx.setProperty("hours", parseFloat(editedTask.logHours) || 0);
                    oBoundCtx.setProperty("description", editedTask.logDescription);
                } else {
                    this._createEntry(oODataModel, "/WorkLogs", {
                        wbs_ID: editedTask.id,
                        project_ID: editedTask.projectId || null,
                        module: editedTask.role || "",
                        employee_ID: editedTask.resolvedEmployeeId || oModel.getProperty("/employeeSelectedResourceId"),
                        activityType_code: "PROJECT_WORK",
                        date: this._formatDateForOData(new Date()),
                        hours: parseFloat(editedTask.logHours) || 0,
                        isBillable: true,
                        nonBillableType: null,
                        description: editedTask.logDescription
                    });
                }
                await oODataModel.submitBatch(BATCH_GROUP);
                MessageToast.show("Work log saved successfully");
                oEvent.getSource().getParent().close();
                await this._loadBackendData();
            } catch (e) {
                try { if (oODataModel.resetChanges) oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                console.error("Error saving work log from task edit", e);
                MessageBox.error(this._extractErrorMessage(e, "Failed to save work log"));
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
            MessageBox.confirm("Do you want to log your work?", {
                title: "Log Work",
                actions: [MessageBox.Action.YES, MessageBox.Action.NO],
                emphasizedAction: MessageBox.Action.YES,
                onClose: (sAction) => {
                    if (sAction === MessageBox.Action.YES) {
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
            const unloggedHours = Number(task.unloggedHours) || 0;

            // Format to 2 decimal places if there's unlogged time
            const initialHours = unloggedHours > 0 ? (Math.round(unloggedHours * 100) / 100).toString() : "";

            const today = new Date();
            const todayStr = today.getFullYear() + "-" +
                String(today.getMonth() + 1).padStart(2, '0') + "-" +
                String(today.getDate()).padStart(2, '0');

            const selectedEmpId = oModel.getProperty("/employeeSelectedResourceId");
            const activeEmployeeId = (selectedEmpId && selectedEmpId !== "__ALL__")
                ? selectedEmpId
                : (task.reallocatedToId || task.resourceId);
            const resources = oModel.getProperty("/resources") || [];
            const activeEmp = resources.find(r => r.id === activeEmployeeId);

            oModel.setProperty("/newWorkLog", {
                taskId: task.id, // Keep track of the task ID 
                taskName: task.name,
                module: task.role || "",
                projectName: task.projectName,
                projectId: task.projectId,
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
            const wl = oModel.getProperty("/newWorkLog") || {};
            const oAuth = oModel.getProperty("/auth") || {};
            const sDate = this._formatDateForOData(wl.date);
            const fHours = parseFloat(wl.hours);
            const sDesc = String(wl.description || "").trim();
            const sEmpId = wl.employeeId || oModel.getProperty("/employeeSelectedResourceId") || oAuth.resourceId;

            if (!sDate || !Number.isFinite(fHours) || fHours <= 0 || !sDesc || (!wl.isBillable && !wl.nonBillableType)) {
                MessageBox.warning("Please fill Date, valid positive Hours (0.25h steps), and Description of Work.");
                return;
            }

            const hasCustomCreateMock = Object.prototype.hasOwnProperty.call(this, "_createEntry");
            const oODataModel = hasCustomCreateMock ? this._getODataModel() : null;
            try {
                const payload = {
                    project_ID: wl.projectId || null,
                    employee_ID: sEmpId,
                    activityType_code: wl.isBillable ? "PROJECT_WORK" : "INTERNAL",
                    date: sDate,
                    hours: fHours,
                    isBillable: Boolean(wl.isBillable),
                    nonBillableType: wl.isBillable ? null : wl.nonBillableType,
                    description: sDesc
                };
                if (wl.ticketId) {
                    payload.ticket_ID = wl.ticketId;
                    payload.ticketCategory = wl.ticketCategory || "Incident";
                    payload.module = wl.module || "";
                } else if (wl.taskId) {
                    payload.wbs_ID = wl.taskId;
                    if (wl.module) payload.module = wl.module;
                }

                if (!hasCustomCreateMock && typeof this._serviceFetch === "function") {
                    await this._serviceFetch(apiConfig.serviceUrl("/WorkLogs"), {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(payload)
                    });
                } else {
                    const oCtx = this._createEntry(oODataModel, "/WorkLogs", payload);
                    const aWait = [oODataModel.submitBatch(BATCH_GROUP)];
                    if (oCtx && oCtx.created) aWait.push(oCtx.created());
                    await Promise.all(aWait);
                }

                if (this.byId && this.byId("LogWorkDialog")) {
                    this.byId("LogWorkDialog").close();
                }
                if (wl.ticketId) {
                    await this._updateEmployeeTicketStatus({ id: wl.ticketId }, wl.nextTicketStatus || "Completed", true, sDate);
                } else if (wl.taskId) {
                    await this._updateEmployeeTaskStatus({ id: wl.taskId }, "Completed", true);
                }

                MessageToast.show("Work entry logged successfully");
                if (this._loadBackendData) {
                    await this._loadBackendData();
                }
            } catch (e) {
                try { if (oODataModel && oODataModel.resetChanges) oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageBox.error(this._extractErrorMessage ? this._extractErrorMessage(e, "Failed to save work log") : "Failed to save work log");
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
                MessageToast.show("Please select an employee first");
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
                taskId: "",
                ticketId: "",
                ticketDescription: "",
                date: todayStr,
                hours: "",
                isBillable: true,
                nonBillableType: "",
                description: ""
            });

            oModel.setProperty("/manualModules", []);
            oModel.setProperty("/manualTasks", []);
            oModel.setProperty("/manualTickets", []);

            const allTasks = oModel.getProperty("/wbsTasks") || [];
            const allTickets = oModel.getProperty("/tickets") || [];
            const allAllocations = oModel.getProperty("/allocations") || [];
            const allProjects = oModel.getProperty("/projects") || [];

            const userProjectIds = new Set();
            allTasks.forEach(t => {
                if (t.resourceId === resourceId && t.reallocatedToId && t.reallocatedToId !== resourceId) return;
                if (t.resourceId === resourceId || t.reallocatedToId === resourceId) {
                    if (t.projectId) userProjectIds.add(t.projectId);
                }
            });
            allTickets.forEach(tk => {
                if (tk.projectId && (tk.resourceId === resourceId || tk.onBehalfOfId === resourceId)) {
                    userProjectIds.add(tk.projectId);
                }
            });
            allAllocations.forEach(al => {
                if (al.projectId && al.resourceId === resourceId) {
                    userProjectIds.add(al.projectId);
                }
            });

            const manualProjects = allProjects.filter(p => userProjectIds.has(p.id));
            oModel.setProperty("/manualProjects", manualProjects);

            this._openDialog("ManualLogWork");
        },

        _refreshManualProjectOptions: function (sProjectId, sSelectedModule) {
            const oModel = this.getView().getModel();
            const resourceId = oModel.getProperty("/newManualWorkLog/employeeId");
            const allProjects = oModel.getProperty("/projects") || [];
            const allTasks = oModel.getProperty("/wbsTasks") || [];
            const allTickets = oModel.getProperty("/tickets") || [];
            const availableRoles = oModel.getProperty("/availableRoles") || [];

            const proj = allProjects.find(p => p.id === sProjectId);
            const moduleSet = new Set();
            if (proj && Array.isArray(proj.scopeModules)) {
                proj.scopeModules.forEach(m => { if (m) moduleSet.add(m); });
            }
            if (proj && Array.isArray(proj.requiredRoles)) {
                proj.requiredRoles.forEach(r => { if (r && r.role) moduleSet.add(r.role); });
            }

            const projectTasks = allTasks.filter(t => {
                if (t.projectId !== sProjectId) return false;
                if (t.resourceId === resourceId && t.reallocatedToId && t.reallocatedToId !== resourceId) return false;
                return t.resourceId === resourceId || t.reallocatedToId === resourceId;
            });
            projectTasks.forEach(t => { if (t.role) moduleSet.add(t.role); });

            const projectTickets = allTickets.filter(tk => tk.projectId === sProjectId);
            projectTickets.forEach(tk => { if (tk.module) moduleSet.add(tk.module); });

            if (moduleSet.size === 0) {
                availableRoles.forEach(r => { if (r) moduleSet.add(r); });
            }

            const moduleOptions = Array.from(moduleSet).map(m => ({ key: m, text: m }));
            oModel.setProperty("/manualModules", moduleOptions);

            const modFilter = sSelectedModule && sSelectedModule !== "__ALL__" ? sSelectedModule : "";
            const filteredTasks = modFilter
                ? projectTasks.filter(t => !t.role || t.role === modFilter)
                : projectTasks;
            const filteredTickets = modFilter
                ? projectTickets.filter(tk => !tk.module || tk.module === modFilter)
                : projectTickets;

            oModel.setProperty("/manualTasks", filteredTasks);
            oModel.setProperty("/manualTickets", filteredTickets);
        },

        onManualProjectChange: function (oEvent) {
            const oModel = this.getView().getModel();
            const sProjectId = oEvent.getSource().getSelectedKey();
            oModel.setProperty("/newManualWorkLog/projectId", sProjectId);
            oModel.setProperty("/newManualWorkLog/module", "");
            oModel.setProperty("/newManualWorkLog/taskId", "");
            oModel.setProperty("/newManualWorkLog/ticketId", "");
            oModel.setProperty("/newManualWorkLog/ticketDescription", "");
            this._refreshManualProjectOptions(sProjectId, "");
        },

        onManualModuleChange: function (oEvent) {
            const oModel = this.getView().getModel();
            const sProjectId = oModel.getProperty("/newManualWorkLog/projectId");
            const sModule = oEvent.getSource().getSelectedKey();
            oModel.setProperty("/newManualWorkLog/module", sModule);
            this._refreshManualProjectOptions(sProjectId, sModule);

            const currentTicketId = oModel.getProperty("/newManualWorkLog/ticketId");
            const currentTaskId = oModel.getProperty("/newManualWorkLog/taskId");
            const manualTickets = oModel.getProperty("/manualTickets") || [];
            const manualTasks = oModel.getProperty("/manualTasks") || [];

            if (currentTicketId && !manualTickets.some(tk => tk.id === currentTicketId)) {
                oModel.setProperty("/newManualWorkLog/ticketId", "");
                oModel.setProperty("/newManualWorkLog/ticketDescription", "");
            }
            if (currentTaskId && !manualTasks.some(t => t.id === currentTaskId)) {
                oModel.setProperty("/newManualWorkLog/taskId", "");
            }
        },

        onManualTicketChange: function (oEvent) {
            const oModel = this.getView().getModel();
            const sTicketId = oEvent.getSource().getSelectedKey();
            const allTickets = oModel.getProperty("/tickets") || [];
            const ticket = allTickets.find(tk => tk.id === sTicketId);
            oModel.setProperty("/newManualWorkLog/ticketId", sTicketId);
            oModel.setProperty("/newManualWorkLog/ticketDescription", ticket ? (ticket.description || "") : "");
            if (ticket && ticket.module && !oModel.getProperty("/newManualWorkLog/module")) {
                oModel.setProperty("/newManualWorkLog/module", ticket.module);
            }
        },

        onSaveManualWorkLog: async function () {
            const oModel = this.getView().getModel();
            const wl = oModel.getProperty("/newManualWorkLog") || {};

            const fHours = parseFloat(wl.hours);
            if (!wl.date || !Number.isFinite(fHours) || fHours <= 0 || !String(wl.description || "").trim()) {
                MessageToast.show("Please fill Date, positive Hours, and Notes");
                return;
            }
            if (wl.isBillable && (!wl.projectId || (!wl.taskId && !wl.ticketId))) {
                MessageToast.show("Please select a Project and a Task or Ticket for billable work");
                return;
            }
            if (!wl.isBillable && !wl.nonBillableType) {
                MessageToast.show("Please select a Non-Billable Category");
                return;
            }

            const hasCustomCreateMock = Object.prototype.hasOwnProperty.call(this, "_createEntry");
            const oODataModel = hasCustomCreateMock ? this._getODataModel() : null;
            try {
                const sManualDate = this._formatDateForOData(wl.date);
                const allTickets = oModel.getProperty("/tickets") || [];
                const matchedTk = wl.ticketId ? allTickets.find((tk) => tk.id === wl.ticketId) : null;
                const oManualPayload = {
                    project_ID: wl.isBillable ? wl.projectId : null,
                    wbs_ID: wl.isBillable ? (wl.taskId || null) : null,
                    ticket_ID: wl.isBillable ? (wl.ticketId || null) : null,
                    employee_ID: wl.employeeId,
                    activityType_code: wl.isBillable ? "PROJECT_WORK" : "INTERNAL",
                    module: wl.isBillable ? (wl.module || null) : null,
                    date: sManualDate,
                    hours: fHours,
                    isBillable: Boolean(wl.isBillable),
                    nonBillableType: wl.isBillable ? null : wl.nonBillableType,
                    description: String(wl.description || "").trim()
                };
                if (matchedTk && matchedTk.category) {
                    oManualPayload.ticketCategory = matchedTk.category;
                }
                if (!hasCustomCreateMock && typeof this._serviceFetch === "function") {
                    await this._serviceFetch(apiConfig.serviceUrl("/WorkLogs"), {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(oManualPayload)
                    });
                } else {
                    const oCtx = this._createEntry(oODataModel, "/WorkLogs", oManualPayload);
                    const aWait = [oODataModel.submitBatch(BATCH_GROUP)];
                    if (oCtx && oCtx.created) aWait.push(oCtx.created());
                    await Promise.all(aWait);
                }

                if (wl.isBillable && wl.taskId) {
                    const allTasks = oModel.getProperty("/wbsTasks") || [];
                    const matchedTask = allTasks.find(t => t.id === wl.taskId);
                    if (matchedTask && matchedTask.status !== "Completed") {
                        await this._updateEmployeeTaskStatus(matchedTask, "Completed", true);
                    } else if (matchedTask) {
                        await this._updateEmployeeTaskStatus(matchedTask, matchedTask.status, true);
                    }
                }

                if (this.byId && this.byId("ManualLogWorkDialog")) {
                    this.byId("ManualLogWorkDialog").close();
                }
                MessageToast.show("Manual work entry logged successfully");
                if (this._loadBackendData) {
                    await this._loadBackendData();
                }
            } catch (e) {
                try { if (oODataModel && oODataModel.resetChanges) oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageBox.error(this._extractErrorMessage ? this._extractErrorMessage(e, "Failed to save work log") : "Failed to save work log");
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

            let enriched = eDiaryData.map(item => Object.assign({}, item));

            // 1. Inject status into existing logs
            enriched.forEach(log => {
                log.reallocationStatusText = "";
                if (log.isBillable === false || (!log.wbsId && !log.ticketId && !log.projectId)) {
                    log.status = "None";
                    log.projectName = "NA";
                    log.taskName = "NA";
                    log.ticketNo = log.ticketNo || "";
                    log.ticketDescription = log.ticketDescription || "";
                } else if (log.wbsId) {
                    const matchedTask = wbsTasks.find(t => t.id === log.wbsId);
                    log.status = matchedTask ? matchedTask.status : "Unknown";
                    log.projectName = log.projectName || "NA";
                    log.taskName = log.taskName || (matchedTask ? matchedTask.name : "NA");

                    if (matchedTask) {
                        if (matchedTask.resourceId === log.employeeId && matchedTask.reallocatedToId && matchedTask.reallocatedToId !== log.employeeId) {
                            const targetRes = resources.find(r => r.id === matchedTask.reallocatedToId);
                            log.reallocationStatusText = "Reallocated To: " + (targetRes ? targetRes.name : "Unknown");
                        } else if (matchedTask.reallocatedToId === log.employeeId && matchedTask.resourceId !== log.employeeId) {
                            const sourceRes = resources.find(r => r.id === matchedTask.resourceId);
                            log.reallocationStatusText = "Reallocated From: " + (sourceRes ? sourceRes.name : "Unknown");
                        }
                    }
                } else if (log.ticketId) {
                    const matchedTicket = tickets.find(tk => tk.id === log.ticketId);
                    log.status = matchedTicket ? (matchedTicket.status || "Open") : "Open";
                    log.projectName = log.projectName || (matchedTicket ? matchedTicket.projectName : "NA") || "NA";
                    log.taskName = log.taskName || log.moduleName || (matchedTicket ? matchedTicket.module : "") || "Ticket Work";
                    log.ticketNo = log.ticketNo || (matchedTicket ? matchedTicket.ticketNo : "");
                    log.ticketDescription = log.ticketDescription || (matchedTicket ? matchedTicket.description : "");
                } else {
                    log.status = "Logged";
                    log.projectName = log.projectName || "NA";
                    log.taskName = log.taskName || log.moduleName || "Project Work";
                }
            });

            // 2. Add 'dummy' log rows for assigned tasks that don't have any WorkLogs yet so they show up as 'Not Started' etc.
            const tasksWithLogs = new Set(enriched.map(log => log.wbsId));
            const assignedTasks = wbsTasks.filter(t => t.resourceId);

            assignedTasks.forEach(task => {
                if (!tasksWithLogs.has(task.id)) {
                    const proj = projects.find(p => p.id === task.projectId);
                    const res = resources.find(r => r.id === task.resourceId);
                    
                    let dummyReallocStr = "";
                    if (task.reallocatedToId && task.reallocatedToId !== task.resourceId) {
                        const targetRes = resources.find(r => r.id === task.reallocatedToId);
                        dummyReallocStr = "Reallocated To: " + (targetRes ? targetRes.name : "Unknown");
                    }

                    enriched.push({
                        id: "dummy_" + task.id,
                        date: "", // No date since no work logged
                        hours: 0,
                        isBillable: true,
                        nonBillableType: "",
                        description: "",
                        ticketNo: "",
                        ticketDescription: "",
                        employeeId: task.resourceId,
                        employeeName: res ? res.name : task.resourceId,
                        wbsId: task.id,
                        taskName: task.name,
                        phaseName: task.phaseName,
                        projectId: task.projectId,
                        projectName: proj ? proj.name : task.projectId,
                        status: task.status || "Not Started",
                        reallocationStatusText: dummyReallocStr
                    });
                }
            });

            // Apply filters (using the flattened fields from the view)
            const projFilter = filters.projectId === "__ALL__" ? "" : filters.projectId;
            const empFilter = filters.employeeId === "__ALL__" ? "" : filters.employeeId;
            const statusFilter = filters.status === "__ALL__" ? "" : filters.status;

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
                        "Ticket Description": row.ticketDescription || "",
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
        },

        onTimesheetFilterChange: function () {
            this._computeTimesheetData();
        },

        onClearTimesheetFilters: function () {
            this.getView().getModel().setProperty("/timesheetFilters", { projectId: "", employeeId: "", status: "" });
            this._computeTimesheetData();
        },



        onDeleteSingleWorkLog: function (oEvent) {
            const oItem = oEvent.getSource().getBindingContext().getObject();
            if (!oItem.id || oItem.id.startsWith("dummy_")) return;

            MessageBox.confirm("Are you sure you want to delete this log entry? This action cannot be undone.", {
                title: "Delete Work Log",
                onClose: async (sAction) => {
                    if (sAction === MessageBox.Action.OK) {
                        const oODataModel = this._getODataModel();
                        const oView = this.getView();
                        oView.setBusy(true);
                        try {
                            const oBinding = oODataModel.bindContext("/WorkLogs(" + oItem.id + ")", null, { $$updateGroupId: BATCH_GROUP });
                            await oBinding.requestObject();
                            const oCtx = oBinding.getBoundContext();
                            if (oCtx && oCtx.delete) {
                                oCtx.delete(BATCH_GROUP);
                                await oODataModel.submitBatch(BATCH_GROUP);
                                MessageToast.show("Work log entry deleted permanently");
                                await this._loadBackendData();
                            }
                        } catch (e) {
                            try { if (oODataModel && oODataModel.resetChanges) oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                            console.error("Error deleting log", e);
                            MessageBox.error(this._extractErrorMessage(e, "Failed to delete log entry"));
                        } finally {
                            oView.setBusy(false);
                        }
                    }
                }
            });
        },

        onDeleteAllWorkLogs: function () {
            MessageBox.warning("WARNING: You are about to permanently delete EVERY single work log in the database. Are you absolutely sure?", {
                title: "Delete ALL Logs",
                actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
                emphasizedAction: MessageBox.Action.CANCEL,
                onClose: async (sAction) => {
                    if (sAction === MessageBox.Action.DELETE) {
                        const oODataModel = this._getODataModel();
                        const oView = this.getView();
                        oView.setBusy(true);
                        try {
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
                                MessageToast.show(`Successfully deleted all ${count} log entries`);
                                await this._loadBackendData();
                            } else {
                                MessageToast.show("No entries to delete");
                            }
                        } catch (e) {
                            try { if (oODataModel && oODataModel.resetChanges) oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                            console.error("Error deleting all logs", e);
                            MessageBox.error(this._extractErrorMessage(e, "Failed to wipe database entries"));
                        } finally {
                            oView.setBusy(false);
                        }
                    }
                }
            });
        },

        // --- Tickets Allocation Logic ---
        _getTicketModuleCodesForResource: function (sProjectId, sResourceId) {
            if (!sProjectId || !sResourceId) return [];

            const oModel = this.getView().getModel();
            const aAllocations = oModel.getProperty("/allocations") || [];
            const aProjects = oModel.getProperty("/projects") || [];
            const oProject = aProjects.find((project) => project.id === sProjectId);
            const aModuleCodes = aAllocations
                .filter((allocation) => allocation.projectId === sProjectId && allocation.resourceId === sResourceId)
                .map((allocation) => allocation.moduleCode || allocation.role || "");
            (oProject && oProject.projectModules || []).forEach((module) => {
                if (module.moduleLeadId === sResourceId) aModuleCodes.push(module.moduleCode);
            });

            const mSeen = {};
            return aModuleCodes.filter((moduleCode) => {
                const sCode = String(moduleCode || "").trim();
                const sKey = sCode.toLowerCase();
                if (!sCode || mSeen[sKey]) return false;
                mSeen[sKey] = true;
                return true;
            });
        },

        _getTicketModuleOptions: function (sProjectId, sResourceId) {
            if (!sProjectId) return [];

            const oModel = this.getView().getModel();
            const aAllocations = oModel.getProperty("/allocations") || [];
            const aProjects = oModel.getProperty("/projects") || [];
            const oProject = aProjects.find((project) => project.id === sProjectId);
            const aModuleCodes = (oProject && oProject.projectModules || [])
                .map((module) => module.moduleCode || "");
            aAllocations.forEach((allocation) => {
                if (allocation.projectId === sProjectId) {
                    aModuleCodes.push(allocation.moduleCode || allocation.role || "");
                }
            });

            const aResourceModuleCodes = sResourceId
                ? this._getTicketModuleCodesForResource(sProjectId, sResourceId).map((code) => code.toLowerCase())
                : null;
            const mSeen = {};
            return aModuleCodes
                .map((moduleCode) => String(moduleCode || "").trim())
                .filter((moduleCode) => {
                    const sKey = moduleCode.toLowerCase();
                    if (!moduleCode || mSeen[sKey]) return false;
                    mSeen[sKey] = true;
                    return !aResourceModuleCodes || aResourceModuleCodes.includes(sKey);
                })
                .map((moduleCode) => ({ key: moduleCode, text: moduleCode }));
        },

        _getTicketResourceOptions: function (sProjectId, sModuleCode) {
            if (!sProjectId) return [];

            const oModel = this.getView().getModel();
            const aAllocations = oModel.getProperty("/allocations") || [];
            const aProjects = oModel.getProperty("/projects") || [];
            const aResources = oModel.getProperty("/resources") || [];
            const oProject = aProjects.find((project) => project.id === sProjectId);
            const sModuleKey = String(sModuleCode || "").trim().toLowerCase();
            const mResourceIds = {};

            aAllocations.forEach((allocation) => {
                const sAllocationModule = String(allocation.moduleCode || allocation.role || "").trim().toLowerCase();
                if (allocation.projectId === sProjectId && (!sModuleKey || sAllocationModule === sModuleKey)) {
                    mResourceIds[allocation.resourceId] = true;
                }
            });
            (oProject && oProject.projectModules || []).forEach((module) => {
                const sCode = String(module.moduleCode || "").trim().toLowerCase();
                if (module.moduleLeadId && (!sModuleKey || sCode === sModuleKey)) {
                    mResourceIds[module.moduleLeadId] = true;
                }
            });

            return aResources
                .filter((resource) => Boolean(mResourceIds[resource.id]))
                .map((resource) => ({ id: resource.id, name: resource.name }));
        },

        onAddTicketProjectChange: function (oEvent) {
            const oSelectedItem = oEvent.getParameter("selectedItem");
            const sProjectId = oSelectedItem ? oSelectedItem.getKey() : oEvent.getSource().getSelectedKey();
            const oModel = this.getView().getModel();
            oModel.setProperty("/newTicket/projectId", sProjectId || "");
            oModel.setProperty("/newTicket/module", "");
            oModel.setProperty("/newTicket/resourceId", "");
            oModel.setProperty("/newTicket/moduleOptions", this._getTicketModuleOptions(sProjectId || "", ""));
            oModel.setProperty("/newTicket/resourceOptions", this._getTicketResourceOptions(sProjectId || "", ""));
        },

        onAddTicketModuleChange: function (oEvent) {
            const oSelectedItem = oEvent.getParameter("selectedItem");
            const sModuleCode = oSelectedItem ? oSelectedItem.getKey() : oEvent.getSource().getSelectedKey();
            const oModel = this.getView().getModel();
            const oTicket = oModel.getProperty("/newTicket") || {};
            const aResourceOptions = this._getTicketResourceOptions(oTicket.projectId, sModuleCode || "");
            const bResourceStillEligible = aResourceOptions.some((resource) => resource.id === oTicket.resourceId);

            oModel.setProperty("/newTicket/module", sModuleCode || "");
            oModel.setProperty("/newTicket/resourceOptions", aResourceOptions);
            if (oTicket.resourceId && !bResourceStillEligible) {
                oModel.setProperty("/newTicket/resourceId", "");
            }
        },

        onAddTicketResourceChange: function (oEvent) {
            const oSelectedItem = oEvent.getParameter("selectedItem");
            const sResourceId = oSelectedItem ? oSelectedItem.getKey() : oEvent.getSource().getSelectedKey();
            const oModel = this.getView().getModel();
            const oTicket = oModel.getProperty("/newTicket") || {};
            const aResourceModuleCodes = this._getTicketModuleCodesForResource(oTicket.projectId, sResourceId || "");
            const sCurrentModule = String(oTicket.module || "").trim().toLowerCase();
            const sMatchingCurrentModule = aResourceModuleCodes.find((code) => String(code).trim().toLowerCase() === sCurrentModule);
            const sModuleCode = !sResourceId
                ? (oTicket.module || "")
                : (sMatchingCurrentModule || (aResourceModuleCodes.length === 1 ? aResourceModuleCodes[0] : ""));

            oModel.setProperty("/newTicket/resourceId", sResourceId || "");
            oModel.setProperty("/newTicket/module", sModuleCode);
            oModel.setProperty("/newTicket/moduleOptions", this._getTicketModuleOptions(oTicket.projectId, sResourceId || ""));
            oModel.setProperty("/newTicket/resourceOptions", this._getTicketResourceOptions(oTicket.projectId, sModuleCode));
        },

        onOpenAddTicketDialog: function () {
            const oModel = this.getView().getModel();
            oModel.setProperty("/newTicket", {
                date: this._formatDateForOData(new Date()),
                category: "Incident",
                projectId: "",
                priority: "Medium",
                plannedHours: "",
                status: "Open",
                module: "",
                moduleOptions: [],
                resourceOptions: [],
                ticketNo: "",
                description: "",
                resourceId: "",
                onBehalfOfId: "",
                slaClockStatus: "",
                resolutionCode: "",
                changeType: "Normal",
                effortPhase: "Build",
                alertSource: "",
                eventType: "System Alert",
                actionTaken: "",
                linkedIncidents: "",
                rcaStage: "Investigation"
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
            const aValidModules = this._getTicketModuleOptions(oNewTicket.projectId, oNewTicket.resourceId);
            if (!aValidModules.some((module) => module.key === oNewTicket.module)) {
                MessageToast.show("Select a module assigned to the selected resource for this project.");
                return;
            }
            if (!this._getTicketResourceOptions(oNewTicket.projectId, oNewTicket.module).some((resource) => resource.id === oNewTicket.resourceId)) {
                MessageToast.show("Select a resource assigned to the selected module for this project.");
                return;
            }

            const oODataModel = this._getODataModel();
            try {
                const sCategory = oNewTicket.category || "Incident";
                const oPayload = {
                    project_ID: oNewTicket.projectId,
                    date: oNewTicket.date,
                    category: sCategory,
                    module: oNewTicket.module,
                    ticketNo: oNewTicket.ticketNo,
                    description: oNewTicket.description,
                    priority: oNewTicket.priority,
                    plannedHours: parseFloat(oNewTicket.plannedHours) || 0,
                    status: oNewTicket.status || "Open",
                    sourceSystem: "Manual",
                    slaClockStatus: sCategory === "Incident" ? (oNewTicket.slaClockStatus || "") : "",
                    resolutionCode: sCategory === "Incident" ? (oNewTicket.resolutionCode || "") : "",
                    changeType: sCategory === "CR" ? (oNewTicket.changeType || "Normal") : "",
                    effortPhase: sCategory === "CR" ? (oNewTicket.effortPhase || "Build") : "",
                    alertSource: sCategory === "Event" ? (oNewTicket.alertSource || "") : "",
                    eventType: sCategory === "Event" ? (oNewTicket.eventType || "") : "",
                    actionTaken: sCategory === "Event" ? (oNewTicket.actionTaken || "") : "",
                    linkedIncidents: sCategory === "Problem" ? (oNewTicket.linkedIncidents || "") : "",
                    rcaStage: sCategory === "Problem" ? (oNewTicket.rcaStage || "") : "",
                    resource_ID: oNewTicket.resourceId
                };

                const oCtx = this._createEntry(oODataModel, "/Tickets", oPayload);
                const aWait = [oODataModel.submitBatch(BATCH_GROUP)];
                if (oCtx && oCtx.created) aWait.push(oCtx.created());
                await Promise.all(aWait);

                MessageToast.show("Ticket saved successfully");
                this.onCloseAddTicketDialog();
                await this._loadBackendData();
            } catch (e) {
                try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                console.error("Error saving ticket", e);
                MessageBox.error(this._extractErrorMessage(e, "Failed to save ticket"));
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
            
            if (res) {
                oModel.setProperty(sPath + "/onBehalfOfName", res.name);
            } else {
                oModel.setProperty(sPath + "/onBehalfOfName", "");
            }

            if (oTicket && oTicket.id) {
                const oODataModel = this._getODataModel();
                try {
                    const oBinding = oODataModel.bindContext("/Tickets(" + oTicket.id + ")");
                    await oBinding.requestObject();
                    const oBoundCtx = oBinding.getBoundContext();
                    oBoundCtx.setProperty("onBehalfOf_ID", sSelectedKey || null);
                    await oODataModel.submitBatch(BATCH_GROUP);
                    MessageToast.show("Ticket updated");
                } catch (e) {
                    try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                    console.error("Error updating ticket onBehalfOf", e);
                    MessageBox.error(this._extractErrorMessage(e, "Failed to update ticket"));
                }
            }
        },

        onDeleteTicket: async function (oEvent) {
            const oItem = oEvent.getSource().getParent();
            const sPath = oItem.getBindingContext().getPath();
            const oModel = this.getView().getModel();
            const oTicket = oModel.getProperty(sPath);

            if (!oTicket || !oTicket.id) {
                // Fallback for local-only tickets (e.g. imported but not yet persisted)
                const iIndex = parseInt(sPath.split("/").pop(), 10);
                const aTickets = oModel.getProperty("/tickets");
                if (Number.isInteger(iIndex) && iIndex >= 0 && iIndex < aTickets.length) {
                    aTickets.splice(iIndex, 1);
                    oModel.setProperty("/tickets", [...aTickets]);
                }
                this._computeTicketFilters();
                return;
            }

            const oODataModel = this._getODataModel();
            try {
                const oBinding = oODataModel.bindContext("/Tickets(" + oTicket.id + ")");
                await oBinding.requestObject();
                const oContext = oBinding.getBoundContext();
                oContext.delete(BATCH_GROUP);
                await oODataModel.submitBatch(BATCH_GROUP);
                MessageToast.show("Ticket deleted");
                await this._loadBackendData();
            } catch (e) {
                try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                console.error("Error deleting ticket", e);
                MessageBox.error(this._extractErrorMessage(e, "Failed to delete ticket"));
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
                            let firstSheetRows = [];
                            const sheets = workbook.SheetNames.map((sheetName, index) => {
                                const worksheet = workbook.Sheets[sheetName];
                                const aoa = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "" });
                                const headerRowIdx = aoa.findIndex((r) => Array.isArray(r) && r.some((c) => String(c || "").trim() !== ""));
                                const headerRow = headerRowIdx >= 0 ? aoa[headerRowIdx] : [];
                                const headers = headerRow
                                    .map((c) => String(c || "").trim())
                                    .filter((h, idx, arr) => h !== "" && arr.indexOf(h) === idx);
                                const rows = XLSX.utils.sheet_to_json(worksheet, { defval: "", range: headerRowIdx >= 0 ? headerRowIdx : 0 }) || [];
                                if (index === 0) firstSheetRows = rows;
                                return { name: sheetName, headers: headers, rowCount: rows.length, rows: rows };
                            });
                            const firstSheet = sheets[0] || { headers: [], name: "", rowCount: 0 };
                            resolve({
                                fileName: sName,
                                headers: firstSheet.headers,
                                rows: firstSheetRows,
                                sheets: sheets
                            });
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
                        resolve({
                            fileName: sName,
                            headers: parsed.headers,
                            rows: parsed.rows,
                            sheets: [{ name: "CSV", headers: parsed.headers, rowCount: parsed.rows.length, rows: parsed.rows }]
                        });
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
                (r.emplId && r.emplId.toLowerCase() === lower) ||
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

            const sDefaultProjId = (aMatchedEntries && aMatchedEntries[0] && aMatchedEntries[0].project.id)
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
            await this._processImportedTickets(oImportDlg.rows || [], sProjId, oMapping);
        },

        _handleImportedTicketsSpreadsheet: async function (oParsed) {
            if (!oParsed || !oParsed.rows || oParsed.rows.length === 0) {
                MessageToast.show("The file is empty or could not be parsed.");
                return;
            }

            const oModel = this.getView().getModel();
            const aProjects = oModel.getProperty("/projects") || [];
            const aRows = oParsed.rows;
            const aHeaders = oParsed.headers && oParsed.headers.length > 0
                ? oParsed.headers
                : Object.keys(aRows[0] || {});

            const bHasExplicitProject = aRows.some((r) =>
                this._findColumnValue(r, ["project name", "project", "project id", "project_id", "projectname"]) !== ""
            );
            if (bHasExplicitProject) {
                await this._processImportedTickets(aRows);
                return;
            }

            const aMatched = this._findProjectsMatchingHeaders(aHeaders, aProjects);
            if (aMatched.length === 1) {
                await this._processImportedTickets(aRows, aMatched[0].project.id, aMatched[0].ticketMapping);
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

        _processImportedTickets: async function(dataArray, sDefaultProjectId, oExplicitMapping) {
            const oModel = this.getView().getModel();
            const aProjects = oModel.getProperty("/projects") || [];
            const aResources = oModel.getProperty("/resources") || [];
            const oODataModel = this._getODataModel();
            const oDefaultProj = sDefaultProjectId ? aProjects.find((p) => p.id === sDefaultProjectId) : null;
            const oExplicitParsed = oExplicitMapping ? this._parseTicketMapping(oExplicitMapping) : null;

            let iCount = 0;
            const aCreatedPromises = [];

            (dataArray || []).forEach(row => {
                const projectStr = this._findColumnValue(row, ["project name", "project", "project id", "project_id", "projectname"]);
                const projMatch = projectStr
                    ? aProjects.find(p =>
                        (p.id && p.id.toLowerCase() === projectStr.toLowerCase()) ||
                        (p.name && p.name.toLowerCase() === projectStr.toLowerCase()))
                    : oDefaultProj;

                const oActiveMapping = oExplicitParsed
                    || (projMatch && projMatch.ticketMapping ? this._parseTicketMapping(projMatch.ticketMapping) : null);
                const mMap = (oActiveMapping && oActiveMapping.mapping) || {};

                const dateRaw = this._findMappedColumnRawValue(row, mMap.date, ["date", "ticket date", "created date", "logged date"]);
                const module = this._findMappedColumnString(row, mMap.module, ["module", "module name", "roles", "role", "area"]);
                const ticketNo = this._findMappedColumnString(row, mMap.ticketNo, ["ticket no / ref", "ticket no/ref", "ticket no", "ticket ref", "ticketno", "ticket number", "ticket #", "ticket", "ref", "reference"]);
                const desc = this._findMappedColumnString(row, mMap.description, ["description", "ticket description", "desc", "summary", "details"]);
                const priorityRaw = this._findMappedColumnString(row, mMap.priority, ["priority", "prio", "severity"]);
                const resourceStr = this._findMappedColumnString(row, mMap.resource, ["resource", "resource name", "assigned resource", "assigned to", "assign", "employee", "assignee"]);
                const onBehalfStr = this._findMappedColumnString(row, mMap.onBehalfOf, ["on behalf of", "onbehalfof", "on behalf", "behalf of", "behalf"]);
                const plannedHoursRaw = this._findMappedColumnRawValue(row, mMap.plannedHours, ["planned hours", "planned hrs", "est hours", "estimated hours"]);
                const statusStr = this._findMappedColumnString(row, mMap.status, ["status", "ticket status"]);
                const catStr = this._findColumnValue(row, ["category", "ticket category", "ticket type", "type"]);

                if (!ticketNo && !desc) {
                    return;
                }

                let sCategory = "Incident";
                const sCatNorm = String(catStr || "").trim().toLowerCase();
                if (sCatNorm.includes("cr") || sCatNorm.includes("change")) sCategory = "CR";
                else if (sCatNorm.includes("event") || sCatNorm.includes("evt") || sCatNorm.includes("alert")) sCategory = "Event";
                else if (sCatNorm.includes("problem") || sCatNorm.includes("prb") || sCatNorm.includes("rca")) sCategory = "Problem";
                else if (sCatNorm.includes("inc")) sCategory = "Incident";
                else {
                    const sPrefix = String(ticketNo || "").trim().toUpperCase();
                    if (sPrefix.startsWith("CR")) sCategory = "CR";
                    else if (sPrefix.startsWith("EVT")) sCategory = "Event";
                    else if (sPrefix.startsWith("PRB")) sCategory = "Problem";
                }

                const resMatch = this._resolveMatchingResource(resourceStr, aResources);
                const behalfMatch = this._resolveMatchingResource(onBehalfStr, aResources);
                const priority = this._normalizeImportedPriority(priorityRaw);

                const oPayload = {
                    project_ID: projMatch ? projMatch.id : (sDefaultProjectId || null),
                    date: this._parseImportedTicketDate(dateRaw),
                    category: sCategory,
                    sourceSystem: "Excel Import",
                    module: String(module || "").substring(0, 100),
                    ticketNo: String(ticketNo || "").substring(0, 50),
                    description: String(desc || "").substring(0, 500),
                    priority: priority,
                    resource_ID: resMatch ? resMatch.id : null,
                    onBehalfOf_ID: behalfMatch ? behalfMatch.id : null
                };

                if (mMap.plannedHours || this._hasAnyColumnKey(row, ["planned hours", "planned hrs", "est hours", "estimated hours"])) {
                    const parsedHours = parseFloat(String(plannedHoursRaw || "0").replace(/[^0-9.\-]/g, ""));
                    oPayload.plannedHours = Number.isFinite(parsedHours) && parsedHours >= 0 ? parsedHours : 0;
                }
                if (mMap.status || this._hasAnyColumnKey(row, ["status", "ticket status"])) {
                    oPayload.status = String(statusStr || "Open").substring(0, 40);
                }

                const oCtx = this._createEntry(oODataModel, "/Tickets", oPayload);
                if (oCtx && oCtx.created) aCreatedPromises.push(oCtx.created());
                iCount++;
            });

            if (iCount === 0) {
                MessageToast.show("No valid tickets found in the file. Please check column headers or project ticket mapping.");
                return;
            }

            try {
                await Promise.all([oODataModel.submitBatch(BATCH_GROUP), ...aCreatedPromises]);
                const sProjLabel = oDefaultProj ? ` into ${oDefaultProj.name}` : "";
                MessageToast.show(`Successfully imported ${iCount} tickets${sProjLabel}.`);
                await this._loadBackendData();
            } catch (e) {
                try { oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                console.error("Error persisting imported tickets", e);
                MessageBox.error(this._extractErrorMessage(e, "Failed to import tickets to backend service."));
            }
        },

        onMainTabSelect: function (oEvent) {
            const sKey = oEvent.getParameter("key");
            if (sKey === "weekly_timesheet" && typeof this.onLoadWeeklyGrid === "function") {
                this.onLoadWeeklyGrid();
            } else if (sKey === "approvals" && typeof this.onLoadApprovalsWorkspace === "function") {
                this.onLoadApprovalsWorkspace();
            } else if ((sKey === "insights" || sKey === "governance") && typeof this.onLoadInsightsData === "function") {
                this.onLoadInsightsData();
            }
        },

        onJumpToAlerts: function () {
            const oModel = this.getView().getModel();
            oModel.setProperty("/activeTab", "insights");
            if (typeof this.onLoadInsightsData === "function") {
                this.onLoadInsightsData();
            }
        },

        formatDecimal: function (value) {
            if (value === null || value === undefined) return "0.00";
            return parseFloat(value).toFixed(2);
        }
    });

    return Controller.extend("projectmanagement.controller.View1", oControllerDef);
});
