'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadView1ControllerPrototype() {
    const siblingPath = path.resolve(
        __dirname,
        '../../project-management-ui/webapp/controller/View1.controller.js'
    );
    const embeddedPath = path.resolve(
        __dirname,
        '../app/project-management-ui/webapp/controller/View1.controller.js'
    );
    const controllerPath = fs.existsSync(siblingPath) ? siblingPath : embeddedPath;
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
                define: (_deps, factory) => {
                    const Controller = { extend: (_name, def) => def };
                    const JSONModel = function (d) { this.data = d; };
                    const MessageToast = { show: () => {} };
                    const MessageBox = { error: () => {}, confirm: () => {}, warning: () => {} };
                    const DateFormat = { getDateInstance: () => ({ format: () => '' }) };
                    proto = factory(Controller, JSONModel, MessageToast, MessageBox, DateFormat);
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
        wbsTasks: [
            { id: 'W1', projectId: 'P1', phaseName: 'Build', name: 'Task 1', resourceId: 'R1', reallocatedToId: '', hours: 16, status: 'Working' },
            { id: 'W2', projectId: 'P1', phaseName: 'Test', name: 'Task 2', resourceId: 'R2', reallocatedToId: '', hours: 8, status: 'Not Started' }
        ],
        tickets: [
            { id: 'T1', projectId: 'P1', module: 'ABAP', category: 'Incident', ticketNo: 'INC-101', description: 'Fix dump', plannedHours: 16, status: 'In Progress', resourceId: 'R1', onBehalfOfId: '' },
            { id: 'T2', projectId: 'P1', module: 'SD', category: 'Change Request', ticketNo: 'CR-202', description: 'Pricing update', plannedHours: 8, status: 'Open', resourceId: 'R2', onBehalfOfId: '' }
        ],
        workLogs: [
            { id: 'L1', ticket_ID: 'T1', employee_ID: 'R1', date: '2026-03-03', hours: 4, isBillable: true, nonBillableType: '', description: 'Dev' },
            { id: 'L2', ticket_ID: null, employee_ID: 'R1', date: '2026-03-04', hours: 2, isBillable: false, nonBillableType: 'Internal Meeting', description: 'Sync' }
        ],
        eDiaryView: [
            { id: 'L1', date: '2026-03-03', hours: 4, isBillable: true, nonBillableType: '', description: 'Dev', employeeId: 'R1', employeeName: 'Alice', ticketId: 'T1', ticketNo: 'INC-101', ticketCategory: 'Incident', module: 'ABAP', projectId: 'P1', projectName: 'Alpha' },
            { id: 'L2', date: '2026-03-04', hours: 2, isBillable: false, nonBillableType: 'Internal Meeting', description: 'Sync', employeeId: 'R1', employeeName: 'Alice', ticketId: null, ticketNo: null, ticketCategory: 'Non-Ticket', module: null, projectId: null, projectName: null }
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

    it('dynamically generates Required Resources from scopeModules and preserves manual quantities', () => {
        const model = createMockModel({
            ...baseState,
            newProject: {
                id: 'P99',
                name: 'Dynamic Scope Test',
                startDate: '2026-03-02',
                endDate: '2026-03-06',
                scopeModules: [],
                supportShift: '8/5',
                budgetedFtes: '',
                onCallSupport: false,
                budget: '',
                requiredRoles: []
            }
        });
        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });

        // Selecting ABAP and SD auto-creates 2 required resources
        instance.onScopeModulesChange({
            getSource: () => ({ getSelectedKeys: () => ['ABAP', 'SD'] })
        });

        const reqs = model.getProperty('/newProject/requiredRoles');
        assert.equal(reqs.length, 2);
        assert.deepEqual(reqs.map((r) => ({ role: r.role, count: r.count })), [
            { role: 'ABAP', count: 1 },
            { role: 'SD', count: 1 }
        ]);

        // Adjusting ABAP qty to 2 and unchecking SD removes SD automatically while retaining ABAP qty=2
        reqs[0].count = 2;
        instance.onScopeModulesChange({
            getSource: () => ({ getSelectedKeys: () => ['ABAP'] })
        });
        const updatedReqs = model.getProperty('/newProject/requiredRoles');
        assert.equal(updatedReqs.length, 1);
        assert.equal(updatedReqs[0].role, 'ABAP');
        assert.equal(updatedReqs[0].count, 2);
    });

    it('computes 23 Dec dashboards, separate ticket categories, and 28 Dec Report 2 matrix & period sheets', () => {
        const model = createMockModel({
            ...baseState,
            projects: [
                { id: 'P1', name: 'Alpha', owningDepartmentId: 'DEPT-SAP', warnThresholdPct: 80, criticalThresholdPct: 100, startDate: '2026-03-02', endDate: '2026-03-31', budget: 50000, requiredRoles: [] }
            ],
            resources: [
                { id: 'R1', name: 'Alice', type: 'Full Time', resourcePoolType: 'SharedPool', homeDepartmentId: 'DEPT-BTP', hourlyRate: 70, roles: ['ABAP'] }
            ],
            allocations: [
                { id: 'A1', projectId: 'P1', resourceId: 'R1', role: 'ABAP', hours: 80, allocationPercent: 120 }
            ],
            tickets: [
                { id: 'T1', projectId: 'P1', module: 'ABAP', category: 'Incident', ticketNo: 'INC1', status: 'Open', createdDate: '2026-03-05', plannedHours: 8, resourceId: 'R1' },
                { id: 'T2', projectId: 'P1', module: 'ABAP', category: 'Change Request', ticketNo: 'CR1', status: 'Closed', createdDate: '2026-03-06', plannedHours: 6, resourceId: 'R1' }
            ],
            eDiaryView: [
                { id: 'L1', date: '2026-03-24', hours: 4, isBillable: true, description: 'Inc fix', employeeId: 'R1', employeeName: 'Alice', resourcePoolType: 'SharedPool', projectId: 'P1', projectName: 'Alpha', module: 'ABAP', ticketId: 'T1', ticketNo: 'INC1', ticketCategory: 'Incident', approvalStatus: 'PMApproved' },
                { id: 'L2', date: '2026-03-25', hours: 6, isBillable: true, description: 'CR dev', employeeId: 'R1', employeeName: 'Alice', resourcePoolType: 'SharedPool', projectId: 'P1', projectName: 'Alpha', module: 'ABAP', ticketId: 'T2', ticketNo: 'CR1', ticketCategory: 'Change Request', approvalStatus: 'Submitted' }
            ],
            workLogs: [
                { id: 'L1', project_ID: 'P1', employee_ID: 'R1', date: '2026-03-24', hours: 4, isBillable: true, approvalStatus: 'PMApproved' },
                { id: 'L2', project_ID: 'P1', employee_ID: 'R1', date: '2026-03-25', hours: 6, isBillable: true, approvalStatus: 'Submitted' }
            ],
            rawReportModuleBudget: [
                { projectModuleId: 'M1', projectId: 'P1', projectName: 'Alpha', moduleCode: 'ABAP', budgetedHours: 10, actualHours: 10, billableHours: 10 }
            ],
            interDeptBillableRows: [
                { employeeId: 'R1', projectId: 'P1', homeDepartmentId: 'DEPT-BTP', projectDepartmentId: 'DEPT-SAP', billableHours: 10, internalChargeAmount: 1050 }
            ],
            dashboardFilters: { periodPreset: 'ALL', startDate: '', endDate: '' },
            dashboards: { consultantId: 'R1' },
            employeeSelectedResourceId: 'R1',
            myTimesheetPeriod: { periodStart: '2026-03-23', periodEnd: '2026-03-29' },
            timesheetFilters: { projectId: '', employeeId: '', status: '', category: '__ALL__', approvalBasis: 'ALL' },
            billingControl: { projectId: 'P1', periodMonth: '2026-03' },
            idbCrossDeptOnly: true
        });

        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });

        instance._calculateAnalytics();
        instance._computeTimesheetData();
        instance._computeMyTimesheetPeriod();

        // Separate category KPIs
        assert.equal(model.getProperty('/ticketCategorySummary/Incident'), 1);
        assert.equal(model.getProperty('/ticketCategorySummary/ChangeRequest'), 1);
        assert.equal(model.getProperty('/dashboards/consultant/catIncidentHours'), 4);
        assert.equal(model.getProperty('/dashboards/consultant/catCRHours'), 6);
        assert.equal(model.getProperty('/dashboards/practice/overAllocatedCount'), 1);
        assert.equal(model.getProperty('/dashboards/practice/interDeptChargeTotal'), 1050);

        // Module RAG & Billing Eligible readiness
        const modRows = model.getProperty('/analytics/moduleBudgetRows');
        assert.equal(modRows[0].consumedPct, 100);
        assert.equal(modRows[0].ragState, 'Error');
        assert.equal(model.getProperty('/billingControl/eligibleHours'), 4);

        // Report 2 Matrix separates Incident & CR hours
        const pivot = model.getProperty('/report2PivotRows');
        assert.equal(pivot.length, 1);
        assert.equal(pivot[0].incidentHours, 4);
        assert.equal(pivot[0].crHours, 6);
        assert.equal(pivot[0].distinctTickets, 2);

        // Report 1 period sheet totals
        assert.equal(model.getProperty('/myTimesheetPeriod/enteredHours'), 10);
        assert.equal(model.getProperty('/myTimesheetPeriod/varianceHours'), -30);

        // Report specs exist cleanly
        assert.ok(instance._getReportSpec('report1').rows.length === 2);
        assert.ok(instance._getReportSpec('report5').rows.length === 1);
    });
});
