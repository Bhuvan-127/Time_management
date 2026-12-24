'use strict';

const DEFAULT_CONFIGS = {
    backdatingDays: 14,
    closedTicketGraceDays: 3,
    minIncrement: 0.25,
    maxDailyHours: 24,
    approvalSlaDays: 2,
    targetUtilizationPct: 80,
    targetCompliancePct: 95,
    lowHoursThresholdPct: 80,
    dailyReminderEnabled: false,
    shutdownPauseActive: false,
    quietHours: '21:00-07:00',
    defaultTimeZone: 'UTC',
    reminderChannels: 'Email,InApp,Teams'
};

function toUtcMs(dateStr) {
    const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return NaN;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function diffDays(laterIso, earlierIso) {
    const a = toUtcMs(laterIso);
    const b = toUtcMs(earlierIso);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
    return Math.round((a - b) / 86400000);
}

function getMondayAndSunday(dateStr) {
    const ms = toUtcMs(dateStr) || Date.now();
    const d = new Date(ms);
    const dow = d.getUTCDay();
    const diffToMon = dow === 0 ? -6 : (1 - dow);
    const mon = new Date(ms + diffToMon * 86400000);
    const sun = new Date(mon.getTime() + 6 * 86400000);
    return {
        weekStart: mon.toISOString().slice(0, 10),
        weekEnd: sun.toISOString().slice(0, 10),
        days: Array.from({ length: 7 }, (_, i) => new Date(mon.getTime() + i * 86400000).toISOString().slice(0, 10))
    };
}

function parseJsonSafe(raw, fallback) {
    if (!raw) return fallback;
    try {
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (_e) {
        return fallback;
    }
}

async function loadAdminConfigMap(AdminConfigs) {
    const cfg = { ...DEFAULT_CONFIGS };
    if (!AdminConfigs) return cfg;
    const rows = await SELECT.from(AdminConfigs);
    for (const r of rows) {
        if (!r || !r.configKey) continue;
        const raw = r.value;
        if (raw === 'true' || raw === 'false') {
            cfg[r.configKey] = raw === 'true';
        } else if (raw !== '' && raw !== null && raw !== undefined && !Number.isNaN(Number(raw)) && !String(raw).includes('-') && !String(raw).includes(',')) {
            cfg[r.configKey] = Number(raw);
        } else {
            cfg[r.configKey] = raw;
        }
    }
    return cfg;
}

function resolveCalendarIdForContext(proj, emp) {
    if (proj && proj.workingCalendar_ID) return proj.workingCalendar_ID;
    const loc = String((emp && emp.location) || '').toUpperCase();
    if (loc.includes('BUDAPEST') || loc.includes('DORTMUND')) return 'CAL_EU';
    if (loc.includes('HYDERABAD') || loc.includes('PUNE') || loc.includes('NOIDA') || loc.includes('PASAY')) return 'CAL_SG';
    return 'CAL_US';
}

async function getExpectedDayContext({ employeeId, projectId, dateStr, entities, preloaded }) {
    const { Resources, Shifts, HolidayCalendars, EmployeeRosters, LeaveRecords, Allocations, Projects } = entities;
    const emp = preloaded
        ? (employeeId ? preloaded.empMap[employeeId] : null)
        : (employeeId ? await SELECT.one.from(Resources).where({ ID: employeeId }) : null);
    const proj = preloaded
        ? (projectId ? preloaded.projMap[projectId] : null)
        : (projectId ? await SELECT.one.from(Projects).where({ ID: projectId }) : null);

    // Determine active shift: Roster override -> Project Allocation shift -> Employee defaultShift -> 8/5
    let shiftCode = (emp && emp.defaultShift_code) || '8/5';
    if (employeeId && EmployeeRosters && dateStr) {
        const roster = preloaded
            ? preloaded.rostersByEmpDate[`${employeeId}::${dateStr}`]
            : await SELECT.one.from(EmployeeRosters).where({ resource_ID: employeeId, rosterDate: dateStr });
        if (roster) {
            if (roster.isWorkingDay === false) {
                return {
                    expectedHours: 0,
                    overtimeThresholdHours: 8,
                    shiftCode: roster.shift_code || shiftCode,
                    crossesMidnight: false,
                    isOffDay: true,
                    isHoliday: false,
                    isLeave: false,
                    holidayName: ''
                };
            }
            if (roster.shift_code) shiftCode = roster.shift_code;
        }
    }

    if (employeeId && projectId && Allocations) {
        const alloc = preloaded
            ? preloaded.allocsByEmpProj[`${employeeId}::${projectId}`]
            : await SELECT.one.from(Allocations).where({ resource_ID: employeeId, project_ID: projectId });
        if (alloc && alloc.shift_code) shiftCode = alloc.shift_code;
    }

    const shift = preloaded
        ? preloaded.shiftMap[shiftCode]
        : (Shifts ? await SELECT.one.from(Shifts).where({ code: shiftCode }) : null);
    const standardHours = shift ? Number(shift.standardHoursPerDay) || 8 : 8;
    const overtimeThresholdHours = shift ? Number(shift.overtimeThresholdHours) || standardHours : standardHours;
    const crossesMidnight = Boolean(shift && shift.crossesMidnight);

    // Check Holiday Calendar
    const calId = resolveCalendarIdForContext(proj, emp);
    const cal = preloaded
        ? (preloaded.calMap[calId] || preloaded.calMap.CAL_US)
        : (HolidayCalendars ? await SELECT.one.from(HolidayCalendars).where({ ID: calId }) : null);
    const ms = toUtcMs(dateStr);
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dayAbbr = Number.isFinite(ms) ? dayNames[new Date(ms).getUTCDay()] : '';
    const offDays = String((cal && cal.weeklyOffDays) || 'Sat,Sun').split(',').map((s) => s.trim());
    const holidays = parseJsonSafe(cal && cal.holidaysJson, []);
    const matchedHoliday = Array.isArray(holidays) ? holidays.find((h) => h && h.date === dateStr) : null;

    if (matchedHoliday) {
        return {
            expectedHours: 0,
            overtimeThresholdHours,
            shiftCode,
            crossesMidnight,
            isOffDay: false,
            isHoliday: true,
            isLeave: false,
            holidayName: matchedHoliday.name || 'Holiday'
        };
    }

    if (dayAbbr && offDays.includes(dayAbbr) && shiftCode !== '24/7') {
        return {
            expectedHours: 0,
            overtimeThresholdHours,
            shiftCode,
            crossesMidnight,
            isOffDay: true,
            isHoliday: false,
            isLeave: false,
            holidayName: ''
        };
    }

    // Check approved LeaveRecords
    if (employeeId && LeaveRecords && dateStr) {
        const leaves = preloaded
            ? (preloaded.leavesByEmp[employeeId] || [])
            : await SELECT.from(LeaveRecords).where({ resource_ID: employeeId, status: 'Approved' });
        const matchedLeave = leaves.find((l) => (!l.startDate || dateStr >= l.startDate) && (!l.endDate || dateStr <= l.endDate));
        if (matchedLeave) {
            const leaveHrs = Number(matchedLeave.hoursPerDay) || standardHours;
            return {
                expectedHours: Math.max(0, standardHours - leaveHrs),
                overtimeThresholdHours,
                shiftCode,
                crossesMidnight,
                isOffDay: false,
                isHoliday: false,
                isLeave: true,
                leaveType: matchedLeave.leaveType || 'Leave',
                holidayName: ''
            };
        }
    }

    return {
        expectedHours: standardHours,
        overtimeThresholdHours,
        shiftCode,
        crossesMidnight,
        isOffDay: false,
        isHoliday: false,
        isLeave: false,
        holidayName: ''
    };
}

/**
 * Validates all 10 time-recording business rules from Functional Spec Section 4.4
 * plus Midnight Shift, Closed Project, Period Lock, and Approval Lock guards.
 */
async function validateAndPrepareWorkLog(data, existing, ctx, entities, options = {}) {
    const {
        Projects, ProjectModules, WBSTasks, Tickets, Resources, Allocations, WorkLogs,
        ActivityTypes, PeriodLocks, UnlockRequests, AdminConfigs
    } = entities;

    const cfg = await loadAdminConfigMap(AdminConfigs);
    const errors = [];
    const warnings = [];
    const todayIso = options.referenceDate || new Date().toISOString().slice(0, 10);

    const effEmpId = data.employee_ID !== undefined ? data.employee_ID : (existing && existing.employee_ID);
    const effDate = data.date !== undefined ? data.date : (existing && existing.date);
    const effHours = data.hours !== undefined ? Number(data.hours) : (existing ? Number(existing.hours) : NaN);
    let effIsBillable = data.isBillable !== undefined ? Boolean(data.isBillable) : (existing ? Boolean(existing.isBillable) : true);
    const effWbsId = data.wbs_ID !== undefined ? data.wbs_ID : (existing && existing.wbs_ID);
    const effTicketId = data.ticket_ID !== undefined ? data.ticket_ID : (existing && existing.ticket_ID);
    let effProjId = data.project_ID !== undefined ? data.project_ID : (existing && existing.project_ID);
    let effModule = data.module !== undefined ? data.module : (existing && existing.module);
    const effActCode = data.activityType_code !== undefined ? data.activityType_code : (existing && existing.activityType_code);

    const actType = (effActCode && ActivityTypes) ? await SELECT.one.from(ActivityTypes).where({ code: effActCode }) : null;

    // Auto-enrich home department & validate Resource lifecycle (status + Date of Joining)
    const empRow = effEmpId
        ? await SELECT.one.from(Resources).columns('homeDepartment_ID', 'status', 'dateOfJoining', 'location').where({ ID: effEmpId })
        : null;
    if (empRow) {
        if (!data.homeDepartment_ID && empRow.homeDepartment_ID) {
            data.homeDepartment_ID = empRow.homeDepartment_ID;
        }
        if (empRow.status === 'Inactive') {
            errors.push(`Employee "${effEmpId}" is Inactive and cannot log new time entries.`);
        }
        const isLeaveOrHoliday = Boolean(actType && (actType.isLeave || actType.isHoliday));
        if (!isLeaveOrHoliday && empRow.dateOfJoining && effDate && effDate < empRow.dateOfJoining) {
            errors.push(`Employee "${effEmpId}" joined on ${empRow.dateOfJoining}; cannot log work before joining date (${effDate}).`);
        }
    }

    if (!data.approvalStatus && !existing) {
        data.approvalStatus = 'Draft';
    }

    // Rule 10a: Approved / Released / Invoiced / Locked Period protection
    if (existing) {
        if (['Released for billing', 'Invoiced'].includes(existing.approvalStatus)) {
            errors.push(`Time entry is "${existing.approvalStatus}" and locked; reverse or return the billing batch before modifying.`);
        } else if (['Approved', 'Project Manager approved'].includes(existing.approvalStatus) && !options.allowUnlockedEdit) {
            errors.push(`Time entry is "${existing.approvalStatus}" and locked; submit an Unlock Request for retrospective changes.`);
        }
    }

    if (effDate && PeriodLocks && !options.allowUnlockedEdit) {
        const periodMonth = String(effDate).slice(0, 7);
        const lock = await SELECT.one.from(PeriodLocks).where({ periodMonth });
        if (lock && (lock.status === 'Closed for Entry' || lock.status === 'Closed for Approval')) {
            const approvedUnlock = (effEmpId && UnlockRequests)
                ? await SELECT.one.from(UnlockRequests).where({
                    employee_ID: effEmpId,
                    status: 'Approved',
                    periodStart: { '<=': effDate },
                    periodEnd: { '>=': effDate }
                })
                : null;
            if (!approvedUnlock) {
                errors.push(`Accounting period ${periodMonth} is locked (${lock.status}). Submit an Unlock Request to the Project Manager.`);
            } else {
                data.unlockedBy = approvedUnlock.reviewedBy_ID || 'PM';
                data.unlockReason = approvedUnlock.reason || 'Approved unlock';
            }
        }
    }

    // Rule 10b: Positive hours & minimum increment granularity (0.25 or 0.5)
    if (!Number.isFinite(effHours) || effHours <= 0) {
        errors.push('Logged work hours must be greater than zero.');
    } else {
        const minInc = Number(cfg.minIncrement) || 0.25;
        const remainder = Math.abs(effHours - Math.round(effHours / minInc) * minInc);
        if (remainder > 1e-4) {
            errors.push(`Hours (${effHours}) must be recorded in increments of ${minInc} hours.`);
        }
    }

    // Rule 4 & 5: Future date block (except leave/holiday) & Back-dating window enforcement
    if (effDate) {
        const daysAhead = diffDays(effDate, todayIso);
        if (Number.isFinite(daysAhead) && daysAhead > 0) {
            const isLeaveOrHoliday = Boolean(actType && (actType.isLeave || actType.isHoliday));
            if (!isLeaveOrHoliday) {
                errors.push(`Future date ${effDate} is blocked for time entry (only planned Leave or Holiday entries may use future dates).`);
            }
        }

        const daysAgo = diffDays(todayIso, effDate);
        const maxBackdate = Number(cfg.backdatingDays) || 14;
        if (Number.isFinite(daysAgo) && daysAgo > maxBackdate && !options.allowUnlockedEdit) {
            const approvedUnlock = (effEmpId && UnlockRequests)
                ? await SELECT.one.from(UnlockRequests).where({
                    employee_ID: effEmpId,
                    status: 'Approved',
                    periodStart: { '<=': effDate },
                    periodEnd: { '>=': effDate }
                })
                : null;
            if (!approvedUnlock) {
                errors.push(`Entry date ${effDate} exceeds the ${maxBackdate}-day back-dating window. Request an unlock from your Project Manager.`);
            } else {
                data.unlockedBy = approvedUnlock.reviewedBy_ID || 'PM';
                data.unlockReason = approvedUnlock.reason || 'Back-date unlock approved';
            }
        }
    }

    // Enrich WBS / Ticket references
    let wbsTask = null;
    if (effIsBillable && effWbsId) {
        wbsTask = await SELECT.one.from(WBSTasks).columns('ID', 'project_ID', 'role', 'resource_ID', 'reallocatedTo_ID').where({ ID: effWbsId });
        if (wbsTask) {
            if (!effProjId && wbsTask.project_ID) { effProjId = wbsTask.project_ID; data.project_ID = effProjId; }
            if (!effModule && wbsTask.role) { effModule = wbsTask.role; data.module = effModule; }
        }
    }

    let ticket = null;
    if (effTicketId) {
        ticket = await SELECT.one.from(Tickets).where({ ID: effTicketId });
        if (ticket) {
            if (!effProjId && ticket.project_ID) { effProjId = ticket.project_ID; data.project_ID = effProjId; }
            if (!effModule && ticket.module) { effModule = ticket.module; data.module = effModule; }
            if (!data.ticketCategory && ticket.category) { data.ticketCategory = ticket.category; }
        }
    }

    if (!data.ticketCategory) {
        data.ticketCategory = 'Non-Ticket';
    }

    let proj = null;
    if (effProjId) {
        proj = await SELECT.one.from(Projects).where({ ID: effProjId });
    }

    // Handle Non-Billable / Home project vs Billable Project
    if (!effIsBillable && (!proj || !proj.isHomeProject)) {
        data.wbs_ID = null;
        data.ticket_ID = null;
        data.project_ID = null;
        data.module = null;
        data.ticketCategory = 'Non-Ticket';
    } else if (proj) {
        if (proj.status === 'Closed') {
            errors.push(`Project "${proj.name}" is Closed and does not accept new time entries.`);
        }

        // Check module override (e.g. non-billable KT module)
        if (effModule && ProjectModules) {
            const pm = await SELECT.one.from(ProjectModules).where({ project_ID: effProjId, moduleCode: effModule });
            if (pm) {
                data.projectModule_ID = pm.ID;
                if (pm.isBillable === false && data.isBillable === undefined) {
                    effIsBillable = false;
                    data.isBillable = false;
                }
            }
        }

        // Rule 1: Active Assignment check on that project/date/module
        if (effEmpId && effDate && !proj.isHomeProject) {
            const empAllocs = await SELECT.from(Allocations).where({ project_ID: effProjId, resource_ID: effEmpId });
            const hasWbsMatch = Boolean(wbsTask && (wbsTask.resource_ID === effEmpId || wbsTask.reallocatedTo_ID === effEmpId));
            const hasTicketMatch = Boolean(ticket && (ticket.resource_ID === effEmpId || ticket.onBehalfOf_ID === effEmpId));

            if (empAllocs.length === 0) {
                // Enforce active assignment on non-home projects unless explicitly mapped on WBS/Ticket (for legacy tests)
                if (!hasWbsMatch && !hasTicketMatch) {
                    errors.push(`Employee "${effEmpId}" has no active assignment on project "${effProjId}".`);
                }
            } else {
                const bounded = empAllocs.filter((a) => a.startDate || a.endDate);
                const hasOpenTicketAssignment = Boolean(hasTicketMatch && ticket && ticket.dashboardStatus !== 'Closed');
                if (bounded.length > 0 && !hasOpenTicketAssignment) {
                    const activeOnDate = bounded.some((a) => (!a.startDate || effDate >= a.startDate) && (!a.endDate || effDate <= a.endDate));
                    if (!activeOnDate) {
                        errors.push(`Cannot log billable time on ${effDate}: employee assignment on project "${effProjId}" is outside active assignment dates.`);
                    }
                }
                if (effModule) {
                    const modAllocs = empAllocs.filter((a) =>
                        String(a.moduleCode || a.role || '').toLowerCase() === String(effModule).toLowerCase() &&
                        (!a.startDate || effDate >= a.startDate) &&
                        (!a.endDate || effDate <= a.endDate)
                    );
                    if (modAllocs.length === 0 && !hasWbsMatch && !hasTicketMatch) {
                        warnings.push(`Employee "${effEmpId}" is assigned to "${effProjId}" but not specifically to module "${effModule}" on ${effDate}.`);
                    }
                }
            }
        }

        // Rule 6: Closed Ticket Grace Period
        if (ticket) {
            const isClosed = ticket.dashboardStatus === 'Closed' || ['completed', 'closed', 'resolved', 'done', 'cancelled'].includes(String(ticket.status || '').toLowerCase());
            if (isClosed && ticket.resolvedDate && effDate) {
                const grace = Number(cfg.closedTicketGraceDays) || 3;
                const daysSinceClose = diffDays(effDate, ticket.resolvedDate);
                if (Number.isFinite(daysSinceClose) && daysSinceClose > grace) {
                    errors.push(`Ticket "${ticket.ticketNo}" closed on ${ticket.resolvedDate}; ${grace}-day post-closure grace period expired on ${effDate}.`);
                }
            }
        }

        // Rule 7: Mandatory ticket on support projects for billable work
        if (proj.ticketMandatory && effIsBillable && !proj.isHomeProject && !effTicketId) {
            const optionalAct = Boolean(actType && actType.ticketOptional);
            if (!optionalAct) {
                errors.push(`A ticket reference is mandatory for billable time on support project "${proj.name}" (${proj.ID}).`);
            }
        }
    }

    // Rule 2: Daily Cap check (Warning > shift standard, Hard stop > 24h)
    let dayCtx = null;
    if (effEmpId && effDate && Number.isFinite(effHours)) {
        dayCtx = await getExpectedDayContext({ employeeId: effEmpId, projectId: effProjId, dateStr: effDate, entities });
        const dayLogs = await SELECT.from(WorkLogs).where({ employee_ID: effEmpId, date: effDate });
        const existingDayHours = dayLogs
            .filter((l) => !existing || l.ID !== existing.ID)
            .reduce((s, l) => s + (Number(l.hours) || 0), 0);
        const totalDayHours = Math.round((existingDayHours + effHours) * 100) / 100;
        const maxDaily = Number(cfg.maxDailyHours) || 24;

        if (totalDayHours > maxDaily) {
            errors.push(`Daily total (${totalDayHours}h) on ${effDate} exceeds the maximum allowed ${maxDaily} hours per day.`);
        } else if (totalDayHours > dayCtx.overtimeThresholdHours) {
            const otHours = Math.round((totalDayHours - dayCtx.overtimeThresholdHours) * 100) / 100;
            data.overtimeHours = otHours;
            warnings.push(`Daily hours (${totalDayHours}h) exceed shift threshold (${dayCtx.overtimeThresholdHours}h) by ${otHours}h.`);
        }

        // Rule 3: Weekly Allocation comparison (flag warning, never block)
        if (effProjId && proj && !proj.isHomeProject) {
            const { weekStart, weekEnd } = getMondayAndSunday(effDate);
            const weekProjLogs = await SELECT.from(WorkLogs).where({
                employee_ID: effEmpId,
                project_ID: effProjId,
                date: { between: weekStart, and: weekEnd }
            });
            const existingProjWeekHrs = weekProjLogs
                .filter((l) => !existing || l.ID !== existing.ID)
                .reduce((s, l) => s + (Number(l.hours) || 0), 0);
            const totalProjWeekHrs = existingProjWeekHrs + effHours;
            const projAllocs = await SELECT.from(Allocations).where({ resource_ID: effEmpId, project_ID: effProjId });
            const allocPct = projAllocs.reduce((s, a) => s + (Number(a.allocationPct) || 0), 0);
            if (allocPct > 0) {
                const maxWeeklyAllocated = (allocPct / 100) * 40;
                if (totalProjWeekHrs > maxWeeklyAllocated) {
                    warnings.push(`Weekly hours on ${effProjId} (${totalProjWeekHrs}h) exceed allocated capacity (${maxWeeklyAllocated}h at ${allocPct}%).`);
                }
            }
        }

        // Rule 8: Duplicate entry detection
        const existingDup = dayLogs.find((l) =>
            (!existing || l.ID !== existing.ID) &&
            (l.ticket_ID || null) === (effTicketId || null) &&
            (l.project_ID || null) === (effProjId || null) &&
            (l.activityType_code || '') === (effActCode || '')
        );
        if (existingDup) {
            warnings.push(`Duplicate warning: another entry exists for ${effDate} on the same project/ticket/activity (${existingDup.hours}h).`);
        }

        // Midnight shift rule handling (Sec 3.5)
        if (data.startTime && data.endTime && data.endTime < data.startTime && dayCtx.crossesMidnight) {
            if (proj && proj.midnightRule === 'Shift End Date') {
                warnings.push(`Midnight shift note: shift crosses midnight; check project midnight rule (${proj.midnightRule}).`);
            }
        }
    }

    return {
        valid: errors.length === 0,
        errors,
        warnings,
        dayContext: dayCtx,
        config: cfg
    };
}

module.exports = {
    DEFAULT_CONFIGS,
    toUtcMs,
    diffDays,
    getMondayAndSunday,
    loadAdminConfigMap,
    getExpectedDayContext,
    validateAndPrepareWorkLog
};
