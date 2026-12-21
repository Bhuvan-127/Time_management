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
                    // Non-JSON payload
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

async function httpJson(app, urlPath, options = {}) {
    const headers = {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
    };
    return dispatchToApp(app, options.method || 'GET', urlPath, {
        headers,
        body: options.body || null
    });
}

describe('Jan 8 Enterprise CAPM Entities, Validations, Reports & Workflows', () => {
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

    it('serves all master tables and analytical reporting views cleanly', async () => {
        const [
            depts,
            custs,
            modules,
            budgets,
            shifts,
            rosters,
            calendars,
            repMod,
            repInter,
            repTkt,
            inbox
        ] = await Promise.all([
            httpJson(app, '/browse/Departments'),
            httpJson(app, '/browse/Customers'),
            httpJson(app, '/browse/ProjectModules'),
            httpJson(app, '/browse/BudgetLines'),
            httpJson(app, '/browse/ShiftDefinitions'),
            httpJson(app, '/browse/EmployeeRosters'),
            httpJson(app, '/browse/CalendarsAndLeaves'),
            httpJson(app, '/browse/Report_Module_Budget_Actual'),
            httpJson(app, '/browse/Report_InterDept_Billable'),
            httpJson(app, '/browse/Report_Ticket_Category_Summary'),
            httpJson(app, '/browse/ApproverInboxView')
        ]);

        assert.equal(depts.status, 200);
        assert.equal(depts.json.value.length, 3);
        assert.equal(custs.json.value.length, 3);
        assert.equal(modules.json.value.length, 7);
        assert.equal(budgets.json.value.length, 8);
        assert.equal(shifts.json.value.length, 4);
        assert.equal(rosters.json.value.length, 4);
        assert.equal(calendars.json.value.length, 3);

        assert.equal(repMod.status, 200);
        assert.equal(repMod.json.value.length, 7);
        const abapP001 = repMod.json.value.find((r) => r.projectId === 'P001' && r.moduleCode === 'ABAP');
        assert.ok(abapP001);
        assert.equal(Number(abapP001.budgetedHours), 240);
        assert.equal(Number(abapP001.actualHours), 36.5);

        assert.equal(repInter.status, 200);
        assert.ok(repInter.json.value.length >= 3);
        const r001P001 = repInter.json.value.find((r) => r.employeeId === 'R001' && r.projectId === 'P001');
        assert.ok(r001P001);
        assert.equal(r001P001.homeDepartmentId, 'DEPT-BTP');
        assert.equal(r001P001.projectDepartmentId, 'DEPT-SAP');
        assert.ok(Number(r001P001.internalChargeAmount) > 0);

        assert.equal(repTkt.status, 200);
        assert.equal(repTkt.json.value.length, 4);
        assert.ok(repTkt.json.value.some((t) => t.category === 'Change Request'));
        assert.ok(repTkt.json.value.some((t) => t.category === 'Event Management'));

        assert.equal(inbox.status, 200);
        assert.equal(inbox.json.value.length, 2);
    });

    it('enforces >100% overlapping allocation guard and auto-syncs SharedPool type', async () => {
        // R002 is currently 100% Dedicated on P002 (2026-04-06..2026-05-29)
        const r002Before = await httpJson(app, "/browse/Resources('R002')");
        assert.equal(r002Before.json.resourcePoolType, 'Dedicated');

        const blockedAlloc = await httpJson(app, '/browse/Allocations', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P003',
                resource_ID: 'R002',
                role: 'SD',
                hours: 40,
                allocationPercent: 25,
                startDate: '2026-05-04',
                endDate: '2026-05-20'
            })
        });
        assert.equal(blockedAlloc.status, 400);

        const overrideAlloc = await httpJson(app, '/browse/Allocations', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P003',
                resource_ID: 'R002',
                role: 'SD',
                hours: 40,
                allocationPercent: 25,
                startDate: '2026-05-04',
                endDate: '2026-05-20',
                practiceHeadOverride: true
            })
        });
        assert.equal(overrideAlloc.status, 201);

        const r002After = await httpJson(app, "/browse/Resources('R002')");
        assert.equal(r002After.json.resourcePoolType, 'SharedPool');

        // Cleanup reverts back to Dedicated
        const delAlloc = await httpJson(app, `/browse/Allocations(${overrideAlloc.json.ID})`, {
            method: 'DELETE'
        });
        assert.equal(delAlloc.status, 204);
        const r002Reverted = await httpJson(app, "/browse/Resources('R002')");
        assert.equal(r002Reverted.json.resourcePoolType, 'Dedicated');
    });

    it('enforces WorkLog validations (0.25 step, 24h cap, closed project, ticketMandatory, closed ticket grace, period lock/unlock)', async () => {
        // 1. Non-0.25 increment blocked
        const badGranularity = await httpJson(app, '/browse/WorkLogs', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P002',
                employee_ID: 'R002',
                date: '2026-04-14',
                hours: 1.3,
                isBillable: true,
                description: 'Invalid granularity'
            })
        });
        assert.equal(badGranularity.status, 400);

        // 2. Daily >24h cap blocked
        const over24h = await httpJson(app, '/browse/WorkLogs', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P002',
                employee_ID: 'R002',
                date: '2026-04-14',
                hours: 25,
                isBillable: true,
                description: 'Exceeds daily cap'
            })
        });
        assert.equal(over24h.status, 400);

        // 3. ticketMandatory project (P003) blocks billable log without ticket_ID
        const missingTicket = await httpJson(app, '/browse/WorkLogs', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P003',
                employee_ID: 'R005',
                date: '2026-05-08',
                hours: 4,
                isBillable: true,
                description: 'Billable on AMS without ticket'
            })
        });
        assert.equal(missingTicket.status, 400);

        // 4. Closed Period (2026-02) blocked -> unlockPeriod reopens it
        const closedPeriodAttempt = await httpJson(app, '/browse/WorkLogs', {
            method: 'POST',
            body: JSON.stringify({
                employee_ID: 'R002',
                date: '2026-02-15',
                hours: 2,
                isBillable: false,
                nonBillableType: 'Internal Meeting',
                description: 'February closed period check'
            })
        });
        assert.equal(closedPeriodAttempt.status, 400);

        const unlockRes = await httpJson(app, '/browse/unlockPeriod', {
            method: 'POST',
            body: JSON.stringify({
                periodMonth: '2026-02',
                actorId: 'R004',
                reason: 'Audit catch-up entry'
            })
        });
        assert.equal(unlockRes.status, 200);
        assert.equal(unlockRes.json.entryStatus, 'Open');

        const reopenedAttempt = await httpJson(app, '/browse/WorkLogs', {
            method: 'POST',
            body: JSON.stringify({
                employee_ID: 'R002',
                date: '2026-02-15',
                hours: 2,
                isBillable: false,
                nonBillableType: 'Internal Meeting',
                description: 'Reopened February entry'
            })
        });
        assert.equal(reopenedAttempt.status, 201);
        await httpJson(app, `/browse/WorkLogs(${reopenedAttempt.json.ID})`, { method: 'DELETE' });

        // 5. Closed ticket >3 days grace blocked
        const closedTicket = await httpJson(app, '/browse/Tickets', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P003',
                date: '2026-05-01',
                module: 'Basis / Security',
                ticketNo: 'INC-CLOSED-1',
                description: 'Closed ticket grace check',
                status: 'Closed',
                closedDate: '2026-05-01',
                resource_ID: 'R005'
            })
        });
        assert.equal(closedTicket.status, 201);

        const pastGraceLog = await httpJson(app, '/browse/WorkLogs', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P003',
                ticket_ID: closedTicket.json.ID,
                employee_ID: 'R005',
                date: '2026-05-08',
                hours: 2,
                isBillable: true,
                description: 'Past 3-day closed ticket grace'
            })
        });
        assert.equal(pastGraceLog.status, 400);

        // 6. Closed project blocks new WorkLog
        const closedProj = await httpJson(app, '/browse/Projects', {
            method: 'POST',
            body: JSON.stringify({
                ID: 'P096',
                name: 'Closed Project Check',
                status: 'Closed',
                startDate: '2026-01-01',
                endDate: '2026-01-31'
            })
        });
        assert.equal(closedProj.status, 201);
        const closedProjLog = await httpJson(app, '/browse/WorkLogs', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P096',
                employee_ID: 'R002',
                date: '2026-04-15',
                hours: 2,
                isBillable: true,
                description: 'Should fail on closed project'
            })
        });
        assert.equal(closedProjLog.status, 400);
        await httpJson(app, `/browse/Tickets(${closedTicket.json.ID})`, { method: 'DELETE' });
        await httpJson(app, "/browse/Projects('P096')", { method: 'DELETE' });
    });

    it('executes full submit -> reject -> revise -> recall -> dual-approve -> billing release -> invoice -> defaulter workflow', async () => {
        // 1. Create Draft WorkLog for R002 on P001 ABAP (ML=R001, PM=R004) in 2026-03
        const draftLogRes = await httpJson(app, '/browse/WorkLogs', {
            method: 'POST',
            body: JSON.stringify({
                project_ID: 'P001',
                module: 'ABAP',
                employee_ID: 'R002',
                date: '2026-03-25',
                hours: 6.5,
                isBillable: true,
                activityType: 'Project work',
                description: 'Built BAdI pricing extension draft'
            })
        });
        assert.equal(draftLogRes.status, 201);
        const wlId = draftLogRes.json.ID;
        assert.equal(draftLogRes.json.approvalStatus, 'Draft');

        // 2. Submit Timesheet -> creates ML ApprovalTask assigned to R001
        const sub1 = await httpJson(app, '/browse/submitTimesheet', {
            method: 'POST',
            body: JSON.stringify({
                employeeId: 'R002',
                periodStart: '2026-03-23',
                periodEnd: '2026-03-29',
                periodType: 'Weekly'
            })
        });
        assert.equal(sub1.status, 200);
        const sheetId = sub1.json.ID;
        assert.equal(sub1.json.status, 'Submitted');

        // Find Pending ApprovalTask
        const inbox1 = await httpJson(app, `/browse/ApprovalTasks?$filter=timesheet_ID eq ${sheetId} and decision eq 'Pending'`);
        assert.equal(inbox1.json.value.length, 1);
        const mlTask1 = inbox1.json.value[0];
        assert.equal(mlTask1.level, 'ModuleLead');
        assert.equal(mlTask1.approver_ID, 'R001');

        // Unauthorized self-approval blocked
        const unauthDecide = await httpJson(app, '/browse/decideApprovalTask', {
            method: 'POST',
            body: JSON.stringify({
                taskId: mlTask1.ID,
                approverId: 'R002',
                decision: 'Approved',
                reason: 'Trying self approve'
            })
        });
        assert.equal(unauthDecide.status, 403);

        // 3. Reject without reason -> 400, Reject with reason -> 200
        const missingReasonReject = await httpJson(app, '/browse/decideApprovalTask', {
            method: 'POST',
            body: JSON.stringify({
                taskId: mlTask1.ID,
                approverId: 'R001',
                decision: 'Rejected',
                reason: ''
            })
        });
        assert.equal(missingReasonReject.status, 400);

        const rejectRes = await httpJson(app, '/browse/decideApprovalTask', {
            method: 'POST',
            body: JSON.stringify({
                taskId: mlTask1.ID,
                approverId: 'R001',
                decision: 'Rejected',
                reason: 'Please specify routine VOFM number'
            })
        });
        assert.equal(rejectRes.status, 200);
        assert.equal(rejectRes.json.decision, 'Rejected');

        const wlAfterReject = await httpJson(app, `/browse/WorkLogs(${wlId})`);
        assert.equal(wlAfterReject.json.approvalStatus, 'Rejected');

        // Edit rejected log -> versionNo increments cleanly
        const editAfterReject = await httpJson(app, `/browse/WorkLogs(${wlId})`, {
            method: 'PATCH',
            body: JSON.stringify({
                hours: 7.5,
                description: 'Built BAdI pricing extension VOFM 901'
            })
        });
        assert.equal(editAfterReject.status, 200);
        assert.equal(editAfterReject.json.versionNo, 2);

        // 4. Resubmit, Recall back to Draft, and Resubmit again
        const sub2 = await httpJson(app, '/browse/submitTimesheet', {
            method: 'POST',
            body: JSON.stringify({
                employeeId: 'R002',
                periodStart: '2026-03-23',
                periodEnd: '2026-03-29'
            })
        });
        assert.equal(sub2.status, 200);
        assert.equal(sub2.json.status, 'Submitted');

        const recallRes = await httpJson(app, '/browse/recallTimesheet', {
            method: 'POST',
            body: JSON.stringify({
                timesheetId: sheetId,
                employeeId: 'R002',
                reason: 'Double checking hours'
            })
        });
        assert.equal(recallRes.status, 200);
        assert.equal(recallRes.json.status, 'Draft');

        const sub3 = await httpJson(app, '/browse/submitTimesheet', {
            method: 'POST',
            body: JSON.stringify({
                employeeId: 'R002',
                periodStart: '2026-03-23',
                periodEnd: '2026-03-29'
            })
        });
        assert.equal(sub3.status, 200);

        // 5. Dual Approval: ML Approve (R001) -> spawns PM Task (R004) -> PM Approve (R004)
        const inboxML = await httpJson(app, `/browse/ApprovalTasks?$filter=timesheet_ID eq ${sheetId} and decision eq 'Pending'`);
        assert.equal(inboxML.json.value.length, 1);
        const mlApprove = await httpJson(app, '/browse/decideApprovalTask', {
            method: 'POST',
            body: JSON.stringify({
                taskId: inboxML.json.value[0].ID,
                approverId: 'R001',
                decision: 'Approved',
                reason: 'Technical review OK'
            })
        });
        assert.equal(mlApprove.status, 200);

        const wlML = await httpJson(app, `/browse/WorkLogs(${wlId})`);
        assert.equal(wlML.json.approvalStatus, 'MLApproved');

        const inboxPM = await httpJson(app, `/browse/ApprovalTasks?$filter=timesheet_ID eq ${sheetId} and decision eq 'Pending'`);
        assert.equal(inboxPM.json.value.length, 1);
        assert.equal(inboxPM.json.value[0].level, 'ProjectManager');
        assert.equal(inboxPM.json.value[0].approver_ID, 'R004');

        const pmApprove = await httpJson(app, '/browse/decideApprovalTask', {
            method: 'POST',
            body: JSON.stringify({
                taskId: inboxPM.json.value[0].ID,
                approverId: 'R004',
                decision: 'Approved',
                reason: 'Approved for March billing'
            })
        });
        assert.equal(pmApprove.status, 200);

        // Edit attempt on PMApproved log is blocked!
        const blockedEdit = await httpJson(app, `/browse/WorkLogs(${wlId})`, {
            method: 'PATCH',
            body: JSON.stringify({ hours: 8 })
        });
        assert.equal(blockedEdit.status, 400);

        // 6. Release Billing Batch -> ReturnedToPM -> Re-release -> Mark Invoiced
        const rel1 = await httpJson(app, '/browse/releaseBillingBatch', {
            method: 'POST',
            body: JSON.stringify({
                projectId: 'P001',
                periodMonth: '2026-03',
                releasedById: 'R004',
                workLogIds: [wlId]
            })
        });
        assert.equal(rel1.status, 200);
        assert.equal(rel1.json.status, 'Released');
        assert.equal(Number(rel1.json.totalHours), 7.5);

        const wlReleased = await httpJson(app, `/browse/WorkLogs(${wlId})`);
        assert.equal(wlReleased.json.approvalStatus, 'Released');
        assert.equal(wlReleased.json.periodLocked, true);

        const returnRes = await httpJson(app, '/browse/updateBillingBatchStatus', {
            method: 'POST',
            body: JSON.stringify({
                batchId: rel1.json.ID,
                status: 'ReturnedToPM',
                reason: 'Need updated PO reference',
                actorId: 'R004'
            })
        });
        assert.equal(returnRes.status, 200);
        assert.equal(returnRes.json.status, 'ReturnedToPM');

        const wlReturned = await httpJson(app, `/browse/WorkLogs(${wlId})`);
        assert.equal(wlReturned.json.approvalStatus, 'PMApproved');
        assert.equal(wlReturned.json.periodLocked, false);

        const rel2 = await httpJson(app, '/browse/releaseBillingBatch', {
            method: 'POST',
            body: JSON.stringify({
                projectId: 'P001',
                periodMonth: '2026-03',
                releasedById: 'R004',
                workLogIds: [wlId]
            })
        });
        assert.equal(rel2.status, 200);

        const invRes = await httpJson(app, '/browse/updateBillingBatchStatus', {
            method: 'POST',
            body: JSON.stringify({
                batchId: rel2.json.ID,
                status: 'Invoiced',
                invoiceNumber: 'INV-2026-888',
                actorId: 'Finance'
            })
        });
        assert.equal(invRes.status, 200);
        assert.equal(invRes.json.status, 'Invoiced');
        assert.equal(invRes.json.invoiceNumber, 'INV-2026-888');

        const wlInvoiced = await httpJson(app, `/browse/WorkLogs(${wlId})`);
        assert.equal(wlInvoiced.json.approvalStatus, 'Invoiced');

        const blockedDeleteInvoiced = await httpJson(app, `/browse/WorkLogs(${wlId})`, { method: 'DELETE' });
        assert.equal(blockedDeleteInvoiced.status, 400);

        // 7. Missing Timesheet Check & Notifications + AuditLogs trail verified
        const missingRes = await httpJson(app, '/browse/runMissingTimesheetCheck', {
            method: 'POST',
            body: JSON.stringify({
                periodStart: '2026-04-06',
                periodEnd: '2026-04-12',
                minExpectedHours: 40,
                actorId: 'R004'
            })
        });
        assert.equal(missingRes.status, 200);
        assert.ok(missingRes.json.defaulterCount >= 1);

        const [auditRes, notifRes] = await Promise.all([
            httpJson(app, '/browse/AuditLogs'),
            httpJson(app, '/browse/NotificationLogs')
        ]);
        assert.ok(auditRes.json.value.some((a) => a.action === 'RELEASE'));
        assert.ok(auditRes.json.value.some((a) => a.action === 'INVOICE'));
        assert.ok(notifRes.json.value.some((n) => n.triggerType === 'TimesheetRejected'));
        assert.ok(notifRes.json.value.some((n) => n.triggerType === 'BillableReleased'));
        assert.ok(notifRes.json.value.some((n) => n.triggerType === 'DailyMissing'));
    });
});
