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

describe('Workstream 4 — Weekly Grid, Copy Week, Favorites, Holiday/Leave Context & All 10 Validation Rules', () => {
    let app;
    let suppTicketId;

    before(async () => {
        cds.root = PROJECT_ROOT;
        app = express();
        app.listen = () => ({ address: () => ({ port: 0 }), close: (cb) => cb && cb() });
        const customServer = require(path.join(PROJECT_ROOT, 'srv', 'server.js'));
        await customServer({ app, in_memory: true });

        // Dynamic date-safe project & allocation for today/backdating/future tests
        const pDyn = await reqAs(app, 'dept_manager', 'POST', '/browse/Projects', {
            body: {
                ID: 'P_W4_DYN',
                name: 'Dynamic Validation Verification Project',
                projectType: 'External Customer',
                engagementModel: 'T&M',
                owningDepartment_ID: 'DEPT_DEL',
                projectManager_ID: 'R004',
                deliveryHead_ID: 'R004',
                workingCalendar_ID: 'CAL_US',
                startDate: dayOffsetIso(-90),
                endDate: dayOffsetIso(60),
                status: 'Active',
                ticketMandatory: false,
                budget: 50000
            }
        });
        assert.equal(pDyn.status, 201);

        const modDyn = await reqAs(app, 'dept_manager', 'POST', '/browse/ProjectModules', {
            body: {
                project_ID: 'P_W4_DYN',
                moduleCode: 'ABAP',
                moduleName: 'ABAP Enhancement',
                moduleLead_ID: 'R002',
                budgetedHours: 320,
                isBillable: true
            }
        });
        assert.equal(modDyn.status, 201);

        const allocDyn = await reqAs(app, 'dept_manager', 'POST', '/browse/Allocations', {
            body: {
                project_ID: 'P_W4_DYN',
                moduleCode: 'ABAP',
                resource_ID: 'R001',
                role: 'ABAP',
                allocationPct: 50,
                hours: 120,
                startDate: dayOffsetIso(-90),
                endDate: dayOffsetIso(60)
            }
        });
        assert.equal(allocDyn.status, 201);

        // Support project enforcing ticketMandatory = true with current dates
        const pSupp = await reqAs(app, 'dept_manager', 'POST', '/browse/Projects', {
            body: {
                ID: 'P_W4_SUPP',
                name: 'Dynamic AMS Mandatory Ticket Project',
                projectType: 'Support / AMS',
                engagementModel: 'AMS / Managed Services',
                owningDepartment_ID: 'DEPT_AMS',
                projectManager_ID: 'R004',
                deliveryHead_ID: 'R004',
                workingCalendar_ID: 'CAL_US',
                startDate: dayOffsetIso(-90),
                endDate: dayOffsetIso(60),
                status: 'Active',
                ticketMandatory: true,
                budget: 40000
            }
        });
        assert.equal(pSupp.status, 201);

        const allocSupp = await reqAs(app, 'dept_manager', 'POST', '/browse/Allocations', {
            body: {
                project_ID: 'P_W4_SUPP',
                moduleCode: 'SD',
                resource_ID: 'R001',
                role: 'SD',
                allocationPct: 25,
                hours: 60,
                startDate: dayOffsetIso(-90),
                endDate: dayOffsetIso(60)
            }
        });
        assert.equal(allocSupp.status, 201);

        const tk = await reqAs(app, 'dept_manager', 'POST', '/browse/Tickets', {
            body: {
                project_ID: 'P_W4_SUPP',
                category: 'Incident',
                module: 'SD',
                ticketNo: 'INC99001',
                description: 'Billing doc pricing issue',
                priority: 'High',
                status: 'In Progress',
                dashboardStatus: 'In Progress',
                createdDate: dayOffsetIso(-5),
                resource_ID: 'R001'
            }
        });
        assert.equal(tk.status, 201);
        suppTicketId = tk.json.ID;
    });

    after(async () => {
        await cds.emit('shutdown');
        if (cds.db && typeof cds.db.disconnect === 'function') {
            await cds.db.disconnect();
        }
    });

    it('loads weekly grid with Mon-Sun headers, activity types, favorites, and reduces expected hours on Leave days', async () => {
        // R002 has Approved Sick Leave on 2026-05-08 -> 32h expected (Mon-Thu 8h, Fri 0h, Sat/Sun 0h)
        const res = await reqAs(app, 'module_manager', 'GET', "/browse/getWeeklyGrid(employeeId='R002',weekStartDate=2026-05-04)");
        assert.equal(res.status, 200);
        const grid = JSON.parse(res.json.value);
        assert.equal(grid.weekStart, '2026-05-04');
        assert.equal(grid.weekEnd, '2026-05-10');
        assert.equal(grid.dayHeaders.length, 7);
        assert.equal(grid.expectedTotal, 32);

        const fri = grid.dayHeaders.find((d) => d.date === '2026-05-08');
        assert.equal(fri.isLeave, true);
        assert.equal(fri.expectedHours, 0);
        assert.equal(grid.dayHeaders[5].isOffDay, true);
        assert.equal(grid.dayHeaders[6].isOffDay, true);
        assert.ok(grid.activityTypes.some((a) => a.code === 'KT' && a.ticketOptional === true));
        assert.ok(grid.activityTypes.some((a) => a.code === 'LEAVE' && a.isLeave === true));

        // Add Holiday on P002 calendar for 2026-04-22 & confirm expected hours reduction in getWeeklyGrid
        await reqAs(app, 'dept_manager', 'PATCH', "/browse/HolidayCalendars('CAL_US')", {
            body: {
                holidaysJson: JSON.stringify([
                    { date: '2026-01-01', name: 'New Year' },
                    { date: '2026-04-22', name: 'Practice Summit Day' }
                ])
            }
        });
        const holGridRes = await reqAs(app, 'consultant', 'GET', "/browse/getWeeklyGrid(employeeId='R001',weekStartDate=2026-04-20)");
        assert.equal(holGridRes.status, 200);
        const holGrid = JSON.parse(holGridRes.json.value);
        const wed = holGrid.dayHeaders.find((d) => d.date === '2026-04-22');
        assert.equal(wed.isHoliday, true);
        assert.equal(wed.expectedHours, 0);
        assert.equal(holGrid.expectedTotal, 32);
    });

    it('saves weekly grid rows with category extra fields + attachments, copies previous week, and manages favorites', async () => {
        const rows = [
            {
                projectId: 'P002',
                moduleCode: 'BTP / CAPM',
                ticketCategory: 'CR',
                ticketId: '80000000-0000-4000-8000-000000000003',
                activityTypeCode: 'PROJECT_WORK',
                isBillable: true,
                description: 'CAPM Fiori weekly timesheet extension',
                changeType: 'Enhancement',
                effortPhase: 'Build',
                attachmentsJson: JSON.stringify([{ fileName: 'spec-review.pdf', url: 'https://files.example/spec.pdf' }]),
                days: [
                    { hours: 8, startTime: '09:00', endTime: '17:00', ticketAction: 'Developed grid save handler' },
                    { hours: 8, startTime: '09:00', endTime: '17:00' },
                    { hours: 0 },
                    { hours: 8, startTime: '09:00', endTime: '17:00' },
                    { hours: 0 },
                    { hours: 0 },
                    { hours: 0 }
                ]
            },
            {
                projectId: '',
                moduleCode: '',
                ticketCategory: 'Non-Ticket',
                activityTypeCode: 'MEETINGS',
                isBillable: false,
                nonBillableType: 'Internal',
                description: 'Weekly architecture sync',
                days: [
                    { hours: 1 },
                    { hours: 0 },
                    { hours: 0 },
                    { hours: 0 },
                    { hours: 0 },
                    { hours: 0 },
                    { hours: 0 }
                ]
            }
        ];

        // Save week 2026-04-20 using referenceDate within same week
        const saveRes = await reqAs(app, 'consultant', 'POST', '/browse/saveWeeklyGrid', {
            body: {
                employeeId: 'R001',
                weekStartDate: '2026-04-20',
                rowsJson: JSON.stringify(rows),
                referenceDate: '2026-04-24'
            }
        });
        assert.equal(saveRes.status, 200);
        const saved = JSON.parse(saveRes.json.value);
        assert.equal(saved.loggedTotal, 25);
        assert.equal(saved.rows.length, 2);
        assert.ok(saved.warnings.some((w) => /exceed allocated capacity/i.test(w)), 'Should warn when 24h > 20h (50% allocation)');

        // Copy week 2026-04-20 -> 2026-04-27
        const copyRes = await reqAs(app, 'consultant', 'POST', '/browse/copyPreviousWeek', {
            body: {
                employeeId: 'R001',
                targetWeekStart: '2026-04-27',
                referenceDate: '2026-04-30'
            }
        });
        assert.equal(copyRes.status, 200);
        const copied = JSON.parse(copyRes.json.value);
        assert.equal(copied.weekStart, '2026-04-27');
        assert.equal(copied.loggedTotal, 25);
        assert.equal(copied.rows.length, 2);

        // Favorites CRUD
        const addFav = await reqAs(app, 'consultant', 'POST', '/browse/FavoriteTickets', {
            body: {
                resource_ID: 'R001',
                project_ID: 'P002',
                ticket_ID: '80000000-0000-4000-8000-000000000004',
                moduleCode: 'UI5 / Fiori',
                activityCode: 'PROJECT_WORK'
            }
        });
        assert.equal(addFav.status, 201);
        const delFav = await reqAs(app, 'consultant', 'DELETE', `/browse/FavoriteTickets(${addFav.json.ID})`);
        assert.equal(delFav.status, 204);
    });

    it('enforces Sec 4.4 Rules 1, 2, 3, 4, 5 (Assignment, Daily Cap >24h, Allocation Warning, Back-dating + Unlock, Future Date)', async () => {
        // Rule 1a: R001 has no assignment on P003 -> blocked
        const noAlloc = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P003',
                employee_ID: 'R001',
                module: 'Basis / Security',
                activityType_code: 'PROJECT_WORK',
                isBillable: true,
                date: '2026-05-05',
                hours: 4,
                description: 'Unauthorized project entry'
            }
        });
        assert.equal(noAlloc.status, 400);
        assert.match(noAlloc.text, /no active assignment/i);

        // Rule 1b: Outside assignment startDate/endDate -> blocked (using saveWeeklyGrid referenceDate)
        const outsideDates = await reqAs(app, 'consultant', 'POST', '/browse/saveWeeklyGrid', {
            body: {
                employeeId: 'R001',
                weekStartDate: '2026-02-02',
                referenceDate: '2026-02-05',
                rowsJson: JSON.stringify([{
                    projectId: 'P001',
                    moduleCode: 'ABAP',
                    activityTypeCode: 'PROJECT_WORK',
                    isBillable: true,
                    days: [{ hours: 4 }]
                }])
            }
        });
        assert.equal(outsideDates.status, 400);
        assert.match(outsideDates.text, /outside active assignment dates|locked/i);

        // Rule 1c: Home project entry succeeds without project allocation
        const homeEntry = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_HOME',
                employee_ID: 'R001',
                activityType_code: 'TRAINING',
                isBillable: false,
                date: dayOffsetIso(-1),
                hours: 2,
                description: 'Home department SAP BTP certification prep'
            }
        });
        assert.equal(homeEntry.status, 201);

        // Rule 2: Daily Cap -> 10h succeeds with overtimeHours=2, >24h rejected
        const otDay = dayOffsetIso(0);
        const otOk = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_DYN',
                employee_ID: 'R001',
                module: 'ABAP',
                activityType_code: 'PROJECT_WORK',
                isBillable: true,
                date: otDay,
                hours: 10,
                description: 'Go-live cutover support'
            }
        });
        assert.equal(otOk.status, 201);
        assert.equal(Number(otOk.json.overtimeHours), 2);

        const over24 = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_DYN',
                employee_ID: 'R001',
                module: 'ABAP',
                activityType_code: 'PROJECT_WORK',
                isBillable: true,
                date: otDay,
                hours: 15,
                description: 'Exceeds 24h combined day cap'
            }
        });
        assert.equal(over24.status, 400);
        assert.match(over24.text, /exceeds the maximum allowed 24 hours/i);

        // Rule 4: Back-dating >14 days blocked until PM approves UnlockRequest; self-approve is 403
        const oldDate = dayOffsetIso(-20);
        const backdateFail = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_DYN',
                employee_ID: 'R001',
                module: 'ABAP',
                activityType_code: 'PROJECT_WORK',
                isBillable: true,
                date: oldDate,
                hours: 4,
                description: 'Late logged work'
            }
        });
        assert.equal(backdateFail.status, 400);
        assert.match(backdateFail.text, /back-dating window/i);

        const unlockReq = await reqAs(app, 'consultant', 'POST', '/browse/requestUnlock', {
            body: {
                employeeId: 'R001',
                projectId: 'P_W4_DYN',
                periodStart: oldDate,
                periodEnd: oldDate,
                reason: 'Forgot to submit before client workshop travel'
            }
        });
        assert.equal(unlockReq.status, 200);
        assert.equal(unlockReq.json.status, 'Pending');

        // Self-unlock by consultant denied (403)
        const selfUnlock = await reqAs(app, 'consultant', 'POST', '/browse/approveUnlock', {
            body: { unlockRequestId: unlockReq.json.ID, approve: true, comment: 'Self' }
        });
        assert.equal(selfUnlock.status, 403);

        // PM (R004) approves unlock
        const pmUnlock = await reqAs(app, 'project_manager', 'POST', '/browse/approveUnlock', {
            body: { unlockRequestId: unlockReq.json.ID, approve: true, comment: 'Approved one-time backdate' }
        });
        assert.equal(pmUnlock.status, 200);
        assert.equal(pmUnlock.json.status, 'Approved');

        // Retry oldDate -> 201 Created with unlock tracking metadata!
        const backdateOk = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_DYN',
                employee_ID: 'R001',
                module: 'ABAP',
                activityType_code: 'PROJECT_WORK',
                isBillable: true,
                date: oldDate,
                hours: 4,
                description: 'Late logged work after PM unlock'
            }
        });
        assert.equal(backdateOk.status, 201);
        assert.equal(backdateOk.json.unlockedBy, 'R004');

        // Rule 5: Future date blocked for PROJECT_WORK, allowed for LEAVE
        const futureDate = dayOffsetIso(6);
        const futWork = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_DYN',
                employee_ID: 'R001',
                module: 'ABAP',
                activityType_code: 'PROJECT_WORK',
                isBillable: true,
                date: futureDate,
                hours: 8,
                description: 'Future project work not allowed'
            }
        });
        assert.equal(futWork.status, 400);
        assert.match(futWork.text, /Future date/i);

        const futLeave = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                employee_ID: 'R001',
                activityType_code: 'LEAVE',
                isBillable: false,
                nonBillableType: 'Leave',
                date: futureDate,
                hours: 8,
                description: 'Planned future annual leave'
            }
        });
        assert.equal(futLeave.status, 201);
    });

    it('enforces Sec 4.4 Rules 6, 7, 8, 10 & Midnight Shift (Closed ticket grace, Mandatory ticket, Duplicate warning, Granularity, Period Lock)', async () => {
        // Rule 6: Closed ticket within 3 days allowed vs >3 days blocked
        const tkGraceOk = await reqAs(app, 'dept_manager', 'POST', '/browse/Tickets', {
            body: {
                project_ID: 'P_W4_SUPP',
                category: 'Incident',
                module: 'SD',
                ticketNo: 'INC99002',
                description: 'Closed within 2 days',
                status: 'Closed',
                dashboardStatus: 'Closed',
                createdDate: dayOffsetIso(-5),
                resolvedDate: dayOffsetIso(-2),
                resource_ID: 'R001'
            }
        });
        const tkGraceExp = await reqAs(app, 'dept_manager', 'POST', '/browse/Tickets', {
            body: {
                project_ID: 'P_W4_SUPP',
                category: 'Event',
                module: 'SD',
                ticketNo: 'EVT99003',
                description: 'Closed 6 days ago',
                status: 'Closed',
                dashboardStatus: 'Closed',
                createdDate: dayOffsetIso(-10),
                resolvedDate: dayOffsetIso(-6),
                resource_ID: 'R001'
            }
        });
        assert.equal(tkGraceOk.status, 201);
        assert.equal(tkGraceExp.status, 201);

        const okGraceEntry = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_SUPP',
                ticket_ID: tkGraceOk.json.ID,
                employee_ID: 'R001',
                module: 'SD',
                activityType_code: 'PROJECT_WORK',
                ticketCategory: 'Incident',
                slaClockStatus: 'Met',
                resolutionCode: 'Config Fixed',
                rootCauseFlag: false,
                isBillable: true,
                date: dayOffsetIso(-1),
                hours: 2,
                description: 'Post-closure documentation within 3d grace'
            }
        });
        assert.equal(okGraceEntry.status, 201);

        const expGraceEntry = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_SUPP',
                ticket_ID: tkGraceExp.json.ID,
                employee_ID: 'R001',
                module: 'SD',
                activityType_code: 'PROJECT_WORK',
                ticketCategory: 'Event',
                isBillable: true,
                date: dayOffsetIso(0),
                hours: 2,
                description: 'Should fail after 3d grace period'
            }
        });
        assert.equal(expGraceEntry.status, 400);
        assert.match(expGraceEntry.text, /grace period expired/i);

        // Rule 7: Support project requires ticket unless ticketOptional activity (KT)
        const missTicket = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_SUPP',
                employee_ID: 'R001',
                module: 'SD',
                activityType_code: 'PROJECT_WORK',
                isBillable: true,
                date: dayOffsetIso(-1),
                hours: 2,
                description: 'Missing mandatory ticket'
            }
        });
        assert.equal(missTicket.status, 400);
        assert.match(missTicket.text, /ticket reference is mandatory/i);

        const ktNoTicket = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_SUPP',
                employee_ID: 'R001',
                module: 'SD',
                activityType_code: 'KT',
                isBillable: true,
                date: dayOffsetIso(-1),
                hours: 1.5,
                description: 'KT handover without ticket'
            }
        });
        assert.equal(ktNoTicket.status, 201);

        // Rule 8: Duplicate detection via validateTimesheet
        const dup1 = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_SUPP',
                ticket_ID: suppTicketId,
                employee_ID: 'R001',
                module: 'SD',
                activityType_code: 'PROJECT_WORK',
                ticketCategory: 'Incident',
                isBillable: true,
                date: dayOffsetIso(-2),
                hours: 2,
                description: 'First ticket entry'
            }
        });
        const dup2 = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_SUPP',
                ticket_ID: suppTicketId,
                employee_ID: 'R001',
                module: 'SD',
                activityType_code: 'PROJECT_WORK',
                ticketCategory: 'Incident',
                isBillable: true,
                date: dayOffsetIso(-2),
                hours: 1,
                description: 'Duplicate ticket entry on same date'
            }
        });
        assert.equal(dup1.status, 201);
        assert.equal(dup2.status, 201);

        const valDup = await reqAs(app, 'consultant', 'POST', '/browse/validateTimesheet', {
            body: { employeeId: 'R001', weekStartDate: dayOffsetIso(-2), referenceDate: dayOffsetIso(0) }
        });
        assert.equal(valDup.status, 200);
        const valJson = JSON.parse(valDup.json.value);
        assert.ok(valJson.warnings.some((w) => /Duplicate warning/i.test(w)), 'Expected duplicate entry warning');

        // Rule 10a: Granularity 0.25 enforcement
        const badGran = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_DYN',
                employee_ID: 'R001',
                module: 'ABAP',
                activityType_code: 'PROJECT_WORK',
                isBillable: true,
                date: dayOffsetIso(-3),
                hours: 1.1,
                description: 'Bad granularity'
            }
        });
        assert.equal(badGran.status, 400);
        assert.match(badGran.text, /increments of 0\.25/i);

        // Rule 10b: Period Lock Closed for Entry & Closed Project protection
        const pLockFail = await reqAs(app, 'consultant', 'POST', '/browse/setPeriodLock', {
            body: { periodMonth: '2026-01', status: 'Closed for Entry', cutoffDate: '2026-02-01', reason: 'Unauthorized' }
        });
        assert.equal(pLockFail.status, 403);

        const lockSet = await reqAs(app, 'pmo_finance', 'POST', '/browse/setPeriodLock', {
            body: { periodMonth: '2026-01', status: 'Closed for Entry', cutoffDate: '2026-02-01', reason: 'Month-end close' }
        });
        assert.equal(lockSet.status, 200);
        assert.equal(lockSet.json.status, 'Closed for Entry');

        const lockedEntry = await reqAs(app, 'consultant', 'POST', '/browse/saveWeeklyGrid', {
            body: {
                employeeId: 'R001',
                weekStartDate: '2026-01-12',
                referenceDate: '2026-01-15',
                rowsJson: JSON.stringify([{
                    projectId: 'P_HOME',
                    activityTypeCode: 'TRAINING',
                    isBillable: false,
                    days: [{ hours: 4 }]
                }])
            }
        });
        assert.equal(lockedEntry.status, 400);
        assert.match(lockedEntry.text, /Period 2026-01 is locked/i);

        // Closed project blocks time entries
        await reqAs(app, 'dept_manager', 'PATCH', "/browse/Projects('P_W4_DYN')", { body: { status: 'Closed' } });
        const closedProjEntry = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_DYN',
                employee_ID: 'R001',
                module: 'ABAP',
                activityType_code: 'PROJECT_WORK',
                isBillable: true,
                date: dayOffsetIso(-3),
                hours: 4,
                description: 'Attempt on closed project'
            }
        });
        assert.equal(closedProjEntry.status, 400);
        assert.match(closedProjEntry.text, /Closed/i);
        await reqAs(app, 'dept_manager', 'PATCH', "/browse/Projects('P_W4_DYN')", { body: { status: 'Active' } });

        // Midnight shift rule test (Shift 24/7 crossesMidnight=true + Shift End Date)
        const p247 = await reqAs(app, 'dept_manager', 'POST', '/browse/Projects', {
            body: {
                ID: 'P_W4_247',
                name: '24x7 Global Monitoring',
                owningDepartment_ID: 'DEPT_AMS',
                projectManager_ID: 'R004',
                workingCalendar_ID: 'CAL_SG',
                startDate: dayOffsetIso(-30),
                endDate: dayOffsetIso(30),
                status: 'Active',
                midnightRule: 'Shift End Date'
            }
        });
        assert.equal(p247.status, 201);
        const a247 = await reqAs(app, 'dept_manager', 'POST', '/browse/Allocations', {
            body: {
                project_ID: 'P_W4_247',
                moduleCode: 'Basis / Security',
                resource_ID: 'R005',
                role: 'Basis / Security',
                allocationPct: 25,
                shift_code: '24/7',
                startDate: dayOffsetIso(-30),
                endDate: dayOffsetIso(30)
            }
        });
        assert.equal(a247.status, 201);
        const midnightSave = await reqAs(app, 'dept_manager', 'POST', '/browse/saveWeeklyGrid', {
            body: {
                employeeId: 'R005',
                weekStartDate: dayOffsetIso(-7),
                referenceDate: dayOffsetIso(0),
                rowsJson: JSON.stringify([{
                    projectId: 'P_W4_247',
                    moduleCode: 'Basis / Security',
                    activityTypeCode: 'PROJECT_WORK',
                    isBillable: true,
                    days: [{ hours: 8, startTime: '22:00', endTime: '06:00', description: 'Overnight monitoring shift' }]
                }])
            }
        });
        assert.equal(midnightSave.status, 200);
        const midJson = JSON.parse(midnightSave.json.value);
        assert.ok(midJson.warnings.some((w) => /Midnight shift/i.test(w)));
    });

    it('supports Consultant live Ticket Start / Pause / Stop timer persistence and WorkLog capture', async () => {
        const tkCreate = await reqAs(app, 'project_manager', 'POST', '/browse/Tickets', {
            body: {
                project_ID: 'P_W4_SUPP',
                resource_ID: 'R001',
                module: 'SD',
                ticketNo: 'INC-TIMER-901',
                description: 'Consultant live timer workflow ticket',
                category: 'Incident',
                priority: 'High',
                status: 'Assigned',
                plannedHours: 4
            }
        });
        assert.equal(tkCreate.status, 201);
        const ticketId = tkCreate.json.ID;

        const startedAt = String(Date.now() - 1800000);
        const startRes = await reqAs(app, 'consultant', 'PATCH', `/browse/Tickets(${ticketId})`, {
            body: {
                status: 'In Progress',
                timerStartedAt: startedAt
            }
        });
        assert.equal(startRes.status, 200);
        assert.equal(startRes.json.dashboardStatus, 'In Progress');
        assert.equal(startRes.json.timerStartedAt, startedAt);

        const pauseRes = await reqAs(app, 'consultant', 'PATCH', `/browse/Tickets(${ticketId})`, {
            body: {
                status: 'Paused',
                timerStartedAt: null,
                unloggedHours: 0.5
            }
        });
        assert.equal(pauseRes.status, 200);
        assert.equal(pauseRes.json.unloggedHours, 0.5);

        const wlRes = await reqAs(app, 'consultant', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_SUPP',
                ticket_ID: ticketId,
                employee_ID: 'R001',
                module: 'SD',
                activityType_code: 'PROJECT_WORK',
                ticketCategory: 'Incident',
                isBillable: true,
                date: dayOffsetIso(-1),
                hours: 0.5,
                description: 'Stopped ticket timer work'
            }
        });
        assert.equal(wlRes.status, 201);

        const stopRes = await reqAs(app, 'consultant', 'PATCH', `/browse/Tickets(${ticketId})`, {
            body: {
                status: 'Closed',
                timerStartedAt: null,
                unloggedHours: 0
            }
        });
        assert.equal(stopRes.status, 200);
        assert.equal(stopRes.json.dashboardStatus, 'Closed');
        assert.equal(stopRes.json.unloggedHours, 0);
    });

    it('allows Marcus (Consultant R003) to log today work against seeded active Ticket INC10421 (P001)', async () => {
        const incId = '80000000-0000-4000-8000-000000000001';
        const wlRes = await reqAs(app, 'marcus', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P001',
                employee_ID: 'R003',
                ticket_ID: incId,
                ticketCategory: 'Incident',
                module: 'SD',
                activityType_code: 'PROJECT_WORK',
                date: dayOffsetIso(0),
                hours: 0.25,
                isBillable: true,
                nonBillableType: null,
                description: 'UI changed'
            }
        });
        assert.equal(wlRes.status, 201);
        assert.equal(wlRes.json.hours, 0.25);

        const tkPatch = await reqAs(app, 'marcus', 'PATCH', `/browse/Tickets(${incId})`, {
            body: {
                status: 'Completed',
                unloggedHours: 0,
                timerStartedAt: null
            }
        });
        assert.equal(tkPatch.status, 200);
        assert.equal(tkPatch.json.status, 'Completed');
        assert.equal(tkPatch.json.dashboardStatus, 'Closed');
        assert.ok(tkPatch.json.resolvedDate);
    });

    it('blocks time logging before an employee dateOfJoining or when resource status is Inactive', async () => {
        const empId = '99102';
        await reqAs(app, 'dept_manager', 'POST', '/browse/Resources', {
            body: {
                ID: empId,
                emplId: empId,
                name: 'Joining Date Guard Test',
                emplContr: 'EMP',
                dateOfJoining: dayOffsetIso(-3),
                status: 'Active',
                flc: 10
            }
        });
        await reqAs(app, 'dept_manager', 'POST', '/browse/Allocations', {
            body: {
                project_ID: 'P_W4_DYN',
                moduleCode: 'ABAP',
                resource_ID: empId,
                role: 'ABAP',
                allocationPct: 50,
                startDate: dayOffsetIso(-14),
                endDate: dayOffsetIso(14)
            }
        });

        // Before joining date -> blocked 400
        const beforeJoinRes = await reqAs(app, 'dept_manager', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_DYN',
                employee_ID: empId,
                date: dayOffsetIso(-5),
                hours: 4,
                isBillable: true,
                description: 'Before date of joining'
            }
        });
        assert.equal(beforeJoinRes.status, 400);
        assert.match(beforeJoinRes.text, /joined on/i);

        // On/after joining date -> allowed 201
        const afterJoinRes = await reqAs(app, 'dept_manager', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_DYN',
                employee_ID: empId,
                date: dayOffsetIso(-1),
                hours: 4,
                isBillable: true,
                description: 'After date of joining'
            }
        });
        assert.equal(afterJoinRes.status, 201);

        // Inactive resource -> blocked 400
        await reqAs(app, 'dept_manager', 'PATCH', `/browse/Resources('${empId}')`, { body: { status: 'Inactive' } });
        const inactiveRes = await reqAs(app, 'dept_manager', 'POST', '/browse/WorkLogs', {
            body: {
                project_ID: 'P_W4_DYN',
                employee_ID: empId,
                date: dayOffsetIso(-1),
                hours: 2,
                isBillable: true,
                description: 'Inactive resource entry'
            }
        });
        assert.equal(inactiveRes.status, 400);
        assert.match(inactiveRes.text, /Inactive/i);

        await reqAs(app, 'dept_manager', 'DELETE', `/browse/Resources('${empId}')`);
    });
});
