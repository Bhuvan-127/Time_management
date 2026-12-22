'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const http = require('node:http');
const { Duplex } = require('node:stream');
const express = require('express');
const cds = require('@sap/cds');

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

describe('Workstreams 1 & 3 — Allocations 100% Cap, Dedicated/Shared Sync, Assignment Dates, Ticket Categories, Clone & Bulk Upload', () => {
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

    it('rejects >100% overlapping allocation unless Practice Head supplies override + reason, and rejects same-module overlap', async () => {
        // R001 has 50% on P001 (2026-03-02..2026-04-24) and 50% on P002 (2026-04-06..2026-05-29) = 100% in April
        const overCap = await reqAs(app, 'project_manager', 'POST', '/browse/Allocations', {
            body: {
                project_ID: 'P001',
                moduleCode: 'SD',
                resource_ID: 'R001',
                role: 'SD',
                allocationPct: 25,
                startDate: '2026-04-10',
                endDate: '2026-04-20'
            }
        });
        assert.equal(overCap.status, 400);
        assert.match(overCap.text, /exceed(?:ing)? 100%/i);

        // Project Manager cannot bypass 100% cap with practiceHeadOverride
        const pmOverride = await reqAs(app, 'project_manager', 'POST', '/browse/Allocations', {
            body: {
                project_ID: 'P001',
                moduleCode: 'SD',
                resource_ID: 'R001',
                role: 'SD',
                allocationPct: 25,
                startDate: '2026-04-10',
                endDate: '2026-04-20',
                practiceHeadOverride: true,
                overrideReason: 'PM override attempt'
            }
        });
        assert.equal(pmOverride.status, 403);

        // Head (ResourceDeptManager) without reason -> 400
        const phNoReason = await reqAs(app, 'dept_manager', 'POST', '/browse/Allocations', {
            body: {
                project_ID: 'P001',
                moduleCode: 'SD',
                resource_ID: 'R001',
                role: 'SD',
                allocationPct: 25,
                startDate: '2026-04-10',
                endDate: '2026-04-20',
                practiceHeadOverride: true,
                overrideReason: ''
            }
        });
        assert.equal(phNoReason.status, 400);

        // Head with overrideReason -> allowed!
        const phValid = await reqAs(app, 'dept_manager', 'POST', '/browse/Allocations', {
            body: {
                project_ID: 'P001',
                moduleCode: 'SD',
                resource_ID: 'R001',
                role: 'SD',
                allocationPct: 25,
                startDate: '2026-04-10',
                endDate: '2026-04-20',
                practiceHeadOverride: true,
                overrideReason: 'Emergency cutover support approved by Practice Head'
            }
        });
        assert.equal(phValid.status, 201);
        await reqAs(app, 'dept_manager', 'DELETE', `/browse/Allocations(${phValid.json.ID})`);

        // Same-module overlapping assignment rejected even if % <= 100
        const sameModOverlap = await reqAs(app, 'project_manager', 'POST', '/browse/Allocations', {
            body: {
                project_ID: 'P001',
                moduleCode: 'ABAP',
                resource_ID: 'R002',
                role: 'ABAP',
                allocationPct: 25,
                startDate: '2026-03-10',
                endDate: '2026-03-20'
            }
        });
        // R002 already allocated to UI5 / Fiori on P002 (2026-04-06..2026-05-29), test overlapping UI5 / Fiori on P002
        const dupModule = await reqAs(app, 'project_manager', 'POST', '/browse/Allocations', {
            body: {
                project_ID: 'P002',
                moduleCode: 'UI5 / Fiori',
                resource_ID: 'R002',
                role: 'UI5 / Fiori',
                allocationPct: 10,
                startDate: '2026-04-10',
                endDate: '2026-04-20',
                practiceHeadOverride: false
            }
        });
        assert.equal(dupModule.status, 400);
        if (sameModOverlap.status === 201) {
            await reqAs(app, 'project_manager', 'DELETE', `/browse/Allocations(${sameModOverlap.json.ID})`);
        }
    });

    it('synchronizes Dedicated <-> Shared Pool automatically and logs pool change in AuditLogs', async () => {
        // R002 starts assigned only to P002 -> Dedicated
        const beforeRes = await reqAs(app, 'dept_manager', 'GET', "/browse/Resources('R002')");
        assert.equal(beforeRes.json.poolType, 'Dedicated');

        // Assign R002 non-overlapping in Jan 2026 on P001 -> spans 2 distinct projects -> Shared Pool
        const secondAlloc = await reqAs(app, 'dept_manager', 'POST', '/browse/Allocations', {
            body: {
                project_ID: 'P001',
                moduleCode: 'ABAP',
                resource_ID: 'R002',
                role: 'ABAP',
                allocationPct: 50,
                hours: 40,
                startDate: '2026-01-05',
                endDate: '2026-01-16'
            }
        });
        assert.equal(secondAlloc.status, 201);

        const sharedRes = await reqAs(app, 'dept_manager', 'GET', "/browse/Resources('R002')");
        assert.equal(sharedRes.json.poolType, 'Shared Pool');

        const auditLogs = await reqAs(app, 'dept_manager', 'GET', '/browse/AuditLogs');
        assert.ok(auditLogs.json.value.some((l) => l.entityName === 'Resources' && l.entityKey === 'R002' && l.fieldName === 'poolType' && l.newValue === 'Shared Pool'));

        // Removing second allocation reverts R002 back to Dedicated
        const delAlloc = await reqAs(app, 'dept_manager', 'DELETE', `/browse/Allocations(${secondAlloc.json.ID})`);
        assert.equal(delAlloc.status, 204);

        const revertedRes = await reqAs(app, 'dept_manager', 'GET', "/browse/Resources('R002')");
        assert.equal(revertedRes.json.poolType, 'Dedicated');
    });

    it('enforces assignment start/end dates, Closed project lock, Home dept tracking, and Ticket category controls', async () => {
        // Create active project P096 in current window with R001 bounded assignment (dayOffsetIso(-5) .. dayOffsetIso(-1))
        await reqAs(app, 'dept_manager', 'POST', '/browse/Projects', {
            body: {
                ID: 'P096',
                name: 'Active Assignment Window Test',
                status: 'Active',
                startDate: dayOffsetIso(-12),
                endDate: dayOffsetIso(12),
                budget: 25000
            }
        });
        await reqAs(app, 'dept_manager', 'POST', '/browse/Allocations', {
            body: {
                project_ID: 'P096',
                moduleCode: 'BTP / CAPM',
                resource_ID: 'R001',
                role: 'BTP / CAPM',
                allocationPct: 50,
                startDate: dayOffsetIso(-5),
                endDate: dayOffsetIso(-1)
            }
        });

        const outsideWindow = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P096',
                employee_ID: 'R001',
                date: dayOffsetIso(-8),
                hours: 4,
                isBillable: true,
                description: 'Outside assignment window'
            }
        });
        assert.equal(outsideWindow.status, 400);
        assert.match(outsideWindow.text, /assignment dates/i);

        const insideWindow = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P096',
                employee_ID: 'R001',
                module: 'BTP / CAPM',
                date: dayOffsetIso(-2),
                hours: 3,
                isBillable: true,
                description: 'Inside assignment window'
            }
        });
        assert.equal(insideWindow.status, 201);
        assert.equal(insideWindow.json.homeDepartment_ID, 'DEPT_BTP');
        await reqAs(app, 'dept_manager', 'DELETE', `/browse/WorkLogs(${insideWindow.json.ID})`);
        await reqAs(app, 'dept_manager', 'DELETE', "/browse/Projects('P096')");

        // ProjectModules ticket category switch: P001 ABAP has allowEvent=false
        const blockedEvent = await reqAs(app, 'project_manager', 'POST', '/browse/Tickets', {
            body: {
                project_ID: 'P001',
                module: 'ABAP',
                category: 'Event',
                ticketNo: 'EVT701',
                description: 'Disabled category test',
                priority: 'Low',
                resource_ID: 'R001'
            }
        });
        assert.equal(blockedEvent.status, 400);
        assert.match(blockedEvent.text, /not enabled for module/i);

        const allowedInc = await reqAs(app, 'project_manager', 'POST', '/browse/Tickets', {
            body: {
                project_ID: 'P001',
                module: 'ABAP',
                category: 'Incident',
                ticketNo: 'INC702',
                description: 'Allowed category test',
                priority: 'Medium',
                resource_ID: 'R001'
            }
        });
        assert.equal(allowedInc.status, 201);
        await reqAs(app, 'dept_manager', 'DELETE', `/browse/Tickets(${allowedInc.json.ID})`);

        // Closed project blocks new WorkLogs and Tickets
        const closedProj = await reqAs(app, 'dept_manager', 'POST', '/browse/Projects', {
            body: {
                ID: 'P095',
                name: 'Closed Lock Test',
                status: 'Closed',
                startDate: '2026-01-01',
                endDate: '2026-01-31',
                budget: 10000
            }
        });
        assert.equal(closedProj.status, 201);

        const logClosed = await reqAs(app, 'dept_manager', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P095',
                employee_ID: 'R001',
                date: '2026-01-15',
                hours: 2,
                isBillable: true,
                description: 'Blocked log'
            }
        });
        assert.equal(logClosed.status, 400);
        await reqAs(app, 'dept_manager', 'DELETE', "/browse/Projects('P095')");
    });

    it('clones Projects into Draft with Modules & BudgetVersions and runs bulkUploadMaster with per-row error reporting', async () => {
        const cloneRes = await reqAs(app, 'project_manager', 'POST', '/browse/cloneProject', {
            body: {
                projectId: 'P001',
                newProjectId: 'P088',
                newName: 'S/4HANA Phase 2 Clone',
                newStartDate: '2027-01-04',
                newEndDate: '2027-03-31'
            }
        });
        assert.equal(cloneRes.status, 200);
        assert.equal(cloneRes.json.ID, 'P088');
        assert.equal(cloneRes.json.status, 'Draft');

        const clonedMods = await reqAs(app, 'dept_manager', 'GET', "/browse/ProjectModules?$filter=project_ID eq 'P088'");
        assert.equal(clonedMods.status, 200);
        assert.equal(clonedMods.json.value.length, 3);

        const clonedBv = await reqAs(app, 'dept_manager', 'GET', "/browse/BudgetVersions?$filter=project_ID eq 'P088'");
        assert.equal(clonedBv.status, 200);
        assert.ok(clonedBv.json.value.length >= 1);
        assert.equal(clonedBv.json.value[0].status, 'Draft');

        // Bulk upload mixed valid + invalid projects
        const bulkProjRes = await reqAs(app, 'project_manager', 'POST', '/browse/bulkUploadMaster', {
            body: {
                uploadType: 'projects',
                rowsJson: JSON.stringify([
                    {
                        ID: 'P089',
                        name: 'Bulk Valid Project',
                        startDate: '2027-02-01',
                        endDate: '2027-02-28',
                        budget: 40000
                    },
                    {
                        ID: 'P090',
                        name: 'Bulk Invalid Dates',
                        startDate: '2027-03-15',
                        endDate: '2027-03-01'
                    }
                ])
            }
        });
        assert.equal(bulkProjRes.status, 200);
        assert.equal(bulkProjRes.json.totalRows, 2);
        assert.equal(bulkProjRes.json.successCount, 1);
        assert.equal(bulkProjRes.json.errorCount, 1);

        // Bulk upload monthly rotating rosters with mixed valid & invalid shift code
        const bulkRosterRes = await reqAs(app, 'project_manager', 'POST', '/browse/bulkUploadMaster', {
            body: {
                uploadType: 'rosters',
                rowsJson: JSON.stringify([
                    { resource_ID: 'R005', project_ID: 'P003', shift_code: 'NIGHT', rosterDate: '2026-05-10', notes: 'Night coverage' },
                    { resource_ID: 'R005', project_ID: 'P003', shift_code: 'INVALID_SHIFT', rosterDate: '2026-05-11' }
                ])
            }
        });
        assert.equal(bulkRosterRes.status, 200);
        assert.equal(bulkRosterRes.json.successCount, 1);
        assert.equal(bulkRosterRes.json.errorCount, 1);

        await reqAs(app, 'dept_manager', 'DELETE', "/browse/Projects('P088')");
        await reqAs(app, 'dept_manager', 'DELETE', "/browse/Projects('P089')");
    });
});
