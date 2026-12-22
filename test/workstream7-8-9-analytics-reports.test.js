'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { Duplex } = require('node:stream');
const express = require('express');
const cds = require('@sap/cds');
const XLSX = require('xlsx');

process.env.cds_requires_db_credentials_url = ':memory:';

const PROJECT_ROOT = path.resolve(__dirname, '..');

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
                    // non-JSON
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

function basicAuth(user, pass = user) {
    return 'Basic ' + Buffer.from(`${user}:${pass}`, 'utf8').toString('base64');
}

function reqAs(app, user, method, urlPath, { body = null } = {}) {
    return dispatchToApp(app, method, urlPath, {
        headers: {
            Accept: 'application/json',
            Authorization: basicAuth(user),
            ...(body !== null ? { 'Content-Type': 'application/json' } : {})
        },
        body: body !== null ? JSON.stringify(body) : null
    });
}

describe('Workstreams 7, 8, 9 & 11 — Dashboards, Reports 1-5, KPIs 1-16, Exports, Integrations, Pagination & BTP Config', () => {
    let app;

    before(async () => {
        cds.root = PROJECT_ROOT;
        app = express();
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

    it('renders Role-Scoped Dashboards on Approved Hours by Default with Strictly Separated 4 Ticket Categories', async () => {
        // Practice Dashboard defaults to approved-only hours (132.5h: 001=24 + 002=40 + 003=36.5 + 004=16 + 007=16)
        const pracApproved = await reqAs(app, 'dept_manager', 'GET', "/browse/getDashboardData(scope='Practice',startDate=2026-01-01,endDate=2026-12-31,projectId='__ALL__',departmentId='__ALL__',employeeId='__ALL__',includePending=false)");
        assert.equal(pracApproved.status, 200);
        const dash = JSON.parse(pracApproved.json.value);
        assert.equal(dash.totalApprovedHours, 132.5);
        assert.equal(dash.billableHours, 132.5);

        // With includePending=true -> includes Submitted (12h) + Draft (4h + 3.5h) = 152h
        const pracAll = await reqAs(app, 'dept_manager', 'GET', "/browse/getDashboardData(scope='Practice',startDate=2026-01-01,endDate=2026-12-31,projectId='__ALL__',departmentId='__ALL__',employeeId='__ALL__',includePending=true)");
        assert.equal(JSON.parse(pracAll.json.value).totalApprovedHours, 152);

        // Strictly separated 4 ticket categories (never rolled into one)
        const cats = Object.fromEntries(dash.ticketCategories.map((c) => [c.category, c]));
        assert.equal(cats.Incident.hours, 40);
        assert.equal(cats.Problem.hours, 36.5);
        assert.equal(cats.CR.hours, 16);
        assert.equal(cats.Event.hours, 16);
        assert.equal(dash.agingBuckets.length, 4);
        assert.ok(Array.isArray(dash.monthlyTicketAgeing) && dash.monthlyTicketAgeing.length === 3);
        const marAgeing = dash.monthlyTicketAgeing.find((m) => m.month === '2026-03');
        assert.equal(marAgeing.monthLabel, 'Mar 2026');
        assert.equal(marAgeing.totalTickets, 2);
        assert.equal(marAgeing.openCount, 1);
        assert.equal(marAgeing.inProgressCount, 1);
        assert.equal(marAgeing.closedCount, 0);
        assert.equal(marAgeing.bucketOver15d, 2);
        assert.match(marAgeing.ticketNos, /INC10421/);
        assert.match(marAgeing.ticketNos, /PRB10458/);
        assert.ok(dash.budgetHealth.green >= 1);

        // User scope as consultant R001 -> only R001 approved hours (36.5 + 16 = 52.5h)
        const userDashRes = await reqAs(app, 'consultant', 'GET', "/browse/getDashboardData(scope='User',startDate=2026-01-01,endDate=2026-12-31,projectId='__ALL__',departmentId='__ALL__',employeeId='__ALL__',includePending=false)");
        assert.equal(userDashRes.status, 200);
        const userDash = JSON.parse(userDashRes.json.value);
        assert.equal(userDash.totalApprovedHours, 52.5);

        // Project scope -> P001 approved = 100.5h (24 + 40 + 36.5)
        const projDashRes = await reqAs(app, 'project_manager', 'GET', "/browse/getDashboardData(scope='Project',startDate=2026-01-01,endDate=2026-12-31,projectId='P001',departmentId='__ALL__',employeeId='__ALL__',includePending=false)");
        assert.equal(projDashRes.status, 200);
        const projDash = JSON.parse(projDashRes.json.value);
        assert.equal(projDash.totalApprovedHours, 100.5);
        assert.equal(projDash.projectHealthRows.length, 1);
    });

    it('generates all 5 Standard Operational Reports (including IDB Cross-Department Settlement Matrix in Report 4)', async () => {
        // REPORT_1: User-wise Timesheet Report
        const r1 = await reqAs(app, 'dept_manager', 'GET', "/browse/getOperationalReport(reportType='REPORT_1',startDate=2026-01-01,endDate=2026-12-31,projectId='__ALL__',departmentId='__ALL__',moduleCode='__ALL__',employeeId='R001',ticketCategory='__ALL__',budgetVersionId='',includePending=true)");
        assert.equal(r1.status, 200);
        const rep1 = JSON.parse(r1.json.value);
        assert.ok(rep1.rows.length >= 3);
        assert.ok(rep1.rows.every((r) => r.employeeId === 'R001'));
        assert.ok(rep1.rows.some((r) => r.ticketId && r.ticketNo));

        // REPORT_2: Pivot / Cross-Tab by Project, Module, User & 4 Ticket Categories
        const r2 = await reqAs(app, 'dept_manager', 'GET', "/browse/getOperationalReport(reportType='REPORT_2',startDate=2026-01-01,endDate=2026-12-31,projectId='P001',departmentId='__ALL__',moduleCode='__ALL__',employeeId='__ALL__',ticketCategory='__ALL__',budgetVersionId='',includePending=false)");
        const rep2 = JSON.parse(r2.json.value);
        assert.equal(rep2.rows.length, 3);
        const abapR001 = rep2.rows.find((x) => x.employeeId === 'R001' && x.moduleCode === 'ABAP');
        assert.equal(abapR001.problemHours, 36.5);
        assert.equal(abapR001.incidentHours, 0);
        assert.equal(abapR001.moduleSharePct, 100);
        assert.ok(Array.isArray(abapR001.ticketIds) && abapR001.ticketIds.length === 1);
        assert.equal(abapR001.ticketNos, 'PRB10458');

        // REPORT_3: PM Release & PMO Invoicing Report
        const r3 = await reqAs(app, 'pmo_finance', 'GET', "/browse/getOperationalReport(reportType='REPORT_3',startDate=2026-01-01,endDate=2026-12-31,projectId='__ALL__',departmentId='__ALL__',moduleCode='__ALL__',employeeId='__ALL__',ticketCategory='__ALL__',budgetVersionId='',includePending=false)");
        const rep3 = JSON.parse(r3.json.value);
        assert.ok(rep3.rows.length >= 2, 'Should list BillingBatches');
        assert.equal(rep3.readyToRelease.length, 3, '003, 004, 007 are Approved & unreleased');
        assert.ok(rep3.readyToRelease.every((l) => l.ticketId && l.ticketNo), 'Ticket-linked ready lines include ticketId and ticketNo');

        // REPORT_4: IDB Inter-Departmental Billable Settlement (excludes same-department rows; includes R001 DEPT_BTP -> P001 DEPT_DEL)
        const r4 = await reqAs(app, 'pmo_finance', 'GET', "/browse/getOperationalReport(reportType='REPORT_4',startDate=2026-01-01,endDate=2026-12-31,projectId='__ALL__',departmentId='__ALL__',moduleCode='__ALL__',employeeId='__ALL__',ticketCategory='__ALL__',budgetVersionId='',includePending=false)");
        const rep4 = JSON.parse(r4.json.value);
        assert.equal(rep4.rows.length, 1);
        assert.equal(rep4.rows[0].employeeId, 'R001');
        assert.equal(rep4.rows[0].homeDepartmentId, 'DEPT_BTP');
        assert.equal(rep4.rows[0].owningDepartmentId, 'DEPT_DEL');
        assert.equal(rep4.rows[0].billableHours, 36.5);
        assert.equal(rep4.rows[0].internalTransferRate, 70);
        assert.equal(rep4.rows[0].chargeAmount, 2555);
        assert.ok(rep4.rows[0].ticketId);
        assert.equal(rep4.rows[0].ticketNo, 'PRB10458');
        const btpNet = rep4.matrixSummary.find((m) => m.departmentId === 'DEPT_BTP');
        const delNet = rep4.matrixSummary.find((m) => m.departmentId === 'DEPT_DEL');
        assert.equal(btpNet.netCharge, 2555);
        assert.equal(delNet.netCharge, -2555);

        // REPORT_5: Module Budget vs Actual + Forecast + Category Breakdown
        const r5 = await reqAs(app, 'dept_manager', 'GET', "/browse/getOperationalReport(reportType='REPORT_5',startDate=2026-01-01,endDate=2026-12-31,projectId='P001',departmentId='__ALL__',moduleCode='__ALL__',employeeId='__ALL__',ticketCategory='__ALL__',budgetVersionId='',includePending=false)");
        const rep5 = JSON.parse(r5.json.value);
        assert.equal(rep5.rows.length, 3);
        const abapBud = rep5.rows.find((x) => x.moduleCode === 'ABAP');
        assert.equal(abapBud.actualHours, 36.5);
        assert.equal(abapBud.problemHours, 36.5);
        assert.equal(abapBud.health, 'Green');

        // REPORT_6: Monthly Ticket Ageing Analysis (all projects & filtered by project)
        const r6All = await reqAs(app, 'dept_manager', 'GET', "/browse/getOperationalReport(reportType='REPORT_6',startDate=2026-01-01,endDate=2026-12-31,projectId='__ALL__',departmentId='__ALL__',moduleCode='__ALL__',employeeId='__ALL__',ticketCategory='__ALL__',budgetVersionId='',includePending=false)");
        assert.equal(r6All.status, 200);
        const rep6All = JSON.parse(r6All.json.value);
        assert.equal(rep6All.title, 'Monthly Ticket Ageing Analysis');
        assert.equal(rep6All.rows.length, 3);
        assert.deepEqual(rep6All.rows.map((r) => r.month), ['2026-03', '2026-04', '2026-05']);
        const mayRow = rep6All.rows.find((r) => r.month === '2026-05');
        assert.equal(mayRow.closedCount, 1);
        assert.equal(mayRow.bucketOver15d, 0);

        const r6P001 = await reqAs(app, 'dept_manager', 'GET', "/browse/getOperationalReport(reportType='REPORT_6',startDate=2026-01-01,endDate=2026-12-31,projectId='P001',departmentId='__ALL__',moduleCode='__ALL__',employeeId='__ALL__',ticketCategory='__ALL__',budgetVersionId='',includePending=false)");
        const rep6P001 = JSON.parse(r6P001.json.value);
        assert.equal(rep6P001.rows.length, 1);
        assert.equal(rep6P001.rows[0].month, '2026-03');
        assert.equal(rep6P001.rows[0].totalTickets, 2);
        assert.equal(rep6P001.rows[0].bucketOver15d, 2);

        // CSV Export (REPORT_6)
        const csvAgeing = await reqAs(app, 'dept_manager', 'POST', '/browse/exportReportData', {
            body: {
                sourceType: 'REPORT_6',
                format: 'csv',
                paramsJson: JSON.stringify({ startDate: '2026-01-01', endDate: '2026-12-31', projectId: 'P001' })
            }
        });
        assert.equal(csvAgeing.status, 200);
        const csvAgeingText = Buffer.from(JSON.parse(csvAgeing.json.value).contentBase64, 'base64').toString('utf8');
        assert.match(csvAgeingText, /month,monthLabel,totalTickets/);
        assert.match(csvAgeingText, /2026-03,Mar 2026,2/);
    });

    it('computes all 16 Practice KPIs and exports CSV, real XLSX workbooks, and printable HTML/PDF reports', async () => {
        const kpiRes = await reqAs(app, 'dept_manager', 'GET', "/browse/getKpiReport(startDate=2026-01-01,endDate=2026-12-31,projectId='__ALL__',departmentId='__ALL__')");
        assert.equal(kpiRes.status, 200);
        const kpis = JSON.parse(kpiRes.json.value);
        assert.equal(kpis.length, 16);
        assert.equal(kpis.filter((k) => k.tier === 'Go-Live').length, 6);
        assert.equal(kpis.filter((k) => k.tier === 'Phase 4').length, 10);
        const kpi3 = kpis.find((k) => k.kpiNumber === 3);
        assert.match(kpi3.value, /68\.5h unbilled/);

        // CSV Export (REPORT_2)
        const csvExp = await reqAs(app, 'dept_manager', 'POST', '/browse/exportReportData', {
            body: {
                sourceType: 'REPORT_2',
                format: 'csv',
                paramsJson: JSON.stringify({ startDate: '2026-01-01', endDate: '2026-12-31', projectId: 'P001' })
            }
        });
        assert.equal(csvExp.status, 200);
        const csvMeta = JSON.parse(csvExp.json.value);
        const csvText = Buffer.from(csvMeta.contentBase64, 'base64').toString('utf8');
        assert.match(csvText, /projectId,projectName,moduleCode/);
        assert.match(csvText, /36\.5/);

        // XLSX Export (REPORT_4) parsed back via SheetJS
        const xlsxExp = await reqAs(app, 'pmo_finance', 'POST', '/browse/exportReportData', {
            body: {
                sourceType: 'REPORT_4',
                format: 'xlsx',
                paramsJson: JSON.stringify({ startDate: '2026-01-01', endDate: '2026-12-31' })
            }
        });
        assert.equal(xlsxExp.status, 200);
        const xlsxMeta = JSON.parse(xlsxExp.json.value);
        const wb = XLSX.read(Buffer.from(xlsxMeta.contentBase64, 'base64'), { type: 'buffer' });
        const sheetRows = XLSX.utils.sheet_to_json(wb.Sheets.Report);
        assert.equal(sheetRows.length, 1);
        assert.equal(sheetRows[0].chargeAmount, 2555);

        // PDF / Printable HTML Export (KPIS)
        const pdfExp = await reqAs(app, 'dept_manager', 'POST', '/browse/exportReportData', {
            body: {
                sourceType: 'KPIS',
                format: 'pdf',
                paramsJson: JSON.stringify({ startDate: '2026-01-01', endDate: '2026-12-31' })
            }
        });
        assert.equal(pdfExp.status, 200);
        const pdfMeta = JSON.parse(pdfExp.json.value);
        const htmlStr = Buffer.from(pdfMeta.contentBase64, 'base64').toString('utf8');
        assert.match(htmlStr, /<table/);
        assert.match(htmlStr, /Incident SLA Compliance/);
    });

    it('verifies Workstream 11 Integration Sync Adapters, OData Server-Side Pagination & BTP/PostgreSQL Delivery Descriptors', async () => {
        // Non-admin/non-PMO blocked on HR sync (403)
        const unauthSync = await reqAs(app, 'consultant', 'POST', '/browse/syncHrMaster', {
            body: { payloadJson: JSON.stringify({ employees: [] }) }
        });
        assert.equal(unauthSync.status, 403);

        // HR Master + Leave inbound sync
        const hrSync = await reqAs(app, 'dept_manager', 'POST', '/browse/syncHrMaster', {
            body: {
                payloadJson: JSON.stringify({
                    employees: [{ ID: 'R099', name: 'Synced Consultant', email: 'sync@practice.com', grade: 'Consultant', homeDepartment_ID: 'DEPT_BTP' }],
                    leaves: [{ resource_ID: 'R099', startDate: '2026-07-06', endDate: '2026-07-06', leaveType: 'Annual Leave', hoursPerDay: 8, status: 'Approved' }]
                })
            }
        });
        assert.equal(hrSync.status, 200);
        const hrJson = JSON.parse(hrSync.json.value);
        assert.equal(hrJson.processed, 2);

        // ITSM bidirectional sync with status normalization
        const itsmSync = await reqAs(app, 'dept_manager', 'POST', '/browse/syncItsmTickets', {
            body: {
                payloadJson: JSON.stringify({
                    projectId: 'P001',
                    sourceSystem: 'ServiceNow',
                    pushApprovedWorkLogs: true,
                    tickets: [
                        { ticketNo: 'INC99881', category: 'Incident', module: 'SD', status: 'Work in Progress', description: 'Live SN sync test' },
                        { ticketNo: 'PRB99882', category: 'Problem', module: 'ABAP', status: 'Resolved', resolvedDate: '2026-04-15', description: 'Resolved problem ticket' }
                    ]
                })
            }
        });
        assert.equal(itsmSync.status, 200);
        const itsmJson = JSON.parse(itsmSync.json.value);
        assert.equal(itsmJson.upserted, 2);
        assert.ok(itsmJson.pushedCount >= 2);

        const syncedTickets = await reqAs(app, 'dept_manager', 'GET', "/browse/Tickets?$filter=ticketNo eq 'INC99881' or ticketNo eq 'PRB99882'");
        const tMap = Object.fromEntries(syncedTickets.json.value.map((t) => [t.ticketNo, t]));
        assert.equal(tMap.INC99881.dashboardStatus, 'In Progress');
        assert.equal(tMap.PRB99882.dashboardStatus, 'Closed');

        // Finance Invoice outbound sync
        const finSync = await reqAs(app, 'pmo_finance', 'POST', '/browse/syncFinanceInvoices', {
            body: { batchIdsJson: JSON.stringify([]) }
        });
        assert.equal(finSync.status, 200);
        assert.ok(JSON.parse(finSync.json.value).exportedCount >= 1);

        // IntegrationSyncLogs persisted for all 3 integrations
        const syncLogs = await reqAs(app, 'dept_manager', 'GET', '/browse/IntegrationSyncLogs');
        assert.equal(syncLogs.status, 200);
        assert.ok(syncLogs.json.value.some((l) => l.systemName === 'HR_SYSTEM'));
        assert.ok(syncLogs.json.value.some((l) => l.systemName === 'ServiceNow'));
        assert.ok(syncLogs.json.value.some((l) => l.systemName === 'ERP_FINANCE'));

        // Server-side OData $top/$skip/$count pagination on WorkLogs
        const pageRes = await reqAs(app, 'dept_manager', 'GET', '/browse/WorkLogs?$top=3&$skip=2&$count=true');
        assert.equal(pageRes.status, 200);
        assert.equal(pageRes.json.value.length, 3);
        assert.ok(pageRes.json['@odata.count'] >= 8);

        // Workstream 11 BTP / PostgreSQL configuration verification
        const mtaYaml = fs.readFileSync(path.join(PROJECT_ROOT, 'mta.yaml'), 'utf8');
        const xsApp = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'app/router/xs-app.json'), 'utf8'));
        const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'));
        assert.match(mtaYaml, /postgres/i);
        assert.match(mtaYaml, /xsuaa/i);
        assert.equal(xsApp.authenticationMethod, 'route');
        assert.equal(pkg.cds.requires.db['[production]'].kind, 'postgres');
        assert.equal(pkg.cds.requires.auth['[production]'].kind, 'xsuaa');
    });
});
