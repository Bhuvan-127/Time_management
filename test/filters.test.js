'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadView1ControllerPrototype() {
    const dedicatedPath = path.resolve(
        __dirname,
        '../../project-management-ui/webapp/controller/View1.controller.js'
    );
    const localAppPath = path.resolve(
        __dirname,
        '../app/project-management-ui/webapp/controller/View1.controller.js'
    );
    const controllerPath = fs.existsSync(dedicatedPath) ? dedicatedPath : localAppPath;
    const code = fs.readFileSync(controllerPath, 'utf8');
    let proto = null;

    const sandbox = {
        console,
        Date,
        Math,
        Number,
        String,
        Array,
        Object,
        Set,
        Map,
        Promise,
        JSON,
        encodeURIComponent,
        parseInt,
        parseFloat,
        isNaN,
        setInterval: () => 1,
        clearInterval: () => {},
        localStorage: { getItem: () => null, setItem: () => {} },
        sap: {
            ui: {
                define: (deps, factory) => {
                    const depMap = {
                        'sap/ui/core/mvc/Controller': { extend: (_name, def) => def },
                        'sap/ui/model/json/JSONModel': function (d) { this.data = d; },
                        'sap/ui/model/Filter': function (opts) { Object.assign(this, opts); },
                        'sap/ui/model/FilterOperator': { EQ: 'EQ', NE: 'NE', Contains: 'Contains' },
                        'sap/m/MessageToast': { show: () => {} },
                        'sap/m/MessageBox': { error: () => {}, confirm: () => {}, warning: () => {} },
                        'sap/ui/core/format/DateFormat': { getDateInstance: () => ({ format: () => '' }) },
                        '../config/apiConfig': {
                            serviceUrl: (p) => '/browse' + (p ? (String(p).startsWith('/') ? p : '/' + p) : '/'),
                            authUrl: (p) => '/auth' + (p ? (String(p).startsWith('/') ? p : '/' + p) : ''),
                            getLogoutUrl: () => '/do/logout',
                            getODataServiceUri: () => '/browse/',
                            isServiceUrl: (u) => String(u || '').startsWith('/browse')
                        }
                    };
                    proto = factory(...deps.map((d) => depMap[d]));
                }
            }
        }
    };

    vm.runInNewContext(code, sandbox, { filename: controllerPath });
    return proto;
}

function createMockModel(initialData) {
    const data = structuredClone(initialData);
    return {
        getData: () => data,
        getProperty: (p) => {
            if (!p || p === '/') return data;
            return p.replace(/^\//, '').split('/').reduce((acc, k) => (acc ? acc[k] : undefined), data);
        },
        setProperty: (p, v) => {
            const parts = p.replace(/^\//, '').split('/');
            let cur = data;
            for (let i = 0; i < parts.length - 1; i++) {
                if (!cur[parts[i]]) cur[parts[i]] = {};
                cur = cur[parts[i]];
            }
            cur[parts[parts.length - 1]] = v;
        }
    };
}

describe('Global Filter Options ("None" and "All") Across Sections', () => {
    const controllerProto = loadView1ControllerPrototype();

    const baseState = {
        projects: [
            { id: 'P1', name: 'Alpha', budget: 50000, startDate: '2026-03-02', endDate: '2026-03-06', requiredRoles: [] },
            { id: 'P2', name: 'Unstaffed', budget: 20000, startDate: '2026-04-06', endDate: '2026-04-10', requiredRoles: [] }
        ],
        resources: [
            { id: 'R1', name: 'Alice', type: 'Full Time', hourlyRate: 70, roles: ['ABAP'] },
            { id: 'R2', name: 'Bob', type: 'Contract', hourlyRate: 80, roles: ['SD'] }
        ],
        allocations: [
            { id: 'A1', projectId: 'P1', resourceId: 'R1', role: 'ABAP', hours: 40 }
        ],
        templates: [],
        wbsTasks: [
            { id: 'W1', projectId: 'P1', phaseName: 'Build', name: 'Task 1', resourceId: 'R1', reallocatedToId: '', hours: 16, status: 'Working' },
            { id: 'W2', projectId: 'P1', phaseName: 'Test', name: 'Task 2', resourceId: 'R2', reallocatedToId: '', hours: 8, status: 'Not Started' }
        ],
        workLogs: [
            { id: 'L1', wbs_ID: 'W1', employee_ID: 'R1', date: '2026-03-03', hours: 4, isBillable: true, nonBillableType: '', description: 'Dev' },
            { id: 'L2', wbs_ID: null, employee_ID: 'R1', date: '2026-03-04', hours: 2, isBillable: false, nonBillableType: 'Internal Meeting', description: 'Sync' }
        ],
        eDiaryView: [
            { id: 'L1', date: '2026-03-03', hours: 4, isBillable: true, nonBillableType: '', description: 'Dev', employeeId: 'R1', employeeName: 'Alice', wbsId: 'W1', taskName: 'Task 1', phaseName: 'Build', projectId: 'P1', projectName: 'Alpha' },
            { id: 'L2', date: '2026-03-04', hours: 2, isBillable: false, nonBillableType: 'Internal Meeting', description: 'Sync', employeeId: 'R1', employeeName: 'Alice', wbsId: null, taskName: null, phaseName: null, projectId: null, projectName: null }
        ],
        filters: { projectId: '', resourceId: '' },
        timesheetFilters: { projectId: '', employeeId: '', status: '' },
        employeeSelectedResourceId: '',
        analytics: {}
    };

    it('supports All ("", __ALL__) and project filtering in Projections & Reports without None', () => {
        const model = createMockModel(baseState);
        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });

        // Unselected ("") -> shows all 2 projects & 2 resources
        instance._calculateAnalytics();
        assert.equal(model.getProperty('/analytics/projectionsByProject').length, 2);
        assert.equal(model.getProperty('/analytics/projectionsByResource').length, 2);

        // Selecting "All" (__ALL__) behaves identically without breaking floating text
        model.setProperty('/filters/projectId', '__ALL__');
        model.setProperty('/filters/resourceId', '__ALL__');
        instance._calculateAnalytics();
        assert.equal(model.getProperty('/analytics/projectionsByProject').length, 2);
        assert.equal(model.getProperty('/analytics/projectionsByResource').length, 2);

        // Filter by specific project + resource
        model.setProperty('/filters/projectId', 'P1');
        model.setProperty('/filters/resourceId', 'R1');
        instance._calculateAnalytics();
        assert.deepEqual(
            Array.from(model.getProperty('/analytics/projectionsByProject'), (p) => p.id),
            ['P1']
        );
        assert.deepEqual(
            Array.from(model.getProperty('/analytics/projectionsByResource'), (r) => r.id),
            ['R1']
        );
    });

    it('supports unselected ("") and All (__ALL__) in My Timesheet resource filter without None item', () => {
        const model = createMockModel(baseState);
        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });

        // Unselected ("")
        model.setProperty('/employeeSelectedResourceId', '');
        instance._computeEmployeeTasks();
        assert.equal(model.getProperty('/employeeTasks').length, 0);
        assert.equal(model.getProperty('/employeeNonBillableLogs').length, 0);

        // All ("__ALL__")
        model.setProperty('/employeeSelectedResourceId', '__ALL__');
        instance._computeEmployeeTasks();
        assert.equal(model.getProperty('/employeeTasks').length, 2);
        assert.equal(model.getProperty('/employeeNonBillableLogs').length, 1);
    });

    it('supports None only on E-Diary Project filter and All (__ALL__) cleanly across E-Diary filters', () => {
        const model = createMockModel(baseState);
        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });

        // Unselected ("") -> 2 real logs + 1 dummy row for W2 = 3 rows
        instance._computeTimesheetData();
        assert.equal(model.getProperty('/timesheetsForDisplay').length, 3);

        // Selecting All (__ALL__) on Project, Employee, and Status shows all 3 rows cleanly
        model.setProperty('/timesheetFilters/projectId', '__ALL__');
        model.setProperty('/timesheetFilters/employeeId', '__ALL__');
        model.setProperty('/timesheetFilters/status', '__ALL__');
        instance._computeTimesheetData();
        assert.equal(model.getProperty('/timesheetsForDisplay').length, 3);

        // Filter by Project = None (__NONE__) -> only non-billable L2 (no project)
        model.setProperty('/timesheetFilters/projectId', '__NONE__');
        instance._computeTimesheetData();
        assert.deepEqual(
            Array.from(model.getProperty('/timesheetsForDisplay'), (r) => r.id),
            ['L2']
        );

        // Clear back to unselected ("")
        instance.onClearTimesheetFilters();
        assert.equal(model.getProperty('/timesheetsForDisplay').length, 3);
    });

    it('dynamically generates Required Resources from scopeModules and calculates shift-based budget', () => {
        const model = createMockModel({
            ...baseState,
            newProject: {
                id: 'P99',
                name: 'Dynamic Scope Test',
                startDate: '2026-03-02', // Mon-Fri = 5 weekdays (40h at 8/5)
                endDate: '2026-03-06',
                scopeModules: [],
                supportShift: '8/5',
                budgetedFtes: '',
                onCallSupport: false,
                budget: '',
                estimatedBudget: 0,
                estimatedBudgetDisplay: '$0.00',
                estimatedBudgetFormula: '',
                requiredRoles: []
            }
        });
        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });
        instance.formatCurrency = (v) => '$' + Number(v || 0).toFixed(2);

        // Selecting ABAP ($70/hr) and SD ($80/hr) auto-creates 2 required resources and calculates 8/5 cost
        instance.onScopeModulesChange({
            getSource: () => ({ getSelectedKeys: () => ['ABAP', 'SD'] })
        });

        const reqs = model.getProperty('/newProject/requiredRoles');
        assert.equal(reqs.length, 2);
        assert.deepEqual(reqs.map((r) => ({ role: r.role, count: r.count })), [
            { role: 'ABAP', count: 1 },
            { role: 'SD', count: 1 }
        ]);
        // (70 + 80) * 40h = $6000
        assert.equal(model.getProperty('/newProject/estimatedBudget'), 6000);

        // Adjusting ABAP qty to 2, switching to 16/5 (80h), and enabling On-Call (+15%)
        reqs[0].count = 2;
        model.setProperty('/newProject/supportShift', '16/5');
        model.setProperty('/newProject/onCallSupport', true);
        instance.onRecalcProjectEstimatedBudget();
        // (2*70 + 1*80) * 80h * 1.15 = 220 * 80 * 1.15 = $20240
        assert.equal(model.getProperty('/newProject/estimatedBudget'), 20240);

        // Unchecking SD removes SD automatically while retaining ABAP qty=2
        instance.onScopeModulesChange({
            getSource: () => ({ getSelectedKeys: () => ['ABAP'] })
        });
        const updatedReqs = model.getProperty('/newProject/requiredRoles');
        assert.equal(updatedReqs.length, 1);
        assert.equal(updatedReqs[0].role, 'ABAP');
        assert.equal(updatedReqs[0].count, 2);

        // Switching to 24/7 calculates full calendar days (Mon-Fri = 5 * 24 = 120h) without throwing
        model.setProperty('/newProject/supportShift', '24/7');
        model.setProperty('/newProject/onCallSupport', false);
        instance.onRecalcProjectEstimatedBudget();
        // 2 * 70 * 120h = $16800
        assert.equal(model.getProperty('/newProject/estimatedBudget'), 16800);
    });

    it('supports ManualLogWork ticket/module filtering and E-Diary ticket column enrichment', async () => {
        const createdEntries = [];
        const model = createMockModel({
            ...baseState,
            availableRoles: ['ABAP', 'SD'],
            tickets: [
                { id: 'T1', projectId: 'P1', projectName: 'Alpha', module: 'ABAP', ticketNo: 'INC-100', description: 'Fix pricing dump', status: 'In Progress', resourceId: 'R1', onBehalfOfId: '' },
                { id: 'T2', projectId: 'P1', projectName: 'Alpha', module: 'SD', ticketNo: 'INC-200', description: 'Tax determination', status: 'Open', resourceId: 'R2', onBehalfOfId: '' }
            ],
            employeeSelectedResourceId: 'R1',
            eDiaryView: [
                ...baseState.eDiaryView,
                { id: 'L3', date: '2026-03-05', hours: 3, isBillable: true, nonBillableType: '', description: 'Debugged routine', employeeId: 'R1', employeeName: 'Alice', wbsId: null, taskName: null, phaseName: null, ticketId: 'T1', ticketNo: 'INC-100', ticketDescription: 'Fix pricing dump', moduleName: 'ABAP', projectId: 'P1', projectName: 'Alpha' }
            ]
        });

        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });
        instance._openDialog = () => {};
        instance.byId = () => ({ close: () => {} });
        instance._getODataModel = () => ({ submitBatch: async () => {} });
        instance._createEntry = (_m, entitySet, payload) => createdEntries.push({ entitySet, payload });
        instance._loadBackendData = async () => {};

        instance.onOpenManualLogWork();
        assert.equal(model.getProperty('/manualProjects').length, 1);

        instance.onManualProjectChange({ getSource: () => ({ getSelectedKey: () => 'P1' }) });
        assert.equal(model.getProperty('/manualModules').length, 2);
        assert.equal(model.getProperty('/manualTickets').length, 2);

        instance.onManualModuleChange({ getSource: () => ({ getSelectedKey: () => 'ABAP' }) });
        assert.equal(model.getProperty('/manualTickets').length, 1);
        assert.equal(model.getProperty('/manualTickets')[0].id, 'T1');

        instance.onManualTicketChange({ getSource: () => ({ getSelectedKey: () => 'T1' }) });
        assert.equal(model.getProperty('/newManualWorkLog/ticketDescription'), 'Fix pricing dump');

        model.setProperty('/newManualWorkLog/hours', '3.5');
        model.setProperty('/newManualWorkLog/description', 'Patched pricing exit');
        await instance.onSaveManualWorkLog();

        assert.equal(createdEntries.length, 1);
        assert.equal(createdEntries[0].payload.ticket_ID, 'T1');
        assert.equal(createdEntries[0].payload.module, 'ABAP');
        assert.equal(createdEntries[0].payload.hours, 3.5);

        // Verify E-Diary preserves ticket-linked row project & ticket fields
        instance._computeTimesheetData();
        const rows = model.getProperty('/timesheetsForDisplay');
        const ticketRow = rows.find((r) => r.id === 'L3');
        assert.ok(ticketRow);
        assert.equal(ticketRow.projectName, 'Alpha');
        assert.equal(ticketRow.ticketNo, 'INC-100');
        assert.equal(ticketRow.ticketDescription, 'Fix pricing dump');
        assert.equal(ticketRow.description, 'Debugged routine');
        assert.equal(ticketRow.status, 'In Progress');
    });

    it('computes budget health RAG thresholds, resource allocation %, and separate ticket category analytics/filters', () => {
        const model = createMockModel({
            projects: [
                { id: 'P1', name: 'Green Proj', budget: 10000, startDate: '2026-03-02', endDate: '2026-03-31', amberThresholdPct: 80, redThresholdPct: 100 },
                { id: 'P2', name: 'Amber Proj', budget: 10000, startDate: '2026-03-02', endDate: '2026-03-31', amberThresholdPct: 80, redThresholdPct: 100 },
                { id: 'P3', name: 'Red Proj', budget: 10000, startDate: '2026-03-02', endDate: '2026-03-31', amberThresholdPct: 80, redThresholdPct: 100 }
            ],
            resources: [
                { id: 'R1', name: 'Alice', hourlyRate: 100, poolType: 'Shared Pool' }
            ],
            allocations: [
                { projectId: 'P1', resourceId: 'R1', hours: 50, allocationPct: 40 },
                { projectId: 'P2', resourceId: 'R1', hours: 85, allocationPct: 40 },
                { projectId: 'P3', resourceId: 'R1', hours: 110, allocationPct: 40 }
            ],
            templates: [],
            wbsTasks: [],
            workLogs: [],
            eDiaryView: [],
            tickets: [
                { id: 'T1', projectId: 'P1', category: 'Incident', dashboardStatus: 'Open', status: 'Open', resourceId: 'R1' },
                { id: 'T2', projectId: 'P1', category: 'CR', dashboardStatus: 'In Progress', status: 'In Progress', resourceId: 'R1' },
                { id: 'T3', projectId: 'P2', category: 'Event', dashboardStatus: 'Closed', status: 'Closed', resourceId: 'R1' },
                { id: 'T4', projectId: 'P3', category: 'Problem', dashboardStatus: 'Open', status: 'Open', resourceId: 'R1' }
            ],
            filters: { projectId: '__ALL__', resourceId: '__ALL__' },
            ticketFilters: { category: '__ALL__', dashboardStatus: '__ALL__' },
            analytics: {}
        });

        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });
        instance._calculateAnalytics();
        instance._computeTicketFilters();

        const enriched = model.getProperty('/analytics/enrichedProjects');
        assert.equal(enriched.find((p) => p.id === 'P1').budgetHealthLabel, 'Green');
        assert.equal(enriched.find((p) => p.id === 'P2').budgetHealthLabel, 'Amber');
        assert.equal(enriched.find((p) => p.id === 'P3').budgetHealthLabel, 'Red');

        const res = model.getProperty('/analytics/enrichedResources')[0];
        assert.equal(res.totalAllocationPct, 120);

        const catSummary = model.getProperty('/analytics/ticketCategorySummary');
        assert.equal(catSummary.Incident.total, 1);
        assert.equal(catSummary.Incident.open, 1);
        assert.equal(catSummary.CR.total, 1);
        assert.equal(catSummary.CR.inProgress, 1);
        assert.equal(catSummary.Event.total, 1);
        assert.equal(catSummary.Event.closed, 1);
        assert.equal(catSummary.Problem.total, 1);

        assert.equal(model.getProperty('/ticketsForDisplay').length, 4);
        model.setProperty('/ticketFilters', { category: 'CR', dashboardStatus: '__ALL__' });
        instance.onTicketFilterChange();
        assert.equal(model.getProperty('/ticketsForDisplay').length, 1);
        assert.equal(model.getProperty('/ticketsForDisplay')[0].id, 'T2');

        instance.onClearTicketFilters();
        assert.equal(model.getProperty('/ticketsForDisplay').length, 4);
    });

    it('saves ticket LogWork dialog via direct service POST and formats dd/MM/yyyy dates cleanly', async () => {
        const fetchCalls = [];
        let closedDialog = false;
        let updatedTicket = false;
        let reloaded = false;

        const model = createMockModel({
            ...baseState,
            auth: { isConsultant: true, resourceId: 'R003' },
            employeeSelectedResourceId: 'R003',
            tickets: [
                { id: 'T_INC', projectId: 'P001', projectName: 'S/4HANA Core Migration', module: 'SD', ticketNo: 'INC10421', category: 'Incident', description: 'Pricing issue', status: 'Paused', dashboardStatus: 'In Progress', resourceId: 'R003', timerStartedAt: null, unloggedHours: 0.25 }
            ],
            newWorkLog: {
                taskId: '',
                ticketId: 'T_INC',
                ticketNo: 'INC10421',
                ticketCategory: 'Incident',
                module: 'SD',
                nextTicketStatus: 'Resolved',
                projectName: 'S/4HANA Core Migration',
                projectId: 'P001',
                employeeId: 'R003',
                employeeName: 'Marcus Vance',
                date: '22/12/2026',
                hours: '1',
                isBillable: true,
                nonBillableType: '',
                description: 'UI has done'
            }
        });

        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });
        instance.byId = (id) => (id === 'LogWorkDialog' ? { close: () => { closedDialog = true; } } : null);
        instance._serviceFetch = async (url, opts) => {
            fetchCalls.push({ url, opts, body: opts && opts.body ? JSON.parse(opts.body) : null });
            return { ID: 'WL_NEW' };
        };
        instance._updateEmployeeTicketStatus = async (_tk, status, reset) => {
            updatedTicket = status === 'Resolved' && reset === true;
        };
        instance._loadBackendData = async () => { reloaded = true; };

        await instance.onSaveWorkLog();

        assert.equal(closedDialog, true);
        assert.equal(updatedTicket, true);
        assert.equal(reloaded, true);
        assert.equal(fetchCalls.length, 1);
        assert.equal(fetchCalls[0].url, '/browse/WorkLogs');
        assert.equal(fetchCalls[0].opts.method, 'POST');
        assert.equal(fetchCalls[0].body.date, '2026-12-22');
        assert.equal(fetchCalls[0].body.hours, 1);
        assert.equal(fetchCalls[0].body.ticket_ID, 'T_INC');
        assert.equal(fetchCalls[0].body.description, 'UI has done');
    });

    it('marks ticket Completed on Stop -> Save and moves it from Assigned Tickets to filterable Completed Tickets', async () => {
        const dNow = new Date();
        const pad2 = (n) => String(n).padStart(2, '0');
        const todayIso = dNow.getFullYear() + '-' + pad2(dNow.getMonth() + 1) + '-' + pad2(dNow.getDate());
        const oldMonthDate = '2025-11-10';

        const model = createMockModel({
            ...baseState,
            auth: { isConsultant: true, resourceId: 'R003' },
            employeeSelectedResourceId: 'R003',
            projects: [
                { id: 'P1', name: 'S/4HANA Core Migration' },
                { id: 'P3', name: 'AMS Support Rollout' },
                { id: 'P_OTHER', name: 'Unassigned Project' }
            ],
            allocations: [
                { projectId: 'P1', resourceId: 'R003', moduleCode: 'SD' },
                { projectId: 'P3', resourceId: 'R003', moduleCode: 'SD' }
            ],
            wbsTasks: [],
            workLogs: [
                { id: 'WL_OLD', ticket_ID: 'T_OLD', project_ID: 'P3', employee_ID: 'R003', date: oldMonthDate, hours: 2, isBillable: true }
            ],
            tickets: [
                { id: 'T_ACT', projectId: 'P1', projectName: 'S/4HANA Core Migration', module: 'SD', ticketNo: 'INC10421', category: 'Incident', description: 'Active issue', date: todayIso, status: 'In Progress', dashboardStatus: 'In Progress', resourceId: 'R003', timerStartedAt: String(Date.now() - 900000), unloggedHours: 0 },
                { id: 'T_OLD', projectId: 'P3', projectName: 'AMS Support Rollout', module: 'SD', ticketNo: 'INC10099', category: 'Incident', description: 'Prior sprint ticket', date: oldMonthDate, resolvedDate: oldMonthDate, status: 'Completed', dashboardStatus: 'Closed', resourceId: 'R003', timerStartedAt: null, unloggedHours: 0 }
            ],
            completedTicketsFilters: { projectId: '__ALL__', period: '__ALL__', startDate: '', endDate: '' }
        });

        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });
        instance._openDialog = () => {};
        instance.byId = (id) => (id === 'LogWorkDialog' ? { close: () => {} } : null);
        instance._serviceFetch = async () => ({ ok: true });
        instance._stopEmployeeTimer = () => {};
        instance._startEmployeeTimer = () => {};
        instance._loadBackendData = async () => {};

        // Initial state: 1 active ticket in Assigned Tickets, 1 completed in Completed Tickets
        instance._computeEmployeeTickets();
        assert.equal(model.getProperty('/employeeTickets').length, 1);
        assert.equal(model.getProperty('/employeeTickets')[0].id, 'T_ACT');
        assert.equal(model.getProperty('/employeeCompletedTickets').length, 1);

        // Assigned project filter only includes P1 & P3 (not P_OTHER)
        const projOptIds = model.getProperty('/completedTicketProjectOptions').map((o) => o.id);
        assert.equal(JSON.stringify(projOptIds), JSON.stringify(['__ALL__', 'P1', 'P3']));

        // Stop active ticket -> opens LogWork with nextTicketStatus = 'Completed'
        await instance.onTicketStop({
            getSource: () => ({
                getBindingContext: () => ({ getObject: () => model.getProperty('/employeeTickets')[0] })
            })
        });
        assert.equal(model.getProperty('/newWorkLog/nextTicketStatus'), 'Completed');

        model.setProperty('/newWorkLog/hours', '0.5');
        model.setProperty('/newWorkLog/description', 'Completed fix');
        model.setProperty('/newWorkLog/date', todayIso);
        await instance.onSaveWorkLog();

        // After save: removed from Assigned Tickets, shows Completed in Completed Tickets
        assert.equal(model.getProperty('/employeeTickets').length, 0);
        assert.equal(model.getProperty('/employeeCompletedTickets').length, 2);
        const movedTicket = model.getProperty('/employeeCompletedTickets').find((t) => t.id === 'T_ACT');
        assert.ok(movedTicket);
        assert.equal(movedTicket.status, 'Completed');
        assert.equal(movedTicket.dashboardStatus, 'Closed');

        // Filter Completed Tickets by Assigned Project = P1
        model.setProperty('/completedTicketsFilters/projectId', 'P1');
        instance.onCompletedTicketFilterChange();
        assert.equal(model.getProperty('/employeeCompletedTickets').length, 1);
        assert.equal(model.getProperty('/employeeCompletedTickets')[0].id, 'T_ACT');

        // Clear project filter & filter by Time Period = TODAY
        model.setProperty('/completedTicketsFilters/projectId', '__ALL__');
        model.setProperty('/completedTicketsFilters/period', 'TODAY');
        instance.onCompletedTicketFilterChange();
        assert.equal(model.getProperty('/employeeCompletedTickets').length, 1);
        assert.equal(model.getProperty('/employeeCompletedTickets')[0].id, 'T_ACT');

        // Custom date range matching older completed ticket T_OLD
        model.setProperty('/completedTicketsFilters/period', 'CUSTOM');
        model.setProperty('/completedTicketsFilters/startDate', '2025-11-01');
        model.setProperty('/completedTicketsFilters/endDate', '2025-11-30');
        instance.onCompletedTicketFilterChange();
        assert.equal(model.getProperty('/employeeCompletedTickets').length, 1);
        assert.equal(model.getProperty('/employeeCompletedTickets')[0].id, 'T_OLD');

        // Clear resets back to showing all 2 completed tickets
        instance.onClearCompletedTicketFilters();
        assert.equal(model.getProperty('/employeeCompletedTickets').length, 2);
    });

    it('filters Resources tab across search, department, location, module, and EMP/CWR while keeping FLC & manager fields', () => {
        const resState = {
            ...baseState,
            resources: [
                {
                    id: '79057', emplId: '79057', name: 'Busi,Sravani', supervisorName: 'Barbosa Sakemi,Luciana',
                    emplContr: 'CWR', type: 'Contract', dateOfJoining: '2025-09-08', contactNumber: '+91 1234567890',
                    location: 'BOSTON MA', jobId: '1105', jobTitle: 'ERP Analyst, Sr', deptId: '40801',
                    homeDepartmentId: '40801', homeDepartmentName: 'J&J SAP Managed Staffing', flc: 10, hourlyRate: 10,
                    roles: ['BI/BW']
                },
                {
                    id: '81733', emplId: '81733', name: 'Nagapuri,Tanuja Rani', supervisorName: 'Chanamala,Sasikanth',
                    emplContr: 'EMP', type: 'Full Time', dateOfJoining: '2026-12-16', contactNumber: '+91 1234567890',
                    location: 'HYDERABAD', jobId: '1276', jobTitle: 'SAP Technical Consultant, Sr', deptId: '41475',
                    homeDepartmentId: '41475', homeDepartmentName: 'MNK SAP', flc: 10, hourlyRate: 10,
                    roles: ['BI/BW']
                },
                {
                    id: '79229', emplId: '79229', name: 'Sudan Rao,Nimishakavi Madhu', supervisorName: 'Chowdhury,Rudranil',
                    emplContr: 'EMP', type: 'Full Time', dateOfJoining: '2025-10-06', contactNumber: '+91 1234567890',
                    location: 'HYDERABAD', jobId: '1271', jobTitle: 'SAP Functional Consultant, Sr', deptId: '40497',
                    homeDepartmentId: '40497', homeDepartmentName: 'Fossil SAP', flc: 10, hourlyRate: 10,
                    roles: ['SD']
                }
            ],
            resourceFilters: { search: '', departmentId: '__ALL__', location: '__ALL__', module: '__ALL__', emplContr: '__ALL__' }
        };
        const model = createMockModel(resState);
        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });

        instance._calculateAnalytics();
        assert.equal(model.getProperty('/analytics/filteredResources').length, 3);
        assert.equal(model.getProperty('/analytics/resourceFilterSummaryText'), 'Showing 3 of 3 resources');

        // Filter by location HYDERABAD + module SD -> only 79229
        model.setProperty('/resourceFilters/location', 'HYDERABAD');
        model.setProperty('/resourceFilters/module', 'SD');
        instance.onResourceFilterChange();
        assert.equal(model.getProperty('/analytics/filteredResources').length, 1);
        assert.equal(model.getProperty('/analytics/filteredResources')[0].emplId, '79229');

        // Clear and search by EMPLID 79057 + CWR
        instance.onClearResourceFilters();
        assert.equal(model.getProperty('/analytics/filteredResources').length, 3);
        model.setProperty('/resourceFilters/search', '79057');
        model.setProperty('/resourceFilters/emplContr', 'CWR');
        instance.onResourceFilterChange();
        assert.equal(model.getProperty('/analytics/filteredResources').length, 1);
        assert.equal(model.getProperty('/analytics/filteredResources')[0].flc, 10);
    });

    it('auto-matches exact and similar Resource Master headers (excluding End Date) and maps rows on import', () => {
        const state = {
            bulkUpload: controllerProto._buildEmptyBulkUploadState('resources', true)
        };
        const model = createMockModel(state);
        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });

        const aMixedHeaders = [
            'EMPLID',
            'Full Staff Name',
            'Reporting Manager',
            'Worker Type',
            'Joining Dt',
            'End Date',
            'Mobile Phone',
            'Base Location',
            'Job Code',
            'Designation',
            'Cost Center ID',
            'Department Name',
            'SAP Module',
            'Hourly FLC ($)'
        ];

        const aMatched = instance._runBulkAutoMatch(aMixedHeaders, 'resources', false);
        const byKey = Object.fromEntries(aMatched.map((f) => [f.key, f]));

        assert.equal(byKey.emplId.selectedHeader, 'EMPLID');
        assert.equal(byKey.name.selectedHeader, 'Full Staff Name');
        assert.equal(byKey.supervisorName.selectedHeader, 'Reporting Manager');
        assert.equal(byKey.emplContr.selectedHeader, 'Worker Type');
        assert.equal(byKey.dateOfJoining.selectedHeader, 'Joining Dt');
        assert.equal(byKey.contactNumber.selectedHeader, 'Mobile Phone');
        assert.equal(byKey.location.selectedHeader, 'Base Location');
        assert.equal(byKey.jobId.selectedHeader, 'Job Code');
        assert.equal(byKey.jobTitle.selectedHeader, 'Designation');
        assert.equal(byKey.deptId.selectedHeader, 'Cost Center ID');
        assert.equal(byKey.deptName.selectedHeader, 'Department Name');
        assert.equal(byKey.module.selectedHeader, 'SAP Module');
        assert.equal(byKey.flc.selectedHeader, 'Hourly FLC ($)');
        assert.ok(aMatched.every((f) => f.key !== 'endDate' && f.selectedHeader !== 'End Date'), 'End Date must not be mapped');

        const mappedRows = instance._buildMappedUploadRows([
            {
                EMPLID: '99201',
                'Full Staff Name': 'Rao,Test',
                'Reporting Manager': 'Chavan,Santosh Devidas',
                'Worker Type': 'CWR',
                'Joining Dt': '2026-06-01',
                'End Date': '2027-01-01',
                'Mobile Phone': '+91 9876543210',
                'Base Location': 'HYDERABAD',
                'Job Code': '1416',
                Designation: 'Staffing Contractor',
                'Cost Center ID': '41486',
                'Department Name': 'Momentive SAP AMS',
                'SAP Module': 'ABAP',
                'Hourly FLC ($)': '$15.00'
            }
        ], aMatched);

        assert.equal(mappedRows.length, 1);
        assert.equal(mappedRows[0].emplId, '99201');
        assert.equal(mappedRows[0].name, 'Rao,Test');
        assert.equal(mappedRows[0].dateOfJoining, '2026-06-01');
        assert.equal(mappedRows[0].flc, '$15.00');
        assert.equal(Object.prototype.hasOwnProperty.call(mappedRows[0], 'End Date'), false);
        assert.equal(Object.prototype.hasOwnProperty.call(mappedRows[0], 'endDate'), false);
    });
});
