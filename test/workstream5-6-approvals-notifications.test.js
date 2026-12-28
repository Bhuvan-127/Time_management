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

describe('Workstreams 5 & 6 — Approvals, Delegations, Billing Batches, Period Locks, Defaulters & Notifications', () => {
    let app;
    let submittedTsId;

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

    it('supports Submit -> Low Hours Warning -> Recall untouched -> Resubmit -> Partial Reject -> Edit Rejected Line Only -> 2-Level PM then Module Manager Approval + Head Approval for Manager Work', async () => {
        // Consultant R001 saves 2 lines on P002 (UI5 / Fiori PM=R004, MM=R002) + P001 (ABAP PM=R004, MM=R002) in week 2026-04-20
        const saveRes = await reqAs(app, 'consultant', 'POST', '/browse/saveWeeklyGrid', {
            body: {
                employeeId: 'R001',
                weekStartDate: '2026-04-20',
                referenceDate: '2026-04-24',
                rowsJson: JSON.stringify([
                    {
                        projectId: 'P002',
                        moduleCode: 'UI5 / Fiori',
                        ticketCategory: 'CR',
                        ticketId: '80000000-0000-4000-8000-000000000004',
                        activityTypeCode: 'PROJECT_WORK',
                        isBillable: true,
                        days: [{ hours: 6, description: 'Fiori Launchpad tiles' }]
                    },
                    {
                        projectId: 'P001',
                        moduleCode: 'ABAP',
                        ticketCategory: 'Non-Ticket',
                        activityTypeCode: 'PROJECT_WORK',
                        isBillable: true,
                        days: [{ hours: 8, description: 'User exit optimization' }]
                    }
                ])
            }
        });
        assert.equal(saveRes.status, 200);

        // Submit (14h < 80% of 40h -> emits LOW_HOURS_WARNING + TS_SUBMITTED_DIGEST)
        const sub1 = await reqAs(app, 'consultant', 'POST', '/browse/submitTimesheet', {
            body: { employeeId: 'R001', weekStartDate: '2026-04-20', referenceDate: '2026-04-24' }
        });
        assert.equal(sub1.status, 200);
        const sub1Json = JSON.parse(sub1.json.value);
        assert.equal(sub1Json.status, 'Submitted');
        assert.equal(sub1Json.submittedLines, 2);
        submittedTsId = sub1Json.timesheetId;

        const notifsRes = await reqAs(app, 'consultant', 'GET', '/browse/NotificationLogs');
        assert.equal(notifsRes.status, 200);
        assert.ok(notifsRes.json.value.some((n) => n.notificationType === 'LOW_HOURS_WARNING' && n.recipient_ID === 'R001'));

        // Recall while untouched -> returns to Draft
        const recallOk = await reqAs(app, 'consultant', 'POST', '/browse/recallTimesheet', {
            body: { timesheetId: submittedTsId }
        });
        assert.equal(recallOk.status, 200);
        assert.equal(recallOk.json.status, 'Draft');

        // Re-submit
        const sub2 = await reqAs(app, 'consultant', 'POST', '/browse/submitTimesheet', {
            body: { timesheetId: submittedTsId, referenceDate: '2026-04-24' }
        });
        assert.equal(sub2.status, 200);

        // Self-approval & premature L2 bypass block: R001 tries to approve own task -> 403; PM R004 cannot bypass L1 Module Lead -> 403; BOTH L1 tasks go to Module Manager R002 first
        const tasksAll = await reqAs(app, 'dept_manager', 'GET', `/browse/ApprovalTasks?$filter=timesheet_ID eq ${submittedTsId} and status eq 'Pending'`);
        assert.equal(tasksAll.status, 200);
        const ui5Task = tasksAll.json.value.find((t) => t.moduleCode === 'UI5 / Fiori');
        const abapTask = tasksAll.json.value.find((t) => t.moduleCode === 'ABAP');
        assert.equal(ui5Task.approver_ID, 'R002');
        assert.equal(ui5Task.approverRole, 'ModuleManager');
        assert.equal(abapTask.approver_ID, 'R002');
        assert.equal(abapTask.approverRole, 'ModuleManager');

        const selfApproveAttempt = await reqAs(app, 'consultant', 'POST', '/browse/reviewApprovalTasks', {
            body: { taskIdsJson: JSON.stringify([ui5Task.ID]), decision: 'Approve' }
        });
        assert.equal(selfApproveAttempt.status, 403);

        const pmBypassAttempt = await reqAs(app, 'project_manager', 'POST', '/browse/reviewApprovalTasks', {
            body: { taskIdsJson: JSON.stringify([ui5Task.ID]), decision: 'Approve' }
        });
        assert.equal(pmBypassAttempt.status, 403, 'PM must not prematurely approve L1 Module Lead task');

        // Module Manager (R002) cannot overrideBillable at L1 -> 403
        const mmBillAttempt = await reqAs(app, 'module_manager', 'POST', '/browse/reviewApprovalTasks', {
            body: { taskIdsJson: JSON.stringify([abapTask.ID]), decision: 'Approve', overrideBillable: false }
        });
        assert.equal(mmBillAttempt.status, 403);

        // Module Manager (R002) approves ABAP line first -> becomes 'Module Lead approved' & advances to L2 Project Manager (R004)
        const mmApproveAbap = await reqAs(app, 'module_manager', 'POST', '/browse/reviewApprovalTasks', {
            body: { taskIdsJson: JSON.stringify([abapTask.ID]), decision: 'Approve', reason: 'Verified ABAP transport' }
        });
        assert.equal(mmApproveAbap.status, 200);

        // Cannot recall after Module Lead has acted
        const recallBlocked = await reqAs(app, 'consultant', 'POST', '/browse/recallTimesheet', {
            body: { timesheetId: submittedTsId }
        });
        assert.equal(recallBlocked.status, 400);

        // Module Manager (R002) checks Inbox, cannot reject UI5 line without reason (400), then rejects UI5 line with reason
        const inboxMm = await reqAs(app, 'module_manager', 'GET', "/browse/getApproverInbox(projectId='P002',moduleCode='__ALL__',category='__ALL__',employeeId='__ALL__',status='Pending')");
        assert.equal(inboxMm.status, 200);
        const inboxItems = JSON.parse(inboxMm.json.value);
        assert.ok(inboxItems.some((i) => i.taskId === ui5Task.ID));

        const rejectNoReason = await reqAs(app, 'module_manager', 'POST', '/browse/reviewApprovalTasks', {
            body: { taskIdsJson: JSON.stringify([ui5Task.ID]), decision: 'Reject', reason: '   ' }
        });
        assert.equal(rejectNoReason.status, 400);

        const rejectWithReason = await reqAs(app, 'module_manager', 'POST', '/browse/reviewApprovalTasks', {
            body: { taskIdsJson: JSON.stringify([ui5Task.ID]), decision: 'Reject', reason: 'Add Fiori app ID in description' }
        });
        assert.equal(rejectWithReason.status, 200);

        // Verify Timesheet is Partially Rejected & mandatory rejection email logged
        const tsAfterRej = await reqAs(app, 'dept_manager', 'GET', `/browse/Timesheets(${submittedTsId})`);
        assert.equal(tsAfterRej.json.status, 'Partially Rejected');
        const notifsRej = await reqAs(app, 'dept_manager', 'GET', "/browse/NotificationLogs?$filter=notificationType eq 'TS_REJECTED_NOTICE'");
        assert.ok(notifsRej.json.value.length >= 1);

        // Consultant fixes ONLY rejected UI5 line via weekly grid and resubmits -> ABAP line stays Module Lead approved!
        const fixRejected = await reqAs(app, 'consultant', 'POST', '/browse/saveWeeklyGrid', {
            body: {
                employeeId: 'R001',
                weekStartDate: '2026-04-20',
                referenceDate: '2026-04-24',
                rowsJson: JSON.stringify([{
                    projectId: 'P002',
                    moduleCode: 'UI5 / Fiori',
                    ticketCategory: 'CR',
                    ticketId: '80000000-0000-4000-8000-000000000004',
                    activityTypeCode: 'PROJECT_WORK',
                    isBillable: true,
                    days: [{ workLogId: ui5Task.workLog_ID, hours: 6, description: 'Fiori App F1823 Launchpad tile enhancement' }]
                }])
            }
        });
        assert.equal(fixRejected.status, 200);

        const resubRes = await reqAs(app, 'consultant', 'POST', '/browse/submitTimesheet', {
            body: { timesheetId: submittedTsId, referenceDate: '2026-04-24' }
        });
        assert.equal(resubRes.status, 200);
        const resubJson = JSON.parse(resubRes.json.value);
        assert.equal(resubJson.submittedLines, 1, 'Only rejected line should resubmit; Module Lead approved line stays untouched');

        // Module Manager (R002) approves resubmitted UI5 L1 with overrideHours = 7 -> advances to Level 2 (Project Manager R004)
        const pendingResub = await reqAs(app, 'dept_manager', 'GET', `/browse/ApprovalTasks?$filter=workLog_ID eq ${ui5Task.workLog_ID} and status eq 'Pending'`);
        const newL1Task = pendingResub.json.value[0];
        assert.equal(newL1Task.approver_ID, 'R002');
        assert.equal(newL1Task.approverRole, 'ModuleManager');
        const mmApproveL1 = await reqAs(app, 'module_manager', 'POST', '/browse/reviewApprovalTasks', {
            body: { taskIdsJson: JSON.stringify([newL1Task.ID]), decision: 'Approve', overrideHours: 7, reason: 'Includes 1h peer review' }
        });
        assert.equal(mmApproveL1.status, 200);

        const wlMid = await reqAs(app, 'dept_manager', 'GET', `/browse/WorkLogs(${ui5Task.workLog_ID})`);
        assert.equal(wlMid.json.approvalStatus, 'Module Lead approved');
        assert.equal(Number(wlMid.json.hours), 7);

        // Project Manager (R004) sees BOTH L2 tasks in Inbox and approves L2 -> 'Approved'
        const l2Tasks = await reqAs(app, 'dept_manager', 'GET', `/browse/ApprovalTasks?$filter=timesheet_ID eq ${submittedTsId} and status eq 'Pending' and approvalLevel eq 2`);
        assert.equal(l2Tasks.json.value.length, 2);
        assert.ok(l2Tasks.json.value.every((t) => t.approverRole === 'ProjectManager' && t.approver_ID === 'R004'));

        const inboxPmL2 = await reqAs(app, 'project_manager', 'GET', "/browse/getApproverInbox(projectId='__ALL__',moduleCode='__ALL__',category='__ALL__',employeeId='R001',status='Pending')");
        assert.equal(inboxPmL2.status, 200);
        const pmInboxItems = JSON.parse(inboxPmL2.json.value);
        assert.ok(l2Tasks.json.value.every((lt) => pmInboxItems.some((pi) => pi.taskId === lt.ID)));

        const pmApproveL2 = await reqAs(app, 'project_manager', 'POST', '/browse/reviewApprovalTasks', {
            body: { taskIdsJson: JSON.stringify(l2Tasks.json.value.map((t) => t.ID)), decision: 'Approve', reason: 'Project Manager final commercial sign-off' }
        });
        assert.equal(pmApproveL2.status, 200);

        const tsFinal = await reqAs(app, 'dept_manager', 'GET', `/browse/Timesheets(${submittedTsId})`);
        assert.equal(tsFinal.json.status, 'Approved');

        // Module Manager (R002) submits own work -> routes to Head (R005 dept_manager) & Head approves
        await reqAs(app, 'module_manager', 'POST', '/browse/saveWeeklyGrid', {
            body: {
                employeeId: 'R002',
                weekStartDate: '2026-05-11',
                referenceDate: '2026-05-15',
                rowsJson: JSON.stringify([{
                    projectId: 'P002',
                    moduleCode: 'UI5 / Fiori',
                    activityTypeCode: 'PROJECT_WORK',
                    isBillable: true,
                    days: [{ hours: 8, description: 'Fiori architecture review' }]
                }])
            }
        });
        const mmSub = await reqAs(app, 'module_manager', 'POST', '/browse/submitTimesheet', {
            body: { employeeId: 'R002', weekStartDate: '2026-05-11', referenceDate: '2026-05-15' }
        });
        assert.equal(mmSub.status, 200);
        const mmSubJson = JSON.parse(mmSub.json.value);
        const headTasks = await reqAs(app, 'dept_manager', 'GET', `/browse/ApprovalTasks?$filter=timesheet_ID eq ${mmSubJson.timesheetId} and status eq 'Pending'`);
        assert.equal(headTasks.json.value[0].approverRole, 'ResourceDeptManager');
        assert.equal(headTasks.json.value[0].approver_ID, 'R005');
        const headApp = await reqAs(app, 'dept_manager', 'POST', '/browse/reviewApprovalTasks', {
            body: { taskIdsJson: JSON.stringify([headTasks.json.value[0].ID]), decision: 'Approve', reason: 'Approved by Head' }
        });
        assert.equal(headApp.status, 200);
        const mmTsFinal = await reqAs(app, 'dept_manager', 'GET', `/browse/Timesheets(${mmSubJson.timesheetId})`);
        assert.equal(mmTsFinal.json.status, 'Approved');

        // Project Manager (R004) submits own work -> routes to Head (R005 dept_manager) so PM cannot self-approve
        await reqAs(app, 'project_manager', 'POST', '/browse/saveWeeklyGrid', {
            body: {
                employeeId: 'R004',
                weekStartDate: '2026-05-11',
                referenceDate: '2026-05-15',
                rowsJson: JSON.stringify([{
                    projectId: 'P001',
                    moduleCode: 'Project Manager',
                    activityTypeCode: 'PROJECT_WORK',
                    isBillable: true,
                    days: [{ hours: 4, description: 'SteerCo governance deck' }]
                }])
            }
        });
        const pmSub = await reqAs(app, 'project_manager', 'POST', '/browse/submitTimesheet', {
            body: { employeeId: 'R004', weekStartDate: '2026-05-11', referenceDate: '2026-05-15' }
        });
        assert.equal(pmSub.status, 200);
        const pmSubJson = JSON.parse(pmSub.json.value);
        const pmHeadTasks = await reqAs(app, 'dept_manager', 'GET', `/browse/ApprovalTasks?$filter=timesheet_ID eq ${pmSubJson.timesheetId} and status eq 'Pending'`);
        assert.equal(pmHeadTasks.json.value[0].approverRole, 'ResourceDeptManager');
        assert.equal(pmHeadTasks.json.value[0].approver_ID, 'R005');
        const pmHeadApp = await reqAs(app, 'dept_manager', 'POST', '/browse/reviewApprovalTasks', {
            body: { taskIdsJson: JSON.stringify([pmHeadTasks.json.value[0].ID]), decision: 'Approve', reason: 'PM timesheet approved by Head' }
        });
        assert.equal(pmHeadApp.status, 200);
        const pmTsFinal = await reqAs(app, 'dept_manager', 'GET', `/browse/Timesheets(${pmSubJson.timesheetId})`);
        assert.equal(pmTsFinal.json.status, 'Approved');
    });

    it('supports ApproverDelegations, Billing Batch Release -> Reverse -> Release -> PMO Invoice & Return', async () => {
        // Create active delegation from R004 -> R005 (dept_manager)
        const delCreate = await reqAs(app, 'project_manager', 'POST', '/browse/ApproverDelegations', {
            body: {
                delegator_ID: 'R004',
                delegate_ID: 'R005',
                startDate: dayOffsetIso(-5),
                endDate: dayOffsetIso(10),
                active: true,
                reason: 'Conference travel'
            }
        });
        assert.equal(delCreate.status, 201);

        // R001 logs & submits another week (2026-03-23 on P001 ABAP -> L1 goes to Module Manager R002 -> L2 goes to PM R004 -> delegated to R005)
        const saveW = await reqAs(app, 'consultant', 'POST', '/browse/saveWeeklyGrid', {
            body: {
                employeeId: 'R001',
                weekStartDate: '2026-03-23',
                referenceDate: '2026-03-27',
                rowsJson: JSON.stringify([{
                    projectId: 'P001',
                    moduleCode: 'ABAP',
                    activityTypeCode: 'PROJECT_WORK',
                    isBillable: true,
                    days: [{ hours: 8, description: 'BAdI implementation' }]
                }])
            }
        });
        assert.equal(saveW.status, 200);
        const subW = await reqAs(app, 'consultant', 'POST', '/browse/submitTimesheet', {
            body: { employeeId: 'R001', weekStartDate: '2026-03-23', referenceDate: '2026-03-27' }
        });
        assert.equal(subW.status, 200);
        const subWJson = JSON.parse(subW.json.value);

        // Module Manager R002 approves L1 -> advances to L2 Project Manager (R004), delegated to R005
        const wL1Tasks = await reqAs(app, 'dept_manager', 'GET', `/browse/ApprovalTasks?$filter=timesheet_ID eq ${subWJson.timesheetId} and status eq 'Pending' and approvalLevel eq 1`);
        assert.equal(wL1Tasks.json.value.length, 1);
        assert.equal(wL1Tasks.json.value[0].approverRole, 'ModuleManager');
        const mmL1W = await reqAs(app, 'module_manager', 'POST', '/browse/reviewApprovalTasks', {
            body: { taskIdsJson: JSON.stringify([wL1Tasks.json.value[0].ID]), decision: 'Approve', reason: 'Approved L1 by Module Manager' }
        });
        assert.equal(mmL1W.status, 200);

        // Delegate R005 (dept_manager) sees L2 task in inbox & approves -> finalized 'Approved'
        const delInbox = await reqAs(app, 'dept_manager', 'GET', "/browse/getApproverInbox(projectId='P001',moduleCode='__ALL__',category='__ALL__',employeeId='__ALL__',status='Pending')");
        assert.equal(delInbox.status, 200);
        const delItems = JSON.parse(delInbox.json.value);
        const delTask = delItems.find((t) => t.timesheetId === subWJson.timesheetId);
        assert.ok(delTask, 'Delegate R005 should receive R004 L2 approval task in Inbox');
        assert.equal(delTask.approvalLevel, 2);
        assert.equal(delTask.approverRole, 'ProjectManager');

        const delApprove = await reqAs(app, 'dept_manager', 'POST', '/browse/reviewApprovalTasks', {
            body: { taskIdsJson: JSON.stringify([delTask.taskId]), decision: 'Approve', reason: 'Approved L2 as active delegate for PM' }
        });
        assert.equal(delApprove.status, 200);

        const wTsDone = await reqAs(app, 'dept_manager', 'GET', `/browse/Timesheets(${subWJson.timesheetId})`);
        assert.equal(wTsDone.json.status, 'Approved');

        // Billing Batch: Consultant blocked (403); blocked on P003 if pending entry exists without overrideReason (400)
        const consRelease = await reqAs(app, 'consultant', 'POST', '/browse/releaseBillingBatch', {
            body: { projectId: 'P001', periodStart: '2026-03-16', periodEnd: '2026-03-31' }
        });
        assert.equal(consRelease.status, 403);

        // P003 has R005 (Approved) and R003 (Submitted) -> Head blocked without overrideReason
        const pendBlock = await reqAs(app, 'dept_manager', 'POST', '/browse/releaseBillingBatch', {
            body: { projectId: 'P003', periodStart: '2026-05-01', periodEnd: '2026-05-31' }
        });
        assert.equal(pendBlock.status, 400);
        assert.match(pendBlock.text, /pending approval/i);

        // Release P001 March 16..31 (003 = 36.5h + newly approved 8h = 44.5h)
        const rel1 = await reqAs(app, 'project_manager', 'POST', '/browse/releaseBillingBatch', {
            body: { projectId: 'P001', periodStart: '2026-03-16', periodEnd: '2026-03-31' }
        });
        assert.equal(rel1.status, 200);
        assert.equal(rel1.json.status, 'Released');
        assert.equal(Number(rel1.json.totalHours), 44.5);
        assert.ok(rel1.json.ticketNos && rel1.json.ticketNos.includes('PRB10458'));
        assert.ok(rel1.json.ticketIdsJson && rel1.json.ticketIdsJson.includes('80000000-0000-4000-8000-000000000002'));

        // Reverse Batch -> reverts WorkLogs back to Approved
        const rev1 = await reqAs(app, 'project_manager', 'POST', '/browse/reverseBillingBatch', {
            body: { batchId: rel1.json.ID, reason: 'Client requested split invoice by module' }
        });
        assert.equal(rev1.status, 200);
        assert.equal(rev1.json.status, 'Reversed');

        // Re-release and have PMO mark Invoiced -> locks WorkLogs against edits
        const rel2 = await reqAs(app, 'project_manager', 'POST', '/browse/releaseBillingBatch', {
            body: { projectId: 'P001', periodStart: '2026-03-16', periodEnd: '2026-03-31' }
        });
        assert.equal(rel2.status, 200);

        const invRes = await reqAs(app, 'pmo_finance', 'POST', '/browse/markBatchInvoiced', {
            body: { batchIdsJson: JSON.stringify([rel2.json.ID]), invoiceNumber: 'INV-ACME-2026-99', invoiceDate: '2026-04-02' }
        });
        assert.equal(invRes.status, 200);
        const invBatchCheck = await reqAs(app, 'pmo_finance', 'GET', `/browse/BillingBatches(${rel2.json.ID})`);
        assert.equal(invBatchCheck.json.status, 'Invoiced');
        assert.equal(invBatchCheck.json.invoiceNumber, 'INV-ACME-2026-99');

        // Mutating an Invoiced WorkLog (003) fails 400
        const lockWlEdit = await reqAs(app, 'dept_manager', 'PATCH', '/browse/WorkLogs(70000000-0000-4000-8000-000000000003)', {
            body: { hours: 10 }
        });
        assert.equal(lockWlEdit.status, 400);
        assert.match(lockWlEdit.text, /Invoiced.*locked/i);

        // PMO returns seeded Released batch BB000000-...-002 to PM
        const retRes = await reqAs(app, 'pmo_finance', 'POST', '/browse/returnBillingBatch', {
            body: { batchId: 'BB000000-0000-4000-8000-000000000002', reason: 'Missing PO reference on batch' }
        });
        assert.equal(retRes.status, 200);
        assert.equal(retRes.json.status, 'Returned to PM');
    });

    it('runs Workstream 6 Defaulters, SLA Escalation Reminder Job, Expiring Assignment Alert, Shutdown Pause & markNotificationRead', async () => {
        // Defaulters check for week 2026-05-04: R001/R002 have Draft/Missing -> Defaulter; R005 Approved -> not Defaulter
        const defRes = await reqAs(app, 'dept_manager', 'GET', "/browse/getDefaulters(periodStart=2026-05-04,periodEnd=2026-05-10,projectId='__ALL__',departmentId='__ALL__')");
        assert.equal(defRes.status, 200);
        const defs = JSON.parse(defRes.json.value);
        const r005Def = defs.find((d) => d.resourceId === 'R005');
        const r002Def = defs.find((d) => d.resourceId === 'R002');
        assert.equal(r005Def.isDefaulter, false);
        assert.equal(r002Def.isDefaulter, true);
        assert.equal(r002Def.expectedHours, 32, 'Leave day 2026-05-08 must reduce R002 expected hours from 40 to 32');

        // Insert an overdue Pending ApprovalTask (due 2026-04-10, checked at referenceDate 2026-04-20) to test SLA escalation to Head (R005)
        const overdueRes = await reqAs(app, 'dept_manager', 'POST', '/browse/ApprovalTasks', {
            body: {
                project_ID: 'P003',
                moduleCode: 'SD',
                employee_ID: 'R003',
                approvalLevel: 1,
                approverRole: 'ModuleManager',
                approver_ID: 'R002',
                status: 'Pending',
                dueAt: '2026-04-10T09:00:00Z',
                createdAt: '2026-04-07T09:00:00Z'
            }
        });
        assert.equal(overdueRes.status, 201);

        const jobRes = await reqAs(app, 'dept_manager', 'POST', '/browse/runReminderJob', {
            body: { referenceDate: '2026-04-20', periodStart: '2026-04-20' }
        });
        assert.equal(jobRes.status, 200);
        const jobJson = JSON.parse(jobRes.json.value);
        assert.equal(jobJson.paused, false);
        assert.ok(jobJson.sentCount >= 1);
        assert.ok(jobJson.escalatedCount >= 1, 'Overdue task must escalate and increment escalatedCount');

        const checkEsc = await reqAs(app, 'dept_manager', 'GET', `/browse/ApprovalTasks(${overdueRes.json.ID})`);
        assert.equal(checkEsc.json.status, 'Escalated');

        // Shutdown pause suppresses reminders
        await reqAs(app, 'dept_manager', 'PATCH', "/browse/AdminConfigs('shutdownPauseActive')", { body: { value: 'true' } });
        const pausedRes = await reqAs(app, 'dept_manager', 'POST', '/browse/runReminderJob', {
            body: { referenceDate: '2026-04-20', periodStart: '2026-04-20' }
        });
        const pausedJson = JSON.parse(pausedRes.json.value);
        assert.equal(pausedJson.paused, true);
        assert.equal(pausedJson.sentCount, 0);
        await reqAs(app, 'dept_manager', 'PATCH', "/browse/AdminConfigs('shutdownPauseActive')", { body: { value: 'false' } });

        // Mark notification read
        const markRead = await reqAs(app, 'project_manager', 'POST', '/browse/markNotificationRead', {
            body: { notificationId: 'NL000000-0000-4000-8000-000000000001' }
        });
        assert.equal(markRead.status, 200);
        assert.equal(markRead.json.isRead, true);
    });
});
