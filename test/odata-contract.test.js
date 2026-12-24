'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const http = require('node:http');
const { Duplex } = require('node:stream');
const express = require('express');
const cds = require('@sap/cds');

// Use isolated in-memory SQLite during tests so db.sqlite is untouched
process.env.cds_requires_db_credentials_url = ':memory:';

const PROJECT_ROOT = path.resolve(__dirname, '..');

function dayOffsetIso(offsetDays) {
    return new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);
}

class MockSocket extends Duplex {
    constructor() {
        super({ autoDestroy: false, emitClose: false });
        this.chunks = [];
        this.remoteAddress = '127.0.0.1';
    }
    _read() {}
    _write(chunk, encoding, callback) {
        this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
        callback();
    }
}

function dispatchToApp(app, method, urlPath, { headers = {}, body = null } = {}) {
    return new Promise((resolve, reject) => {
        const socket = new MockSocket();
        const req = new http.IncomingMessage(socket);
        req.method = method;
        req.url = urlPath;
        req.headers = Object.fromEntries(
            Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])
        );

        const bodyBuf = body !== null && body !== undefined
            ? (Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8'))
            : null;
        if (bodyBuf) {
            req.headers['content-length'] = String(bodyBuf.length);
            req.push(bodyBuf);
        }
        req.push(null);

        const res = new http.ServerResponse(req);
        const bodyChunks = [];
        let settled = false;

        res.write = function (chunk, encoding, callback) {
            if (typeof encoding === 'function') {
                callback = encoding;
                encoding = 'utf8';
            }
            if (chunk !== undefined && chunk !== null) {
                bodyChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), encoding || 'utf8'));
            }
            if (typeof callback === 'function') callback();
            return true;
        };

        const origEnd = res.end;
        res.end = function (chunk, encoding, callback) {
            if (typeof chunk === 'function') {
                callback = chunk;
                chunk = null;
            } else if (typeof encoding === 'function') {
                callback = encoding;
                encoding = 'utf8';
            }
            if (chunk !== undefined && chunk !== null) {
                bodyChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), encoding || 'utf8'));
            }
            if (typeof callback === 'function') callback();

            if (!settled) {
                settled = true;
                const bodyText = Buffer.concat(bodyChunks).toString('utf8');
                let json = null;
                try {
                    json = bodyText ? JSON.parse(bodyText) : null;
                } catch (_) {
                    // Non-JSON payload (HTML / XML / empty)
                }
                resolve({
                    status: res.statusCode,
                    headers: res.getHeaders(),
                    text: bodyText,
                    json
                });
            }
            return origEnd.call(this);
        };

        res.on('error', reject);
        app(req, res, (err) => {
            if (err) reject(err);
        });
    });
}

const ADMIN_AUTH = 'Basic ' + Buffer.from('dept_manager:dept_manager').toString('base64');

async function httpJson(app, urlPath, options = {}) {
    const headers = {
        Accept: 'application/json',
        ...(options.anonymous ? {} : { Authorization: ADMIN_AUTH }),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
    };
    return dispatchToApp(app, options.method || 'GET', urlPath, {
        headers,
        body: options.body || null
    });
}

describe('ProjectManagerService CAPM & Dedicated UI Contract', () => {
    let app;

    before(async () => {
        cds.root = PROJECT_ROOT;
        app = express();
        // Stub listen so cds.server runs full bootstrap + static + OData setup without binding a TCP port
        app.listen = () => ({ address: () => ({ port: 0 }), close: (cb) => cb && cb() });
        const customServer = require(path.join(PROJECT_ROOT, 'srv', 'server.js'));
        await customServer({ app, in_memory: true });
    });

    after(async () => {
        await cds.emit('shutdown');
        if (cds.db && typeof cds.db.disconnect === 'function') {
            await cds.db.disconnect();
        }
    });

    it('serves CAP landing page and dedicated project-management-ui static files', async () => {
        const homeRes = await httpJson(app, '/');
        assert.equal(homeRes.status, 200);
        assert.match(homeRes.text, /ProjectManagerService|\/browse/);
        assert.match(homeRes.text, /project-management-ui\/webapp\/index\.html/);

        const indexRes = await httpJson(app, '/project-management-ui/webapp/index.html');
        assert.equal(indexRes.status, 200);
        assert.match(indexRes.text, /projectmanagement/);

        const manifestRes = await httpJson(app, '/project-management-ui/webapp/manifest.json');
        assert.equal(manifestRes.status, 200);
        assert.equal(manifestRes.json['sap.app'].dataSources.mainService.uri, '/browse/');

        const xlsxRes = await httpJson(app, '/project-management-ui/webapp/thirdparty/xlsx.full.min.js');
        assert.equal(xlsxRes.status, 200);
        assert.ok(xlsxRes.text.length > 10000);
    });

    it('requires authentication on OData endpoints and exposes $metadata with all 24 entity sets', async () => {
        const unauthRes = await httpJson(app, '/browse/Projects', { anonymous: true });
        assert.equal(unauthRes.status, 401);

        const res = await httpJson(app, '/browse/$metadata', {
            headers: { Accept: 'application/xml' }
        });
        assert.equal(res.status, 200);
        const expectedSets = [
            'Departments',
            'Customers',
            'HolidayCalendars',
            'Shifts',
            'Modules',
            'RateCards',
            'Roles',
            'UserRoles',
            'AuditLogs',
            'Projects',
            'ProjectModules',
            'BudgetVersions',
            'BudgetLines',
            'Resources',
            'Allocations',
            'EmployeeRosters',
            'ActivityTypes',
            'LeaveRecords',
            'Timesheets',
            'FavoriteTickets',
            'ApprovalTasks',
            'ApproverDelegations',
            'PeriodLocks',
            'UnlockRequests',
            'BillingBatches',
            'AdminConfigs',
            'NotificationTemplates',
            'UserNotificationPrefs',
            'NotificationLogs',
            'IntegrationSyncLogs',
            'ProjectRoles',
            'ResourceRoles',
            'Templates',
            'TemplatePhases',
            'TemplateTasks',
            'WBSTasks',
            'WorkLogs',
            'Tickets',
            'EDiaryView',
            'Analytics_Cost_Consumption',
            'Analytics_Ticket_Categories'
        ];
        for (const entitySet of expectedSets) {
            assert.ok(
                res.text.includes(`Name="${entitySet}"`),
                `Expected EntitySet "${entitySet}" in $metadata`
            );
        }
    });

    it('returns seeded data for all UI initial-load entity sets and analytical views', async () => {
        const [
            projects,
            roles,
            resources,
            allocations,
            projectRoles,
            resourceRoles,
            templates,
            templatePhases,
            templateTasks,
            wbsTasks,
            workLogs,
            eDiary,
            tickets,
            analytics,
            ticketCategories
        ] = await Promise.all([
            httpJson(app, '/browse/Projects'),
            httpJson(app, '/browse/Roles'),
            httpJson(app, '/browse/Resources'),
            httpJson(app, '/browse/Allocations'),
            httpJson(app, '/browse/ProjectRoles'),
            httpJson(app, '/browse/ResourceRoles'),
            httpJson(app, '/browse/Templates'),
            httpJson(app, '/browse/TemplatePhases'),
            httpJson(app, '/browse/TemplateTasks'),
            httpJson(app, '/browse/WBSTasks'),
            httpJson(app, '/browse/WorkLogs'),
            httpJson(app, '/browse/EDiaryView'),
            httpJson(app, '/browse/Tickets'),
            httpJson(app, '/browse/Analytics_Cost_Consumption'),
            httpJson(app, '/browse/Analytics_Ticket_Categories')
        ]);

        const fs = require('node:fs');
        const countCsvRows = (rel) => fs.readFileSync(path.join(PROJECT_ROOT, rel), 'utf8')
            .trim()
            .split(/\r?\n/)
            .filter(Boolean).length - 1;

        assert.equal(projects.json.value.length, countCsvRows('db/data/projectmanagement-Projects.csv'));
        assert.ok(roles.json.value.length >= 8);
        assert.equal(resources.json.value.length, countCsvRows('db/data/projectmanagement-Resources.csv'));
        assert.equal(allocations.json.value.length, countCsvRows('db/data/projectmanagement-Allocations.csv'));
        assert.equal(projectRoles.json.value.length, 7);
        assert.equal(resourceRoles.json.value.length, countCsvRows('db/data/projectmanagement-ResourceRoles.csv'));
        assert.equal(templates.json.value.length, 2);
        assert.equal(templatePhases.json.value.length, 4);
        assert.equal(templateTasks.json.value.length, 5);
        assert.equal(wbsTasks.json.value.length, 7);
        assert.equal(workLogs.json.value.length, countCsvRows('db/data/projectmanagement-WorkLogs.csv'));
        assert.equal(eDiary.json.value.length, countCsvRows('db/data/projectmanagement-WorkLogs.csv'));
        assert.equal(tickets.json.value.length, countCsvRows('db/data/projectmanagement-Tickets.csv'));

        const homeProj = projects.json.value.find((p) => p.ID === 'P_HOME');
        assert.ok(homeProj);
        assert.equal(homeProj.isHomeProject, true);
        assert.equal(homeProj.billingBasis, 'Non-Billable');

        const categorySet = new Set(ticketCategories.json.value.map((c) => c.category));
        assert.ok(categorySet.has('Incident'));
        assert.ok(categorySet.has('CR'));
        assert.ok(categorySet.has('Event'));
        assert.ok(categorySet.has('Problem'));

        // Referential integrity check across all seeded rows (Postgres readiness)
        const projectIds = new Set(projects.json.value.map((p) => p.ID));
        const resourceIds = new Set(resources.json.value.map((r) => r.ID));
        const wbsIds = new Set(wbsTasks.json.value.map((w) => w.ID));
        assert.ok(allocations.json.value.every((a) => projectIds.has(a.project_ID) && resourceIds.has(a.resource_ID)));
        assert.ok(resourceRoles.json.value.every((rr) => resourceIds.has(rr.resource_ID)));
        assert.ok(wbsTasks.json.value.every((w) => projectIds.has(w.project_ID) && (!w.resource_ID || resourceIds.has(w.resource_ID)) && (!w.reallocatedTo_ID || resourceIds.has(w.reallocatedTo_ID))));
        assert.ok(tickets.json.value.every((t) => projectIds.has(t.project_ID) && (!t.resource_ID || resourceIds.has(t.resource_ID)) && (!t.onBehalfOf_ID || resourceIds.has(t.onBehalfOf_ID))));
        assert.ok(workLogs.json.value.every((wl) => resourceIds.has(wl.employee_ID) && (!wl.wbs_ID || wbsIds.has(wl.wbs_ID))));

        const billableEntry = eDiary.json.value.find((row) => row.wbsId !== null);
        assert.ok(billableEntry);
        assert.ok(billableEntry.employeeName);
        assert.ok(billableEntry.taskName);
        assert.ok(billableEntry.projectName);

        const nonBillableEntry = eDiary.json.value.find((row) => row.isBillable === false);
        assert.ok(nonBillableEntry);
        assert.equal(nonBillableEntry.wbsId, null);
        assert.equal(nonBillableEntry.projectName, null);
        assert.ok(nonBillableEntry.employeeName);

        const p1Analytics = analytics.json.value.find((row) => row.projectId === 'P001');
        assert.ok(p1Analytics);
        assert.equal(Number(p1Analytics.consumedCost), 45600);
    });

    it('supports OData $batch, unquoted UUID PATCH/DELETE, and domain validations', async () => {
        // 1. Create Project + ProjectRoles via OData $batch (as SAPUI5 submitBatch("$auto") does)
        const batchRes = await httpJson(app, '/browse/$batch', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json'
            },
            body: JSON.stringify({
                requests: [
                    {
                        id: '1',
                        method: 'POST',
                        url: 'Projects',
                        headers: { 'Content-Type': 'application/json' },
                        body: {
                            ID: 'P099',
                            name: 'Integration Test Project',
                            budget: 0,
                            startDate: dayOffsetIso(-14),
                            endDate: dayOffsetIso(14)
                        }
                    },
                    {
                        id: '2',
                        method: 'POST',
                        url: 'ProjectRoles',
                        headers: { 'Content-Type': 'application/json' },
                        body: {
                            project_ID: 'P099',
                            role: 'BTP / CAPM',
                            count: 1
                        }
                    }
                ]
            })
        });
        assert.equal(batchRes.status, 200);
        assert.equal(batchRes.json.responses[0].status, 201);
        assert.equal(batchRes.json.responses[1].status, 201);

        // 2. Project validation: endDate < startDate rejected
        const invalidProj = await httpJson(app, "/browse/Projects('P099')", {
            method: 'PATCH',
            body: JSON.stringify({ endDate: dayOffsetIso(-30) })
        });
        assert.equal(invalidProj.status, 400);

        // 3. Create Contract Resource without hourlyRate -> auto-calculated, costs zeroed
        const resCreate = await httpJson(app, '/browse/Resources', {
            method: 'POST',
            body: JSON.stringify({
                ID: 'R099',
                name: 'Contract Tester',
                type: 'Contract',
                salary: 104000,
                officeCost: 5000,
                overheadCost: 5000
            })
        });
        assert.equal(resCreate.status, 201);
        assert.equal(Number(resCreate.json.officeCost), 0);
        assert.equal(Number(resCreate.json.overheadCost), 0);
        assert.equal(Number(resCreate.json.hourlyRate), 50);

        await httpJson(app, '/browse/ResourceRoles', {
            method: 'POST',
            body: JSON.stringify({ resource_ID: 'R099', role: 'BTP / CAPM' })
        });

        // 4. Templates -> Phases -> Tasks lifecycle
        const tplRes = await httpJson(app, '/browse/Templates', {
            method: 'POST',
            body: JSON.stringify({ ID: 'TPL_1797414551000', name: 'Smoke Template' })
        });
        assert.equal(tplRes.status, 201);

        const phaseRes = await httpJson(app, '/browse/TemplatePhases', {
            method: 'POST',
            body: JSON.stringify({
                template_ID: 'TPL_1797414551000',
                name: 'Phase 1',
                sequence: 1
            })
        });
        assert.equal(phaseRes.status, 201);

        const tplTaskRes = await httpJson(app, '/browse/TemplateTasks', {
            method: 'POST',
            body: JSON.stringify({
                phase_ID: phaseRes.json.ID,
                name: 'Setup Schema',
                role: 'BTP / CAPM',
                defaultHours: 8,
                sequence: 1
            })
        });
        assert.equal(tplTaskRes.status, 201);

        // 5. WBSTasks create + unquoted UUID PATCH (predecessor_ID, reallocation, status)
        const wbsCreate = await httpJson(app, '/browse/WBSTasks', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P099',
                phaseName: 'Build',
                name: 'Implement CAP Service',
                role: 'BTP / CAPM',
                resource_ID: 'R099',
                hours: 16,
                startDate: dayOffsetIso(-5),
                endDate: dayOffsetIso(5),
                status: 'Not Started',
                sequence: 1,
                predecessor_ID: '1'
            })
        });
        assert.equal(wbsCreate.status, 201);
        const wbsId = wbsCreate.json.ID;

        const wbsPatch = await httpJson(app, `/browse/WBSTasks(${wbsId})`, {
            method: 'PATCH',
            body: JSON.stringify({
                predecessor_ID: '2',
                reallocatedTo_ID: 'R001',
                status: 'Working'
            })
        });
        assert.equal(wbsPatch.status, 200);
        assert.equal(wbsPatch.json.predecessor_ID, '2');

        // 6. WorkLogs (without project_ID) -> auto-enriches project_ID & appears in EDiaryView
        const logCreate = await httpJson(app, '/browse/WorkLogs', {
            method: 'POST',
            body: JSON.stringify({
                wbs_ID: wbsId,
                employee_ID: 'R099',
                date: dayOffsetIso(-2),
                hours: 2.5,
                isBillable: true,
                nonBillableType: null,
                description: 'Built OData endpoints'
            })
        });
        assert.equal(logCreate.status, 201);
        assert.equal(logCreate.json.project_ID, 'P099');

        const logPatch = await httpJson(app, `/browse/WorkLogs(${logCreate.json.ID})`, {
            method: 'PATCH',
            body: JSON.stringify({ hours: 3.25, description: 'Updated hours' })
        });
        assert.equal(logPatch.status, 200);
        assert.equal(Number(logPatch.json.hours), 3.25);

        const eDiaryCheck = await httpJson(
            app,
            `/browse/EDiaryView?$filter=wbsId eq ${wbsId}`
        );
        assert.equal(eDiaryCheck.status, 200);
        assert.equal(eDiaryCheck.json.value.length, 1);
        assert.equal(eDiaryCheck.json.value[0].projectName, 'Integration Test Project');

        // 7. Completed task reallocation guard
        await httpJson(app, `/browse/WBSTasks(${wbsId})`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'Completed' })
        });
        const reallocCompleted = await httpJson(app, `/browse/WBSTasks(${wbsId})`, {
            method: 'PATCH',
            body: JSON.stringify({ reallocatedTo_ID: 'R002' })
        });
        assert.equal(reallocCompleted.status, 400);

        // 8. Tickets Create & unquoted UUID DELETE
        const ticketRes = await httpJson(app, '/browse/Tickets', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P099',
                date: dayOffsetIso(-2),
                module: 'BTP / CAPM',
                ticketNo: 'INC999',
                description: 'Verify tickets API',
                priority: 'High',
                resource_ID: 'R099'
            })
        });
        assert.equal(ticketRes.status, 201);
        const ticketDel = await httpJson(app, `/browse/Tickets(${ticketRes.json.ID})`, {
            method: 'DELETE'
        });
        assert.equal(ticketDel.status, 204);

        // 9. Clean up Resource, Template, Project and verify cascade cleanup
        const delRes = await httpJson(app, "/browse/Resources('R099')", { method: 'DELETE' });
        assert.equal(delRes.status, 204);

        const delTpl = await httpJson(app, "/browse/Templates('TPL_1797414551000')", {
            method: 'DELETE'
        });
        assert.equal(delTpl.status, 204);

        const delProj = await httpJson(app, "/browse/Projects('P099')", { method: 'DELETE' });
        assert.equal(delProj.status, 204);

        const remainingWbs = await httpJson(app, `/browse/WBSTasks?$filter=project_ID eq 'P099'`);
        assert.equal(remainingWbs.json.value.length, 0);
    });

    it('handles non-billable WorkLogs, Allocations analytics, batch deletes, and CORS preflight', async () => {
        // 1. CORS preflight
        const corsRes = await dispatchToApp(app, 'OPTIONS', '/browse/Projects', {
            headers: { Origin: 'http://localhost:8080' }
        });
        assert.equal(corsRes.status, 204);
        assert.equal(corsRes.headers['access-control-allow-origin'], 'http://localhost:8080');

        // 2. Non-billable WorkLog appears in EDiaryView with null wbsId/projectName
        const nbRes = await httpJson(app, '/browse/WorkLogs', {
            method: 'POST',
            body: JSON.stringify({
                wbs_ID: null,
                employee_ID: 'R002',
                date: dayOffsetIso(-1),
                hours: 2.0,
                isBillable: false,
                nonBillableType: 'Training Given',
                description: 'UI5 workshop session'
            })
        });
        assert.equal(nbRes.status, 201);
        assert.equal(nbRes.json.wbs_ID, null);

        const nbDiary = await httpJson(
            app,
            `/browse/EDiaryView?$filter=ID eq ${nbRes.json.ID}`
        );
        assert.equal(nbDiary.status, 200);
        assert.equal(nbDiary.json.value.length, 1);
        assert.equal(nbDiary.json.value[0].wbsId, null);
        assert.equal(nbDiary.json.value[0].projectName, null);
        assert.equal(nbDiary.json.value[0].employeeName, 'Priya Nair');

        await httpJson(app, `/browse/WorkLogs(${nbRes.json.ID})`, { method: 'DELETE' });

        // 3. Project + Allocation + WBS + Batch delete matching UI onDeleteProjectConfirm
        await httpJson(app, '/browse/Projects', {
            method: 'POST',
            body: JSON.stringify({
                ID: 'P098',
                name: 'Batch Delete Project',
                budget: 20000,
                startDate: '2027-07-01',
                endDate: '2027-07-31'
            })
        });
        const roleRes = await httpJson(app, '/browse/ProjectRoles', {
            method: 'POST',
            body: JSON.stringify({ project_ID: 'P098', role: 'ABAP', count: 1 })
        });
        const allocRes = await httpJson(app, '/browse/Allocations', {
            method: 'POST',
            body: JSON.stringify({ project_ID: 'P098', resource_ID: 'R001', role: 'ABAP', hours: 50, allocationPct: 50 })
        });
        const wbsRes = await httpJson(app, '/browse/WBSTasks', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P098',
                phaseName: 'Realize',
                name: 'Batch Cleanup Task',
                role: 'ABAP',
                resource_ID: 'R001',
                hours: 16,
                startDate: '2026-07-01',
                endDate: '2026-07-02',
                status: 'Not Started',
                sequence: 1
            })
        });

        const analyticsRes = await httpJson(app, "/browse/Analytics_Cost_Consumption('P098')");
        assert.equal(analyticsRes.status, 200);
        assert.equal(Number(analyticsRes.json.consumedCost), 3500);

        const delBatch = await httpJson(app, '/browse/$batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
                requests: [
                    { id: '1', method: 'DELETE', url: `Allocations(${allocRes.json.ID})` },
                    { id: '2', method: 'DELETE', url: `WBSTasks(${wbsRes.json.ID})` },
                    { id: '3', method: 'DELETE', url: `ProjectRoles(${roleRes.json.ID})` },
                    { id: '4', method: 'DELETE', url: "Projects('P098')" }
                ]
            })
        });
        assert.equal(delBatch.status, 200);
        assert.ok(delBatch.json.responses.every((r) => r.status === 204));

        // 4. Template batch delete matching UI onDeleteTemplateConfirm
        await httpJson(app, '/browse/Templates', {
            method: 'POST',
            body: JSON.stringify({ ID: 'TPL_BATCH_DEL', name: 'Batch Del Template' })
        });
        const ph = await httpJson(app, '/browse/TemplatePhases', {
            method: 'POST',
            body: JSON.stringify({ template_ID: 'TPL_BATCH_DEL', name: 'P1', sequence: 1 })
        });
        const tk = await httpJson(app, '/browse/TemplateTasks', {
            method: 'POST',
            body: JSON.stringify({ phase_ID: ph.json.ID, name: 'T1', role: 'SD', defaultHours: 8, sequence: 1 })
        });
        const tplDelBatch = await httpJson(app, '/browse/$batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
                requests: [
                    { id: '1', method: 'DELETE', url: `TemplateTasks(${tk.json.ID})` },
                    { id: '2', method: 'DELETE', url: `TemplatePhases(${ph.json.ID})` },
                    { id: '3', method: 'DELETE', url: "Templates('TPL_BATCH_DEL')" }
                ]
            })
        });
        assert.equal(tplDelBatch.status, 200);
        assert.ok(tplDelBatch.json.responses.every((r) => r.status === 204));

        // 5. Batch Ticket Import persistence + onBehalfOf_ID update + UI asset check
        const viewXmlRes = await httpJson(app, '/project-management-ui/webapp/view/View1.view.xml');
        assert.equal(viewXmlRes.status, 200);
        assert.match(viewXmlRes.text, /press="onImportTicketsCSV"/);

        const ticketImportBatch = await httpJson(app, '/browse/$batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
                requests: [
                    {
                        id: 'imp1',
                        method: 'POST',
                        url: 'Tickets',
                        headers: { 'Content-Type': 'application/json' },
                        body: {
                            project_ID: 'P001',
                            date: '2026-12-15',
                            module: 'SD',
                            ticketNo: 'IMP-101',
                            description: 'Imported ticket with project and resource',
                            priority: 'High',
                            resource_ID: 'R003',
                            onBehalfOf_ID: 'R001'
                        }
                    },
                    {
                        id: 'imp2',
                        method: 'POST',
                        url: 'Tickets',
                        headers: { 'Content-Type': 'application/json' },
                        body: {
                            project_ID: null,
                            date: '2026-12-15',
                            module: 'ABAP',
                            ticketNo: 'IMP-102',
                            description: 'Imported ticket without project or resource match',
                            priority: 'Medium',
                            resource_ID: null,
                            onBehalfOf_ID: null
                        }
                    }
                ]
            })
        });
        assert.equal(ticketImportBatch.status, 200);
        assert.equal(ticketImportBatch.json.responses[0].status, 201);
        assert.equal(ticketImportBatch.json.responses[1].status, 201);

        const imp2Id = ticketImportBatch.json.responses[1].body.ID;
        const patchBehalf = await httpJson(app, `/browse/Tickets(${imp2Id})`, {
            method: 'PATCH',
            body: JSON.stringify({ onBehalfOf_ID: 'R002' })
        });
        assert.equal(patchBehalf.status, 200);
        assert.equal(patchBehalf.json.onBehalfOf_ID, 'R002');

        // 6. Project master scope/FTE/shift/on-call + ticketMapping JSON + mapped Ticket plannedHours/status persistence
        const sampleMappingJson = JSON.stringify({
            fileName: 'sample-tickets-custom-headers.xlsx',
            sampleHeaders: ['IN ID', 'IN Description', 'IN Status', 'IN Priority', 'IN Category', 'IN Created on', 'IN Created by', 'Planned Hours'],
            mapping: {
                date: 'IN Created on',
                ticketNo: 'IN ID',
                module: 'IN Category',
                description: 'IN Description',
                resource: 'IN Created by',
                plannedHours: 'Planned Hours',
                priority: 'IN Priority',
                status: 'IN Status'
            }
        });
        const mapProjRes = await httpJson(app, '/browse/Projects', {
            method: 'POST',
            body: JSON.stringify({
                ID: 'P097',
                name: 'ITSM Mapping Rollout',
                budget: 50000,
                estimatedBudget: 62000,
                startDate: dayOffsetIso(-10),
                endDate: dayOffsetIso(10),
                scopeModules: 'ABAP, SD',
                scopeCoverage: 'L2 Support, L3 Support',
                budgetedFtes: 3.5,
                supportShift: '24/7',
                clientBusinessShift: '08:00 - 17:00 CET',
                onCallSupport: true,
                onCallNotes: 'Weekend P1 escalation',
                ticketMapping: sampleMappingJson
            })
        });
        assert.equal(mapProjRes.status, 201);
        assert.equal(Number(mapProjRes.json.estimatedBudget), 62000);
        assert.equal(mapProjRes.json.scopeModules, 'ABAP, SD');
        assert.equal(mapProjRes.json.scopeCoverage, 'L2 Support, L3 Support');
        assert.equal(Number(mapProjRes.json.budgetedFtes), 3.5);
        assert.equal(mapProjRes.json.supportShift, '24/7');
        assert.equal(mapProjRes.json.clientBusinessShift, '08:00 - 17:00 CET');
        assert.equal(mapProjRes.json.onCallSupport, true);
        assert.equal(mapProjRes.json.onCallNotes, 'Weekend P1 escalation');
        assert.equal(mapProjRes.json.ticketMapping, sampleMappingJson);

        const mappedTicketRes = await httpJson(app, '/browse/Tickets', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P097',
                date: dayOffsetIso(-3),
                module: 'SD',
                ticketNo: 'IN800101',
                description: 'Custom mapped ticket test',
                priority: 'High',
                plannedHours: 8.5,
                status: 'In Progress',
                resource_ID: 'R003'
            })
        });
        assert.equal(mappedTicketRes.status, 201);
        assert.equal(Number(mappedTicketRes.json.plannedHours), 8.5);
        assert.equal(mappedTicketRes.json.status, 'In Progress');

        // 7. Ticket-linked WorkLog enriches project_ID/module and populates EDiaryView ticket fields
        const ticketWorkLogRes = await httpJson(app, '/browse/WorkLogs', {
            method: 'POST',
            body: JSON.stringify({
                ticket_ID: mappedTicketRes.json.ID,
                employee_ID: 'R003',
                date: dayOffsetIso(-2),
                hours: 2.5,
                isBillable: true,
                description: 'Investigated custom pricing routine'
            })
        });
        assert.equal(ticketWorkLogRes.status, 201);
        assert.equal(ticketWorkLogRes.json.project_ID, 'P097');
        assert.equal(ticketWorkLogRes.json.module, 'SD');

        const ticketDiaryRes = await httpJson(
            app,
            `/browse/EDiaryView?$filter=ID eq ${ticketWorkLogRes.json.ID}`
        );
        assert.equal(ticketDiaryRes.status, 200);
        assert.equal(ticketDiaryRes.json.value.length, 1);
        assert.equal(ticketDiaryRes.json.value[0].ticketNo, 'IN800101');
        assert.equal(ticketDiaryRes.json.value[0].ticketDescription, 'Custom mapped ticket test');
        assert.equal(ticketDiaryRes.json.value[0].moduleName, 'SD');
        assert.equal(ticketDiaryRes.json.value[0].projectName, 'ITSM Mapping Rollout');

        // 8. Roles CRUD & validation
        const emptyRoleRes = await httpJson(app, '/browse/Roles', {
            method: 'POST',
            body: JSON.stringify({ name: '   ', isCustom: true })
        });
        assert.equal(emptyRoleRes.status, 400);

        const roleCreateRes = await httpJson(app, '/browse/Roles', {
            method: 'POST',
            body: JSON.stringify({ name: 'SAP EWM', isCustom: true })
        });
        assert.equal(roleCreateRes.status, 201);
        assert.equal(roleCreateRes.json.name, 'SAP EWM');

        // Clean up P097 and custom role
        await httpJson(app, "/browse/Projects('P097')", { method: 'DELETE' });
        await httpJson(app, "/browse/Roles('SAP%20EWM')", { method: 'DELETE' });
    });

    it('serves /auth/session and /auth/login with array roles and translates HttpOnly dev cookie into CAP session', async () => {
        const anonSession = await dispatchToApp(app, 'GET', '/auth/session', {
            headers: { Accept: 'application/json' }
        });
        assert.equal(anonSession.status, 200);
        assert.equal(anonSession.json.authenticated, false);
        assert.equal(anonSession.json.authMode, 'mocked');
        assert.ok(Array.isArray(anonSession.json.personas) && anonSession.json.personas.length === 6);
        const roleSet = new Set();
        for (const p of anonSession.json.personas) {
            assert.equal(Array.isArray(p.roles), true, `Expected array roles for persona ${p.id}`);
            p.roles.forEach((r) => roleSet.add(r));
        }
        assert.deepEqual(
            Array.from(roleSet).sort(),
            ['Consultant', 'ModuleManager', 'PMOFinance', 'ProjectManager', 'ResourceDeptManager']
        );

        const loginRes = await dispatchToApp(app, 'POST', '/auth/login', {
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ username: 'project_manager', password: 'project_manager' })
        });
        assert.equal(loginRes.status, 200);
        assert.equal(loginRes.json.authenticated, true);
        assert.equal(Array.isArray(loginRes.json.user.roles), true);

        const setCookie = loginRes.headers['set-cookie'];
        const rawCookie = Array.isArray(setCookie) ? setCookie[0] : setCookie;
        assert.ok(rawCookie && rawCookie.includes('pm_dev_session='), 'Expected pm_dev_session cookie from /auth/login');
        const cookieHeader = rawCookie.split(';')[0];

        const authedSession = await dispatchToApp(app, 'GET', '/auth/session', {
            headers: { Cookie: cookieHeader, Accept: 'application/json' }
        });
        assert.equal(authedSession.status, 200);
        assert.equal(authedSession.json.authenticated, true);
        assert.equal(authedSession.json.user.id, 'project_manager');
        assert.equal(Array.isArray(authedSession.json.user.roles), true);

        const projsWithCookie = await dispatchToApp(app, 'GET', '/browse/Projects', {
            headers: { Cookie: cookieHeader, Accept: 'application/json' }
        });
        assert.equal(projsWithCookie.status, 200);
        assert.ok(Array.isArray(projsWithCookie.json.value) && projsWithCookie.json.value.length >= 3);
    });
});
