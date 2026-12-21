'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadView1ControllerPrototype() {
    const controllerPath = path.resolve(
        __dirname,
        '../../project-management-ui/webapp/controller/View1.controller.js'
    );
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
    });
});
