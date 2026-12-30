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

describe('Tickets Allocation Import Controller Logic', () => {
    const controllerProto = loadView1ControllerPrototype();

    it('parses quoted CSV rows and Excel serial / formatted dates accurately', () => {
        const csv = [
            'Date,Project Name,Module,Ticket No / Ref,Description,Priority,Resource,On Behalf Of',
            '46082,S/4HANA Core Migration,SD,INC-501,"Fix pricing, tax issue",high,Marcus Vance,Aarav Sharma',
            '15/12/2026,P002,BTP / CAPM,REQ-502,Build API,LOW,R002,'
        ].join('\n');

        const parsed = controllerProto._parseCSVWithQuotes(csv);
        assert.equal(parsed.length, 2);
        assert.equal(parsed[0]['Description'], 'Fix pricing, tax issue');
        assert.equal(controllerProto._parseImportedTicketDate(46082), '2026-03-01');
        assert.equal(controllerProto._parseImportedTicketDate('46082'), '2026-03-01');
        assert.equal(controllerProto._parseImportedTicketDate('15/12/2026'), '2026-12-15');
        assert.equal(controllerProto._parseImportedTicketDate('2026-12-15'), '2026-12-15');
    });

    it('filters Add Ticket modules and resources by project and auto-fills a unique resource module', () => {
        const state = {
            newTicket: { projectId: '', module: '', resourceId: '', moduleOptions: [], resourceOptions: [] },
            projects: [
                {
                    id: 'P001',
                    projectModules: [
                        { moduleCode: 'ABAP', moduleLeadId: '' },
                        { moduleCode: 'SD', moduleLeadId: 'R003' }
                    ]
                },
                { id: 'P002', projectModules: [{ moduleCode: 'BTP / CAPM', moduleLeadId: '' }] }
            ],
            allocations: [
                { projectId: 'P001', moduleCode: 'ABAP', resourceId: 'R001' },
                { projectId: 'P001', moduleCode: 'SD', resourceId: 'R002' },
                { projectId: 'P001', moduleCode: 'ABAP', resourceId: 'R005' },
                { projectId: 'P001', moduleCode: 'SD', resourceId: 'R005' },
                { projectId: 'P002', moduleCode: 'BTP / CAPM', resourceId: 'R004' }
            ],
            resources: [
                { id: 'R001', name: 'Aarav Sharma' },
                { id: 'R002', name: 'Priya Nair' },
                { id: 'R003', name: 'Marcus Vance' },
                { id: 'R004', name: 'Elena Rostova' },
                { id: 'R005', name: 'Vikram Patel' }
            ]
        };
        const model = {
            getProperty: (path) => path === '/newTicket'
                ? state.newTicket
                : state[path.slice(1)],
            setProperty: (path, value) => {
                const [root, property] = path.slice(1).split('/');
                state[root][property] = value;
            }
        };
        const instance = Object.create(controllerProto);
        instance.getView = () => ({ getModel: () => model });
        const selectionEvent = (key) => ({
            getParameter: (name) => name === 'selectedItem' ? { getKey: () => key } : null,
            getSource: () => ({ getSelectedKey: () => key })
        });

        instance.onAddTicketProjectChange(selectionEvent('P001'));
        assert.deepEqual(JSON.parse(JSON.stringify(state.newTicket.moduleOptions)), [
            { key: 'ABAP', text: 'ABAP' },
            { key: 'SD', text: 'SD' }
        ]);
        assert.deepEqual(
            JSON.parse(JSON.stringify(state.newTicket.resourceOptions.map((resource) => resource.id))),
            ['R001', 'R002', 'R003', 'R005']
        );

        instance.onAddTicketModuleChange(selectionEvent('ABAP'));
        assert.deepEqual(
            JSON.parse(JSON.stringify(state.newTicket.resourceOptions.map((resource) => resource.id))),
            ['R001', 'R005']
        );

        instance.onAddTicketProjectChange(selectionEvent('P001'));
        instance.onAddTicketResourceChange(selectionEvent('R002'));
        assert.equal(state.newTicket.module, 'SD');
        assert.deepEqual(JSON.parse(JSON.stringify(state.newTicket.moduleOptions)), [
            { key: 'SD', text: 'SD' }
        ]);

        instance.onAddTicketProjectChange(selectionEvent('P001'));
        instance.onAddTicketResourceChange(selectionEvent('R005'));
        assert.equal(state.newTicket.module, '');
        assert.deepEqual(JSON.parse(JSON.stringify(state.newTicket.moduleOptions)), [
            { key: 'ABAP', text: 'ABAP' },
            { key: 'SD', text: 'SD' }
        ]);
        instance.onAddTicketModuleChange(selectionEvent('SD'));
        assert.equal(state.newTicket.module, 'SD');
        assert.equal(state.newTicket.resourceId, 'R005');
    });

    it('creates /Tickets OData entries and submits batch on _processImportedTickets', async () => {
        const createdEntries = [];
        let submitted = false;
        let reloaded = false;

        const state = {
            projects: [
                { id: 'P001', name: 'S/4HANA Core Migration' },
                { id: 'P002', name: 'BTP CAPM Portal Build' }
            ],
            resources: [
                { id: 'R001', name: 'Aarav Sharma' },
                { id: 'R002', name: 'Priya Nair' },
                { id: 'R003', name: 'Marcus Vance' }
            ]
        };

        const instance = Object.create(controllerProto);
        instance.getView = () => ({
            getModel: () => ({
                getProperty: (p) => (p === '/projects' ? state.projects : p === '/resources' ? state.resources : [])
            })
        });
        instance._getODataModel = () => ({
            submitBatch: async () => { submitted = true; }
        });
        instance._createEntry = (_model, entitySet, payload) => {
            createdEntries.push({ entitySet, payload });
        };
        instance._loadBackendData = async () => { reloaded = true; };

        await instance._processImportedTickets([
            {
                Date: 46082,
                'Project Name': 'S/4HANA Core Migration',
                Module: 'SD',
                'Ticket No / Ref': 'INC-501',
                Description: 'Fix pricing, tax issue',
                Priority: 'high',
                Resource: 'Marcus Vance',
                'On Behalf Of': 'Aarav Sharma'
            },
            {
                Date: '15/12/2026',
                Project: 'P002',
                Module: 'UI5 / Fiori',
                'Ticket No': 'REQ-502',
                'Ticket Description': 'Update tickets view',
                Priority: 'low',
                Employee: 'Priya Nair'
            },
            {
                Date: '2026-12-15',
                Module: 'EmptyRow'
            }
        ]);

        assert.equal(submitted, true);
        assert.equal(reloaded, true);
        assert.equal(createdEntries.length, 2);

        const normalizedEntries = JSON.parse(JSON.stringify(createdEntries));
        assert.deepEqual(normalizedEntries[0], {
            entitySet: '/Tickets',
            payload: {
                project_ID: 'P001',
                date: '2026-03-01',
                category: 'Incident',
                sourceSystem: 'Excel Import',
                module: 'SD',
                ticketNo: 'INC-501',
                description: 'Fix pricing, tax issue',
                priority: 'High',
                resource_ID: 'R003',
                onBehalfOf_ID: 'R001'
            }
        });

        assert.deepEqual(normalizedEntries[1], {
            entitySet: '/Tickets',
            payload: {
                project_ID: 'P002',
                date: '2026-12-15',
                category: 'Incident',
                sourceSystem: 'Excel Import',
                module: 'UI5 / Fiori',
                ticketNo: 'REQ-502',
                description: 'Update tickets view',
                priority: 'Low',
                resource_ID: 'R002',
                onBehalfOf_ID: null
            }
        });
    });

    it('auto-matches custom headers and processes tickets using saved project ticketMapping', async () => {
        const headers = [
            'IN ID', 'IN Description', 'IN Status', 'IN Priority', 'IN Category',
            'IN Created on', 'IN Changed on', 'IN Created by', 'IN Changed by',
            'CR ID', 'CR Status', 'Planned Hours'
        ];
        const autoMatched = controllerProto._autoMatchMappingFromHeaders(headers, {});
        assert.equal(autoMatched.date, 'IN Created on');
        assert.equal(autoMatched.ticketNo, 'IN ID');
        assert.equal(autoMatched.module, 'IN Category');
        assert.equal(autoMatched.description, 'IN Description');
        assert.equal(autoMatched.resource, 'IN Created by');
        assert.equal(autoMatched.onBehalfOf, 'IN Changed by');
        assert.equal(autoMatched.plannedHours, 'Planned Hours');
        assert.equal(autoMatched.priority, 'IN Priority');
        assert.equal(autoMatched.status, 'IN Status');

        const createdEntries = [];
        let submitted = false;
        let reloaded = false;
        const savedMapping = {
            fileName: 'sample-tickets-custom-headers.xlsx',
            sampleHeaders: headers,
            mapping: autoMatched
        };

        const state = {
            projects: [
                { id: 'P001', name: 'S/4HANA Core Migration', ticketMapping: null },
                { id: 'P004', name: 'ITSM Rollout', ticketMapping: savedMapping }
            ],
            resources: [
                { id: 'R001', name: 'Aarav Sharma' },
                { id: 'R003', name: 'Marcus Vance' },
                { id: 'R004', name: 'Elena Rostova' }
            ]
        };

        const instance = Object.create(controllerProto);
        instance.getView = () => ({
            getModel: () => ({
                getProperty: (p) => (p === '/projects' ? state.projects : p === '/resources' ? state.resources : []),
                setProperty: () => {}
            })
        });
        instance._getODataModel = () => ({
            submitBatch: async () => { submitted = true; }
        });
        instance._createEntry = (_model, entitySet, payload) => {
            createdEntries.push({ entitySet, payload });
        };
        instance._loadBackendData = async () => { reloaded = true; };

        const matchedProjects = instance._findProjectsMatchingHeaders(headers, state.projects);
        assert.equal(matchedProjects.length, 1);
        assert.equal(matchedProjects[0].project.id, 'P004');

        await instance._handleImportedTicketsSpreadsheet({
            fileName: 'sample-tickets-custom-headers.xlsx',
            headers: headers,
            rows: [
                {
                    'IN ID': 'IN800101',
                    'IN Description': 'Pricing condition ZPR0 rounding',
                    'IN Status': 'In Progress',
                    'IN Priority': 'High',
                    'IN Category': 'SD',
                    'IN Created on': 46366,
                    'IN Changed on': '2026-12-11',
                    'IN Created by': 'Marcus Vance',
                    'IN Changed by': 'Aarav Sharma',
                    'CR ID': 'CR4010',
                    'CR Status': 'Approved',
                    'Planned Hours': 8
                },
                {
                    'IN ID': 'IN800104',
                    'IN Description': 'Fiori Launchpad export filter',
                    'IN Status': 'Resolved',
                    'IN Priority': '3 - Low',
                    'IN Category': 'UI5 / Fiori',
                    'IN Created on': '14.12.2026',
                    'IN Changed on': '2026-12-15',
                    'IN Created by': 'Elena Rostova',
                    'IN Changed by': '',
                    'CR ID': 'CR4015',
                    'CR Status': 'Implemented',
                    'Planned Hours': 4.5
                }
            ]
        });

        assert.equal(submitted, true);
        assert.equal(reloaded, true);
        assert.equal(createdEntries.length, 2);

        const normalized = JSON.parse(JSON.stringify(createdEntries));
        assert.deepEqual(normalized[0], {
            entitySet: '/Tickets',
            payload: {
                project_ID: 'P004',
                date: '2026-12-10',
                category: 'Incident',
                sourceSystem: 'Excel Import',
                module: 'SD',
                ticketNo: 'IN800101',
                description: 'Pricing condition ZPR0 rounding',
                priority: 'High',
                resource_ID: 'R003',
                onBehalfOf_ID: 'R001',
                plannedHours: 8,
                status: 'In Progress'
            }
        });
        assert.deepEqual(normalized[1], {
            entitySet: '/Tickets',
            payload: {
                project_ID: 'P004',
                date: '2026-12-14',
                category: 'Incident',
                sourceSystem: 'Excel Import',
                module: 'UI5 / Fiori',
                ticketNo: 'IN800104',
                description: 'Fiori Launchpad export filter',
                priority: 'Low',
                resource_ID: 'R004',
                onBehalfOf_ID: null,
                plannedHours: 4.5,
                status: 'Resolved'
            }
        });
    });

    it('detects separate Ticket categories (CR, Event, Problem) on import', async () => {
        const createdEntries = [];
        const instance = Object.create(controllerProto);
        instance.getView = () => ({
            getModel: () => ({
                getProperty: (p) => (p === '/projects' ? [{ id: 'P001', name: 'S/4HANA Core Migration' }] : []),
                setProperty: () => {}
            })
        });
        instance._getODataModel = () => ({ submitBatch: async () => {} });
        instance._createEntry = (_m, entitySet, payload) => {
            createdEntries.push({ entitySet, payload });
        };
        instance._loadBackendData = async () => {};

        await instance._processImportedTickets([
            { 'Ticket No': 'CR9001', Module: 'ABAP', Description: 'Add custom validation', Category: 'Change Request' },
            { 'Ticket No': 'EVT9002', Module: 'Basis', Description: 'IDoc queue alert' },
            { 'Ticket No': 'PRB9003', Module: 'MM', Description: 'Recurring GR/IR mismatch', Category: 'Problem' }
        ], 'P001');

        assert.equal(createdEntries.length, 3);
        assert.equal(createdEntries[0].payload.category, 'CR');
        assert.equal(createdEntries[1].payload.category, 'Event');
        assert.equal(createdEntries[2].payload.category, 'Problem');
    });
});
