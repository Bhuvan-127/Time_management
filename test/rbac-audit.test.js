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
                    // non-JSON body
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

function reqAs(app, user, method, urlPath, { headers = {}, body = null } = {}) {
    const h = {
        Accept: 'application/json',
        ...(body !== null ? { 'Content-Type': 'application/json' } : {}),
        ...(user ? { Authorization: basicAuth(user) } : {}),
        ...headers
    };
    return dispatchToApp(app, method, urlPath, {
        headers: h,
        body: body !== null ? (typeof body === 'string' ? body : JSON.stringify(body)) : null
    });
}

describe('Workstream 2 — Auth Session, 5-Role RBAC, Row-Level Security, Approver Escalation & Audit Trail', () => {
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

    it('handles /auth/session, HttpOnly dev cookie login/logout, and /browse/getCurrentUserContext()', async () => {
        const anonSession = await dispatchToApp(app, 'GET', '/auth/session', { headers: { Accept: 'application/json' } });
        assert.equal(anonSession.status, 200);
        assert.equal(anonSession.json.authenticated, false);
        assert.equal(anonSession.json.authMode, 'mocked');
        assert.ok(anonSession.json.personas.length === 6);

        const badLogin = await dispatchToApp(app, 'POST', '/auth/login', {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'consultant', password: 'wrong' })
        });
        assert.equal(badLogin.status, 401);

        const loginRes = await dispatchToApp(app, 'POST', '/auth/login', {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'module_manager', password: 'module_manager' })
        });
        assert.equal(loginRes.status, 200);
        assert.equal(loginRes.json.authenticated, true);

        const setCookies = loginRes.headers['set-cookie'];
        const rawCookie = Array.isArray(setCookies) ? setCookies[0] : setCookies;
        assert.ok(rawCookie && rawCookie.includes('pm_dev_session=') && rawCookie.includes('HttpOnly'));
        const cookiePair = rawCookie.split(';')[0];

        // Requests using only HttpOnly session cookie (no Authorization header) succeed and return ModuleManager context
        const ctxRes = await dispatchToApp(app, 'GET', '/browse/getCurrentUserContext()', {
            headers: { Accept: 'application/json', Cookie: cookiePair }
        });
        assert.equal(ctxRes.status, 200);
        assert.equal(ctxRes.json.userId, 'module_manager');
        assert.equal(ctxRes.json.resourceId, 'R002');
        assert.deepEqual(ctxRes.json.roles, ['ModuleManager']);

        const logoutRes = await dispatchToApp(app, 'POST', '/auth/logout', {
            headers: { Cookie: cookiePair }
        });
        assert.equal(logoutRes.status, 200);
        assert.equal(logoutRes.json.authenticated, false);
    });

    it('enforces row-level visibility and write blocks for Consultant', async () => {
        // Consultant (R001): assigned to P001 & P002, owns P_HOME visibility, NOT allocated to P003
        const projs = await reqAs(app, 'consultant', 'GET', '/browse/Projects');
        assert.equal(projs.status, 200);
        const projIds = projs.json.value.map((p) => p.ID);
        assert.ok(projIds.includes('P001'));
        assert.ok(projIds.includes('P002'));
        assert.ok(projIds.includes('P_HOME'));
        assert.ok(!projIds.includes('P003'), 'Consultant must not see unassigned billable project P003');

        // Consultant E-Diary contains R001 entries only (never R002 or R005)
        const diary = await reqAs(app, 'consultant', 'GET', '/browse/EDiaryView');
        assert.equal(diary.status, 200);
        assert.ok(diary.json.value.length > 0);
        assert.ok(diary.json.value.every((row) => row.employeeId === 'R001'));

        // Consultant cannot read AuditLogs
        const auditRes = await reqAs(app, 'consultant', 'GET', '/browse/AuditLogs');
        assert.equal(auditRes.status, 403);

        // Consultant cannot create Projects, update Resources, or create Allocations
        const createProj = await reqAs(app, 'consultant', 'POST', '/browse/Projects', {
            body: { ID: 'P901', name: 'Blocked', startDate: '2026-06-01', endDate: '2026-06-30' }
        });
        assert.equal(createProj.status, 403);

        const createAlloc = await reqAs(app, 'consultant', 'POST', '/browse/Allocations', {
            body: { project_ID: 'P001', resource_ID: 'R001', role: 'ABAP', hours: 40 }
        });
        assert.equal(createAlloc.status, 403);

        // Consultant cannot reassign a ticket to someone else
        const tickets = await reqAs(app, 'consultant', 'GET', '/browse/Tickets');
        assert.equal(tickets.status, 200);
        const ownTicket = tickets.json.value[0];
        assert.ok(ownTicket);
        const reassign = await reqAs(app, 'consultant', 'PATCH', `/browse/Tickets(${ownTicket.ID})`, {
            body: { resource_ID: 'R002' }
        });
        assert.equal(reassign.status, 403);

        // Consultant cannot log WorkLogs on behalf of another employee
        const spoofLog = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P001',
                employee_ID: 'R002',
                date: '2026-03-10',
                hours: 4,
                isBillable: true,
                description: 'Spoof attempt'
            }
        });
        assert.equal(spoofLog.status, 403);
    });

    it('enforces Head (ResourceDeptManager), ProjectManager, and PMOFinance governance across strictly 5 roles', async () => {
        // Head (ResourceDeptManager R005) has practice governance visibility across resources & projects
        const deptRes = await reqAs(app, 'dept_manager', 'GET', '/browse/Resources');
        assert.equal(deptRes.status, 200);
        assert.ok(deptRes.json.value.length >= 5);

        // PMOFinance is read-only on project master creation
        const pmoDiary = await reqAs(app, 'pmo_finance', 'GET', '/browse/EDiaryView');
        assert.equal(pmoDiary.status, 200);
        const pmoCreateProj = await reqAs(app, 'pmo_finance', 'POST', '/browse/Projects', {
            body: { ID: 'P902', name: 'Blocked', startDate: '2026-06-01', endDate: '2026-06-30' }
        });
        assert.equal(pmoCreateProj.status, 403);

        // ProjectManager (R004): manages P001/P002, can edit non-budget fields
        const editOwnProj = await reqAs(app, 'project_manager', 'PATCH', "/browse/Projects('P001')", {
            body: { onCallNotes: 'Verified PM edit note' }
        });
        assert.equal(editOwnProj.status, 200);

        // Active project budget control: PM cannot directly mutate budget on Active P001
        const directBudgetEdit = await reqAs(app, 'project_manager', 'PATCH', "/browse/Projects('P001')", {
            body: { budget: 999999 }
        });
        assert.equal(directBudgetEdit.status, 403);

        // PM creates formal budget revision (Pending Practice Head); PM cannot approve; Head (dept_manager) approves
        const revCreate = await reqAs(app, 'project_manager', 'POST', '/browse/createBudgetRevision', {
            body: {
                projectId: 'P001',
                versionLabel: 'Revision 1',
                reason: 'Scope expansion for tax reporting',
                linesJson: JSON.stringify([{
                    moduleCode: 'SD',
                    role: 'SD',
                    plannedHeadcount: 1,
                    plannedHoursPerMonth: 100,
                    totalPlannedHours: 100,
                    rate: 1350,
                    plannedAmount: 135000
                }]),
                approveImmediate: false
            }
        });
        assert.equal(revCreate.status, 200);
        assert.equal(revCreate.json.status, 'Pending Practice Head');

        const pmApprove = await reqAs(app, 'project_manager', 'POST', '/browse/approveBudgetRevision', {
            body: { budgetVersionId: revCreate.json.ID, reason: 'Self approve attempt' }
        });
        assert.equal(pmApprove.status, 403);

        const headApprove = await reqAs(app, 'dept_manager', 'POST', '/browse/approveBudgetRevision', {
            body: { budgetVersionId: revCreate.json.ID, reason: 'Approved after steering committee' }
        });
        assert.equal(headApprove.status, 200);
        assert.equal(headApprove.json.status, 'Approved');

        const updatedP1 = await reqAs(app, 'dept_manager', 'GET', "/browse/Projects('P001')");
        assert.equal(Number(updatedP1.json.budget), 135000);

        // Restore P001 baseline budget for clean state
        await reqAs(app, 'dept_manager', 'PATCH', "/browse/Projects('P001')", {
            body: { budget: 125000, onCallNotes: 'Go-live hypercare weekends & P1/P2 escalations' }
        });
    });

    it('prevents self-approval via ModuleManager (L1) -> ProjectManager (L2) -> Head routing and enforces 5-role UserRoles & immutable AuditLogs', async () => {
        // Normal consultant (R001) on P001 SD -> L1 Module Manager (R002) FIRST, L2 Project Manager (R004) SECOND
        const normal = await reqAs(
            app,
            'consultant',
            'GET',
            "/browse/resolveApprover(projectId='P001',moduleCode='SD',submitterResourceId='R001')"
        );
        assert.equal(normal.status, 200);
        assert.equal(normal.json.firstLevelApproverId, 'R002');
        assert.equal(normal.json.firstLevelRole, 'ModuleManager');
        assert.equal(normal.json.firstLevelEscalated, false);
        assert.equal(normal.json.secondLevelApproverId, 'R004');
        assert.equal(normal.json.secondLevelRole, 'ProjectManager');

        // No Module Lead assigned (Sec 5.2 Rule 3) -> skips directly to Project Manager (R004)
        const noMl = await reqAs(
            app,
            'consultant',
            'GET',
            "/browse/resolveApprover(projectId='P001',moduleCode='UNASSIGNED_MOD',submitterResourceId='R001')"
        );
        assert.equal(noMl.status, 200);
        assert.equal(noMl.json.firstLevelApproverId, 'R004');
        assert.equal(noMl.json.firstLevelRole, 'ProjectManager');
        assert.equal(noMl.json.firstLevelEscalated, false);
        assert.equal(noMl.json.secondLevelApproverId, null);

        // Module Manager (R002) submitting on P002 UI5 / Fiori -> escalates directly to Head (R005 ResourceDeptManager)
        const mmSelf = await reqAs(
            app,
            'module_manager',
            'GET',
            "/browse/resolveApprover(projectId='P002',moduleCode='UI5%20%2F%20Fiori',submitterResourceId='R002')"
        );
        assert.equal(mmSelf.status, 200);
        assert.equal(mmSelf.json.firstLevelEscalated, true);
        assert.equal(mmSelf.json.firstLevelApproverId, 'R005');
        assert.equal(mmSelf.json.firstLevelRole, 'ResourceDeptManager');

        // PM (R004) submitting on P002 -> escalates directly to Head (R005 ResourceDeptManager)
        const pmSelf = await reqAs(
            app,
            'project_manager',
            'GET',
            "/browse/resolveApprover(projectId='P002',moduleCode='UI5%20%2F%20Fiori',submitterResourceId='R004')"
        );
        assert.equal(pmSelf.status, 200);
        assert.equal(pmSelf.json.firstLevelEscalated, true);
        assert.equal(pmSelf.json.firstLevelApproverId, 'R005');
        assert.equal(pmSelf.json.firstLevelRole, 'ResourceDeptManager');

        // AuditLogs cannot be inserted or mutated via API
        const auditInsert = await reqAs(app, 'dept_manager', 'POST', '/browse/AuditLogs', {
            body: { entityName: 'Projects', entityKey: 'P001', action: 'FAKE' }
        });
        assert.ok(auditInsert.status === 400 || auditInsert.status === 403 || auditInsert.status === 405);

        // Head verifies APPROVE and UPDATE entries recorded in immutable AuditLogs
        const auditFeed = await reqAs(app, 'dept_manager', 'GET', '/browse/AuditLogs');
        assert.equal(auditFeed.status, 200);
        assert.ok(auditFeed.json.value.some((row) => row.action === 'APPROVE' && row.entityName === 'BudgetVersions'));
        assert.ok(auditFeed.json.value.some((row) => row.entityName === 'Projects' && row.entityKey === 'P001'));

        // UserRoles enforces strictly the 5 canonical roles (rejects legacy SystemAdmin/DeliveryPracticeHead)
        const pmGrant = await reqAs(app, 'project_manager', 'POST', '/browse/UserRoles', {
            body: { userId: 'temp_user', roleName: 'Consultant', active: true }
        });
        assert.equal(pmGrant.status, 403);

        const badRole = await reqAs(app, 'dept_manager', 'POST', '/browse/UserRoles', {
            body: { userId: 'temp_user', roleName: 'SystemAdmin', resource_ID: 'R001', active: true }
        });
        assert.equal(badRole.status, 400);

        const headGrant = await reqAs(app, 'dept_manager', 'POST', '/browse/UserRoles', {
            body: { userId: 'temp_user', roleName: 'Consultant', resource_ID: 'R001', active: true }
        });
        assert.equal(headGrant.status, 201);
        await reqAs(app, 'dept_manager', 'DELETE', `/browse/UserRoles(${headGrant.json.ID})`);
    });
});
