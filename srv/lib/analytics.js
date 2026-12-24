'use strict';

const XLSX = require('xlsx');
const { toUtcMs, diffDays, loadAdminConfigMap, getMondayAndSunday } = require('./validations');
const { APPROVED_STATUSES } = require('./workflows');

const TICKET_CATS = ['Incident', 'CR', 'Event', 'Problem'];

function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
}

function inDateRange(dStr, startDate, endDate) {
    if (!dStr) return false;
    if (startDate && dStr < startDate) return false;
    if (endDate && dStr > endDate) return false;
    return true;
}

function initCategoryBuckets() {
    return {
        Incident: { supportedCount: 0, hours: 0, open: 0, inProgress: 0, closed: 0, resolvedInPeriod: 0, avgResolutionHours: 0, avgElapsedDays: 0 },
        CR: { supportedCount: 0, hours: 0, open: 0, inProgress: 0, closed: 0, resolvedInPeriod: 0, avgResolutionHours: 0, avgElapsedDays: 0 },
        Event: { supportedCount: 0, hours: 0, open: 0, inProgress: 0, closed: 0, resolvedInPeriod: 0, avgResolutionHours: 0, avgElapsedDays: 0 },
        Problem: { supportedCount: 0, hours: 0, open: 0, inProgress: 0, closed: 0, resolvedInPeriod: 0, avgResolutionHours: 0, avgElapsedDays: 0 }
    };
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthLabel(ym) {
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || 'Unknown';
    const [year, mon] = ym.split('-');
    const idx = Number(mon) - 1;
    return `${MONTH_NAMES[idx] || mon} ${year}`;
}

function ageBucket(daysOpen) {
    if (daysOpen <= 2) return '0-2d';
    if (daysOpen <= 7) return '3-7d';
    if (daysOpen <= 15) return '8-15d';
    return '>15d';
}

function computeMonthlyTicketAgeing(ticketList, refDate, startDate, endDate) {
    const byMonth = {};
    const effectiveRef = refDate || endDate || new Date().toISOString().slice(0, 10);

    for (const t of ticketList) {
        const created = t.createdDate || t.date;
        if (!created) continue;
        if ((startDate || endDate) && !inDateRange(created, startDate, endDate)) continue;
        const ym = String(created).slice(0, 7);
        if (!byMonth[ym]) {
            byMonth[ym] = {
                month: ym,
                monthLabel: formatMonthLabel(ym),
                totalTickets: 0,
                openCount: 0,
                inProgressCount: 0,
                closedCount: 0,
                bucket0To2d: 0,
                bucket3To7d: 0,
                bucket8To15d: 0,
                bucketOver15d: 0,
                _openAgeSum: 0,
                _openActiveCount: 0,
                _ticketNos: new Set()
            };
        }
        const m = byMonth[ym];
        m.totalTickets++;
        if (t.ticketNo) m._ticketNos.add(t.ticketNo);

        const dStatus = t.dashboardStatus || 'Open';
        if (dStatus === 'Closed') {
            m.closedCount++;
        } else {
            if (dStatus === 'In Progress') m.inProgressCount++;
            else m.openCount++;

            const ageD = Math.max(0, diffDays(effectiveRef, created) || 0);
            m._openAgeSum += ageD;
            m._openActiveCount++;

            const b = ageBucket(ageD);
            if (b === '0-2d') m.bucket0To2d++;
            else if (b === '3-7d') m.bucket3To7d++;
            else if (b === '8-15d') m.bucket8To15d++;
            else m.bucketOver15d++;
        }
    }

    return Object.values(byMonth)
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((m) => ({
            month: m.month,
            monthLabel: m.monthLabel,
            totalTickets: m.totalTickets,
            openCount: m.openCount,
            inProgressCount: m.inProgressCount,
            closedCount: m.closedCount,
            bucket0To2d: m.bucket0To2d,
            bucket3To7d: m.bucket3To7d,
            bucket8To15d: m.bucket8To15d,
            bucketOver15d: m.bucketOver15d,
            avgOpenAgeDays: m._openActiveCount > 0 ? round2(m._openAgeSum / m._openActiveCount) : 0,
            ticketNos: Array.from(m._ticketNos).join(', ')
        }));
}

function getVisibleApprovedLogs(logs, includePending = false) {
    if (includePending) return logs;
    return logs.filter((l) => APPROVED_STATUSES.has(l.approvalStatus));
}

async function resolveVisibleProjectSet(ctx, Projects, ProjectModules, Allocations) {
    if (!ctx || ctx.isHead || ctx.isPMO) return null;
    const allProjs = await SELECT.from(Projects);
    const vis = new Set();
    for (const p of allProjs) {
        if (p.isHomeProject) vis.add(p.ID);
        if (ctx.isProjectManager && ctx.resourceId && p.projectManager_ID === ctx.resourceId) vis.add(p.ID);
    }
    if (ctx.isModuleManager && ctx.resourceId) {
        const mods = await SELECT.from(ProjectModules).where({ moduleLead_ID: ctx.resourceId });
        mods.forEach((m) => vis.add(m.project_ID));
    }
    if (ctx.resourceId) {
        const allocs = await SELECT.from(Allocations).where({ resource_ID: ctx.resourceId });
        allocs.forEach((a) => vis.add(a.project_ID));
    }
    return vis;
}

async function getDashboardData({ scope = 'Practice', startDate, endDate, projectId, departmentId, employeeId, includePending = false }, ctx, entities) {
    const {
        Projects, ProjectModules, Resources, Allocations, Tickets, WorkLogs, Timesheets,
        ApprovalTasks, Departments, AdminConfigs
    } = entities;

    const [projects, projMods, resources, allocs, tickets, allLogs, timesheets, tasks, depts, cfg] = await Promise.all([
        SELECT.from(Projects),
        SELECT.from(ProjectModules),
        SELECT.from(Resources),
        SELECT.from(Allocations),
        SELECT.from(Tickets),
        SELECT.from(WorkLogs),
        SELECT.from(Timesheets),
        SELECT.from(ApprovalTasks),
        SELECT.from(Departments),
        loadAdminConfigMap(AdminConfigs)
    ]);

    const visSet = await resolveVisibleProjectSet(ctx, Projects, ProjectModules, Allocations);
    const projMap = Object.fromEntries(projects.map((p) => [p.ID, p]));
    const resMap = Object.fromEntries(resources.map((r) => [r.ID, r]));
    const deptMap = Object.fromEntries(depts.map((d) => [d.ID, d]));
    const tkMap = Object.fromEntries(tickets.map((t) => [t.ID, t]));

    const refDate = endDate || new Date().toISOString().slice(0, 10);
    const pStart = startDate || '2026-01-01';
    const pEnd = endDate || '2026-12-31';

    let scopedEmpId = employeeId && employeeId !== '__ALL__' ? employeeId : null;
    if (scope === 'User' && !scopedEmpId) scopedEmpId = ctx && ctx.resourceId;

    const filterProj = (pid) => {
        if (visSet && pid && !visSet.has(pid)) return false;
        if (projectId && projectId !== '__ALL__' && pid !== projectId) return false;
        if (departmentId && departmentId !== '__ALL__') {
            const p = pid ? projMap[pid] : null;
            if (!p || p.owningDepartment_ID !== departmentId) return false;
        }
        return true;
    };

    const periodLogsAll = allLogs.filter((l) => {
        if (!inDateRange(l.date, pStart, pEnd)) return false;
        if (scopedEmpId && l.employee_ID !== scopedEmpId) return false;
        if (l.project_ID && !filterProj(l.project_ID)) return false;
        if (scope === 'User' && scopedEmpId && l.employee_ID !== scopedEmpId) return false;
        return true;
    });

    const countedLogs = getVisibleApprovedLogs(periodLogsAll, Boolean(includePending));
    const totalApprovedHours = round2(countedLogs.reduce((s, l) => s + (Number(l.hours) || 0), 0));
    const billableHours = round2(countedLogs.filter((l) => l.isBillable !== false && l.project_ID && !(projMap[l.project_ID] && projMap[l.project_ID].isHomeProject)).reduce((s, l) => s + (Number(l.hours) || 0), 0));
    const nonBillableHours = round2(totalApprovedHours - billableHours);

    // Strictly separate 4 Ticket Categories
    const categories = initCategoryBuckets();
    const supportedTicketIdsByCat = { Incident: new Set(), CR: new Set(), Event: new Set(), Problem: new Set() };
    for (const l of countedLogs) {
        if (!l.ticket_ID) continue;
        const tk = tkMap[l.ticket_ID];
        const cat = TICKET_CATS.includes(l.ticketCategory) ? l.ticketCategory : (tk && TICKET_CATS.includes(tk.category) ? tk.category : null);
        if (!cat) continue;
        supportedTicketIdsByCat[cat].add(l.ticket_ID);
        categories[cat].hours = round2(categories[cat].hours + (Number(l.hours) || 0));
    }

    const agingBuckets = { '0-2d': 0, '3-7d': 0, '8-15d': 0, '>15d': 0 };
    const filteredTickets = tickets.filter((t) => {
        if (t.project_ID && !filterProj(t.project_ID)) return false;
        if (scopedEmpId && t.resource_ID !== scopedEmpId && t.onBehalfOf_ID !== scopedEmpId) return false;
        return true;
    });

    for (const t of filteredTickets) {
        const cat = TICKET_CATS.includes(t.category) ? t.category : 'Incident';
        const dStatus = t.dashboardStatus || 'Open';
        if (dStatus === 'Closed') categories[cat].closed++;
        else if (dStatus === 'In Progress') categories[cat].inProgress++;
        else categories[cat].open++;

        if (dStatus !== 'Closed') {
            const ageD = Math.max(0, diffDays(refDate, t.createdDate || t.date || refDate) || 0);
            agingBuckets[ageBucket(ageD)]++;
        } else if (t.resolvedDate && inDateRange(t.resolvedDate, pStart, pEnd)) {
            categories[cat].resolvedInPeriod++;
        }
    }

    // Avg resolution hours & elapsed time per category using ALL approved hours on resolved tickets
    for (const cat of TICKET_CATS) {
        categories[cat].supportedCount = supportedTicketIdsByCat[cat].size;
        const closedInPeriod = filteredTickets.filter((t) => (t.category || 'Incident') === cat && (t.dashboardStatus === 'Closed') && (!t.resolvedDate || inDateRange(t.resolvedDate, pStart, pEnd)));
        if (closedInPeriod.length > 0) {
            const closedIds = new Set(closedInPeriod.map((t) => t.ID));
            const sumApprovedOnClosed = allLogs
                .filter((l) => APPROVED_STATUSES.has(l.approvalStatus) && l.ticket_ID && closedIds.has(l.ticket_ID))
                .reduce((s, l) => s + (Number(l.hours) || 0), 0);
            const sumElapsedDays = closedInPeriod.reduce((s, t) => s + Math.max(0, diffDays(t.resolvedDate || t.date, t.createdDate || t.date) || 0), 0);
            categories[cat].avgResolutionHours = round2(sumApprovedOnClosed / closedInPeriod.length);
            categories[cat].avgElapsedDays = round2(sumElapsedDays / closedInPeriod.length);
        }
    }

    // Utilization & Budget Health
    const activeResources = scopedEmpId
        ? resources.filter((r) => r.ID === scopedEmpId)
        : resources.filter((r) => r.status === 'Active' && (!departmentId || departmentId === '__ALL__' || r.homeDepartment_ID === departmentId));
    const expectedPracticeHours = Math.max(1, activeResources.length * 160);
    const utilizationPct = round2((totalApprovedHours / expectedPracticeHours) * 100);

    const budgetHealth = { green: 0, amber: 0, red: 0 };
    const projectHealthRows = [];
    for (const p of projects) {
        if (p.isHomeProject || !filterProj(p.ID)) continue;
        const modHrs = projMods.filter((pm) => pm.project_ID === p.ID).reduce((s, pm) => s + (Number(pm.budgetedHours) || 0), 0);
        const actualHrs = countedLogs.filter((l) => l.project_ID === p.ID).reduce((s, l) => s + (Number(l.hours) || 0), 0);
        const consumedPct = modHrs > 0 ? round2((actualHrs / modHrs) * 100) : 0;
        const amber = Number(p.amberThresholdPct) || 80;
        const red = Number(p.redThresholdPct) || 100;
        let rag = 'Green';
        if (modHrs > 0 && consumedPct >= red) { rag = 'Red'; budgetHealth.red++; }
        else if (modHrs > 0 && consumedPct >= amber) { rag = 'Amber'; budgetHealth.amber++; }
        else { budgetHealth.green++; }

        projectHealthRows.push({
            projectId: p.ID,
            projectName: p.name,
            owningDepartmentName: (deptMap[p.owningDepartment_ID] && deptMap[p.owningDepartment_ID].name) || '',
            budgetedHours: round2(modHrs),
            approvedHours: round2(actualHrs),
            consumedPct,
            health: rag
        });
    }

    const pendingApprovals = tasks.filter((t) => (t.status === 'Pending' || t.status === 'Escalated') && (!t.project_ID || filterProj(t.project_ID)));
    const submittedOnTimeCount = timesheets.filter((ts) => ['Submitted', 'Project Manager approved', 'Approved', 'Released for billing', 'Invoiced'].includes(ts.status)).length;
    const compliancePct = timesheets.length > 0 ? round2((submittedOnTimeCount / timesheets.length) * 100) : 100;

    return {
        scope,
        periodStart: pStart,
        periodEnd: pEnd,
        totalApprovedHours,
        billableHours,
        nonBillableHours,
        billableMixPct: totalApprovedHours > 0 ? round2((billableHours / totalApprovedHours) * 100) : 0,
        utilizationPct,
        targetUtilizationPct: Number(cfg.targetUtilizationPct) || 80,
        compliancePct,
        pendingApprovalCount: pendingApprovals.length,
        overAllocatedCount: resources.filter((r) => {
            const pct = allocs.filter((a) => a.resource_ID === r.ID).reduce((s, a) => s + (Number(a.allocationPct) || 0), 0);
            return pct > 100;
        }).length,
        ticketCategories: TICKET_CATS.map((cat) => ({ category: cat, ...categories[cat] })),
        agingBuckets: Object.entries(agingBuckets).map(([bucket, count]) => ({ bucket, count })),
        monthlyTicketAgeing: computeMonthlyTicketAgeing(filteredTickets, refDate, pStart, pEnd),
        budgetHealth,
        projectHealthRows,
        teamBacklogRows: pendingApprovals.map((t) => ({
            taskId: t.ID,
            projectId: t.project_ID || '',
            moduleCode: t.moduleCode || '',
            employeeName: (resMap[t.employee_ID] && resMap[t.employee_ID].name) || t.employee_ID,
            approverRole: t.approverRole,
            status: t.status
        }))
    };
}

async function getOperationalReport({ reportType, startDate, endDate, projectId, departmentId, moduleCode, employeeId, ticketCategory, budgetVersionId, includePending = false }, ctx, entities) {
    const {
        Projects, ProjectModules, Resources, Allocations, Tickets, WorkLogs, Timesheets,
        ApprovalTasks, BillingBatches, BudgetVersions, BudgetLines, Departments, Customers, Shifts
    } = entities;

    const pStart = startDate || '2026-01-01';
    const pEnd = endDate || '2026-12-31';

    const [projects, projMods, resources, allocs, tickets, allLogs, timesheets, tasks, batches, bvRows, blRows, depts, custs] = await Promise.all([
        SELECT.from(Projects),
        SELECT.from(ProjectModules),
        SELECT.from(Resources),
        SELECT.from(Allocations),
        SELECT.from(Tickets),
        SELECT.from(WorkLogs),
        SELECT.from(Timesheets),
        SELECT.from(ApprovalTasks),
        SELECT.from(BillingBatches),
        SELECT.from(BudgetVersions),
        SELECT.from(BudgetLines),
        SELECT.from(Departments),
        SELECT.from(Customers)
    ]);

    const visSet = await resolveVisibleProjectSet(ctx, Projects, ProjectModules, Allocations);
    const projMap = Object.fromEntries(projects.map((p) => [p.ID, p]));
    const resMap = Object.fromEntries(resources.map((r) => [r.ID, r]));
    const deptMap = Object.fromEntries(depts.map((d) => [d.ID, d]));
    const custMap = Object.fromEntries(custs.map((c) => [c.ID, c]));
    const tkMap = Object.fromEntries(tickets.map((t) => [t.ID, t]));
    const tsMap = Object.fromEntries(timesheets.map((ts) => [ts.ID, ts]));

    const inScopeLog = (l) => {
        if (!inDateRange(l.date, pStart, pEnd)) return false;
        if (visSet && l.project_ID && !visSet.has(l.project_ID)) return false;
        if (projectId && projectId !== '__ALL__' && l.project_ID !== projectId) return false;
        if (moduleCode && moduleCode !== '__ALL__' && l.module !== moduleCode) return false;
        if (employeeId && employeeId !== '__ALL__' && l.employee_ID !== employeeId) return false;
        const cat = l.ticketCategory || 'Non-Ticket';
        if (ticketCategory && ticketCategory !== '__ALL__' && cat !== ticketCategory) return false;
        return true;
    };

    if (reportType === 'REPORT_1') {
        const logs = allLogs.filter(inScopeLog).map((l) => {
            const p = l.project_ID ? projMap[l.project_ID] : null;
            const emp = resMap[l.employee_ID] || {};
            const dept = deptMap[l.homeDepartment_ID || emp.homeDepartment_ID] || {};
            const tk = l.ticket_ID ? tkMap[l.ticket_ID] : null;
            const ts = l.timesheet_ID ? tsMap[l.timesheet_ID] : null;
            const logTasks = tasks.filter((t) => t.workLog_ID === l.ID);
            const mlDecision = logTasks.find((t) => t.approvalLevel === 1);
            const pmDecision = logTasks.find((t) => t.approvalLevel === 2);
            return {
                workLogId: l.ID,
                timesheetId: l.timesheet_ID || '',
                timesheetStatus: (ts && ts.status) || l.approvalStatus || 'Draft',
                submittedAt: (ts && ts.submittedAt) || '',
                date: l.date,
                employeeId: l.employee_ID,
                emplId: emp.emplId || l.employee_ID,
                employeeName: emp.name || l.employee_ID,
                location: emp.location || '',
                jobTitle: emp.jobTitle || '',
                homeDepartmentName: dept.name || emp.deptName || '',
                shiftCode: emp.defaultShift_code || '8/5',
                projectId: l.project_ID || '',
                projectName: (p && p.name) || 'Non-Billable / Internal',
                moduleCode: l.module || '',
                ticketCategory: l.ticketCategory || 'Non-Ticket',
                ticketId: l.ticket_ID || '',
                ticketNo: (tk && tk.ticketNo) || '',
                ticketTitle: (tk && tk.description) || '',
                activityType: l.activityType_code || '',
                hours: round2(l.hours),
                expectedHours: (ts && Number(ts.expectedHours)) || 40,
                isBillable: l.isBillable !== false,
                description: l.description || '',
                approvalStatus: l.approvalStatus || 'Draft',
                mlDecision: mlDecision ? `${mlDecision.status} (${mlDecision.decidedBy || '-'})` : 'N/A',
                pmDecision: pmDecision ? `${pmDecision.status} (${pmDecision.decidedBy || '-'})` : 'Pending'
            };
        });
        return { reportType: 'REPORT_1', title: 'User-wise Timesheet Report', rows: logs };
    }

    if (reportType === 'REPORT_2') {
        const logs = getVisibleApprovedLogs(allLogs.filter(inScopeLog), Boolean(includePending));
        const modTotals = {};
        const groups = new Map();

        for (const l of logs) {
            const pId = l.project_ID || 'INTERNAL';
            const mod = l.module || 'General';
            modTotals[`${pId}::${mod}`] = (modTotals[`${pId}::${mod}`] || 0) + (Number(l.hours) || 0);
            const gKey = `${pId}::${mod}::${l.employee_ID}`;
            if (!groups.has(gKey)) {
                const p = projMap[pId];
                const emp = resMap[l.employee_ID] || {};
                const dept = deptMap[emp.homeDepartment_ID] || {};
                groups.set(gKey, {
                    projectId: pId,
                    projectName: (p && p.name) || 'Internal / Non-Billable',
                    moduleCode: mod,
                    employeeId: l.employee_ID,
                    employeeName: emp.name || l.employee_ID,
                    homeDepartmentName: dept.name || '',
                    poolType: emp.poolType || 'Dedicated',
                    incidentHours: 0,
                    crHours: 0,
                    eventHours: 0,
                    problemHours: 0,
                    nonTicketHours: 0,
                    totalHours: 0,
                    billableHours: 0,
                    nonBillableHours: 0,
                    distinctIncidents: new Set(),
                    distinctCRs: new Set(),
                    distinctEvents: new Set(),
                    distinctProblems: new Set()
                });
            }
            const g = groups.get(gKey);
            const hrs = Number(l.hours) || 0;
            const cat = l.ticketCategory || 'Non-Ticket';
            if (cat === 'Incident') { g.incidentHours += hrs; if (l.ticket_ID) g.distinctIncidents.add(l.ticket_ID); }
            else if (cat === 'CR') { g.crHours += hrs; if (l.ticket_ID) g.distinctCRs.add(l.ticket_ID); }
            else if (cat === 'Event') { g.eventHours += hrs; if (l.ticket_ID) g.distinctEvents.add(l.ticket_ID); }
            else if (cat === 'Problem') { g.problemHours += hrs; if (l.ticket_ID) g.distinctProblems.add(l.ticket_ID); }
            else { g.nonTicketHours += hrs; }

            g.totalHours += hrs;
            if (l.isBillable !== false && !(projMap[pId] && projMap[pId].isHomeProject)) g.billableHours += hrs;
            else g.nonBillableHours += hrs;
        }

        const rows = Array.from(groups.values()).map((g) => {
            const modTot = modTotals[`${g.projectId}::${g.moduleCode}`] || 1;
            return {
                projectId: g.projectId,
                projectName: g.projectName,
                moduleCode: g.moduleCode,
                employeeId: g.employeeId,
                employeeName: g.employeeName,
                homeDepartmentName: g.homeDepartmentName,
                poolType: g.poolType,
                incidentHours: round2(g.incidentHours),
                crHours: round2(g.crHours),
                eventHours: round2(g.eventHours),
                problemHours: round2(g.problemHours),
                nonTicketHours: round2(g.nonTicketHours),
                totalHours: round2(g.totalHours),
                billableHours: round2(g.billableHours),
                nonBillableHours: round2(g.nonBillableHours),
                incidentTickets: g.distinctIncidents.size,
                crTickets: g.distinctCRs.size,
                eventTickets: g.distinctEvents.size,
                problemTickets: g.distinctProblems.size,
                ticketIds: Array.from(new Set([...g.distinctIncidents, ...g.distinctCRs, ...g.distinctEvents, ...g.distinctProblems])),
                ticketNos: Array.from(new Set([...g.distinctIncidents, ...g.distinctCRs, ...g.distinctEvents, ...g.distinctProblems]))
                    .map((tid) => (tkMap[tid] && tkMap[tid].ticketNo) || '')
                    .filter(Boolean)
                    .join(', '),
                moduleSharePct: round2((g.totalHours / modTot) * 100)
            };
        });
        return { reportType: 'REPORT_2', title: 'Project / Module / User Time & Category Pivot', rows };
    }

    if (reportType === 'REPORT_3') {
        // Both PM Ready-to-Release billable lines AND PMO Billing Batches
        const readyLines = allLogs.filter((l) =>
            inScopeLog(l) &&
            l.approvalStatus === 'Approved' &&
            l.isBillable !== false &&
            l.project_ID &&
            !(projMap[l.project_ID] && projMap[l.project_ID].isHomeProject)
        ).map((l) => {
            const p = projMap[l.project_ID] || {};
            const emp = resMap[l.employee_ID] || {};
            const tk = l.ticket_ID ? tkMap[l.ticket_ID] : null;
            const rate = Number(emp.hourlyRate) || 95;
            return {
                workLogId: l.ID,
                projectId: l.project_ID,
                projectName: p.name || l.project_ID,
                moduleCode: l.module || '',
                employeeId: l.employee_ID,
                employeeName: emp.name || l.employee_ID,
                ticketCategory: l.ticketCategory || 'Non-Ticket',
                ticketId: l.ticket_ID || '',
                ticketNo: (tk && tk.ticketNo) || '',
                date: l.date,
                hours: round2(l.hours),
                rate,
                amount: round2(Number(l.hours) * rate),
                currency: p.currency || 'USD',
                approvalStatus: l.approvalStatus
            };
        });

        const visibleBatches = batches.filter((b) => (!visSet || visSet.has(b.project_ID)) && (!projectId || projectId === '__ALL__' || b.project_ID === projectId))
            .map((b) => {
                const p = projMap[b.project_ID] || {};
                const cust = custMap[b.customer_ID || p.customer_ID] || {};
                const dept = deptMap[b.owningDepartment_ID || p.owningDepartment_ID] || {};
                const batchLogs = allLogs.filter((l) => l.billingBatchId === b.batchNumber && l.ticket_ID);
                const derivedIds = Array.from(new Set(batchLogs.map((l) => l.ticket_ID)));
                const derivedNos = Array.from(new Set(derivedIds.map((tid) => (tkMap[tid] && tkMap[tid].ticketNo) || '').filter(Boolean)));
                return {
                    ...b,
                    projectName: p.name || b.project_ID,
                    customerName: cust.name || '',
                    poNumber: cust.poNumber || '',
                    contractRef: cust.contractRef || '',
                    owningDepartmentName: dept.name || '',
                    ticketNos: b.ticketNos || derivedNos.join(', '),
                    ticketIdsJson: b.ticketIdsJson || JSON.stringify(derivedIds)
                };
            });

        return { reportType: 'REPORT_3', title: 'PM Billable Release & PMO Invoicing Report', rows: visibleBatches, readyToRelease: readyLines };
    }

    if (reportType === 'REPORT_4') {
        // Inter-departmental cross-charge: Approved billable hours where employee homeDept != project owningDept
        const logs = getVisibleApprovedLogs(allLogs.filter(inScopeLog), false).filter((l) => {
            if (l.isBillable === false || !l.project_ID) return false;
            const p = projMap[l.project_ID];
            const emp = resMap[l.employee_ID];
            if (!p || p.isHomeProject || !emp) return false;
            const empDept = l.homeDepartment_ID || emp.homeDepartment_ID;
            const projDept = p.owningDepartment_ID;
            if (!empDept || !projDept || empDept === projDept) return false;
            if (departmentId && departmentId !== '__ALL__' && empDept !== departmentId && projDept !== departmentId) return false;
            return true;
        });

        const deptNet = {};
        const rows = logs.map((l) => {
            const p = projMap[l.project_ID];
            const emp = resMap[l.employee_ID];
            const tk = l.ticket_ID ? tkMap[l.ticket_ID] : null;
            const homeDeptId = l.homeDepartment_ID || emp.homeDepartment_ID;
            const ownerDeptId = p.owningDepartment_ID;
            const homeDept = deptMap[homeDeptId] || {};
            const ownerDept = deptMap[ownerDeptId] || {};
            const rate = Number(homeDept.internalTransferRate) || 65;
            const hrs = round2(l.hours);
            const chargeAmount = round2(hrs * rate);

            deptNet[homeDeptId] = deptNet[homeDeptId] || { departmentId: homeDeptId, departmentName: homeDept.name || homeDeptId, hoursLent: 0, hoursBorrowed: 0, netCharge: 0 };
            deptNet[ownerDeptId] = deptNet[ownerDeptId] || { departmentId: ownerDeptId, departmentName: ownerDept.name || ownerDeptId, hoursLent: 0, hoursBorrowed: 0, netCharge: 0 };
            deptNet[homeDeptId].hoursLent = round2(deptNet[homeDeptId].hoursLent + hrs);
            deptNet[homeDeptId].netCharge = round2(deptNet[homeDeptId].netCharge + chargeAmount);
            deptNet[ownerDeptId].hoursBorrowed = round2(deptNet[ownerDeptId].hoursBorrowed + hrs);
            deptNet[ownerDeptId].netCharge = round2(deptNet[ownerDeptId].netCharge - chargeAmount);

            return {
                month: String(l.date).slice(0, 7),
                employeeId: emp.ID,
                emplId: emp.emplId || emp.ID,
                employeeName: emp.name,
                location: emp.location || '',
                jobTitle: emp.jobTitle || '',
                grade: emp.grade || 'Consultant',
                homeProjectId: emp.homeProject_ID || 'P_HOME',
                homeDepartmentId: homeDeptId,
                homeDepartmentName: homeDept.name || homeDeptId,
                projectId: p.ID,
                projectName: p.name,
                owningDepartmentId: ownerDeptId,
                owningDepartmentName: ownerDept.name || ownerDeptId,
                billableHours: hrs,
                internalTransferRate: rate,
                chargeAmount,
                ticketCategory: l.ticketCategory || 'Non-Ticket',
                ticketId: l.ticket_ID || '',
                ticketNo: (tk && tk.ticketNo) || '',
                approvalStatus: l.approvalStatus,
                billingBatchId: l.billingBatchId || 'Unbatched'
            };
        });

        return { reportType: 'REPORT_4', title: 'Inter-Departmental Monthly Billable Settlement (IDB)', rows, matrixSummary: Object.values(deptNet) };
    }

    if (reportType === 'REPORT_5') {
        const logs = getVisibleApprovedLogs(allLogs.filter(inScopeLog), Boolean(includePending));
        const rows = [];

        for (const pm of projMods) {
            const p = projMap[pm.project_ID];
            if (!p || p.isHomeProject) continue;
            if (visSet && !visSet.has(p.ID)) continue;
            if (projectId && projectId !== '__ALL__' && p.ID !== projectId) continue;
            if (moduleCode && moduleCode !== '__ALL__' && pm.moduleCode !== moduleCode) continue;

            let budgetedHours = Number(pm.budgetedHours) || 0;
            if (budgetVersionId) {
                const bvLines = blRows.filter((bl) => bl.budgetVersion_ID === budgetVersionId && bl.moduleCode === pm.moduleCode);
                if (bvLines.length > 0) budgetedHours = bvLines.reduce((s, bl) => s + (Number(bl.totalPlannedHours) || 0), 0);
            } else {
                const latestBv = bvRows.filter((bv) => bv.project_ID === p.ID && bv.status === 'Approved').sort((a, b) => b.versionNo - a.versionNo)[0];
                if (latestBv) {
                    const bvLines = blRows.filter((bl) => bl.budgetVersion_ID === latestBv.ID && bl.moduleCode === pm.moduleCode);
                    if (bvLines.length > 0) budgetedHours = bvLines.reduce((s, bl) => s + (Number(bl.totalPlannedHours) || 0), 0);
                }
            }

            const modLogs = logs.filter((l) => l.project_ID === p.ID && l.module === pm.moduleCode);
            const actualHours = round2(modLogs.reduce((s, l) => s + (Number(l.hours) || 0), 0));
            const varianceHours = round2(actualHours - budgetedHours);
            const consumedPct = budgetedHours > 0 ? round2((actualHours / budgetedHours) * 100) : 0;
            const amber = Number(p.amberThresholdPct) || 80;
            const red = Number(p.redThresholdPct) || 100;
            const health = consumedPct >= red && budgetedHours > 0 ? 'Red' : (consumedPct >= amber && budgetedHours > 0 ? 'Amber' : 'Green');

            const catSum = { Incident: 0, CR: 0, Event: 0, Problem: 0, NonTicket: 0 };
            modLogs.forEach((l) => {
                const c = l.ticketCategory || 'Non-Ticket';
                if (c === 'Incident') catSum.Incident += Number(l.hours) || 0;
                else if (c === 'CR') catSum.CR += Number(l.hours) || 0;
                else if (c === 'Event') catSum.Event += Number(l.hours) || 0;
                else if (c === 'Problem') catSum.Problem += Number(l.hours) || 0;
                else catSum.NonTicket += Number(l.hours) || 0;
            });

            rows.push({
                projectId: p.ID,
                projectName: p.name,
                moduleCode: pm.moduleCode,
                moduleName: pm.moduleName || pm.moduleCode,
                budgetedHours: round2(budgetedHours),
                actualHours,
                varianceHours,
                consumedPct,
                health,
                forecastAtCompletion: round2(actualHours * 1.15),
                incidentHours: round2(catSum.Incident),
                crHours: round2(catSum.CR),
                eventHours: round2(catSum.Event),
                problemHours: round2(catSum.Problem),
                nonTicketHours: round2(catSum.NonTicket)
            });
        }
        return { reportType: 'REPORT_5', title: 'Project & Module Budgeted vs Actual & Forecast', rows };
    }

    if (reportType === 'REPORT_6') {
        const scopedTickets = tickets.filter((t) => {
            if (visSet && t.project_ID && !visSet.has(t.project_ID)) return false;
            if (projectId && projectId !== '__ALL__' && t.project_ID !== projectId) return false;
            if (departmentId && departmentId !== '__ALL__') {
                const p = t.project_ID ? projMap[t.project_ID] : null;
                if (!p || p.owningDepartment_ID !== departmentId) return false;
            }
            if (moduleCode && moduleCode !== '__ALL__' && t.module !== moduleCode) return false;
            if (employeeId && employeeId !== '__ALL__' && t.resource_ID !== employeeId && t.onBehalfOf_ID !== employeeId) return false;
            const cat = t.category || 'Incident';
            if (ticketCategory && ticketCategory !== '__ALL__' && cat !== ticketCategory) return false;
            return true;
        });
        const rows = computeMonthlyTicketAgeing(scopedTickets, pEnd, pStart, pEnd);
        return { reportType: 'REPORT_6', title: 'Monthly Ticket Ageing Analysis', rows };
    }

    throw new Error(`Unsupported reportType "${reportType}". Expected REPORT_1 .. REPORT_6.`);
}

async function getKpiReport({ startDate, endDate, projectId, departmentId }, ctx, entities) {
    const { Projects, ProjectModules, Resources, Allocations, Tickets, WorkLogs, Timesheets, ApprovalTasks, LeaveRecords, AdminConfigs } = entities;
    const pStart = startDate || '2026-01-01';
    const pEnd = endDate || '2026-12-31';

    const [projects, projMods, resources, allocs, tickets, allLogs, timesheets, tasks, leaves, cfg] = await Promise.all([
        SELECT.from(Projects),
        SELECT.from(ProjectModules),
        SELECT.from(Resources),
        SELECT.from(Allocations),
        SELECT.from(Tickets),
        SELECT.from(WorkLogs),
        SELECT.from(Timesheets),
        SELECT.from(ApprovalTasks),
        SELECT.from(LeaveRecords),
        loadAdminConfigMap(AdminConfigs)
    ]);

    const visSet = await resolveVisibleProjectSet(ctx, Projects, ProjectModules, Allocations);
    const projMap = Object.fromEntries(projects.map((p) => [p.ID, p]));
    const resMap = Object.fromEntries(resources.map((r) => [r.ID, r]));
    const tkMap = Object.fromEntries(tickets.map((t) => [t.ID, t]));

    const scopedLogs = allLogs.filter((l) => {
        if (!inDateRange(l.date, pStart, pEnd)) return false;
        if (visSet && l.project_ID && !visSet.has(l.project_ID)) return false;
        if (projectId && projectId !== '__ALL__' && l.project_ID !== projectId) return false;
        if (departmentId && departmentId !== '__ALL__' && l.homeDepartment_ID !== departmentId) return false;
        return true;
    });
    const approvedLogs = getVisibleApprovedLogs(scopedLogs, false);
    const filteredTickets = tickets.filter((t) => (!visSet || visSet.has(t.project_ID)) && (!projectId || projectId === '__ALL__' || t.project_ID === projectId));

    const totalApprovedHrs = round2(approvedLogs.reduce((s, l) => s + (Number(l.hours) || 0), 0));
    const billableApprovedHrs = round2(approvedLogs.filter((l) => l.isBillable !== false && l.project_ID && !(projMap[l.project_ID] && projMap[l.project_ID].isHomeProject)).reduce((s, l) => s + (Number(l.hours) || 0), 0));
    const capacityHrs = Math.max(1, resources.filter((r) => r.status === 'Active').length * 160);

    // KPI 1: Utilization & Billable Utilization
    const utilizationPct = round2((totalApprovedHrs / capacityHrs) * 100);
    const billableUtilPct = round2((billableApprovedHrs / capacityHrs) * 100);

    // KPI 2: Timesheet Compliance & Turnaround
    const submittedCount = timesheets.filter((ts) => ts.status !== 'Draft').length;
    const compliancePct = timesheets.length > 0 ? round2((submittedCount / timesheets.length) * 100) : 100;
    const decidedTasks = tasks.filter((t) => t.decidedAt && t.createdAt);
    const avgTurnaroundDays = decidedTasks.length > 0
        ? round2(decidedTasks.reduce((s, t) => s + Math.max(0, (new Date(t.decidedAt) - new Date(t.createdAt)) / 86400000), 0) / decidedTasks.length)
        : 0.5;

    // KPI 3: Unbilled & Revenue Leakage
    const unbilledApprovedHrs = round2(approvedLogs.filter((l) => l.isBillable !== false && l.approvalStatus === 'Approved' && l.project_ID && !(projMap[l.project_ID] && projMap[l.project_ID].isHomeProject)).reduce((s, l) => s + (Number(l.hours) || 0), 0));
    const leakageHrs = round2(approvedLogs.filter((l) => Boolean(l.billableAdjustedBy) && l.isBillable === false).reduce((s, l) => s + (Number(l.hours) || 0), 0));

    // KPI 4: Ticket Ageing (Open/In Progress across 4 categories separately)
    const openTks = filteredTickets.filter((t) => t.dashboardStatus !== 'Closed');
    const over15dCount = openTks.filter((t) => (diffDays(pEnd, t.createdDate || t.date || pEnd) || 0) > 15).length;

    // KPI 5: Incident SLA Compliance
    const resolvedIncidents = filteredTickets.filter((t) => (t.category || 'Incident') === 'Incident' && t.dashboardStatus === 'Closed');
    const slaMetIncidents = resolvedIncidents.filter((t) => String(t.slaClockStatus || '').toLowerCase() !== 'breached').length;
    const slaCompliancePct = resolvedIncidents.length > 0 ? round2((slaMetIncidents / resolvedIncidents.length) * 100) : 100;

    // KPI 6: Effort per Ticket (Approved hours on closed tickets)
    const closedIds = new Set(filteredTickets.filter((t) => t.dashboardStatus === 'Closed').map((t) => t.ID));
    const closedHrs = approvedLogs.filter((l) => l.ticket_ID && closedIds.has(l.ticket_ID)).reduce((s, l) => s + (Number(l.hours) || 0), 0);
    const avgEffortPerTicket = closedIds.size > 0 ? round2(closedHrs / closedIds.size) : 0;

    // KPI 7: CR Estimate vs Actual
    const crTks = filteredTickets.filter((t) => t.category === 'CR');
    const crPlanned = crTks.reduce((s, t) => s + (Number(t.plannedHours) || 0), 0);
    const crActual = approvedLogs.filter((l) => l.ticketCategory === 'CR').reduce((s, l) => s + (Number(l.hours) || 0), 0);
    const crRatioPct = crPlanned > 0 ? round2((crActual / crPlanned) * 100) : 0;

    // KPI 8: Problem Management Effectiveness
    const prbTks = filteredTickets.filter((t) => t.category === 'Problem');
    const prbHrs = approvedLogs.filter((l) => l.ticketCategory === 'Problem').reduce((s, l) => s + (Number(l.hours) || 0), 0);

    // KPI 9: Reopen & Repeat Incident Rate
    const incTotal = filteredTickets.filter((t) => t.category === 'Incident').length;
    const incRootCause = filteredTickets.filter((t) => t.category === 'Incident' && t.rootCauseFlag).length;

    // KPI 10: Event Management Noise
    const evtTks = filteredTickets.filter((t) => t.category === 'Event');
    const evtWorked = evtTks.filter((t) => approvedLogs.some((l) => l.ticket_ID === t.ID)).length;
    const evtNoisePct = evtTks.length > 0 ? round2((evtWorked / evtTks.length) * 100) : 0;

    // KPI 11: Overtime & Weekend Work
    const overtimeHrs = round2(approvedLogs.reduce((s, l) => s + (Number(l.overtimeHours) || 0), 0));

    // KPI 12: Shared-pool Allocation vs Actual
    const sharedResources = resources.filter((r) => r.poolType === 'Shared Pool');

    // KPI 13: Bench & Capacity Forecast
    const leaveHrs = leaves.reduce((s, lv) => s + (Number(lv.hoursPerDay) || 8), 0);
    const allocHrs = allocs.reduce((s, a) => s + (Number(a.hours) || 0), 0);
    const freeBenchCapacity = round2(Math.max(0, capacityHrs - leaveHrs - allocHrs));

    // KPI 14: Module Heat Map top module
    const modHoursMap = {};
    approvedLogs.forEach((l) => { if (l.module) modHoursMap[l.module] = (modHoursMap[l.module] || 0) + (Number(l.hours) || 0); });
    const topModuleEntry = Object.entries(modHoursMap).sort((a, b) => b[1] - a[1])[0] || ['None', 0];

    // KPI 15: Inter-Dept Settlement
    const idbData = await getOperationalReport({ reportType: 'REPORT_4', startDate: pStart, endDate: pEnd, projectId, departmentId }, ctx, entities);
    const idbHours = round2(idbData.rows.reduce((s, r) => s + r.billableHours, 0));

    // KPI 16: Project Profitability
    const estBilled = approvedLogs.filter((l) => l.isBillable !== false && l.project_ID && !(projMap[l.project_ID] && projMap[l.project_ID].isHomeProject))
        .reduce((s, l) => s + (Number(l.hours) || 0) * ((resMap[l.employee_ID] && Number(resMap[l.employee_ID].hourlyRate)) || 95), 0);
    const estCost = approvedLogs.reduce((s, l) => s + (Number(l.hours) || 0) * ((resMap[l.employee_ID] && (Number(resMap[l.employee_ID].hourlyRate) * 0.65)) || 60), 0);
    const marginPct = estBilled > 0 ? round2(((estBilled - estCost) / estBilled) * 100) : 0;

    return [
        { kpiNumber: 1, tier: 'Go-Live', name: 'Utilization & Billable Utilization', value: `${utilizationPct}% (${billableUtilPct}% billable)`, target: `${cfg.targetUtilizationPct}%`, status: utilizationPct >= Number(cfg.targetUtilizationPct) ? 'Success' : 'Warning', audience: 'Practice Head, Dept Mgr' },
        { kpiNumber: 2, tier: 'Go-Live', name: 'Timesheet Submission Compliance', value: `${compliancePct}% (${avgTurnaroundDays}d SLA)`, target: `${cfg.targetCompliancePct}%`, status: compliancePct >= Number(cfg.targetCompliancePct) ? 'Success' : 'Warning', audience: 'PMO, Managers' },
        { kpiNumber: 3, tier: 'Go-Live', name: 'Unbilled & Revenue Leakage', value: `${unbilledApprovedHrs}h unbilled / ${leakageHrs}h leakage`, target: '0h leakage', status: unbilledApprovedHrs > 0 || leakageHrs > 0 ? 'Warning' : 'Success', audience: 'PMO, Finance' },
        { kpiNumber: 4, tier: 'Go-Live', name: 'Ticket Ageing & Open Backlog', value: `${openTks.length} open (${over15dCount} >15d)`, target: '0 >15d', status: over15dCount > 0 ? 'Error' : 'Success', audience: 'PM, Module Lead' },
        { kpiNumber: 5, tier: 'Go-Live', name: 'Incident SLA Compliance', value: `${slaCompliancePct}% (${resolvedIncidents.length} closed)`, target: '95%', status: slaCompliancePct >= 95 ? 'Success' : 'Error', audience: 'PM, Customer' },
        { kpiNumber: 6, tier: 'Go-Live', name: 'Effort per Closed Ticket', value: `${avgEffortPerTicket}h avg (${closedIds.size} tickets)`, target: 'Baseline', status: 'Information', audience: 'Module Lead, Practice Head' },
        { kpiNumber: 7, tier: 'Phase 4', name: 'CR Estimate vs Actual', value: `${crActual}h / ${crPlanned}h (${crRatioPct}%)`, target: '<=100%', status: crRatioPct > 100 ? 'Error' : 'Success', audience: 'PM, PMO' },
        { kpiNumber: 8, tier: 'Phase 4', name: 'Problem Management Effectiveness', value: `${prbTks.length} problems (${round2(prbHrs)}h RCA)`, target: 'Reduce repeats', status: 'Information', audience: 'Practice Head' },
        { kpiNumber: 9, tier: 'Phase 4', name: 'Reopen & Repeat Incident Rate', value: `${incRootCause} / ${incTotal} flagged`, target: '<5%', status: 'Success', audience: 'Module Leads' },
        { kpiNumber: 10, tier: 'Phase 4', name: 'Event Management Noise Ratio', value: `${evtNoisePct}% worked (${evtTks.length} events)`, target: 'Automate >80%', status: 'Information', audience: 'Basis / Ops Leads' },
        { kpiNumber: 11, tier: 'Phase 4', name: 'Overtime & Weekend Work', value: `${overtimeHrs}h overtime logged`, target: 'Monitor', status: overtimeHrs > 0 ? 'Warning' : 'Success', audience: 'Managers, HR' },
        { kpiNumber: 12, tier: 'Phase 4', name: 'Allocation vs Actual (Shared Pool)', value: `${sharedResources.length} shared-pool active`, target: '+/-10%', status: 'Success', audience: 'Resource / PM' },
        { kpiNumber: 13, tier: 'Phase 4', name: 'Bench & Capacity Forecast', value: `${freeBenchCapacity}h free capacity`, target: '<20% bench', status: 'Information', audience: 'Practice Head, Resource Mgr' },
        { kpiNumber: 14, tier: 'Phase 4', name: 'Module & Skill Heat Map', value: `${topModuleEntry[0]} (${round2(topModuleEntry[1])}h)`, target: 'Balanced', status: 'Information', audience: 'Practice Head' },
        { kpiNumber: 15, tier: 'Phase 4', name: 'Inter-Department Settlement Balance', value: `${idbHours}h cross-charged`, target: 'Settled monthly', status: 'Success', audience: 'Dept Heads, Finance' },
        { kpiNumber: 16, tier: 'Phase 4', name: 'Customer & Project Profitability', value: `${marginPct}% est. margin`, target: '>=30%', status: marginPct >= 30 ? 'Success' : 'Warning', audience: 'Practice Head, Finance' }
    ];
}

async function exportReportData({ sourceType, format = 'csv', paramsJson }, ctx, entities) {
    const params = paramsJson ? JSON.parse(paramsJson) : {};
    let title = sourceType;
    let rows = [];

    if (String(sourceType).startsWith('REPORT_')) {
        const rep = await getOperationalReport({ reportType: sourceType, ...params }, ctx, entities);
        title = rep.title;
        rows = rep.rows || [];
    } else if (sourceType === 'KPIS') {
        title = 'Practice KPI Scorecard (KPIs 1-16)';
        rows = await getKpiReport(params, ctx, entities);
    } else {
        const dash = await getDashboardData({ scope: params.scope || 'Practice', ...params }, ctx, entities);
        title = `${dash.scope} Dashboard Export`;
        rows = dash.projectHealthRows || [];
    }

    const fmt = String(format || 'csv').toLowerCase();
    const safeFileBase = String(title).replace(/[^a-zA-Z0-9_-]+/g, '_');

    if (fmt === 'xlsx' || fmt === 'excel') {
        const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Message: 'No records matched filter criteria' }]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Report');
        const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
        return {
            fileName: `${safeFileBase}.xlsx`,
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            contentBase64: b64,
            rowCount: rows.length
        };
    }

    if (fmt === 'pdf' || fmt === 'html') {
        const headers = rows.length > 0 ? Object.keys(rows[0]) : ['Message'];
        const ths = headers.map((h) => `<th style="border:1px solid #ccc;padding:6px;background:#f4f5f7;text-align:left">${h}</th>`).join('');
        const trs = (rows.length > 0 ? rows : [{ Message: 'No data' }]).map((r) =>
            `<tr>${headers.map((h) => `<td style="border:1px solid #ddd;padding:5px">${r[h] !== undefined && r[h] !== null ? String(r[h]).replace(/</g, '&lt;') : ''}</td>`).join('')}</tr>`
        ).join('');
        const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title></head><body style="font-family:Arial,sans-serif;padding:24px"><h2>${title}</h2><table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></body></html>`;
        return {
            fileName: `${safeFileBase}.html`,
            mimeType: 'text/html',
            contentBase64: Buffer.from(html, 'utf8').toString('base64'),
            rowCount: rows.length
        };
    }

    // CSV default
    const headers = rows.length > 0 ? Object.keys(rows[0]) : ['Message'];
    const escapeCsv = (val) => {
        const s = val === undefined || val === null ? '' : String(val);
        return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csvLines = [
        headers.map(escapeCsv).join(','),
        ...(rows.length > 0 ? rows : [{ Message: 'No data' }]).map((r) => headers.map((h) => escapeCsv(r[h])).join(','))
    ];
    return {
        fileName: `${safeFileBase}.csv`,
        mimeType: 'text/csv;charset=utf-8',
        contentBase64: Buffer.from(csvLines.join('\r\n'), 'utf8').toString('base64'),
        rowCount: rows.length
    };
}

module.exports = {
    getDashboardData,
    getOperationalReport,
    getKpiReport,
    exportReportData
};
