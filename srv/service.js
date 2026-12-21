const cds = require('@sap/cds');

const VALID_PROJECT_STATUSES = new Set(['Draft', 'Active', 'On hold', 'Closed']);
const LOCKED_WORKLOG_STATUSES = new Set(['PMApproved', 'Released', 'Invoiced']);
const IMMUTABLE_WORKLOG_STATUSES = new Set(['Released', 'Invoiced']);

function extractId(req) {
    if (req.data && req.data.ID) return req.data.ID;
    const p = req.params && req.params[0];
    return p && typeof p === 'object' ? p.ID : p;
}

function round2(value) {
    return Math.round(Number(value || 0) * 100) / 100;
}

function todayIso() {
    return new Date().toISOString().slice(0, 10);
}

function addDays(isoDate, days) {
    const dt = new Date(`${isoDate}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
}

function datesOverlap(startA, endA, startB, endB) {
    const aS = startA || '0000-01-01';
    const aE = endA || '9999-12-31';
    const bS = startB || '0000-01-01';
    const bE = endB || '9999-12-31';
    return aS <= bE && bS <= aE;
}

module.exports = cds.service.impl(async function () {
    const {
        Projects,
        Resources,
        Allocations,
        ProjectRoles,
        ProjectModules,
        BudgetLines,
        EmployeeRosters,
        CalendarsAndLeaves,
        ProjectTasks,
        WorkLogs,
        Tickets,
        Timesheets,
        BillingBatches,
        ApprovalTasks,
        PeriodLocks,
        NotificationLogs
    } = this.entities;

    const db = cds.entities('projectmanagement');

    async function writeAudit(tx, entityName, recordId, action, opts = {}) {
        await tx.run(
            INSERT.into(db.AuditLogs).entries({
                ID: cds.utils.uuid(),
                entityName,
                recordId: recordId != null ? String(recordId) : '',
                fieldName: opts.fieldName || null,
                action,
                oldValue: opts.oldValue != null ? String(opts.oldValue) : null,
                newValue: opts.newValue != null ? String(opts.newValue) : null,
                changedBy: opts.changedBy || 'system',
                changedAt: new Date().toISOString()
            })
        );
    }

    async function writeNotification(tx, payload) {
        await tx.run(
            INSERT.into(db.NotificationLogs).entries({
                ID: cds.utils.uuid(),
                triggerType: payload.triggerType,
                recipient_ID: payload.recipientId || null,
                channel: payload.channel || 'InApp',
                subject: payload.subject,
                message: payload.message,
                status: 'Sent',
                sentAt: new Date().toISOString(),
                relatedEntityId: payload.relatedEntityId != null ? String(payload.relatedEntityId) : null
            })
        );
    }

    async function checkPeriodEntryOpen(tx, req, dateStr) {
        if (!dateStr) return;
        const month = String(dateStr).slice(0, 7);
        const lock = await tx.run(SELECT.one.from(db.PeriodLocks).where({ periodMonth: month }));
        if (lock && lock.entryStatus === 'Closed') {
            return req.error(
                400,
                `Timesheet period ${month} is closed for entries. Contact PMO or Practice Head to unlock it.`
            );
        }
    }

    async function syncResourcePoolType(tx, resourceId) {
        if (!resourceId) return;
        const rows = await tx.run(
            SELECT.from(db.Allocations).columns('project_ID').where({ resource_ID: resourceId })
        );
        const distinctProjects = new Set(rows.map((r) => r.project_ID).filter(Boolean));
        const poolType = distinctProjects.size > 1 ? 'SharedPool' : 'Dedicated';
        await tx.run(
            UPDATE(db.Resources).set({ resourcePoolType: poolType }).where({ ID: resourceId })
        );
    }

    async function nullFKReferences(tx, entity, field, value) {
        await tx.run(UPDATE(entity).set({ [field]: null }).where({ [field]: value }));
    }

    async function validateWorkLogWrite(tx, req, data, existing = null) {
        const merged = { ...(existing || {}), ...data };
        const hoursNum = Number(merged.hours);

        if (!Number.isFinite(hoursNum) || hoursNum <= 0) {
            return req.error(400, 'Logged hours must be greater than zero.');
        }
        if (Math.round(hoursNum * 100) % 25 !== 0) {
            return req.error(400, 'Logged hours must be in 0.25 hour increments.');
        }

        if (data.isBillable === false || (merged.isBillable === false && data.isBillable !== true)) {
            data.task_ID = null;
            data.project_ID = null;
            data.projectModule_ID = null;
            data.ticket_ID = null;
            data.ticketCategory = 'Non-Ticket';
        } else {
            if (merged.task_ID) {
                const task = await tx.run(
                    SELECT.one.from(db.ProjectTasks)
                        .columns('project_ID', 'projectModule_ID', 'role', 'ticket_ID')
                        .where({ ID: merged.task_ID })
                );
                if (task) {
                    if (!data.project_ID && !merged.project_ID) data.project_ID = task.project_ID;
                    if (!data.projectModule_ID && !merged.projectModule_ID && task.projectModule_ID) {
                        data.projectModule_ID = task.projectModule_ID;
                    }
                    if (!data.module && !merged.module && task.role) data.module = task.role;
                    if (!data.ticket_ID && !merged.ticket_ID && task.ticket_ID) {
                        data.ticket_ID = task.ticket_ID;
                    }
                }
            }

            const effectiveTicketId = data.ticket_ID !== undefined ? data.ticket_ID : merged.ticket_ID;
            if (effectiveTicketId) {
                const ticket = await tx.run(SELECT.one.from(db.Tickets).where({ ID: effectiveTicketId }));
                if (ticket) {
                    if (ticket.status === 'Closed' && ticket.closedDate && merged.date) {
                        const graceCutoff = addDays(String(ticket.closedDate), 3);
                        if (String(merged.date) > graceCutoff) {
                            return req.error(
                                400,
                                `Ticket ${ticket.ticketNo || effectiveTicketId} closed on ${ticket.closedDate}; past the 3-day grace window.`
                            );
                        }
                    }
                    if (!data.project_ID && !merged.project_ID && ticket.project_ID) {
                        data.project_ID = ticket.project_ID;
                    }
                    if (!data.projectModule_ID && !merged.projectModule_ID && ticket.projectModule_ID) {
                        data.projectModule_ID = ticket.projectModule_ID;
                    }
                    if (!data.module && !merged.module && ticket.module) {
                        data.module = ticket.module;
                    }
                    if (!data.ticketCategory && ticket.category) {
                        data.ticketCategory = ticket.category;
                    }
                }
            }

            const effectiveProjectId = data.project_ID !== undefined ? data.project_ID : merged.project_ID;
            const effectiveModule = data.module !== undefined ? data.module : merged.module;
            const effectiveModuleId = data.projectModule_ID !== undefined ? data.projectModule_ID : merged.projectModule_ID;

            if (effectiveProjectId && effectiveModule && !effectiveModuleId) {
                const mod = await tx.run(
                    SELECT.one.from(db.ProjectModules)
                        .columns('ID')
                        .where({ project_ID: effectiveProjectId, moduleCode: effectiveModule })
                );
                if (mod) data.projectModule_ID = mod.ID;
            }

            if (effectiveProjectId) {
                const proj = await tx.run(
                    SELECT.one.from(db.Projects)
                        .columns('status', 'ticketMandatory')
                        .where({ ID: effectiveProjectId })
                );
                if (proj) {
                    if (proj.status === 'Closed') {
                        return req.error(400, 'Cannot log time against a Closed project.');
                    }
                    if (proj.ticketMandatory && !effectiveTicketId && merged.isBillable !== false) {
                        return req.error(400, 'An ITSM Ticket is mandatory when logging billable hours on this project.');
                    }
                }
            }
        }

        if (merged.date) {
            await checkPeriodEntryOpen(tx, req, merged.date);
        }

        if (merged.employee_ID && merged.date) {
            const sameDayLogs = await tx.run(
                SELECT.from(db.WorkLogs)
                    .columns('ID', 'hours')
                    .where({ employee_ID: merged.employee_ID, date: merged.date })
            );
            const otherHours = sameDayLogs
                .filter((row) => !existing || row.ID !== existing.ID)
                .reduce((acc, row) => acc + Number(row.hours || 0), 0);

            if (round2(otherHours + hoursNum) > 24) {
                return req.error(
                    400,
                    `Daily logged hours (${round2(otherHours + hoursNum)}h) for ${merged.date} exceed the 24-hour cap.`
                );
            }
        }
    }

    // ------------------------------------------------------------
    // Projects Validations & Cascade Delete
    // ------------------------------------------------------------
    this.before(['CREATE', 'UPDATE'], Projects, async (req) => {
        if (req.event === 'CREATE' && (req.data.budget === undefined || req.data.budget === null || req.data.budget === '')) {
            req.data.budget = 0;
        }
        if (req.event === 'UPDATE' && (req.data.budget === null || req.data.budget === '')) {
            req.data.budget = 0;
        }
        if (req.data.status && !VALID_PROJECT_STATUSES.has(req.data.status)) {
            return req.error(400, `Invalid project status "${req.data.status}".`);
        }

        let startDate = req.data.startDate;
        let endDate = req.data.endDate;
        if (req.event === 'UPDATE' && (startDate === undefined || endDate === undefined)) {
            const projectId = extractId(req);
            const existing = await cds.tx(req).run(
                SELECT.one.from(db.Projects).columns('startDate', 'endDate').where({ ID: projectId })
            );
            if (existing) {
                if (startDate === undefined) startDate = existing.startDate;
                if (endDate === undefined) endDate = existing.endDate;
            }
        }
        if (startDate && endDate && endDate < startDate) {
            return req.error(400, 'Project end date cannot be earlier than start date.');
        }
    });

    this.after(['CREATE', 'UPDATE'], Projects, async (data, req) => {
        const id = (data && data.ID) || extractId(req);
        if (id) {
            await writeAudit(cds.tx(req), 'Projects', id, req.event, {
                newValue: JSON.stringify(req.data),
                changedBy: req.user && req.user.id
            });
        }
    });

    this.before('DELETE', Projects, async (req) => {
        const projectId = extractId(req);
        if (!projectId) return;

        const tx = cds.tx(req);
        const invoiced = await tx.run(
            SELECT.one.from(db.BillingBatches).columns('ID').where({ project_ID: projectId, status: 'Invoiced' })
        );
        if (invoiced) {
            return req.error(400, 'Cannot delete a project that has Invoiced billing batches.');
        }

        const tasks = await tx.run(SELECT.from(db.ProjectTasks).columns('ID').where({ project_ID: projectId }));
        const taskIds = tasks.map((t) => t.ID);

        await tx.run(DELETE.from(db.ApprovalTasks).where({ project_ID: projectId }));
        if (taskIds.length > 0) {
            const logsByTask = await tx.run(SELECT.from(db.WorkLogs).columns('ID').where({ task_ID: { in: taskIds } }));
            const logIds = logsByTask.map((l) => l.ID);
            if (logIds.length > 0) {
                await tx.run(DELETE.from(db.ApprovalTasks).where({ workLog_ID: { in: logIds } }));
            }
            await tx.run(DELETE.from(db.WorkLogs).where({ task_ID: { in: taskIds } }));
        }
        await tx.run(DELETE.from(db.WorkLogs).where({ project_ID: projectId }));
        await tx.run(DELETE.from(db.BillingBatches).where({ project_ID: projectId }));
        await tx.run(DELETE.from(db.Tickets).where({ project_ID: projectId }));
        await tx.run(DELETE.from(db.Allocations).where({ project_ID: projectId }));
        await tx.run(DELETE.from(db.ProjectTasks).where({ project_ID: projectId }));
        await tx.run(DELETE.from(db.BudgetLines).where({ project_ID: projectId }));
        await tx.run(DELETE.from(db.ProjectModules).where({ project_ID: projectId }));
        await tx.run(DELETE.from(db.ProjectRoles).where({ project_ID: projectId }));
        await tx.run(DELETE.from(db.EmployeeRosters).where({ project_ID: projectId }));
        await tx.run(DELETE.from(db.CalendarsAndLeaves).where({ project_ID: projectId }));

        await writeAudit(tx, 'Projects', projectId, 'DELETE', { changedBy: req.user && req.user.id });
    });

    // ------------------------------------------------------------
    // Resources Validations, Cost Calculation & Cascade Delete
    // ------------------------------------------------------------
    this.before(['CREATE', 'UPDATE'], Resources, async (req) => {
        const d = req.data;
        const rateInputsTouched = ['type', 'salary', 'officeCost', 'overheadCost'].some((k) => d[k] !== undefined);
        if (req.event === 'CREATE') {
            d.salary = Number(d.salary || 0);
            d.officeCost = Number(d.officeCost || 0);
            d.overheadCost = Number(d.overheadCost || 0);
            if (d.type === 'Contract') {
                d.officeCost = 0;
                d.overheadCost = 0;
            }
            d.hourlyRate = Math.round((d.salary + d.officeCost + d.overheadCost) / 2080);
        } else if (req.event === 'UPDATE' && rateInputsTouched) {
            const existing = await cds.tx(req).run(
                SELECT.one.from(db.Resources).where({ ID: extractId(req) })
            );
            const mergedType = d.type !== undefined ? d.type : existing && existing.type;
            const salary = Number(d.salary !== undefined ? d.salary : (existing && existing.salary) || 0);
            let officeCost = Number(d.officeCost !== undefined ? d.officeCost : (existing && existing.officeCost) || 0);
            let overheadCost = Number(d.overheadCost !== undefined ? d.overheadCost : (existing && existing.overheadCost) || 0);

            if (mergedType === 'Contract') {
                officeCost = 0;
                overheadCost = 0;
                d.officeCost = 0;
                d.overheadCost = 0;
            }
            d.hourlyRate = Math.round((salary + officeCost + overheadCost) / 2080);
        }
    });

    this.after(['CREATE', 'UPDATE'], Resources, async (data, req) => {
        const id = (data && data.ID) || extractId(req);
        if (id) {
            await writeAudit(cds.tx(req), 'Resources', id, req.event, {
                newValue: JSON.stringify(req.data),
                changedBy: req.user && req.user.id
            });
        }
    });

    this.before('DELETE', Resources, async (req) => {
        const resourceId = extractId(req);
        if (!resourceId) return;

        const tx = cds.tx(req);
        const empLogs = await tx.run(SELECT.from(db.WorkLogs).columns('ID').where({ employee_ID: resourceId }));
        const empLogIds = empLogs.map((l) => l.ID);
        if (empLogIds.length > 0) {
            await tx.run(DELETE.from(db.ApprovalTasks).where({ workLog_ID: { in: empLogIds } }));
        }
        const empSheets = await tx.run(SELECT.from(db.Timesheets).columns('ID').where({ employee_ID: resourceId }));
        const empSheetIds = empSheets.map((s) => s.ID);
        if (empSheetIds.length > 0) {
            await tx.run(DELETE.from(db.ApprovalTasks).where({ timesheet_ID: { in: empSheetIds } }));
        }

        await nullFKReferences(tx, db.ApprovalTasks, 'approver_ID', resourceId);
        await nullFKReferences(tx, db.ApprovalTasks, 'delegatedTo_ID', resourceId);
        await tx.run(DELETE.from(db.Allocations).where({ resource_ID: resourceId }));
        await tx.run(DELETE.from(db.WorkLogs).where({ employee_ID: resourceId }));
        await tx.run(DELETE.from(db.Timesheets).where({ employee_ID: resourceId }));
        await tx.run(DELETE.from(db.EmployeeRosters).where({ employee_ID: resourceId }));
        await tx.run(DELETE.from(db.CalendarsAndLeaves).where({ employee_ID: resourceId }));
        await tx.run(DELETE.from(db.NotificationLogs).where({ recipient_ID: resourceId }));

        await nullFKReferences(tx, db.ProjectTasks, 'resource_ID', resourceId);
        await nullFKReferences(tx, db.ProjectTasks, 'reallocatedTo_ID', resourceId);
        await nullFKReferences(tx, db.Tickets, 'resource_ID', resourceId);
        await nullFKReferences(tx, db.Tickets, 'onBehalfOf_ID', resourceId);
        await nullFKReferences(tx, db.ProjectModules, 'moduleLead_ID', resourceId);
        await nullFKReferences(tx, db.ProjectRoles, 'moduleLead_ID', resourceId);
        await nullFKReferences(tx, db.Departments, 'head_ID', resourceId);
        await nullFKReferences(tx, db.Resources, 'manager_ID', resourceId);
        await nullFKReferences(tx, db.Projects, 'projectManager_ID', resourceId);
        await nullFKReferences(tx, db.Projects, 'deliveryHead_ID', resourceId);
        await nullFKReferences(tx, db.BillingBatches, 'releasedBy_ID', resourceId);
        await nullFKReferences(tx, db.Allocations, 'approverOverride_ID', resourceId);
        await nullFKReferences(tx, db.Allocations, 'assignedBy_ID', resourceId);
        await nullFKReferences(tx, db.BudgetLines, 'approvedBy_ID', resourceId);
        await nullFKReferences(tx, db.PeriodLocks, 'closedBy_ID', resourceId);
        await nullFKReferences(tx, db.PeriodLocks, 'reopenedBy_ID', resourceId);

        await writeAudit(tx, 'Resources', resourceId, 'DELETE', { changedBy: req.user && req.user.id });
    });

    // ------------------------------------------------------------
    // Allocations Over-Allocation Guard & Pool Type Sync
    // ------------------------------------------------------------
    this.before(['CREATE', 'UPDATE'], Allocations, async (req) => {
        const tx = cds.tx(req);
        const currentId = req.event === 'UPDATE' ? extractId(req) : null;
        const existing = currentId
            ? await tx.run(SELECT.one.from(db.Allocations).where({ ID: currentId }))
            : null;
        const merged = { ...(existing || {}), ...req.data };

        const pct = merged.allocationPercent !== undefined && merged.allocationPercent !== null
            ? Number(merged.allocationPercent)
            : 100;
        if (req.event === 'CREATE' && req.data.allocationPercent === undefined) {
            req.data.allocationPercent = pct;
        }
        if (!Number.isFinite(pct) || pct <= 0 || pct > 200) {
            return req.error(400, 'Allocation percentage must be between 1 and 200.');
        }

        if (merged.project_ID && (!merged.startDate || !merged.endDate)) {
            const proj = await tx.run(
                SELECT.one.from(db.Projects).columns('startDate', 'endDate').where({ ID: merged.project_ID })
            );
            if (proj) {
                if (!merged.startDate && proj.startDate) {
                    merged.startDate = proj.startDate;
                    req.data.startDate = proj.startDate;
                }
                if (!merged.endDate && proj.endDate) {
                    merged.endDate = proj.endDate;
                    req.data.endDate = proj.endDate;
                }
            }
        }

        if (merged.project_ID && merged.role && !merged.projectModule_ID) {
            const mod = await tx.run(
                SELECT.one.from(db.ProjectModules)
                    .columns('ID')
                    .where({ project_ID: merged.project_ID, moduleCode: merged.role })
            );
            if (mod) {
                req.data.projectModule_ID = mod.ID;
            }
        }

        if (merged.resource_ID) {
            const siblings = await tx.run(
                SELECT.from(db.Allocations).where({ resource_ID: merged.resource_ID })
            );
            const overlappingSum = siblings
                .filter((row) => !currentId || row.ID !== currentId)
                .filter((row) => datesOverlap(merged.startDate, merged.endDate, row.startDate, row.endDate))
                .reduce((acc, row) => acc + Number(row.allocationPercent || 100), 0);

            if (round2(overlappingSum + pct) > 100 && !merged.practiceHeadOverride) {
                return req.error(
                    400,
                    `Overlapping allocation total (${round2(overlappingSum + pct)}%) exceeds 100%. Enable practiceHeadOverride to approve over-allocation.`
                );
            }
        }
    });

    this.before('DELETE', Allocations, async (req) => {
        const id = extractId(req);
        if (!id) return;
        const row = await cds.tx(req).run(
            SELECT.one.from(db.Allocations).columns('resource_ID').where({ ID: id })
        );
        req._deletedAllocationResourceId = row ? row.resource_ID : null;
    });

    this.after(['CREATE', 'UPDATE', 'DELETE'], Allocations, async (data, req) => {
        const resourceId = (data && data.resource_ID) || req.data?.resource_ID || req._deletedAllocationResourceId;
        if (resourceId) {
            await syncResourcePoolType(cds.tx(req), resourceId);
        }
    });

    // ------------------------------------------------------------
    // ProjectTasks Validations & Cascade Delete
    // ------------------------------------------------------------
    this.before('CREATE', ProjectTasks, async (req) => {
        if (!req.data.status) {
            req.data.status = 'Not Started';
        }
        if (req.data.hours !== undefined && Number(req.data.hours) < 0) {
            return req.error(400, 'Estimated task hours cannot be negative.');
        }
    });

    this.before('UPDATE', ProjectTasks, async (req) => {
        if (req.data.hours !== undefined && Number(req.data.hours) < 0) {
            return req.error(400, 'Estimated task hours cannot be negative.');
        }
        if (req.data.reallocatedTo_ID !== undefined) {
            const taskId = extractId(req);
            const existing = await cds.tx(req).run(
                SELECT.one.from(db.ProjectTasks).columns('status', 'reallocatedTo_ID').where({ ID: taskId })
            );
            if (existing && existing.status === 'Completed' && req.data.reallocatedTo_ID !== existing.reallocatedTo_ID) {
                return req.error(400, 'Completed tasks cannot be reallocated.');
            }
        }
    });

    this.before('DELETE', ProjectTasks, async (req) => {
        const taskId = extractId(req);
        if (!taskId) return;
        const tx = cds.tx(req);
        const taskLogs = await tx.run(SELECT.from(db.WorkLogs).columns('ID').where({ task_ID: taskId }));
        const logIds = taskLogs.map((l) => l.ID);
        if (logIds.length > 0) {
            await tx.run(DELETE.from(db.ApprovalTasks).where({ workLog_ID: { in: logIds } }));
        }
        await tx.run(DELETE.from(db.WorkLogs).where({ task_ID: taskId }));
    });

    // ------------------------------------------------------------
    // Tickets Date & Module Sync + Delete Cleanup
    // ------------------------------------------------------------
    this.before(['CREATE', 'UPDATE'], Tickets, async (req) => {
        const d = req.data;
        if (d.status === 'Resolved' && !d.resolvedDate) {
            d.resolvedDate = todayIso();
        }
        if (d.status === 'Closed' && !d.closedDate) {
            d.closedDate = todayIso();
        }
        if (req.event === 'CREATE' && !d.createdDate) {
            d.createdDate = d.date || todayIso();
        }
        if (d.project_ID && d.module && !d.projectModule_ID) {
            const mod = await cds.tx(req).run(
                SELECT.one.from(db.ProjectModules)
                    .columns('ID')
                    .where({ project_ID: d.project_ID, moduleCode: d.module })
            );
            if (mod) d.projectModule_ID = mod.ID;
        }
    });

    this.before('DELETE', Tickets, async (req) => {
        const ticketId = extractId(req);
        if (!ticketId) return;
        const tx = cds.tx(req);
        await nullFKReferences(tx, db.WorkLogs, 'ticket_ID', ticketId);
        await nullFKReferences(tx, db.ProjectTasks, 'ticket_ID', ticketId);
    });

    // ------------------------------------------------------------
    // WorkLogs Validations, Locks & Enrichment
    // ------------------------------------------------------------
    this.before('CREATE', WorkLogs, async (req) => {
        const tx = cds.tx(req);
        if (!req.data.approvalStatus) req.data.approvalStatus = 'Draft';
        if (!req.data.versionNo) req.data.versionNo = 1;
        await validateWorkLogWrite(tx, req, req.data, null);
    });

    this.before('UPDATE', WorkLogs, async (req) => {
        const tx = cds.tx(req);
        const logId = extractId(req);
        const existing = await tx.run(SELECT.one.from(db.WorkLogs).where({ ID: logId }));
        if (!existing) {
            return req.error(404, `WorkLog ${logId} not found.`);
        }
        if (existing.periodLocked || LOCKED_WORKLOG_STATUSES.has(existing.approvalStatus)) {
            return req.error(
                400,
                `WorkLog is locked in status "${existing.approvalStatus}" and cannot be modified.`
            );
        }

        await validateWorkLogWrite(tx, req, req.data, existing);
        req.data.versionNo = Number(existing.versionNo || 1) + 1;
        req._prevWorkLog = existing;
    });

    this.after('UPDATE', WorkLogs, async (data, req) => {
        const prev = req._prevWorkLog;
        const id = (data && data.ID) || extractId(req);
        if (prev && id) {
            await writeAudit(cds.tx(req), 'WorkLogs', id, 'UPDATE', {
                fieldName: 'hours/details',
                oldValue: JSON.stringify({ hours: prev.hours, date: prev.date, approvalStatus: prev.approvalStatus }),
                newValue: JSON.stringify({ hours: req.data.hours ?? prev.hours, date: req.data.date ?? prev.date }),
                changedBy: req.user && req.user.id
            });
        }
    });

    this.before('DELETE', WorkLogs, async (req) => {
        const tx = cds.tx(req);
        const logId = extractId(req);
        if (!logId) return;

        const existing = await tx.run(SELECT.one.from(db.WorkLogs).where({ ID: logId }));
        if (existing && (existing.periodLocked || IMMUTABLE_WORKLOG_STATUSES.has(existing.approvalStatus))) {
            return req.error(
                400,
                `WorkLog is locked in billing status "${existing.approvalStatus}" and cannot be deleted.`
            );
        }
        await tx.run(DELETE.from(db.ApprovalTasks).where({ workLog_ID: logId }));
        await writeAudit(tx, 'WorkLogs', logId, 'DELETE', { changedBy: req.user && req.user.id });
    });

    // ------------------------------------------------------------
    // Workflow Action 1: submitTimesheet
    // ------------------------------------------------------------
    this.on('submitTimesheet', async (req) => {
        const { employeeId, periodStart, periodEnd, periodType } = req.data || {};
        if (!employeeId || !periodStart || !periodEnd) {
            return req.error(400, 'employeeId, periodStart, and periodEnd are required.');
        }

        const tx = cds.tx(req);
        const emp = await tx.run(SELECT.one.from(db.Resources).where({ ID: employeeId }));
        if (!emp) return req.error(404, `Employee ${employeeId} not found.`);

        const candidateLogs = await tx.run(
            SELECT.from(db.WorkLogs).where(
                'employee_ID =', employeeId, 'and date >=', periodStart, 'and date <=', periodEnd
            )
        );
        const logs = candidateLogs.filter(
            (l) => !l.approvalStatus || l.approvalStatus === 'Draft' || l.approvalStatus === 'Rejected'
        );
        if (logs.length === 0) {
            return req.error(400, 'No Draft or Rejected work logs found in the selected period to submit.');
        }

        const enteredHours = round2(logs.reduce((sum, l) => sum + Number(l.hours || 0), 0));
        const rosters = await tx.run(
            SELECT.from(db.EmployeeRosters).where(
                'employee_ID =', employeeId, 'and rosterDate >=', periodStart, 'and rosterDate <=', periodEnd, 'and isOffDay =', false
            )
        );
        const expectedHours = rosters.length > 0
            ? round2(rosters.reduce((s, r) => s + Number(r.expectedHours || 8), 0))
            : 40;

        let timesheet = await tx.run(
            SELECT.one.from(db.Timesheets).where({ employee_ID: employeeId, periodStart, periodEnd })
        );
        const now = new Date().toISOString();
        if (!timesheet) {
            const timesheetId = cds.utils.uuid();
            timesheet = {
                ID: timesheetId,
                employee_ID: employeeId,
                periodType: periodType || 'Weekly',
                periodStart,
                periodEnd,
                expectedHours,
                enteredHours,
                status: 'Submitted',
                submittedAt: now
            };
            await tx.run(INSERT.into(db.Timesheets).entries(timesheet));
        } else {
            await tx.run(
                UPDATE(db.Timesheets)
                    .set({ enteredHours, expectedHours, status: 'Submitted', submittedAt: now })
                    .where({ ID: timesheet.ID })
            );
            timesheet = await tx.run(SELECT.one.from(db.Timesheets).where({ ID: timesheet.ID }));
        }

        await tx.run(
            DELETE.from(db.ApprovalTasks).where({ timesheet_ID: timesheet.ID, decision: 'Pending' })
        );

        const dueAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
        for (const log of logs) {
            let level = 'ModuleLead';
            let approverId = null;

            if (log.project_ID) {
                const proj = await tx.run(SELECT.one.from(db.Projects).where({ ID: log.project_ID }));
                const mod = log.projectModule_ID
                    ? await tx.run(SELECT.one.from(db.ProjectModules).where({ ID: log.projectModule_ID }))
                    : null;
                const alloc = await tx.run(
                    SELECT.one.from(db.Allocations).where({ project_ID: log.project_ID, resource_ID: employeeId })
                );

                approverId = (alloc && alloc.approverOverride_ID)
                    || (mod && mod.moduleLead_ID)
                    || (proj && proj.projectManager_ID);

                // Prevent self-approval: escalate to PM or Delivery/Practice Head
                if (!approverId || approverId === employeeId) {
                    if (proj && proj.projectManager_ID && proj.projectManager_ID !== employeeId) {
                        approverId = proj.projectManager_ID;
                        level = 'ProjectManager';
                    } else if (proj && proj.deliveryHead_ID && proj.deliveryHead_ID !== employeeId) {
                        approverId = proj.deliveryHead_ID;
                        level = 'PracticeHead';
                    }
                }
            }

            if (!approverId || approverId === employeeId) {
                approverId = emp.manager_ID && emp.manager_ID !== employeeId ? emp.manager_ID : 'R005';
                if (approverId === employeeId) approverId = 'R004';
                level = 'PracticeHead';
            }

            await tx.run(
                INSERT.into(db.ApprovalTasks).entries({
                    ID: cds.utils.uuid(),
                    timesheet_ID: timesheet.ID,
                    workLog_ID: log.ID,
                    project_ID: log.project_ID || null,
                    projectModule_ID: log.projectModule_ID || null,
                    level,
                    approver_ID: approverId,
                    decision: 'Pending',
                    dueAt
                })
            );

            await tx.run(
                UPDATE(db.WorkLogs)
                    .set({ timesheet_ID: timesheet.ID, approvalStatus: 'Submitted', rejectionReason: null })
                    .where({ ID: log.ID })
            );
        }

        await writeAudit(tx, 'Timesheets', timesheet.ID, 'SUBMIT', {
            newValue: JSON.stringify({ enteredHours, logCount: logs.length }),
            changedBy: employeeId
        });
        return timesheet;
    });

    // ------------------------------------------------------------
    // Workflow Action 2: decideApprovalTask
    // ------------------------------------------------------------
    this.on('decideApprovalTask', async (req) => {
        const { taskId, approverId, decision, reason } = req.data || {};
        if (!taskId || !approverId || !decision) {
            return req.error(400, 'taskId, approverId, and decision are required.');
        }
        if (decision !== 'Approved' && decision !== 'Rejected') {
            return req.error(400, 'Decision must be either "Approved" or "Rejected".');
        }
        if (decision === 'Rejected' && (!reason || !String(reason).trim())) {
            return req.error(400, 'A rejection reason is required when rejecting an entry.');
        }

        const tx = cds.tx(req);
        const task = await tx.run(SELECT.one.from(db.ApprovalTasks).where({ ID: taskId }));
        if (!task) return req.error(404, `ApprovalTask ${taskId} not found.`);
        if (task.decision !== 'Pending') {
            return req.error(400, `ApprovalTask is already finalized with decision "${task.decision}".`);
        }

        const actor = await tx.run(SELECT.one.from(db.Resources).where({ ID: approverId }));
        const isPrivilegeRole = actor && (actor.appRole === 'Practice Head' || actor.appRole === 'Admin');
        if (task.approver_ID !== approverId && task.delegatedTo_ID !== approverId && !isPrivilegeRole) {
            return req.error(403, `Resource ${approverId} is not authorized to decide this approval task.`);
        }

        const workLog = task.workLog_ID
            ? await tx.run(SELECT.one.from(db.WorkLogs).where({ ID: task.workLog_ID }))
            : null;
        if (workLog && workLog.employee_ID === approverId && !isPrivilegeRole) {
            return req.error(403, 'Employees cannot approve their own work logs.');
        }

        const now = new Date().toISOString();
        await tx.run(
            UPDATE(db.ApprovalTasks)
                .set({ decision, reason: reason || null, decidedAt: now })
                .where({ ID: task.ID })
        );

        if (decision === 'Rejected') {
            if (workLog) {
                await tx.run(
                    UPDATE(db.WorkLogs)
                        .set({ approvalStatus: 'Rejected', rejectionReason: reason })
                        .where({ ID: workLog.ID })
                );
                await writeNotification(tx, {
                    triggerType: 'TimesheetRejected',
                    recipientId: workLog.employee_ID,
                    channel: 'InApp',
                    subject: `Work log rejected (${workLog.date})`,
                    message: `Entry for ${workLog.hours}h on ${workLog.date} was rejected: ${reason}`,
                    relatedEntityId: task.timesheet_ID || workLog.ID
                });
            }
            if (task.timesheet_ID) {
                await tx.run(
                    UPDATE(db.Timesheets).set({ status: 'Rejected' }).where({ ID: task.timesheet_ID })
                );
            }
            await writeAudit(tx, 'ApprovalTasks', task.ID, 'REJECT', {
                fieldName: 'decision',
                oldValue: 'Pending',
                newValue: 'Rejected',
                changedBy: approverId
            });
            return tx.run(SELECT.one.from(db.ApprovalTasks).where({ ID: task.ID }));
        }

        // Approved branch: route ModuleLead -> ProjectManager -> Final PMApproved
        let newWorkLogStatus = 'PMApproved';
        if (task.level === 'ModuleLead' && task.project_ID) {
            const proj = await tx.run(SELECT.one.from(db.Projects).where({ ID: task.project_ID }));
            const nextPmId = proj && proj.projectManager_ID;
            if (nextPmId && nextPmId !== approverId && (!workLog || nextPmId !== workLog.employee_ID)) {
                newWorkLogStatus = 'MLApproved';
                await tx.run(
                    INSERT.into(db.ApprovalTasks).entries({
                        ID: cds.utils.uuid(),
                        timesheet_ID: task.timesheet_ID,
                        workLog_ID: task.workLog_ID,
                        project_ID: task.project_ID,
                        projectModule_ID: task.projectModule_ID,
                        level: 'ProjectManager',
                        approver_ID: nextPmId,
                        decision: 'Pending',
                        dueAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString()
                    })
                );
            }
        }

        if (workLog) {
            await tx.run(
                UPDATE(db.WorkLogs).set({ approvalStatus: newWorkLogStatus }).where({ ID: workLog.ID })
            );
        }

        if (task.timesheet_ID) {
            const sheetLogs = await tx.run(
                SELECT.from(db.WorkLogs).columns('approvalStatus').where({ timesheet_ID: task.timesheet_ID })
            );
            if (sheetLogs.length > 0 && sheetLogs.every((l) => l.approvalStatus === 'PMApproved')) {
                await tx.run(
                    UPDATE(db.Timesheets).set({ status: 'PMApproved' }).where({ ID: task.timesheet_ID })
                );
            } else if (sheetLogs.length > 0 && sheetLogs.every((l) => l.approvalStatus === 'MLApproved' || l.approvalStatus === 'PMApproved')) {
                await tx.run(
                    UPDATE(db.Timesheets).set({ status: 'MLApproved' }).where({ ID: task.timesheet_ID })
                );
            }
        }

        await writeAudit(tx, 'ApprovalTasks', task.ID, 'APPROVE', {
            fieldName: 'decision',
            oldValue: 'Pending',
            newValue: `Approved -> ${newWorkLogStatus}`,
            changedBy: approverId
        });
        return tx.run(SELECT.one.from(db.ApprovalTasks).where({ ID: task.ID }));
    });

    // ------------------------------------------------------------
    // Workflow Action 3: recallTimesheet
    // ------------------------------------------------------------
    this.on('recallTimesheet', async (req) => {
        const { timesheetId, employeeId, reason } = req.data || {};
        if (!timesheetId) return req.error(400, 'timesheetId is required.');

        const tx = cds.tx(req);
        const sheet = await tx.run(SELECT.one.from(db.Timesheets).where({ ID: timesheetId }));
        if (!sheet) return req.error(404, `Timesheet ${timesheetId} not found.`);
        if (employeeId && sheet.employee_ID !== employeeId) {
            return req.error(403, 'Only the owner employee can recall this timesheet.');
        }
        if (sheet.status !== 'Submitted' && sheet.status !== 'MLApproved') {
            return req.error(400, `Cannot recall timesheet in status "${sheet.status}".`);
        }

        await tx.run(DELETE.from(db.ApprovalTasks).where({ timesheet_ID: timesheetId, decision: 'Pending' }));
        await tx.run(
            UPDATE(db.WorkLogs).set({ approvalStatus: 'Draft' }).where({ timesheet_ID: timesheetId })
        );
        await tx.run(
            UPDATE(db.Timesheets).set({ status: 'Draft' }).where({ ID: timesheetId })
        );

        await writeAudit(tx, 'Timesheets', timesheetId, 'UPDATE', {
            fieldName: 'status',
            oldValue: sheet.status,
            newValue: `Draft (Recalled: ${reason || 'Employee edit'})`,
            changedBy: employeeId || sheet.employee_ID
        });
        return tx.run(SELECT.one.from(db.Timesheets).where({ ID: timesheetId }));
    });

    // ------------------------------------------------------------
    // Workflow Action 4: releaseBillingBatch
    // ------------------------------------------------------------
    this.on('releaseBillingBatch', async (req) => {
        const { projectId, periodMonth, releasedById, workLogIds } = req.data || {};
        if (!projectId || !periodMonth) {
            return req.error(400, 'projectId and periodMonth (YYYY-MM) are required.');
        }

        const tx = cds.tx(req);
        const proj = await tx.run(SELECT.one.from(db.Projects).where({ ID: projectId }));
        if (!proj) return req.error(404, `Project ${projectId} not found.`);

        let logs = await tx.run(
            SELECT.from(db.WorkLogs).where({
                project_ID: projectId,
                isBillable: true,
                approvalStatus: 'PMApproved',
                billingBatch_ID: null
            })
        );
        if (Array.isArray(workLogIds) && workLogIds.length > 0) {
            const filterIds = new Set(workLogIds);
            logs = logs.filter((l) => filterIds.has(l.ID));
        } else {
            logs = logs.filter((l) => String(l.date || '').startsWith(periodMonth));
        }

        if (logs.length === 0) {
            return req.error(400, 'No PM-Approved billable work logs eligible for billing release.');
        }

        let totalHours = 0;
        let totalAmount = 0;
        for (const log of logs) {
            const hrs = Number(log.hours || 0);
            totalHours += hrs;
            const alloc = await tx.run(
                SELECT.one.from(db.Allocations).columns('rateOverride').where({ project_ID: projectId, resource_ID: log.employee_ID })
            );
            const emp = await tx.run(
                SELECT.one.from(db.Resources).columns('hourlyRate', 'transferRate').where({ ID: log.employee_ID })
            );
            const effectiveRate = Number(
                (alloc && alloc.rateOverride) || (emp && emp.hourlyRate) || 0
            );
            totalAmount += hrs * effectiveRate;
        }

        const batchId = cds.utils.uuid();
        const batchNumber = `BILL-${periodMonth.replace('-', '')}-${projectId}-${String(Date.now()).slice(-4)}`;
        const now = new Date().toISOString();

        const batchEntry = {
            ID: batchId,
            batchNumber,
            project_ID: projectId,
            periodMonth,
            totalHours: round2(totalHours),
            totalAmount: round2(totalAmount),
            currency: proj.billingCurrency || 'USD',
            status: 'Released',
            releasedBy_ID: releasedById || proj.projectManager_ID || null,
            releasedAt: now
        };
        await tx.run(INSERT.into(db.BillingBatches).entries(batchEntry));

        const touchedSheets = new Set();
        for (const log of logs) {
            await tx.run(
                UPDATE(db.WorkLogs)
                    .set({ billingBatch_ID: batchId, approvalStatus: 'Released', periodLocked: true })
                    .where({ ID: log.ID })
            );
            if (log.timesheet_ID) touchedSheets.add(log.timesheet_ID);
        }

        for (const sheetId of touchedSheets) {
            const remaining = await tx.run(
                SELECT.from(db.WorkLogs).columns('approvalStatus').where({ timesheet_ID: sheetId })
            );
            if (remaining.length > 0 && remaining.every((r) => r.approvalStatus === 'Released' || r.approvalStatus === 'Invoiced')) {
                await tx.run(
                    UPDATE(db.Timesheets).set({ status: 'Released', lockedAt: now }).where({ ID: sheetId })
                );
            }
        }

        await writeNotification(tx, {
            triggerType: 'BillableReleased',
            recipientId: proj.projectManager_ID || releasedById,
            channel: 'Email',
            subject: `Billing Batch ${batchNumber} Released`,
            message: `${round2(totalHours)} billable hours (${batchEntry.currency} ${round2(totalAmount)}) released to Finance.`,
            relatedEntityId: batchId
        });
        await writeAudit(tx, 'BillingBatches', batchId, 'RELEASE', {
            newValue: JSON.stringify({ batchNumber, totalHours: round2(totalHours), totalAmount: round2(totalAmount) }),
            changedBy: releasedById || 'system'
        });

        return batchEntry;
    });

    // ------------------------------------------------------------
    // Workflow Action 5: updateBillingBatchStatus
    // ------------------------------------------------------------
    this.on('updateBillingBatchStatus', async (req) => {
        const { batchId, status, invoiceNumber, reason, actorId } = req.data || {};
        if (!batchId || !status) return req.error(400, 'batchId and status are required.');
        if (status !== 'Invoiced' && status !== 'ReturnedToPM') {
            return req.error(400, 'Status must be "Invoiced" or "ReturnedToPM".');
        }

        const tx = cds.tx(req);
        const batch = await tx.run(SELECT.one.from(db.BillingBatches).where({ ID: batchId }));
        if (!batch) return req.error(404, `BillingBatch ${batchId} not found.`);

        if (status === 'Invoiced') {
            if (!invoiceNumber || !String(invoiceNumber).trim()) {
                return req.error(400, 'invoiceNumber is required when marking a batch Invoiced.');
            }
            const now = new Date().toISOString();
            await tx.run(
                UPDATE(db.BillingBatches)
                    .set({ status: 'Invoiced', invoiceNumber, invoicedAt: now })
                    .where({ ID: batchId })
            );
            const batchLogs = await tx.run(SELECT.from(db.WorkLogs).where({ billingBatch_ID: batchId }));
            const sheets = new Set(batchLogs.map((l) => l.timesheet_ID).filter(Boolean));
            await tx.run(
                UPDATE(db.WorkLogs).set({ approvalStatus: 'Invoiced', periodLocked: true }).where({ billingBatch_ID: batchId })
            );
            for (const sheetId of sheets) {
                await tx.run(UPDATE(db.Timesheets).set({ status: 'Invoiced', lockedAt: now }).where({ ID: sheetId }));
            }
            await writeAudit(tx, 'BillingBatches', batchId, 'INVOICE', {
                oldValue: batch.status,
                newValue: `Invoiced (${invoiceNumber})`,
                changedBy: actorId || 'Finance'
            });
        } else {
            if (batch.status === 'Invoiced') {
                return req.error(400, 'Invoiced billing batches cannot be returned to PM.');
            }
            if (!reason || !String(reason).trim()) {
                return req.error(400, 'A return reason is required when returning a batch to PM.');
            }
            await tx.run(
                UPDATE(db.BillingBatches)
                    .set({ status: 'ReturnedToPM', returnReason: reason })
                    .where({ ID: batchId })
            );
            const batchLogs = await tx.run(SELECT.from(db.WorkLogs).where({ billingBatch_ID: batchId }));
            const sheets = new Set(batchLogs.map((l) => l.timesheet_ID).filter(Boolean));
            await tx.run(
                UPDATE(db.WorkLogs)
                    .set({ approvalStatus: 'PMApproved', billingBatch_ID: null, periodLocked: false })
                    .where({ billingBatch_ID: batchId })
            );
            for (const sheetId of sheets) {
                await tx.run(UPDATE(db.Timesheets).set({ status: 'PMApproved', lockedAt: null }).where({ ID: sheetId }));
            }
            await writeAudit(tx, 'BillingBatches', batchId, 'REJECT', {
                oldValue: batch.status,
                newValue: `ReturnedToPM (${reason})`,
                changedBy: actorId || 'Finance'
            });
        }

        return tx.run(SELECT.one.from(db.BillingBatches).where({ ID: batchId }));
    });

    // ------------------------------------------------------------
    // Workflow Action 6: runMissingTimesheetCheck
    // ------------------------------------------------------------
    this.on('runMissingTimesheetCheck', async (req) => {
        const { periodStart, periodEnd, minExpectedHours, actorId } = req.data || {};
        if (!periodStart || !periodEnd) {
            return req.error(400, 'periodStart and periodEnd are required.');
        }

        const baseExpected = Number(minExpectedHours || 40);
        const tx = cds.tx(req);
        const resources = await tx.run(SELECT.from(db.Resources).where({ status: 'Active' }));
        const logs = await tx.run(
            SELECT.from(db.WorkLogs).where('date >=', periodStart, 'and date <=', periodEnd)
        );
        const leaves = await tx.run(
            SELECT.from(db.CalendarsAndLeaves).where(
                'entryDate >=', periodStart, 'and entryDate <=', periodEnd, 'and status =', 'Approved'
            )
        );

        const defaulters = [];
        for (const emp of resources) {
            const empLogs = logs.filter((l) => l.employee_ID === emp.ID);
            const loggedHours = round2(empLogs.reduce((s, l) => s + Number(l.hours || 0), 0));

            const empLeaves = leaves.filter(
                (lv) => lv.employee_ID === emp.ID || lv.recordType === 'Holiday'
            );
            const approvedLeaveHours = empLeaves.reduce((s, lv) => s + Number(lv.hours || 0), 0);
            const expectedHours = round2(Math.max(0, baseExpected - approvedLeaveHours));

            if (loggedHours < expectedHours) {
                const missingHours = round2(expectedHours - loggedHours);
                defaulters.push({
                    employeeId: emp.ID,
                    employeeName: emp.name,
                    loggedHours,
                    expectedHours,
                    missingHours
                });
                await writeNotification(tx, {
                    triggerType: 'DailyMissing',
                    recipientId: emp.ID,
                    channel: 'InApp',
                    subject: `Missing Timesheet Hours (${periodStart} to ${periodEnd})`,
                    message: `Logged ${loggedHours}h against expected ${expectedHours}h (${missingHours}h missing).`,
                    relatedEntityId: periodStart
                });
            }
        }

        await writeAudit(tx, 'Timesheets', `${periodStart}..${periodEnd}`, 'UPDATE', {
            fieldName: 'missingCheck',
            newValue: `Found ${defaulters.length} defaulters`,
            changedBy: actorId || 'PMO'
        });

        return {
            periodStart,
            periodEnd,
            defaulterCount: defaulters.length,
            defaulters
        };
    });

    // ------------------------------------------------------------
    // Workflow Action 7: unlockPeriod
    // ------------------------------------------------------------
    this.on('unlockPeriod', async (req) => {
        const { periodMonth, actorId, reason } = req.data || {};
        if (!periodMonth || !reason) {
            return req.error(400, 'periodMonth and reason are required to unlock a closed period.');
        }

        const tx = cds.tx(req);
        const existing = await tx.run(SELECT.one.from(db.PeriodLocks).where({ periodMonth }));
        let lockId;
        if (existing) {
            lockId = existing.ID;
            await tx.run(
                UPDATE(db.PeriodLocks)
                    .set({
                        entryStatus: 'Open',
                        approvalStatus: 'Open',
                        reopenedBy_ID: actorId || null,
                        reopenReason: reason
                    })
                    .where({ ID: lockId })
            );
        } else {
            lockId = cds.utils.uuid();
            await tx.run(
                INSERT.into(db.PeriodLocks).entries({
                    ID: lockId,
                    periodMonth,
                    entryStatus: 'Open',
                    approvalStatus: 'Open',
                    reopenedBy_ID: actorId || null,
                    reopenReason: reason
                })
            );
        }

        await writeAudit(tx, 'PeriodLocks', lockId, 'UNLOCK', {
            fieldName: 'entryStatus',
            oldValue: existing ? existing.entryStatus : 'None',
            newValue: `Open (${reason})`,
            changedBy: actorId || 'PMO'
        });
        return tx.run(SELECT.one.from(db.PeriodLocks).where({ ID: lockId }));
    });
});
