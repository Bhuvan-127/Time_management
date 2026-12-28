'use strict';

const crypto = require('crypto');
const { resolveApproverChain, hasAnyRole } = require('../auth');
const {
    toUtcMs,
    diffDays,
    getMondayAndSunday,
    loadAdminConfigMap,
    getExpectedDayContext,
    validateAndPrepareWorkLog
} = require('./validations');
const { dispatchNotification } = require('./integrations');

const APPROVED_STATUSES = new Set(['Approved', 'Released for billing', 'Invoiced']);

async function getActiveDelegate(ApproverDelegations, approverId, onDate) {
    if (!ApproverDelegations || !approverId) return null;
    const rows = await SELECT.from(ApproverDelegations).where({ delegator_ID: approverId, active: true });
    const match = rows.find((d) => (!d.startDate || onDate >= d.startDate) && (!d.endDate || onDate <= d.endDate));
    return match ? match.delegate_ID : null;
}

async function emitNotification(entities, payload, ctx) {
    const { NotificationLogs, UserNotificationPrefs, UserRoles, Resources, IntegrationSyncLogs } = entities;
    if (!NotificationLogs) return null;

    let recipientUserId = payload.recipientUserId || null;
    let optInApp = true;
    let optTeams = false;
    let optSlack = false;

    if (payload.recipient_ID && UserRoles && !recipientUserId) {
        const ur = await SELECT.one.from(UserRoles).where({ resource_ID: payload.recipient_ID, active: true });
        if (ur) recipientUserId = ur.userId;
    }
    if (payload.recipient_ID && UserNotificationPrefs) {
        const pref = await SELECT.one.from(UserNotificationPrefs).where({ resource_ID: payload.recipient_ID });
        if (pref) {
            optInApp = pref.inAppEnabled !== false;
            optTeams = Boolean(pref.teamsEnabled);
            optSlack = Boolean(pref.slackEnabled);
        }
    }

    const channel = payload.isMandatory ? (payload.channel || 'Email') : (optTeams ? 'Teams' : (optSlack ? 'Slack' : (optInApp ? 'InApp' : 'Email')));
    const now = new Date().toISOString();
    const record = {
        ID: crypto.randomUUID(),
        notificationType: payload.notificationType || 'GENERAL',
        channel,
        recipient_ID: payload.recipient_ID || null,
        recipientUserId: recipientUserId || '',
        subject: String(payload.subject || '').slice(0, 200),
        message: String(payload.message || ''),
        relatedEntity: payload.relatedEntity || '',
        relatedKey: payload.relatedKey || '',
        status: 'Sent',
        isRead: false,
        sentAt: now
    };
    await INSERT.into(NotificationLogs).entries(record);

    if (IntegrationSyncLogs && (channel === 'Email' || channel === 'Teams' || channel === 'Slack')) {
        let recipientAddr = recipientUserId;
        if (payload.recipient_ID && Resources) {
            const emp = await SELECT.one.from(Resources).columns('email').where({ ID: payload.recipient_ID });
            if (emp && emp.email) recipientAddr = emp.email;
        }
        await dispatchNotification({ IntegrationSyncLogs }, {
            channel,
            recipient: recipientAddr || 'practice@local',
            subject: record.subject,
            message: record.message
        }, ctx);
    }

    return record;
}

async function getWeeklyGrid({ employeeId, weekStartDate }, ctx, entities) {
    const {
        Resources, Projects, ProjectModules, Allocations, Tickets, ActivityTypes,
        Timesheets, WorkLogs, FavoriteTickets, HolidayCalendars, Shifts, EmployeeRosters, LeaveRecords
    } = entities;

    const targetEmpId = employeeId || (ctx && ctx.resourceId);
    if (!targetEmpId) throw new Error('Employee resourceId is required to load weekly grid.');

    const { weekStart, weekEnd, days } = getMondayAndSunday(weekStartDate || new Date().toISOString().slice(0, 10));
    const emp = await SELECT.one.from(Resources).where({ ID: targetEmpId });
    if (!emp) throw new Error(`Resource "${targetEmpId}" not found.`);

    const [
        existingTs,
        logs,
        allocs,
        projects,
        projModules,
        tickets,
        activityTypes,
        favorites
    ] = await Promise.all([
        SELECT.one.from(Timesheets).where({ employee_ID: targetEmpId, periodStart: weekStart, periodEnd: weekEnd }),
        SELECT.from(WorkLogs).where({ employee_ID: targetEmpId, date: { between: weekStart, and: weekEnd } }),
        SELECT.from(Allocations).where({ resource_ID: targetEmpId }),
        SELECT.from(Projects),
        SELECT.from(ProjectModules),
        SELECT.from(Tickets),
        SELECT.from(ActivityTypes).where({ active: true }),
        FavoriteTickets ? SELECT.from(FavoriteTickets).where({ resource_ID: targetEmpId }) : Promise.resolve([])
    ]);

    const projMap = Object.fromEntries(projects.map((p) => [p.ID, p]));

    // Build day expectations (Mon..Sun)
    const dayHeaders = [];
    let expectedTotal = 0;
    for (let i = 0; i < days.length; i++) {
        const dStr = days[i];
        const activeOnDay = allocs.filter((a) => (!a.startDate || dStr >= a.startDate) && (!a.endDate || dStr <= a.endDate));
        const candidateProjIds = activeOnDay.length > 0
            ? Array.from(new Set(activeOnDay.map((a) => a.project_ID).filter(Boolean)))
            : [allocs[0] && allocs[0].project_ID];
        let ctxDay = null;
        for (const pid of candidateProjIds) {
            const candidate = await getExpectedDayContext({
                employeeId: targetEmpId,
                projectId: pid,
                dateStr: dStr,
                entities: { Resources, Shifts, HolidayCalendars, EmployeeRosters, LeaveRecords, Allocations, Projects }
            });
            if (!ctxDay || candidate.isHoliday || candidate.isLeave) {
                ctxDay = candidate;
                if (candidate.isHoliday || candidate.isLeave) break;
            }
        }
        expectedTotal += ctxDay.expectedHours;
        dayHeaders.push({
            index: i,
            key: `d${i}`,
            date: dStr,
            expectedHours: ctxDay.expectedHours,
            isHoliday: ctxDay.isHoliday,
            holidayName: ctxDay.holidayName,
            isLeave: ctxDay.isLeave,
            leaveType: ctxDay.leaveType || '',
            isOffDay: ctxDay.isOffDay
        });
    }

    const ticketMap = Object.fromEntries(tickets.map((t) => [t.ID, t]));
    const modMap = {};
    for (const pm of projModules) {
        modMap[`${pm.project_ID}::${pm.moduleCode}`] = pm;
    }

    // Group WorkLogs into Grid rows
    const rowMap = new Map();
    const dailyTotals = [0, 0, 0, 0, 0, 0, 0];
    let loggedTotal = 0;

    for (const l of logs) {
        const dayIdx = days.indexOf(l.date);
        if (dayIdx === -1) continue;
        const hrs = Number(l.hours) || 0;
        dailyTotals[dayIdx] = Math.round((dailyTotals[dayIdx] + hrs) * 100) / 100;
        loggedTotal = Math.round((loggedTotal + hrs) * 100) / 100;

        const key = `${l.project_ID || 'NB'}::${l.module || ''}::${l.ticket_ID || ''}::${l.activityType_code || 'PROJECT_WORK'}::${l.isBillable !== false}`;
        if (!rowMap.has(key)) {
            const p = l.project_ID ? projMap[l.project_ID] : null;
            const tk = l.ticket_ID ? ticketMap[l.ticket_ID] : null;
            const pm = (l.project_ID && l.module) ? modMap[`${l.project_ID}::${l.module}`] : null;
            const allocForProj = allocs.filter((a) => a.project_ID === l.project_ID);
            const allocPct = allocForProj.reduce((s, a) => s + (Number(a.allocationPct) || 0), 0);
            const cells = Array.from({ length: 7 }, () => ({ hours: 0, workLogId: null, approvalStatus: 'Draft', startTime: '', endTime: '', description: '', overtimeReason: '', ticketAction: '', approvalComment: '' }));
            rowMap.set(key, {
                rowKey: key,
                projectId: l.project_ID || '',
                projectName: p ? p.name : 'Non-Billable / Internal',
                moduleCode: l.module || '',
                ticketCategory: l.ticketCategory || (tk && tk.category) || 'Non-Ticket',
                ticketId: l.ticket_ID || '',
                ticketNo: tk ? tk.ticketNo : '',
                ticketTitle: tk ? tk.description : '',
                activityTypeCode: l.activityType_code || (l.isBillable ? 'PROJECT_WORK' : 'MEETINGS'),
                isBillable: l.isBillable !== false,
                nonBillableType: l.nonBillableType || '',
                allocationPct: Math.round(allocPct),
                remainingModuleBudgetHours: pm ? (Number(pm.budgetedHours) || 0) : 0,
                days: cells,
                d0: 0, d1: 0, d2: 0, d3: 0, d4: 0, d5: 0, d6: 0,
                rowTotal: 0,
                lineStatus: l.approvalStatus || 'Draft',
                approvalComment: l.approvalComment || '',
                description: l.description || ''
            });
        }
        const row = rowMap.get(key);
        row[`d${dayIdx}`] = Math.round((row[`d${dayIdx}`] + hrs) * 100) / 100;
        row.days[dayIdx] = {
            hours: hrs,
            workLogId: l.ID,
            approvalStatus: l.approvalStatus || 'Draft',
            startTime: l.startTime || '',
            endTime: l.endTime || '',
            description: l.description || '',
            overtimeReason: l.overtimeReason || '',
            ticketAction: l.ticketAction || '',
            approvalComment: l.approvalComment || ''
        };
        row.rowTotal = Math.round((row.rowTotal + hrs) * 100) / 100;
        if (l.approvalStatus === 'Rejected') row.lineStatus = 'Rejected';
        else if (row.lineStatus !== 'Rejected') row.lineStatus = l.approvalStatus || row.lineStatus;
        if (l.approvalComment) row.approvalComment = l.approvalComment;
    }

    // Assigned projects + home projects for row picker
    const assignedProjIds = new Set(allocs.map((a) => a.project_ID).filter(Boolean));
    if (emp.homeProject_ID) assignedProjIds.add(emp.homeProject_ID);
    projects.filter((p) => p.isHomeProject).forEach((p) => assignedProjIds.add(p.ID));

    const availableProjects = projects
        .filter((p) => assignedProjIds.has(p.ID) && p.status !== 'Closed')
        .map((p) => {
            const pAllocs = allocs.filter((a) => a.project_ID === p.ID);
            return {
                ID: p.ID,
                name: p.name,
                isHomeProject: Boolean(p.isHomeProject),
                ticketMandatory: Boolean(p.ticketMandatory),
                allocationPct: pAllocs.reduce((s, a) => s + (Number(a.allocationPct) || 0), 0),
                modules: Array.from(new Set([
                    ...pAllocs.map((a) => a.moduleCode || a.role).filter(Boolean),
                    ...projModules.filter((pm) => pm.project_ID === p.ID).map((pm) => pm.moduleCode)
                ]))
            };
        });

    // Ticket picker filtered to employee's assigned projects & named vs module ticketAccess
    const accessByProjMod = {};
    allocs.forEach((a) => {
        accessByProjMod[`${a.project_ID}::${a.moduleCode || a.role || ''}`] = a.ticketAccess || 'All in Module';
    });
    const pickerTickets = tickets.filter((t) => {
        if (!t.project_ID || !assignedProjIds.has(t.project_ID)) return false;
        const access = accessByProjMod[`${t.project_ID}::${t.module || ''}`] || 'All in Module';
        if (access === 'Named Tickets Only') {
            return t.resource_ID === targetEmpId || t.onBehalfOf_ID === targetEmpId;
        }
        return true;
    });

    return {
        timesheetId: existingTs ? existingTs.ID : null,
        employeeId: targetEmpId,
        employeeName: emp.name,
        isSharedPool: emp.poolType === 'Shared Pool',
        weekStart,
        weekEnd,
        status: existingTs ? existingTs.status : 'Draft',
        expectedTotal: Math.round(expectedTotal * 100) / 100,
        loggedTotal,
        dailyTotals,
        dayHeaders,
        rows: Array.from(rowMap.values()),
        availableProjects,
        availableTickets: pickerTickets,
        activityTypes,
        favorites
    };
}

async function saveWeeklyGrid({ employeeId, weekStartDate, rowsJson, referenceDate }, ctx, entities, req) {
    const { Timesheets, WorkLogs, Projects } = entities;
    const targetEmpId = employeeId || (ctx && ctx.resourceId);
    if (!targetEmpId) return req.reject(400, 'employeeId is required.');

    if (!hasAnyRole(ctx, ['ResourceDeptManager', 'ProjectManager']) && ctx.resourceId && targetEmpId !== ctx.resourceId) {
        return req.reject(403, 'You can only save your own weekly timesheet.');
    }

    let rows = [];
    try {
        rows = rowsJson ? JSON.parse(rowsJson) : [];
    } catch (_e) {
        return req.reject(400, 'Invalid rowsJson payload.');
    }

    const { weekStart, weekEnd, days } = getMondayAndSunday(weekStartDate);
    let ts = await SELECT.one.from(Timesheets).where({ employee_ID: targetEmpId, periodStart: weekStart, periodEnd: weekEnd });
    if (ts && ts.status === 'Submitted') {
        return req.reject(400, 'Timesheet is already Submitted; recall it before editing.');
    }
    if (ts && ['Module Lead approved', 'Approved', 'Released for billing', 'Invoiced'].includes(ts.status)) {
        return req.reject(400, `Timesheet is "${ts.status}" and locked.`);
    }

    const tsId = ts ? ts.ID : crypto.randomUUID();
    if (!ts) {
        await INSERT.into(Timesheets).entries({
            ID: tsId,
            employee_ID: targetEmpId,
            periodStart: weekStart,
            periodEnd: weekEnd,
            periodType: 'Weekly',
            status: 'Draft',
            expectedHours: 40,
            totalHours: 0,
            version: 1
        });
    }

    const allWarnings = [];
    for (const r of rows) {
        const proj = r.projectId ? await SELECT.one.from(Projects).where({ ID: r.projectId }) : null;
        for (let i = 0; i < 7; i++) {
            const cell = (r.days && r.days[i]) || {};
            const rawHrs = cell.hours !== undefined ? Number(cell.hours) : Number(r[`d${i}`] || 0);
            const hrs = Number.isFinite(rawHrs) ? rawHrs : 0;
            const dateStr = days[i];
            const existing = cell.workLogId ? await SELECT.one.from(WorkLogs).where({ ID: cell.workLogId }) : null;

            if (existing && ['Module Lead approved', 'Approved', 'Released for billing', 'Invoiced'].includes(existing.approvalStatus)) {
                continue;
            }
            if (hrs <= 0 && existing) {
                if (['Draft', 'Rejected'].includes(existing.approvalStatus || 'Draft')) {
                    await DELETE.from(WorkLogs).where({ ID: existing.ID });
                }
                continue;
            }
            if (hrs <= 0) continue;

            const payload = {
                project_ID: r.projectId || null,
                timesheet_ID: tsId,
                ticket_ID: r.ticketId || null,
                employee_ID: targetEmpId,
                homeDepartment_ID: undefined,
                activityType_code: r.activityTypeCode || (r.isBillable !== false ? 'PROJECT_WORK' : 'MEETINGS'),
                module: r.moduleCode || '',
                ticketCategory: r.ticketCategory || 'Non-Ticket',
                date: dateStr,
                startTime: cell.startTime || '',
                endTime: cell.endTime || '',
                hours: hrs,
                overtimeReason: cell.overtimeReason || r.overtimeReason || '',
                isBillable: proj && proj.isHomeProject ? false : (r.isBillable !== false),
                nonBillableType: r.nonBillableType || (r.isBillable === false ? (r.activityTypeCode || 'Internal') : null),
                description: cell.description || r.description || `Time entry ${dateStr}`,
                ticketAction: cell.ticketAction || '',
                slaClockStatus: r.slaClockStatus || null,
                resolutionCode: r.resolutionCode || null,
                rootCauseFlag: Boolean(r.rootCauseFlag),
                changeType: r.changeType || null,
                effortPhase: r.effortPhase || null,
                alertSource: r.alertSource || null,
                eventType: r.eventType || null,
                actionTaken: r.actionTaken || null,
                linkedIncidents: r.linkedIncidents || null,
                rcaStage: r.rcaStage || null,
                attachmentsJson: r.attachmentsJson || null,
                approvalStatus: existing ? (existing.approvalStatus === 'Rejected' ? 'Draft' : existing.approvalStatus) : 'Draft'
            };

            const check = await validateAndPrepareWorkLog(payload, existing, ctx, entities, { referenceDate });
            if (!check.valid) {
                return req.reject(400, check.errors.join(' '));
            }
            allWarnings.push(...check.warnings);

            if (existing) {
                if (['Draft', 'Rejected', 'Submitted'].includes(existing.approvalStatus || 'Draft')) {
                    await UPDATE(WorkLogs).set(payload).where({ ID: existing.ID });
                }
            } else {
                await INSERT.into(WorkLogs).entries({ ID: crypto.randomUUID(), ...payload });
            }
        }
    }

    const updatedLogs = await SELECT.from(WorkLogs).where({ employee_ID: targetEmpId, date: { between: weekStart, and: weekEnd } });
    const newTotal = updatedLogs.reduce((s, l) => s + (Number(l.hours) || 0), 0);
    await UPDATE(Timesheets).set({ totalHours: newTotal }).where({ ID: tsId });

    const grid = await getWeeklyGrid({ employeeId: targetEmpId, weekStartDate: weekStart }, ctx, entities);
    return { ...grid, warnings: Array.from(new Set(allWarnings)) };
}

async function copyPreviousWeek({ employeeId, targetWeekStart, referenceDate }, ctx, entities, req) {
    const { WorkLogs } = entities;
    const targetEmpId = employeeId || (ctx && ctx.resourceId);
    const { weekStart } = getMondayAndSunday(targetWeekStart);
    const prevMon = new Date(toUtcMs(weekStart) - 7 * 86400000).toISOString().slice(0, 10);
    const prevSun = new Date(toUtcMs(weekStart) - 1 * 86400000).toISOString().slice(0, 10);

    const prevLogs = await SELECT.from(WorkLogs).where({
        employee_ID: targetEmpId,
        date: { between: prevMon, and: prevSun }
    });
    if (prevLogs.length === 0) {
        return getWeeklyGrid({ employeeId: targetEmpId, weekStartDate: weekStart }, ctx, entities);
    }

    // Build rows matching unique keys from prior week (resetting hours to prior week Mon..Fri hours or 0 template)
    const rowMap = new Map();
    for (const l of prevLogs) {
        const key = `${l.project_ID || 'NB'}::${l.module || ''}::${l.ticket_ID || ''}::${l.activityType_code || 'PROJECT_WORK'}::${l.isBillable !== false}`;
        const prevIdx = Math.round((toUtcMs(l.date) - toUtcMs(prevMon)) / 86400000);
        if (!rowMap.has(key)) {
            rowMap.set(key, {
                projectId: l.project_ID || '',
                moduleCode: l.module || '',
                ticketCategory: l.ticketCategory || 'Non-Ticket',
                ticketId: l.ticket_ID || '',
                activityTypeCode: l.activityType_code || 'PROJECT_WORK',
                isBillable: l.isBillable !== false,
                nonBillableType: l.nonBillableType || '',
                description: l.description || 'Copied from previous week',
                days: Array.from({ length: 7 }, () => ({ hours: 0 }))
            });
        }
        if (prevIdx >= 0 && prevIdx < 7) {
            rowMap.get(key).days[prevIdx].hours += Number(l.hours) || 0;
        }
    }

    return saveWeeklyGrid({
        employeeId: targetEmpId,
        weekStartDate: weekStart,
        rowsJson: JSON.stringify(Array.from(rowMap.values())),
        referenceDate
    }, ctx, entities, req);
}

async function validateTimesheetEntries({ employeeId, weekStartDate, referenceDate }, ctx, entities) {
    const { WorkLogs, Resources, Shifts, HolidayCalendars, EmployeeRosters, LeaveRecords, Allocations, Projects } = entities;
    const targetEmpId = employeeId || (ctx && ctx.resourceId);
    const { weekStart, weekEnd, days } = getMondayAndSunday(weekStartDate);
    const logs = await SELECT.from(WorkLogs).where({ employee_ID: targetEmpId, date: { between: weekStart, and: weekEnd } });

    const errors = [];
    const warnings = [];
    const missingDays = [];
    const overCapDays = [];
    const entriesWithoutTickets = [];

    for (const l of logs) {
        if (['Module Lead approved', 'Approved', 'Released for billing', 'Invoiced'].includes(l.approvalStatus)) {
            continue;
        }
        const res = await validateAndPrepareWorkLog(l, l, ctx, entities, { referenceDate });
        errors.push(...res.errors);
        warnings.push(...res.warnings);
        if (!l.ticket_ID && l.isBillable !== false && l.project_ID) {
            entriesWithoutTickets.push({ workLogId: l.ID, date: l.date, projectId: l.project_ID });
        }
    }

    for (const dStr of days) {
        const exp = await getExpectedDayContext({
            employeeId: targetEmpId,
            dateStr: dStr,
            entities: { Resources, Shifts, HolidayCalendars, EmployeeRosters, LeaveRecords, Allocations, Projects }
        });
        const hrs = logs.filter((l) => l.date === dStr).reduce((s, l) => s + (Number(l.hours) || 0), 0);
        if (exp.expectedHours > 0 && hrs === 0) {
            missingDays.push({ date: dStr, expectedHours: exp.expectedHours });
        }
        if (hrs > exp.overtimeThresholdHours) {
            overCapDays.push({ date: dStr, hours: hrs, standardHours: exp.overtimeThresholdHours });
        }
    }

    return {
        valid: errors.length === 0,
        errors: Array.from(new Set(errors)),
        warnings: Array.from(new Set(warnings)),
        missingDays,
        overCapDays,
        entriesWithoutTickets
    };
}

async function submitTimesheet({ timesheetId, employeeId, weekStartDate, referenceDate }, ctx, entities, req, writeAuditFn) {
    const { Timesheets, WorkLogs, Projects, ProjectModules, ApprovalTasks, ApproverDelegations, AdminConfigs, Resources } = entities;
    const cfg = await loadAdminConfigMap(AdminConfigs);
    let ts = timesheetId ? await SELECT.one.from(Timesheets).where({ ID: timesheetId }) : null;
    const targetEmpId = (ts && ts.employee_ID) || employeeId || (ctx && ctx.resourceId);
    const { weekStart, weekEnd } = ts
        ? { weekStart: ts.periodStart, weekEnd: ts.periodEnd }
        : getMondayAndSunday(weekStartDate);

    if (!ts) {
        ts = await SELECT.one.from(Timesheets).where({ employee_ID: targetEmpId, periodStart: weekStart, periodEnd: weekEnd });
    }
    if (!hasAnyRole(ctx, ['ResourceDeptManager', 'ProjectManager']) && ctx.resourceId && targetEmpId !== ctx.resourceId) {
        return req.reject(403, 'You can only submit your own timesheet.');
    }

    const logs = await SELECT.from(WorkLogs).where({ employee_ID: targetEmpId, date: { between: weekStart, and: weekEnd } });
    const actionable = logs.filter((l) => ['Draft', 'Rejected'].includes(l.approvalStatus || 'Draft'));
    if (actionable.length === 0) {
        return req.reject(400, 'No Draft or Rejected work entries found to submit for this period.');
    }

    const validation = await validateTimesheetEntries({ employeeId: targetEmpId, weekStartDate: weekStart, referenceDate }, ctx, entities);
    if (!validation.valid) {
        return req.reject(400, validation.errors.join(' '));
    }

    let submitterRoles = [];
    if (ctx && ctx.resourceId === targetEmpId && Array.isArray(ctx.roles)) {
        submitterRoles = ctx.roles;
    } else if (entities.UserRoles) {
        const uRows = await SELECT.from(entities.UserRoles).where({ resource_ID: targetEmpId, active: true });
        submitterRoles = uRows.map((u) => u.roleName);
    }

    const now = new Date().toISOString();
    const slaMs = (Number(cfg.approvalSlaDays) || 2) * 86400000;
    const dueAt = new Date(Date.now() + slaMs).toISOString();
    const tsId = ts ? ts.ID : crypto.randomUUID();
    const totalHours = logs.reduce((s, l) => s + (Number(l.hours) || 0), 0);

    // Check <80% low hours warning (Sec 6.1)
    const expTotal = (ts && Number(ts.expectedHours)) || 40;
    const lowPct = Number(cfg.lowHoursThresholdPct) || 80;
    if (expTotal > 0 && (totalHours / expTotal) * 100 < lowPct) {
        await emitNotification(entities, {
            notificationType: 'LOW_HOURS_WARNING',
            channel: 'InApp',
            recipient_ID: targetEmpId,
            subject: `Submitted Hours Below ${lowPct}% Threshold`,
            message: `You submitted ${totalHours}h out of ${expTotal}h expected for ${weekStart}..${weekEnd}.`,
            relatedEntity: 'Timesheets',
            relatedKey: tsId,
            isMandatory: false
        }, ctx);
    }

    if (!ts) {
        await INSERT.into(Timesheets).entries({
            ID: tsId,
            employee_ID: targetEmpId,
            periodStart: weekStart,
            periodEnd: weekEnd,
            periodType: 'Weekly',
            status: 'Submitted',
            expectedHours: expTotal,
            totalHours,
            submittedAt: now,
            version: 1
        });
    } else {
        await UPDATE(Timesheets).set({ status: 'Submitted', totalHours, submittedAt: now }).where({ ID: tsId });
    }

    const emp = await SELECT.one.from(Resources).columns('name', 'manager_ID').where({ ID: targetEmpId });
    const approverNotifyMap = new Map();

    for (const log of actionable) {
        await UPDATE(WorkLogs).set({ timesheet_ID: tsId, approvalStatus: 'Submitted', approvalComment: '' }).where({ ID: log.ID });

        // Close any prior Rejected/Pending approval tasks on this workLog
        await UPDATE(ApprovalTasks).set({ status: 'Superseded' }).where({ workLog_ID: log.ID, status: { in: ['Pending', 'Rejected'] } });

        const proj = log.project_ID ? await SELECT.one.from(Projects).where({ ID: log.project_ID }) : null;
        const projMod = (log.project_ID && log.module)
            ? await SELECT.one.from(ProjectModules).where({ project_ID: log.project_ID, moduleCode: log.module })
            : null;

        const chain = resolveApproverChain({
            project: proj,
            projectModule: projMod,
            submitterResourceId: targetEmpId,
            submitterRoles
        });
        let level = 1;
        let approverRole = chain.firstLevelRole || 'ModuleManager';
        let approverId = chain.firstLevelApproverId;

        if (!approverId) {
            level = 2;
            approverRole = chain.secondLevelRole || 'ResourceDeptManager';
            approverId = chain.secondLevelApproverId || (proj && proj.deliveryHead_ID) || (emp && emp.manager_ID) || null;
        } else if (!chain.secondLevelApproverId) {
            // Direct to Project Manager (no Module Lead per Sec 5.2 Rule 3) or escalated Head entry -> single final step (L2)
            level = 2;
        }

        const delegateId = await getActiveDelegate(ApproverDelegations, approverId, now.slice(0, 10));
        const hasExc = Boolean(Number(log.overtimeHours) > 0 || (validation.warnings && validation.warnings.length > 0));

        await INSERT.into(ApprovalTasks).entries({
            ID: crypto.randomUUID(),
            timesheet_ID: tsId,
            workLog_ID: log.ID,
            ticket_ID: log.ticket_ID || null,
            project_ID: log.project_ID || null,
            moduleCode: log.module || '',
            employee_ID: targetEmpId,
            approvalLevel: level,
            approverRole: approverRole || 'ProjectManager',
            approver_ID: approverId || null,
            delegateTo_ID: delegateId || null,
            status: 'Pending',
            dueAt,
            createdAt: now,
            hasException: hasExc,
            exceptionNotes: hasExc ? validation.warnings.slice(0, 2).join('; ').slice(0, 280) : ''
        });

        const notifyTarget = delegateId || approverId;
        if (notifyTarget) {
            approverNotifyMap.set(notifyTarget, (approverNotifyMap.get(notifyTarget) || 0) + 1);
        }
    }

    for (const [approverId, cnt] of approverNotifyMap.entries()) {
        await emitNotification(entities, {
            notificationType: 'TS_SUBMITTED_DIGEST',
            channel: 'InApp',
            recipient_ID: approverId,
            subject: `Pending Approvals: ${cnt} items from ${(emp && emp.name) || targetEmpId}`,
            message: `${(emp && emp.name) || targetEmpId} submitted ${totalHours}h for ${weekStart}..${weekEnd} (${cnt} entries awaiting review).`,
            relatedEntity: 'Timesheets',
            relatedKey: tsId,
            isMandatory: false
        }, ctx);
    }

    if (writeAuditFn) {
        await writeAuditFn({
            entityName: 'Timesheets',
            entityKey: tsId,
            action: 'SUBMIT',
            fieldName: 'status',
            oldValue: (ts && ts.status) || 'Draft',
            newValue: 'Submitted',
            reason: `Submitted ${actionable.length} work log line(s)`,
            ctx
        });
    }

    return {
        timesheetId: tsId,
        status: 'Submitted',
        submittedLines: actionable.length,
        warnings: validation.warnings
    };
}

async function recallTimesheet({ timesheetId }, ctx, entities, req, writeAuditFn) {
    const { Timesheets, WorkLogs, ApprovalTasks } = entities;
    const ts = await SELECT.one.from(Timesheets).where({ ID: timesheetId });
    if (!ts) return req.reject(404, 'Timesheet not found.');
    if (!hasAnyRole(ctx, ['ResourceDeptManager', 'ProjectManager']) && ctx.resourceId && ts.employee_ID !== ctx.resourceId) {
        return req.reject(403, 'You can only recall your own timesheet.');
    }
    if (ts.status !== 'Submitted') {
        return req.reject(400, `Cannot recall timesheet in status "${ts.status}". Only untouched Submitted timesheets can be recalled.`);
    }

    const tasks = await SELECT.from(ApprovalTasks).where({ timesheet_ID: timesheetId });
    if (tasks.some((t) => t.status === 'Approved' || t.status === 'Rejected')) {
        return req.reject(400, 'Cannot recall timesheet after an approver has already acted on a line.');
    }

    await DELETE.from(ApprovalTasks).where({ timesheet_ID: timesheetId, status: 'Pending' });
    await UPDATE(WorkLogs).set({ approvalStatus: 'Draft' }).where({ timesheet_ID: timesheetId, approvalStatus: 'Submitted' });
    await UPDATE(Timesheets).set({ status: 'Draft' }).where({ ID: timesheetId });

    if (writeAuditFn) {
        await writeAuditFn({
            entityName: 'Timesheets',
            entityKey: timesheetId,
            action: 'RECALL',
            fieldName: 'status',
            oldValue: 'Submitted',
            newValue: 'Draft',
            reason: 'Consultant recalled untouched timesheet',
            ctx
        });
    }
    return await SELECT.one.from(Timesheets).where({ ID: timesheetId });
}

async function getApproverInbox({ projectId, moduleCode, category, employeeId, status }, ctx, entities) {
    const { ApprovalTasks, WorkLogs, Timesheets, Projects, Resources, Tickets, Allocations } = entities;
    const tasks = await SELECT.from(ApprovalTasks);
    const [logs, timesheets, projects, resources, tickets, allocs] = await Promise.all([
        SELECT.from(WorkLogs),
        SELECT.from(Timesheets),
        SELECT.from(Projects),
        SELECT.from(Resources),
        SELECT.from(Tickets),
        SELECT.from(Allocations)
    ]);

    const logMap = Object.fromEntries(logs.map((l) => [l.ID, l]));
    const tsMap = Object.fromEntries(timesheets.map((t) => [t.ID, t]));
    const projMap = Object.fromEntries(projects.map((p) => [p.ID, p]));
    const resMap = Object.fromEntries(resources.map((r) => [r.ID, r]));
    const tkMap = Object.fromEntries(tickets.map((t) => [t.ID, t]));

    const nowMs = Date.now();
    const out = [];

    for (const t of tasks) {
        if (status && status !== '__ALL__' && t.status !== status) continue;
        if (!status && t.status !== 'Pending') continue;

        const p = t.project_ID ? projMap[t.project_ID] : null;
        const canSeeAll = ctx.isHead || ctx.isPracticeHead;
        const isAssigned = ctx.resourceId && (t.approver_ID === ctx.resourceId || t.delegateTo_ID === ctx.resourceId || t.escalatedTo_ID === ctx.resourceId);
        const isProjPm = ctx.isProjectManager && ctx.resourceId && p && p.projectManager_ID === ctx.resourceId && t.approverRole === 'ProjectManager';
        if (!canSeeAll && !isAssigned && !isProjPm) continue;

        const wl = logMap[t.workLog_ID] || {};
        if (projectId && projectId !== '__ALL__' && (t.project_ID || '') !== projectId) continue;
        if (moduleCode && moduleCode !== '__ALL__' && (t.moduleCode || '') !== moduleCode) continue;
        if (employeeId && employeeId !== '__ALL__' && (t.employee_ID || '') !== employeeId) continue;
        const ticketId = t.ticket_ID || wl.ticket_ID || null;
        const tk = ticketId ? tkMap[ticketId] : null;
        const cat = wl.ticketCategory || (tk && tk.category) || 'Non-Ticket';
        if (category && category !== '__ALL__' && cat !== category) continue;

        const ts = tsMap[t.timesheet_ID] || {};
        const emp = resMap[t.employee_ID] || {};
        const approver = resMap[t.delegateTo_ID || t.approver_ID] || {};
        const empProjAllocs = allocs.filter((a) => a.resource_ID === t.employee_ID && a.project_ID === t.project_ID);
        const allocHours = empProjAllocs.reduce((s, a) => s + (Number(a.hours) || 0), 0);
        const ageDays = t.createdAt ? Math.max(0, Math.round((nowMs - new Date(t.createdAt).getTime()) / 86400000)) : 0;

        out.push({
            taskId: t.ID,
            timesheetId: t.timesheet_ID,
            workLogId: t.workLog_ID,
            ticketId: ticketId || '',
            projectId: t.project_ID || '',
            projectName: (p && p.name) || 'Home / Internal',
            moduleCode: t.moduleCode || '',
            employeeId: t.employee_ID,
            employeeName: emp.name || t.employee_ID,
            approvalLevel: t.approvalLevel,
            approverRole: t.approverRole,
            approverId: t.delegateTo_ID || t.approver_ID || '',
            approverName: approver.name || '',
            status: t.status,
            date: wl.date || ts.periodStart || '',
            weekRange: ts.periodStart ? `${ts.periodStart} .. ${ts.periodEnd}` : '',
            hours: Number(wl.hours) || 0,
            expectedHours: Number(ts.expectedHours) || 40,
            allocatedHours: allocHours,
            isBillable: wl.isBillable !== false,
            ticketCategory: cat,
            ticketNo: (tk && tk.ticketNo) || '',
            ticketStatus: (tk && tk.status) || '',
            description: wl.description || '',
            overtimeHours: Number(wl.overtimeHours) || 0,
            hasException: Boolean(t.hasException),
            exceptionNotes: t.exceptionNotes || '',
            ageDays
        });
    }

    // Exceptions-first sorting for bulk approver inspection (Sec 5.2 rule 6)
    return out.sort((a, b) => Number(b.hasException) - Number(a.hasException) || b.ageDays - a.ageDays);
}

async function reviewApprovalTasks({ taskIds = [], decision, reason = '', overrideHours, overrideBillable, acknowledgeOvertime }, ctx, entities, req, writeAuditFn) {
    const { ApprovalTasks, WorkLogs, Timesheets, Projects, ProjectModules, ApproverDelegations, PeriodLocks, AdminConfigs } = entities;
    if (!Array.isArray(taskIds) || taskIds.length === 0) {
        return req.reject(400, 'At least one approval taskId is required.');
    }
    const cleanDecision = String(decision || '').trim();
    if (!['Approve', 'Reject'].includes(cleanDecision)) {
        return req.reject(400, 'Decision must be "Approve" or "Reject".');
    }
    if (cleanDecision === 'Reject' && !String(reason || '').trim()) {
        return req.reject(400, 'A rejection reason is mandatory.');
    }

    const cfg = await loadAdminConfigMap(AdminConfigs);
    const now = new Date().toISOString();
    const slaMs = (Number(cfg.approvalSlaDays) || 2) * 86400000;
    const touchedTimesheets = new Set();
    let updatedCount = 0;

    for (const id of taskIds) {
        const task = await SELECT.one.from(ApprovalTasks).where({ ID: id });
        if (!task) continue;
        if (task.status !== 'Pending' && task.status !== 'Escalated') continue;

        const proj = task.project_ID ? await SELECT.one.from(Projects).where({ ID: task.project_ID }) : null;
        const canAct = ctx.isHead ||
            ctx.isPracticeHead ||
            (ctx.resourceId && (task.approver_ID === ctx.resourceId || task.delegateTo_ID === ctx.resourceId || task.escalatedTo_ID === ctx.resourceId)) ||
            (ctx.isProjectManager && proj && ctx.resourceId && proj.projectManager_ID === ctx.resourceId && task.approverRole === 'ProjectManager');

        if (!canAct) {
            return req.reject(403, `You are not authorized to decide approval task "${id}".`);
        }

        // Strict Self-Approval Prevention
        if (ctx.resourceId && task.employee_ID === ctx.resourceId) {
            return req.reject(403, 'Self-approval is strictly prohibited. This task must be approved by your escalated approver.');
        }

        const wl = await SELECT.one.from(WorkLogs).where({ ID: task.workLog_ID });
        if (!wl) continue;

        if (cleanDecision === 'Reject') {
            await UPDATE(ApprovalTasks).set({
                status: 'Rejected',
                decisionReason: reason,
                decidedAt: now,
                decidedBy: ctx.userId
            }).where({ ID: id });

            await UPDATE(WorkLogs).set({
                approvalStatus: 'Rejected',
                approvalComment: reason
            }).where({ ID: wl.ID });

            await emitNotification(entities, {
                notificationType: 'TS_REJECTED_NOTICE',
                channel: 'Email',
                recipient_ID: task.employee_ID,
                subject: `Timesheet Entry Returned (${wl.date})`,
                message: `Your entry of ${wl.hours}h on ${task.project_ID || 'Internal'} was rejected: ${reason}`,
                relatedEntity: 'WorkLogs',
                relatedKey: wl.ID,
                isMandatory: true
            }, ctx);

            touchedTimesheets.add(task.timesheet_ID);
            updatedCount++;
            continue;
        }

        // Decision === 'Approve'
        const workLogUpdates = {};
        if (overrideHours !== undefined && overrideHours !== null && Number.isFinite(Number(overrideHours))) {
            const newHrs = Number(overrideHours);
            if (newHrs <= 0 || newHrs > 24) return req.reject(400, 'Overridden hours must be between 0 and 24.');
            if (newHrs !== Number(wl.hours)) {
                workLogUpdates.hours = newHrs;
                if (writeAuditFn) {
                    await writeAuditFn({
                        entityName: 'WorkLogs',
                        entityKey: wl.ID,
                        action: 'UPDATE',
                        fieldName: 'hours',
                        oldValue: String(wl.hours),
                        newValue: String(newHrs),
                        reason: reason || 'Edited during approval',
                        ctx
                    });
                }
                await emitNotification(entities, {
                    notificationType: 'HOURS_EDITED',
                    channel: 'InApp',
                    recipient_ID: task.employee_ID,
                    subject: `Approver Adjusted Hours on ${wl.date}`,
                    message: `${ctx.displayName} adjusted logged hours from ${wl.hours}h to ${newHrs}h (${reason || 'Reviewed'}).`,
                    relatedEntity: 'WorkLogs',
                    relatedKey: wl.ID
                }, ctx);
            }
        }
        if (overrideBillable !== undefined && overrideBillable !== null) {
            if (!hasAnyRole(ctx, ['ResourceDeptManager', 'ProjectManager'])) {
                return req.reject(403, 'Only Project Manager or Head (Resource / Dept Manager) can change billable classification.');
            }
            const newBill = Boolean(overrideBillable);
            if (newBill !== Boolean(wl.isBillable)) {
                workLogUpdates.isBillable = newBill;
                workLogUpdates.billableAdjustedBy = ctx.userId;
                workLogUpdates.billableAdjustedReason = reason || 'Adjusted at PM commercial review';
                if (writeAuditFn) {
                    await writeAuditFn({
                        entityName: 'WorkLogs',
                        entityKey: wl.ID,
                        action: 'UPDATE',
                        fieldName: 'isBillable',
                        oldValue: String(wl.isBillable),
                        newValue: String(newBill),
                        reason: workLogUpdates.billableAdjustedReason,
                        ctx
                    });
                }
            }
        }
        if (Number(wl.overtimeHours) > 0 && acknowledgeOvertime) {
            workLogUpdates.overtimeAcknowledged = true;
        }

        await UPDATE(ApprovalTasks).set({
            status: 'Approved',
            decisionReason: reason || 'Approved',
            decidedAt: now,
            decidedBy: ctx.userId
        }).where({ ID: id });

        if (task.approvalLevel === 1 && task.approverRole === 'ModuleManager') {
            // Level 1 Module Lead approved -> route to Level 2 Project Manager (or Delivery Head if PM missing)
            const pmId = (proj && proj.projectManager_ID) || null;
            const headId = (proj && proj.deliveryHead_ID) || 'R005';
            let l2ApproverId = null;
            let l2Role = 'ProjectManager';

            if (pmId && pmId !== task.employee_ID && pmId !== task.approver_ID && (!ctx.resourceId || pmId !== ctx.resourceId)) {
                l2ApproverId = pmId;
                l2Role = 'ProjectManager';
            } else if (!pmId && headId && headId !== task.employee_ID && headId !== task.approver_ID && (!ctx.resourceId || headId !== ctx.resourceId)) {
                l2ApproverId = headId;
                l2Role = 'ResourceDeptManager';
            }

            if (l2ApproverId) {
                const delegate2 = await getActiveDelegate(ApproverDelegations, l2ApproverId, now.slice(0, 10));
                workLogUpdates.approvalStatus = 'Module Lead approved';
                await UPDATE(WorkLogs).set(workLogUpdates).where({ ID: wl.ID });

                const l2TaskId = crypto.randomUUID();
                await INSERT.into(ApprovalTasks).entries({
                    ID: l2TaskId,
                    timesheet_ID: task.timesheet_ID,
                    workLog_ID: wl.ID,
                    ticket_ID: task.ticket_ID || wl.ticket_ID || null,
                    project_ID: task.project_ID,
                    moduleCode: task.moduleCode,
                    employee_ID: task.employee_ID,
                    approvalLevel: 2,
                    approverRole: l2Role,
                    approver_ID: l2ApproverId,
                    delegateTo_ID: delegate2,
                    status: 'Pending',
                    dueAt: new Date(Date.now() + slaMs).toISOString(),
                    createdAt: now,
                    hasException: task.hasException,
                    exceptionNotes: task.exceptionNotes
                });

                await emitNotification(entities, {
                    notificationType: 'TS_SUBMITTED_DIGEST',
                    channel: 'InApp',
                    recipient_ID: delegate2 || l2ApproverId,
                    subject: `Project Manager Approval Ready (${task.project_ID || 'Project'})`,
                    message: `Module Lead approved ${wl.hours}h for ${task.employee_ID} (${task.moduleCode || 'Module'}). Ready for Project Manager commercial sign-off.`,
                    relatedEntity: 'ApprovalTasks',
                    relatedKey: l2TaskId
                }, ctx);
            } else {
                // No separate Project Manager -> check period cutoff & finalize approval
                if (wl.date && PeriodLocks) {
                    const pLock = await SELECT.one.from(PeriodLocks).where({ periodMonth: String(wl.date).slice(0, 7) });
                    if (pLock && pLock.status === 'Closed for Approval' && !ctx.isHead) {
                        return req.reject(400, `Period ${pLock.periodMonth} is Closed for Approval. Head reopen or next-month rollover required.`);
                    }
                }
                workLogUpdates.approvalStatus = 'Approved';
                await UPDATE(WorkLogs).set(workLogUpdates).where({ ID: wl.ID });
            }
        } else {
            // Level 2 Project Manager (or direct-to-PM when no Module Lead / escalated Head) final approval — check month-end cut-off PeriodLocks
            if (wl.date && PeriodLocks) {
                const pLock = await SELECT.one.from(PeriodLocks).where({ periodMonth: String(wl.date).slice(0, 7) });
                if (pLock && pLock.status === 'Closed for Approval' && !ctx.isHead) {
                    return req.reject(400, `Period ${pLock.periodMonth} is Closed for Approval. Head reopen or next-month rollover required.`);
                }
            }
            workLogUpdates.approvalStatus = 'Approved';
            await UPDATE(WorkLogs).set(workLogUpdates).where({ ID: wl.ID });
        }

        touchedTimesheets.add(task.timesheet_ID);
        updatedCount++;
    }

    // Recompute parent Timesheets workflow status
    for (const tsId of touchedTimesheets) {
        if (!tsId) continue;
        const tsLogs = await SELECT.from(WorkLogs).where({ timesheet_ID: tsId });
        if (tsLogs.length === 0) continue;
        const statuses = tsLogs.map((l) => l.approvalStatus || 'Draft');
        let nextTsStatus = 'Submitted';
        if (statuses.every((s) => s === 'Invoiced')) nextTsStatus = 'Invoiced';
        else if (statuses.every((s) => s === 'Released for billing' || s === 'Invoiced')) nextTsStatus = 'Released for billing';
        else if (statuses.every((s) => APPROVED_STATUSES.has(s))) nextTsStatus = 'Approved';
        else if (statuses.every((s) => s === 'Rejected')) nextTsStatus = 'Rejected';
        else if (statuses.some((s) => s === 'Rejected')) nextTsStatus = 'Partially Rejected';
        else if (statuses.some((s) => s === 'Module Lead approved' || APPROVED_STATUSES.has(s))) nextTsStatus = 'Module Lead approved';
        await UPDATE(Timesheets).set({ status: nextTsStatus }).where({ ID: tsId });
    }

    if (writeAuditFn) {
        await writeAuditFn({
            entityName: 'ApprovalTasks',
            entityKey: taskIds.join(',').slice(0, 110),
            action: cleanDecision.toUpperCase(),
            fieldName: 'status',
            oldValue: 'Pending',
            newValue: cleanDecision === 'Approve' ? 'Approved' : 'Rejected',
            reason: reason || `Bulk ${cleanDecision.toLowerCase()}`,
            ctx
        });
    }

    return { updatedCount, decision: cleanDecision };
}

async function resolveHourlyRate({ projectId, resourceId, role }, entities) {
    const { Allocations, RateCards, Projects, Resources } = entities;
    const alloc = await SELECT.one.from(Allocations).where({ project_ID: projectId, resource_ID: resourceId });
    if (alloc && Number(alloc.billingRate) > 0) return Number(alloc.billingRate);
    if (alloc && alloc.rateCard_ID && RateCards) {
        const rc = await SELECT.one.from(RateCards).where({ ID: alloc.rateCard_ID });
        if (rc && Number(rc.hourlyRate) > 0) return Number(rc.hourlyRate);
    }
    const proj = await SELECT.one.from(Projects).where({ ID: projectId });
    if (proj && proj.rateModel === 'Blended Rate' && Number(proj.blendedRate) > 0) return Number(proj.blendedRate);
    const emp = await SELECT.one.from(Resources).where({ ID: resourceId });
    if (emp && RateCards) {
        const rc = await SELECT.one.from(RateCards).where({ rateType: 'Customer', grade: emp.grade || 'Consultant' });
        if (rc && Number(rc.hourlyRate) > 0) return Number(rc.hourlyRate);
    }
    return (emp && Number(emp.hourlyRate) > 0) ? Number(emp.hourlyRate) : 95;
}

async function releaseBillingBatch({ projectId, periodStart, periodEnd, workLogIdsJson, overrideReason }, ctx, entities, req, writeAuditFn) {
    const { Projects, WorkLogs, Tickets, BillingBatches, Timesheets } = entities;
    if (!hasAnyRole(ctx, ['ResourceDeptManager', 'ProjectManager'])) {
        return req.reject(403, 'Only Project Manager or Head (Resource / Dept Manager) can release billable hours.');
    }
    const proj = await SELECT.one.from(Projects).where({ ID: projectId });
    if (!proj) return req.reject(404, `Project "${projectId}" not found.`);
    if (ctx.isProjectManager && !ctx.isHead && ctx.resourceId && proj.projectManager_ID !== ctx.resourceId) {
        return req.reject(403, 'You can only release billable hours for your own managed projects.');
    }

    const allProjLogs = await SELECT.from(WorkLogs).where({ project_ID: projectId });
    const inPeriod = allProjLogs.filter((l) => (!periodStart || l.date >= periodStart) && (!periodEnd || l.date <= periodEnd));

    const pendingInPeriod = inPeriod.filter((l) => l.isBillable !== false && ['Submitted', 'Module Lead approved'].includes(l.approvalStatus));
    if (pendingInPeriod.length > 0 && !String(overrideReason || '').trim()) {
        return req.reject(400, `There are ${pendingInPeriod.length} pending approval entries in ${periodStart}..${periodEnd}. Complete approvals or supply an override reason.`);
    }

    let filterIds = null;
    if (workLogIdsJson) {
        try {
            const arr = JSON.parse(workLogIdsJson);
            if (Array.isArray(arr) && arr.length > 0) filterIds = new Set(arr);
        } catch (_e) { return req.reject(400, 'Invalid workLogIdsJson format.'); }
    }

    const releasable = inPeriod.filter((l) =>
        l.approvalStatus === 'Approved' &&
        l.isBillable !== false &&
        !l.billingBatchId &&
        (!filterIds || filterIds.has(l.ID))
    );
    if (releasable.length === 0) {
        return req.reject(400, 'No approved unreleased billable hours found matching selection.');
    }

    let totalHours = 0;
    let totalAmount = 0;
    for (const l of releasable) {
        const rate = await resolveHourlyRate({ projectId, resourceId: l.employee_ID, role: l.module }, entities);
        totalHours += Number(l.hours) || 0;
        totalAmount += (Number(l.hours) || 0) * rate;
    }

    const existingBatches = await SELECT.from(BillingBatches);
    const seq = String(existingBatches.length + 1).padStart(3, '0');
    const ym = String(periodEnd || periodStart || new Date().toISOString().slice(0, 10)).slice(0, 7).replace('-', '');
    const batchNumber = `BATCH-${ym}-${seq}`;
    const batchId = crypto.randomUUID();
    const now = new Date().toISOString();
    const ticketIds = Array.from(new Set(releasable.map((l) => l.ticket_ID).filter(Boolean)));
    let ticketNos = '';
    if (ticketIds.length > 0 && Tickets) {
        const tRows = await SELECT.from(Tickets).columns('ID', 'ticketNo').where({ ID: { in: ticketIds } });
        ticketNos = Array.from(new Set(tRows.map((t) => t.ticketNo).filter(Boolean))).join(', ');
    }

    const batchRow = {
        ID: batchId,
        batchNumber,
        project_ID: projectId,
        customer_ID: proj.customer_ID || null,
        owningDepartment_ID: proj.owningDepartment_ID || null,
        periodStart: periodStart || releasable[0].date,
        periodEnd: periodEnd || releasable[releasable.length - 1].date,
        totalHours: Math.round(totalHours * 100) / 100,
        totalAmount: Math.round(totalAmount * 100) / 100,
        currency: proj.currency || 'USD',
        status: 'Released',
        releasedBy: ctx.resourceId || ctx.userId,
        releasedAt: now,
        ticketNos,
        ticketIdsJson: JSON.stringify(ticketIds),
        overrideReason: overrideReason || ''
    };
    await INSERT.into(BillingBatches).entries(batchRow);

    const touchedTs = new Set();
    for (const l of releasable) {
        await UPDATE(WorkLogs).set({ approvalStatus: 'Released for billing', billingBatchId: batchNumber }).where({ ID: l.ID });
        if (l.timesheet_ID) touchedTs.add(l.timesheet_ID);
    }
    for (const tsId of touchedTs) {
        const tsLogs = await SELECT.from(WorkLogs).where({ timesheet_ID: tsId });
        if (tsLogs.every((l) => ['Released for billing', 'Invoiced'].includes(l.approvalStatus))) {
            await UPDATE(Timesheets).set({ status: 'Released for billing' }).where({ ID: tsId });
        }
    }

    await emitNotification(entities, {
        notificationType: 'BATCH_RELEASED_PMO',
        channel: 'Email',
        recipientUserId: 'pmo_finance',
        subject: `Billing Batch ${batchNumber} Released for ${proj.name}`,
        message: `${ctx.displayName} released ${batchRow.totalHours}h (${batchRow.currency} ${batchRow.totalAmount}) on ${projectId}.`,
        relatedEntity: 'BillingBatches',
        relatedKey: batchId,
        isMandatory: true
    }, ctx);

    if (writeAuditFn) {
        await writeAuditFn({
            entityName: 'BillingBatches',
            entityKey: batchId,
            action: 'RELEASE',
            fieldName: 'batchNumber',
            oldValue: '',
            newValue: batchNumber,
            reason: overrideReason || `Released ${releasable.length} work log entries`,
            ctx
        });
    }

    return batchRow;
}

async function getDefaulters({ periodStart, periodEnd, projectId, departmentId }, _ctx, entities) {
    const { Resources, Allocations, Timesheets, WorkLogs, Shifts, HolidayCalendars, EmployeeRosters, LeaveRecords, Projects } = entities;
    const { weekStart, weekEnd, days } = getMondayAndSunday(periodStart || new Date().toISOString().slice(0, 10));
    const pEnd = periodEnd || weekEnd;

    const [resources, allocs, timesheets, logs, projects, shifts, calendars, rosters, leaves] = await Promise.all([
        SELECT.from(Resources).where({ status: 'Active' }),
        SELECT.from(Allocations),
        SELECT.from(Timesheets).where({ periodStart: { '>=': weekStart }, periodEnd: { '<=': pEnd } }),
        SELECT.from(WorkLogs).where({ date: { between: weekStart, and: pEnd } }),
        SELECT.from(Projects),
        Shifts ? SELECT.from(Shifts) : Promise.resolve([]),
        HolidayCalendars ? SELECT.from(HolidayCalendars) : Promise.resolve([]),
        EmployeeRosters ? SELECT.from(EmployeeRosters).where({ rosterDate: { between: weekStart, and: pEnd } }) : Promise.resolve([]),
        LeaveRecords ? SELECT.from(LeaveRecords).where({ status: 'Approved' }) : Promise.resolve([])
    ]);

    const resMap = Object.fromEntries(resources.map((r) => [r.ID, r]));
    const preloaded = {
        empMap: resMap,
        projMap: Object.fromEntries(projects.map((p) => [p.ID, p])),
        shiftMap: Object.fromEntries(shifts.map((s) => [s.code, s])),
        calMap: Object.fromEntries(calendars.map((c) => [c.ID, c])),
        rostersByEmpDate: Object.fromEntries(rosters.map((ro) => [`${ro.resource_ID}::${ro.rosterDate}`, ro])),
        allocsByEmpProj: Object.fromEntries(allocs.map((a) => [`${a.resource_ID}::${a.project_ID}`, a])),
        leavesByEmp: leaves.reduce((acc, lv) => {
            if (lv && lv.resource_ID) {
                if (!acc[lv.resource_ID]) acc[lv.resource_ID] = [];
                acc[lv.resource_ID].push(lv);
            }
            return acc;
        }, {})
    };
    const todayIso = new Date().toISOString().slice(0, 10);
    const out = [];

    for (const r of resources) {
        if (departmentId && departmentId !== '__ALL__' && r.homeDepartment_ID !== departmentId && r.deptId !== departmentId) continue;
        const empAllocs = allocs.filter((a) => a.resource_ID === r.ID);
        if (projectId && projectId !== '__ALL__' && !empAllocs.some((a) => a.project_ID === projectId)) continue;

        let expectedHours = 0;
        for (const dStr of days) {
            if (dStr > pEnd) continue;
            const dCtx = await getExpectedDayContext({
                employeeId: r.ID,
                projectId: empAllocs[0] && empAllocs[0].project_ID,
                dateStr: dStr,
                entities: { Resources, Shifts, HolidayCalendars, EmployeeRosters, LeaveRecords, Allocations, Projects },
                preloaded
            });
            expectedHours += dCtx.expectedHours;
        }
        if (expectedHours <= 0) continue; // Full leave or holiday week

        const empLogs = logs.filter((l) => l.employee_ID === r.ID);
        const enteredHours = empLogs.reduce((s, l) => s + (Number(l.hours) || 0), 0);
        const ts = timesheets.find((t) => t.employee_ID === r.ID);
        const status = ts ? ts.status : (enteredHours > 0 ? 'Draft (Not Submitted)' : 'Not Started');
        const isDefaulter = !ts || ['Draft', 'Rejected', 'Partially Rejected'].includes(ts.status);
        const dueDate = new Date(toUtcMs(weekEnd) + 86400000).toISOString().slice(0, 10);
        const daysOverdue = isDefaulter ? Math.max(0, diffDays(todayIso, dueDate)) : 0;

        out.push({
            resourceId: r.ID,
            emplId: r.emplId || r.ID,
            employeeName: r.name,
            location: r.location || '',
            jobTitle: r.jobTitle || '',
            homeDepartmentId: r.homeDepartment_ID || r.deptId || '',
            deptName: r.deptName || '',
            managerName: (r.manager_ID && resMap[r.manager_ID] && resMap[r.manager_ID].name) || r.supervisorName || '',
            periodStart: weekStart,
            periodEnd: pEnd,
            expectedHours: Math.round(expectedHours * 100) / 100,
            enteredHours: Math.round(enteredHours * 100) / 100,
            varianceHours: Math.round((enteredHours - expectedHours) * 100) / 100,
            status,
            isDefaulter,
            daysOverdue
        });
    }
    return out;
}

async function runReminderJob({ referenceDate, periodStart }, ctx, entities, writeAuditFn) {
    const { AdminConfigs, ApprovalTasks, Allocations, Projects, Resources } = entities;
    const cfg = await loadAdminConfigMap(AdminConfigs);
    if (cfg.shutdownPauseActive) {
        return { paused: true, sentCount: 0, escalatedCount: 0, reason: 'Reminders paused during company shutdown.' };
    }

    const refDate = referenceDate || new Date().toISOString().slice(0, 10);
    const { weekStart } = getMondayAndSunday(periodStart || refDate);
    let sentCount = 0;
    let escalatedCount = 0;

    // 1. Missing timesheet defaulters & manager escalation
    const defaulters = await getDefaulters({ periodStart: weekStart }, ctx, entities);
    for (const d of defaulters.filter((x) => x.isDefaulter)) {
        await emitNotification(entities, {
            notificationType: 'TS_MISSING_WEEKLY',
            channel: 'Email',
            recipient_ID: d.resourceId,
            subject: `Reminder: Timesheet Missing/Unsubmitted for ${d.periodStart}`,
            message: `Expected ${d.expectedHours}h, entered ${d.enteredHours}h (${d.status}).`,
            relatedEntity: 'Resources',
            relatedKey: d.resourceId,
            isMandatory: true
        }, ctx);
        sentCount++;

        if (d.daysOverdue >= 1) {
            const emp = await SELECT.one.from(Resources).columns('manager_ID').where({ ID: d.resourceId });
            if (emp && emp.manager_ID) {
                await emitNotification(entities, {
                    notificationType: 'TS_OVERDUE_ESC',
                    channel: 'Email',
                    recipient_ID: emp.manager_ID,
                    subject: `Overdue Timesheet Alert: ${d.employeeName}`,
                    message: `${d.employeeName} is ${d.daysOverdue} day(s) overdue for period ${d.periodStart}..${d.periodEnd}.`,
                    relatedEntity: 'Resources',
                    relatedKey: d.resourceId,
                    isMandatory: true
                }, ctx);
                sentCount++;
            }
        }
    }

    // 2. Pending Approval SLA auto-escalation (Sec 5.2 rule 7 & 6.2)
    const pendingTasks = await SELECT.from(ApprovalTasks).where({ status: 'Pending' });
    const refMs = toUtcMs(refDate) + 86400000;
    for (const task of pendingTasks) {
        if (task.dueAt && new Date(task.dueAt).getTime() <= refMs) {
            const proj = task.project_ID ? await SELECT.one.from(Projects).where({ ID: task.project_ID }) : null;
            const escId = (proj && proj.deliveryHead_ID) || 'R005';
            if (escId && escId !== task.approver_ID && escId !== task.employee_ID) {
                await UPDATE(ApprovalTasks).set({
                    status: 'Escalated',
                    escalatedTo_ID: escId
                }).where({ ID: task.ID });
                await emitNotification(entities, {
                    notificationType: 'APPROVAL_SLA_ESCALATION',
                    channel: 'Email',
                    recipient_ID: escId,
                    subject: `SLA Escalation: Pending Approval (${task.project_ID})`,
                    message: `Approval task ${task.ID} breached SLA (${cfg.approvalSlaDays}d) and escalated to you.`,
                    relatedEntity: 'ApprovalTasks',
                    relatedKey: task.ID,
                    isMandatory: true
                }, ctx);
                escalatedCount++;
                sentCount++;
            }
        }
    }

    // 3. Assignments ending within 14 days (Sec 6.2)
    const allAllocs = await SELECT.from(Allocations);
    for (const a of allAllocs) {
        if (!a.endDate) continue;
        const daysLeft = diffDays(a.endDate, refDate);
        if (Number.isFinite(daysLeft) && daysLeft >= 0 && daysLeft <= 14) {
            const proj = await SELECT.one.from(Projects).columns('projectManager_ID').where({ ID: a.project_ID });
            if (proj && proj.projectManager_ID) {
                await emitNotification(entities, {
                    notificationType: 'ALLOC_ENDING_SOON',
                    channel: 'InApp',
                    recipient_ID: proj.projectManager_ID,
                    subject: `Assignment Ending in ${daysLeft}d (${a.resource_ID} on ${a.project_ID})`,
                    message: `Assignment of ${a.resource_ID} on ${a.project_ID} (${a.moduleCode}) ends on ${a.endDate}.`,
                    relatedEntity: 'Allocations',
                    relatedKey: a.ID
                }, ctx);
                sentCount++;
            }
        }
    }

    if (writeAuditFn) {
        await writeAuditFn({
            entityName: 'NotificationLogs',
            entityKey: refDate,
            action: 'REMINDER_JOB',
            fieldName: '*',
            oldValue: '',
            newValue: `sent=${sentCount}, escalated=${escalatedCount}`,
            reason: 'Executed automated reminder and SLA escalation sweep',
            ctx
        });
    }

    return { paused: false, sentCount, escalatedCount, defaulterCount: defaulters.filter((x) => x.isDefaulter).length };
}

module.exports = {
    APPROVED_STATUSES,
    emitNotification,
    getWeeklyGrid,
    saveWeeklyGrid,
    copyPreviousWeek,
    validateTimesheetEntries,
    submitTimesheet,
    recallTimesheet,
    getApproverInbox,
    reviewApprovalTasks,
    releaseBillingBatch,
    getDefaulters,
    runReminderJob
};
