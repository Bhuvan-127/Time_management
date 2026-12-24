'use strict';

const crypto = require('crypto');
const cds = require('@sap/cds');
const { CANONICAL_ROLES, resolveUserContext, hasAnyRole, resolveApproverChain } = require('./auth');
const { validateAndPrepareWorkLog } = require('./lib/validations');
const wf = require('./lib/workflows');
const analytics = require('./lib/analytics');
const integrations = require('./lib/integrations');
const {
    pickRowValue,
    parseExcelOrTextDate,
    parseCurrencyNumber,
    normalizeEmplContrAndType,
    inferGradeFromJobTitle,
    normalizeNameKey,
    normalizeAndEnrichResourceData
} = require('./lib/resource-helpers');

const TICKET_CATEGORIES = ['Incident', 'CR', 'Event', 'Problem'];
const PROJECT_STATUSES = ['Draft', 'Active', 'On hold', 'Closed'];
const CLOSED_TICKET_STATUSES = new Set(['completed', 'resolved', 'closed', 'done', 'cancelled']);
const IN_PROGRESS_TICKET_STATUSES = new Set(['in progress', 'work in progress', 'working']);

function extractId(req) {
    if (req.data && req.data.ID !== undefined) return req.data.ID;
    if (req.data && req.data.code !== undefined) return req.data.code;
    if (req.data && req.data.name !== undefined) return req.data.name;
    const firstParam = req.params && req.params[0];
    if (firstParam && typeof firstParam === 'object') {
        return firstParam.ID !== undefined ? firstParam.ID : (firstParam.code !== undefined ? firstParam.code : firstParam.name);
    }
    return firstParam;
}

function normalizeTicketDashboardStatus(rawStatus) {
    const s = String(rawStatus || 'Open').trim().toLowerCase();
    if (CLOSED_TICKET_STATUSES.has(s)) return 'Closed';
    if (IN_PROGRESS_TICKET_STATUSES.has(s)) return 'In Progress';
    return 'Open';
}

function countWeekdays(startStr, endStr) {
    if (!startStr || !endStr) return 0;
    const m1 = String(startStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
    const m2 = String(endStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m1 || !m2) return 0;
    const startMs = Date.UTC(+m1[1], +m1[2] - 1, +m1[3]);
    const endMs = Date.UTC(+m2[1], +m2[2] - 1, +m2[3]);
    if (endMs < startMs) return 0;
    let count = 0;
    const cur = new Date(startMs);
    while (cur.getTime() <= endMs) {
        const d = cur.getUTCDay();
        if (d !== 0 && d !== 6) count++;
        cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return count;
}

function rangesOverlap(aStart, aEnd, bStart, bEnd) {
    const s1 = aStart || '0000-01-01';
    const e1 = aEnd || '9999-12-31';
    const s2 = bStart || '0000-01-01';
    const e2 = bEnd || '9999-12-31';
    return s1 <= e2 && s2 <= e1;
}

module.exports = cds.service.impl(async function () {
    const {
        Departments,
        Customers,
        HolidayCalendars,
        Shifts,
        Modules,
        RateCards,
        Roles,
        UserRoles,
        AuditLogs,
        Projects,
        ProjectModules,
        BudgetVersions,
        BudgetLines,
        ProjectRoles,
        Resources,
        ResourceRoles,
        Allocations,
        EmployeeRosters,
        Templates,
        TemplatePhases,
        TemplateTasks,
        WBSTasks,
        WorkLogs,
        Tickets,
        EDiaryView,
        ActivityTypes,
        LeaveRecords,
        Timesheets,
        FavoriteTickets,
        ApprovalTasks,
        ApproverDelegations,
        PeriodLocks,
        UnlockRequests,
        BillingBatches,
        AdminConfigs,
        NotificationTemplates,
        UserNotificationPrefs,
        NotificationLogs,
        IntegrationSyncLogs
    } = this.entities;

    async function getCtx(req) {
        if (!req._resolvedUserCtx) {
            req._resolvedUserCtx = await resolveUserContext(req, { UserRoles, Resources });
        }
        return req._resolvedUserCtx;
    }

    function assertRoles(ctx, allowedRoles, req, message) {
        if (!ctx) {
            req.reject(401, 'Authentication required.');
            return false;
        }
        if (!hasAnyRole(ctx, allowedRoles)) {
            req.reject(403, message || 'You are not authorized to perform this action.');
            return false;
        }
        return true;
    }

    async function writeAudit({ entityName, entityKey, action, fieldName, oldValue, newValue, reason, ctx }) {
        const timestamp = new Date().toISOString();
        await INSERT.into(AuditLogs).entries({
            ID: crypto.randomUUID(),
            entityName: String(entityName || ''),
            entityKey: String(entityKey || ''),
            action: String(action || 'UPDATE'),
            fieldName: String(fieldName || '*'),
            oldValue: oldValue !== undefined && oldValue !== null ? String(oldValue) : '',
            newValue: newValue !== undefined && newValue !== null ? String(newValue) : '',
            reason: reason ? String(reason).slice(0, 500) : '',
            changedBy: ctx ? ctx.userId : 'system',
            changedByName: ctx ? ctx.displayName : 'system',
            changedAt: timestamp
        });
    }

    async function auditDiffs({ entityName, entityKey, action, existingRow, incomingData, fields, reason, ctx }) {
        if (action === 'CREATE') {
            await writeAudit({
                entityName,
                entityKey,
                action: 'CREATE',
                fieldName: '*',
                oldValue: '',
                newValue: JSON.stringify(incomingData || {}).slice(0, 2000),
                reason,
                ctx
            });
            return;
        }
        if (action === 'DELETE') {
            await writeAudit({
                entityName,
                entityKey,
                action: 'DELETE',
                fieldName: '*',
                oldValue: JSON.stringify(existingRow || {}).slice(0, 2000),
                newValue: '',
                reason,
                ctx
            });
            return;
        }
        const keys = fields || Object.keys(incomingData || {});
        for (const key of keys) {
            if (incomingData[key] === undefined) continue;
            const prev = existingRow ? existingRow[key] : undefined;
            const next = incomingData[key];
            if (String(prev ?? '') !== String(next ?? '')) {
                await writeAudit({
                    entityName,
                    entityKey,
                    action: 'UPDATE',
                    fieldName: key,
                    oldValue: prev,
                    newValue: next,
                    reason,
                    ctx
                });
            }
        }
    }

    async function getVisibleProjectIds(ctx) {
        if (!ctx) return new Set();
        if (ctx.isHead || ctx.isPMO) return null; // null = unrestricted (Head / PMO)

        const allProjects = await SELECT.from(Projects).columns('ID', 'projectManager_ID', 'deliveryHead_ID', 'owningDepartment_ID', 'isHomeProject');
        const visible = new Set();

        for (const p of allProjects) {
            if (p.isHomeProject) visible.add(p.ID);
            if (ctx.isProjectManager && ctx.resourceId && p.projectManager_ID === ctx.resourceId) {
                visible.add(p.ID);
            }
        }

        if (ctx.isModuleManager && ctx.resourceId) {
            const ledModules = await SELECT.from(ProjectModules).columns('project_ID').where({ moduleLead_ID: ctx.resourceId });
            ledModules.forEach((m) => m.project_ID && visible.add(m.project_ID));
        }

        if (ctx.resourceId && (ctx.isConsultant || ctx.isModuleManager || ctx.isProjectManager)) {
            const [allocs, tasks, tks] = await Promise.all([
                SELECT.from(Allocations).columns('project_ID').where({ resource_ID: ctx.resourceId }),
                SELECT.from(WBSTasks).columns('project_ID').where({ resource_ID: ctx.resourceId }).or({ reallocatedTo_ID: ctx.resourceId }),
                SELECT.from(Tickets).columns('project_ID').where({ resource_ID: ctx.resourceId }).or({ onBehalfOf_ID: ctx.resourceId })
            ]);
            allocs.forEach((a) => a.project_ID && visible.add(a.project_ID));
            tasks.forEach((t) => t.project_ID && visible.add(t.project_ID));
            tks.forEach((t) => t.project_ID && visible.add(t.project_ID));
        }

        return visible;
    }

    async function assertProjectMutableByUser(projectId, ctx, req, { allowModuleLead = false } = {}) {
        const proj = await SELECT.one.from(Projects).where({ ID: projectId });
        if (!proj) {
            req.reject(404, `Project "${projectId}" not found.`);
            return null;
        }
        if (ctx.isHead) return proj;
        if (ctx.isProjectManager && ctx.resourceId && proj.projectManager_ID === ctx.resourceId) {
            return proj;
        }
        if (allowModuleLead && ctx.isModuleManager && ctx.resourceId) {
            const mod = await SELECT.one.from(ProjectModules).where({ project_ID: projectId, moduleLead_ID: ctx.resourceId });
            if (mod) return proj;
        }
        req.reject(403, `You are not authorized to modify project "${projectId}".`);
        return null;
    }

    async function syncResourcePoolType(resourceId, ctx) {
        if (!resourceId) return;
        const res = await SELECT.one.from(Resources).columns('ID', 'poolType').where({ ID: resourceId });
        if (!res) return;

        const allocs = await SELECT.from(Allocations).columns('project_ID').where({ resource_ID: resourceId });
        const distinctProjIds = Array.from(new Set(allocs.map((a) => a.project_ID).filter(Boolean)));

        let activeNonHomeCount = 0;
        if (distinctProjIds.length > 0) {
            const projs = await SELECT.from(Projects).columns('ID', 'status', 'isHomeProject').where({ ID: { in: distinctProjIds } });
            activeNonHomeCount = projs.filter((p) => p.status !== 'Closed' && !p.isHomeProject).length;
        }

        const nextPoolType = activeNonHomeCount >= 2 ? 'Shared Pool' : 'Dedicated';
        if (res.poolType !== nextPoolType) {
            await UPDATE(Resources).set({ poolType: nextPoolType }).where({ ID: resourceId });
            await writeAudit({
                entityName: 'Resources',
                entityKey: resourceId,
                action: 'UPDATE',
                fieldName: 'poolType',
                oldValue: res.poolType || 'Dedicated',
                newValue: nextPoolType,
                reason: `Auto-updated from active project assignments (${activeNonHomeCount} active projects)`,
                ctx
            });
        }
    }

    async function validateAndPrepareAllocation(data, existingAlloc, ctx, req) {
        const projectId = data.project_ID !== undefined ? data.project_ID : (existingAlloc && existingAlloc.project_ID);
        const resourceId = data.resource_ID !== undefined ? data.resource_ID : (existingAlloc && existingAlloc.resource_ID);
        const role = data.role !== undefined ? data.role : (existingAlloc && existingAlloc.role);
        const moduleCode = data.moduleCode !== undefined ? data.moduleCode : ((existingAlloc && existingAlloc.moduleCode) || role);

        if (!projectId || !resourceId) {
            req.reject(400, 'Allocation requires both project_ID and resource_ID.');
            return;
        }

        const proj = await SELECT.one.from(Projects).where({ ID: projectId });
        if (!proj) {
            req.reject(400, `Project "${projectId}" does not exist.`);
            return;
        }
        if (proj.status === 'Closed') {
            req.reject(400, `Project "${proj.name}" is Closed and cannot accept allocation changes.`);
            return;
        }

        const res = await SELECT.one.from(Resources).where({ ID: resourceId });
        if (!res) {
            req.reject(400, `Resource "${resourceId}" does not exist.`);
            return;
        }

        const startDate = data.startDate !== undefined ? data.startDate : ((existingAlloc && existingAlloc.startDate) || proj.startDate);
        const endDate = data.endDate !== undefined ? data.endDate : ((existingAlloc && existingAlloc.endDate) || proj.endDate);
        if (startDate && endDate && endDate < startDate) {
            req.reject(400, 'Allocation end date cannot be earlier than start date.');
            return;
        }
        if (!existingAlloc && data.startDate === undefined && startDate) data.startDate = startDate;
        if (!existingAlloc && data.endDate === undefined && endDate) data.endDate = endDate;
        if (!existingAlloc && data.moduleCode === undefined && moduleCode) data.moduleCode = moduleCode;

        // Resolve projectModule_ID if moduleCode matches a ProjectModule
        if (moduleCode && data.projectModule_ID === undefined && !(existingAlloc && existingAlloc.projectModule_ID)) {
            const pm = await SELECT.one.from(ProjectModules).columns('ID').where({ project_ID: projectId, moduleCode });
            if (pm) data.projectModule_ID = pm.ID;
        }

        // Compute allocationPct & hours consistently
        const workingDays = countWeekdays(startDate, endDate);
        const stdHours = Math.max(8, workingDays * 8);
        let allocPct = data.allocationPct !== undefined ? Number(data.allocationPct) : (existingAlloc && existingAlloc.allocationPct !== undefined ? Number(existingAlloc.allocationPct) : undefined);
        let hours = data.hours !== undefined ? Number(data.hours) : (existingAlloc ? Number(existingAlloc.hours) : undefined);

        if ((allocPct === undefined || !Number.isFinite(allocPct)) && Number.isFinite(hours) && hours > 0) {
            allocPct = Math.round((hours / stdHours) * 10000) / 100;
            data.allocationPct = allocPct;
        } else if (allocPct === undefined || !Number.isFinite(allocPct)) {
            allocPct = 100;
            data.allocationPct = 100;
        }

        if ((hours === undefined || !Number.isFinite(hours) || hours <= 0) && Number.isFinite(allocPct) && allocPct > 0) {
            data.hours = Math.round((stdHours * allocPct) / 100);
        }

        // Check 1: Overlapping assignment on the same project + module
        const excludeId = existingAlloc ? existingAlloc.ID : null;
        const allResAllocs = await SELECT.from(Allocations).where({ resource_ID: resourceId });
        const otherResAllocs = allResAllocs.filter((a) => !excludeId || a.ID !== excludeId);

        const sameModuleOverlap = otherResAllocs.find((a) =>
            a.project_ID === projectId &&
            String(a.moduleCode || a.role || '').toLowerCase() === String(moduleCode || '').toLowerCase() &&
            rangesOverlap(startDate, endDate, a.startDate, a.endDate)
        );
        if (sameModuleOverlap) {
            req.reject(400, `Overlapping assignment flagged: "${res.name}" is already allocated to "${moduleCode || role}" on project "${projectId}" during ${sameModuleOverlap.startDate || 'project start'} to ${sameModuleOverlap.endDate || 'project end'}.`);
            return;
        }

        // Check 2: Total cross-project allocation cannot exceed 100% without Practice Head override
        let overlappingPct = 0;
        const overlappingProjIds = new Set();
        const otherProjIds = Array.from(new Set(otherResAllocs.map((a) => a.project_ID).filter(Boolean)));
        const projStatusMap = {};
        if (otherProjIds.length > 0) {
            const pRows = await SELECT.from(Projects).columns('ID', 'status', 'isHomeProject').where({ ID: { in: otherProjIds } });
            pRows.forEach((p) => { projStatusMap[p.ID] = p; });
        }

        for (const other of otherResAllocs) {
            const op = projStatusMap[other.project_ID];
            if (op && (op.status === 'Closed' || op.isHomeProject)) continue;
            const oStart = other.startDate || (op && op.startDate);
            const oEnd = other.endDate || (op && op.endDate);
            if (rangesOverlap(startDate, endDate, oStart, oEnd)) {
                const oPct = Number(other.allocationPct) || 0;
                overlappingPct += oPct;
                overlappingProjIds.add(other.project_ID);
            }
        }

        const totalPct = Math.round((overlappingPct + Number(allocPct || 0)) * 100) / 100;
        const hasOverrideFlag = Boolean(data.practiceHeadOverride !== undefined ? data.practiceHeadOverride : (existingAlloc && existingAlloc.practiceHeadOverride));
        const overrideReason = String(data.overrideReason !== undefined ? data.overrideReason : ((existingAlloc && existingAlloc.overrideReason) || '')).trim();

        if (!proj.isHomeProject && totalPct > 100) {
            const canOverride = hasAnyRole(ctx, ['ResourceDeptManager']);
            if (hasOverrideFlag && !canOverride) {
                req.reject(403, 'Only Head / Resource & Dept Manager can approve a >100% allocation override.');
                return;
            }
            if (!hasOverrideFlag) {
                req.reject(400, `Total allocation for "${res.name}" reaches ${totalPct}% across overlapping projects (${Array.from(overlappingProjIds).concat(projectId).join(', ')}). Exceeding 100% requires a Head (ResourceDeptManager) override.`);
                return;
            }
            if (!overrideReason) {
                req.reject(400, 'An override reason is required when exceeding 100% resource allocation.');
                return;
            }
        }
    }

    // --- Context & Approver Chain Functions ---
    this.on('getCurrentUserContext', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        return {
            userId: ctx.userId,
            displayName: ctx.displayName,
            email: ctx.email,
            resourceId: ctx.resourceId,
            departmentId: ctx.departmentId,
            roles: ctx.roles
        };
    });

    this.on('resolveApprover', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        const { projectId, moduleCode, submitterResourceId } = req.data || {};
        const targetSubId = submitterResourceId || ctx.resourceId;
        const proj = projectId ? await SELECT.one.from(Projects).where({ ID: projectId }) : null;
        const projMod = (projectId && moduleCode)
            ? await SELECT.one.from(ProjectModules).where({ project_ID: projectId, moduleCode })
            : null;
        let submitterRoles = [];
        if (targetSubId) {
            const uRows = await SELECT.from(UserRoles).where({ resource_ID: targetSubId, active: true });
            submitterRoles = uRows.map((u) => u.roleName);
        }
        return resolveApproverChain({
            project: proj,
            projectModule: projMod,
            submitterResourceId: targetSubId,
            submitterRoles
        });
    });

    // --- Master Data RBAC & Auditing ---
    const adminMasterEntities = [Departments, Customers, HolidayCalendars, Shifts, Modules, UserRoles];
    for (const Entity of adminMasterEntities) {
        this.before(['CREATE', 'UPDATE', 'DELETE'], Entity, async (req) => {
            const ctx = await getCtx(req);
            const allowed = Entity === Customers ? ['ResourceDeptManager', 'PMOFinance'] : ['ResourceDeptManager'];
            assertRoles(ctx, allowed, req);
            if (Entity === UserRoles && req.data && req.data.roleName !== undefined && req.event !== 'DELETE') {
                if (!CANONICAL_ROLES.includes(req.data.roleName)) {
                    req.error(400, `Invalid roleName "${req.data.roleName}". Allowed roles: ${CANONICAL_ROLES.join(', ')}.`);
                    return;
                }
            }
            const id = extractId(req);
            if (req.event !== 'CREATE' && id) {
                const keyField = Entity === Shifts ? 'code' : (Entity === Modules ? 'code' : 'ID');
                req._prevRow = await SELECT.one.from(Entity).where({ [keyField]: id });
            }
        });
        this.after(['CREATE', 'UPDATE', 'DELETE'], Entity, async (data, req) => {
            const ctx = await getCtx(req);
            const entityName = Entity.name.split('.').pop();
            const key = extractId(req) || (data && (data.ID || data.code));
            await auditDiffs({
                entityName,
                entityKey: key,
                action: req.event,
                existingRow: req._prevRow,
                incomingData: req.data,
                ctx
            });
        });
    }

    this.before(['CREATE', 'UPDATE', 'DELETE'], RateCards, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'PMOFinance'], req);
        const id = extractId(req);
        if (req.event !== 'CREATE' && id) {
            req._prevRow = await SELECT.one.from(RateCards).where({ ID: id });
        }
    });
    this.after(['CREATE', 'UPDATE', 'DELETE'], RateCards, async (data, req) => {
        const ctx = await getCtx(req);
        await auditDiffs({
            entityName: 'RateCards',
            entityKey: extractId(req) || (data && data.ID),
            action: req.event,
            existingRow: req._prevRow,
            incomingData: req.data,
            ctx
        });
    });

    this.before(['CREATE', 'UPDATE', 'DELETE'], Roles, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
        if (req.data && req.data.name !== undefined) {
            req.data.name = String(req.data.name || '').trim();
        }
        if (req.event === 'CREATE' && (!req.data || !req.data.name)) {
            req.error(400, 'Role name is required.');
        }
    });

    // --- Row-Level Security on READ ---
    this.after('READ', Projects, async (rows, req) => {
        const ctx = await getCtx(req);
        const visible = await getVisibleProjectIds(ctx);
        if (!visible || !rows) return;
        const arr = Array.isArray(rows) ? rows : [rows];
        const filtered = arr.filter((r) => r && visible.has(r.ID));
        if (Array.isArray(rows)) {
            rows.splice(0, rows.length, ...filtered);
        } else if (filtered.length === 0) {
            req.reject(403, 'Not authorized to view this project.');
        }
    });

    this.after('READ', [ProjectModules, BudgetVersions, ProjectRoles, Allocations, WBSTasks, Tickets], async (rows, req) => {
        const ctx = await getCtx(req);
        const visible = await getVisibleProjectIds(ctx);
        if (!visible || !rows) return;
        const arr = Array.isArray(rows) ? rows : [rows];
        const filtered = arr.filter((r) => {
            if (!r) return false;
            if (r.project_ID) return visible.has(r.project_ID);
            if (req.target === Tickets && ctx.resourceId && (r.resource_ID === ctx.resourceId || r.onBehalfOf_ID === ctx.resourceId)) {
                return true;
            }
            return false;
        });
        if (Array.isArray(rows)) {
            rows.splice(0, rows.length, ...filtered);
        } else if (filtered.length === 0) {
            req.reject(403, 'Not authorized to view this record.');
        }
    });

    this.after('READ', [this.entities.Analytics_Cost_Consumption, this.entities.Analytics_Ticket_Categories], async (rows, req) => {
        const ctx = await getCtx(req);
        const visible = await getVisibleProjectIds(ctx);
        if (!visible || !rows) return;
        const arr = Array.isArray(rows) ? rows : [rows];
        const filtered = arr.filter((r) => r && r.projectId && visible.has(r.projectId));
        if (Array.isArray(rows)) {
            rows.splice(0, rows.length, ...filtered);
        } else if (filtered.length === 0) {
            req.reject(403, 'Not authorized to view analytics for this project.');
        }
    });

    this.after('READ', [WorkLogs, EDiaryView], async (rows, req) => {
        const ctx = await getCtx(req);
        if (!ctx || !rows) return;
        if (ctx.isHead || ctx.isPMO) return;

        const isDiary = req.target === EDiaryView;
        const empCol = isDiary ? 'employeeId' : 'employee_ID';
        const projCol = isDiary ? 'projectId' : 'project_ID';
        const modCol = isDiary ? 'moduleName' : 'module';

        const visible = await getVisibleProjectIds(ctx);
        let ledModules = null;
        if (ctx.isModuleManager && ctx.resourceId) {
            const mods = await SELECT.from(ProjectModules).columns('project_ID', 'moduleCode').where({ moduleLead_ID: ctx.resourceId });
            ledModules = new Set(mods.map((m) => `${m.project_ID}::${m.moduleCode}`));
        }
        let managedProjSet = null;
        if (ctx.isProjectManager && ctx.resourceId) {
            const projs = await SELECT.from(Projects).columns('ID').where({ projectManager_ID: ctx.resourceId });
            managedProjSet = new Set(projs.map((p) => p.ID));
        }

        const arr = Array.isArray(rows) ? rows : [rows];
        const filtered = arr.filter((r) => {
            if (!r) return false;
            if (ctx.resourceId && r[empCol] === ctx.resourceId) return true;
            if (managedProjSet && r[projCol] && managedProjSet.has(r[projCol])) return true;
            if (ledModules && r[projCol] && r[modCol] && ledModules.has(`${r[projCol]}::${r[modCol]}`)) return true;
            if (!ctx.isConsultant && visible && r[projCol] && visible.has(r[projCol])) return true;
            return false;
        });

        if (Array.isArray(rows)) {
            rows.splice(0, rows.length, ...filtered);
        } else if (filtered.length === 0) {
            req.reject(403, 'Not authorized to view this time entry.');
        }
    });

    this.after('READ', Resources, async (rows, req) => {
        const ctx = await getCtx(req);
        if (!ctx || !rows) return;
        if (ctx.isHead || ctx.isPMO || ctx.isProjectManager || ctx.isModuleManager || ctx.isConsultant) return;
    });

    this.before('READ', AuditLogs, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'PMOFinance', 'ProjectManager'], req);
    });

    this.after('READ', AuditLogs, async (rows, req) => {
        const ctx = await getCtx(req);
        if (!ctx || !rows || ctx.isHead || ctx.isPMO) return;
        if (ctx.isProjectManager && ctx.resourceId) {
            const projs = await SELECT.from(Projects).columns('ID').where({ projectManager_ID: ctx.resourceId });
            const ownedIds = new Set(projs.map((p) => p.ID));
            const arr = Array.isArray(rows) ? rows : [rows];
            const filtered = arr.filter((r) => r && ((r.entityName === 'Projects' && ownedIds.has(r.entityKey)) || r.changedBy === ctx.userId));
            if (Array.isArray(rows)) {
                rows.splice(0, rows.length, ...filtered);
            }
        }
    });

    this.after('READ', UserRoles, async (rows, req) => {
        const ctx = await getCtx(req);
        if (!ctx || !rows || ctx.isHead) return;
        const arr = Array.isArray(rows) ? rows : [rows];
        const filtered = arr.filter((r) => r && r.userId === ctx.userId);
        if (Array.isArray(rows)) {
            rows.splice(0, rows.length, ...filtered);
        }
    });

    // --- Projects validation, Active change control, audit & cascading cleanup ---
    this.before(['CREATE', 'UPDATE'], Projects, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
        const data = req.data;

        if (req.event === 'CREATE') {
            if (data.budget === undefined || data.budget === null) data.budget = 0;
            if (!data.status) data.status = 'Active';
            if (!PROJECT_STATUSES.includes(data.status)) {
                req.error(400, `Invalid project status "${data.status}".`);
                return;
            }
            if (ctx.isProjectManager && !ctx.isHead && !data.projectManager_ID && ctx.resourceId) {
                data.projectManager_ID = ctx.resourceId;
            }
        }

        let startDate = data.startDate;
        let endDate = data.endDate;

        if (req.event === 'UPDATE') {
            const id = extractId(req);
            if (id) {
                const existing = await assertProjectMutableByUser(id, ctx, req);
                if (!existing) return;
                req._prevProject = existing;

                if (data.status && !PROJECT_STATUSES.includes(data.status)) {
                    req.error(400, `Invalid project status "${data.status}".`);
                    return;
                }
                if (existing.status === 'Closed' && data.status !== 'Active' && !hasAnyRole(ctx, ['ResourceDeptManager'])) {
                    req.error(400, 'Closed projects cannot be modified without Head (ResourceDeptManager) intervention.');
                    return;
                }

                // Active project budget change control (Sec 3.6)
                if (
                    existing.status === 'Active' &&
                    data.budget !== undefined &&
                    Number(data.budget) !== Number(existing.budget) &&
                    !hasAnyRole(ctx, ['ResourceDeptManager'])
                ) {
                    req.error(403, 'Budget changes on an Active project require Head (ResourceDeptManager) approval. Submit a Budget Revision instead.');
                    return;
                }

                if (startDate === undefined) startDate = existing.startDate;
                if (endDate === undefined) endDate = existing.endDate;
            }
        }

        if (startDate && endDate && endDate < startDate) {
            req.error(400, 'Project end date cannot be earlier than start date.');
        }
    });

    this.after(['CREATE', 'UPDATE'], Projects, async (data, req) => {
        const ctx = await getCtx(req);
        const key = extractId(req) || (data && data.ID);
        await auditDiffs({
            entityName: 'Projects',
            entityKey: key,
            action: req.event,
            existingRow: req._prevProject,
            incomingData: req.data,
            ctx
        });
    });

    this.before('DELETE', Projects, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
        const id = extractId(req);
        if (!id) return;
        const existing = await assertProjectMutableByUser(id, ctx, req);
        if (!existing) return;
        req._prevProject = existing;

        const wbsRows = await SELECT.from(WBSTasks).columns('ID').where({ project_ID: id });
        const wbsIds = wbsRows.map((row) => row.ID).filter(Boolean);

        if (wbsIds.length > 0) {
            await DELETE.from(WorkLogs).where({ wbs_ID: { in: wbsIds } });
        }
        await DELETE.from(WorkLogs).where({ project_ID: id });
        await DELETE.from(Tickets).where({ project_ID: id });
        await DELETE.from(Allocations).where({ project_ID: id });
        await DELETE.from(EmployeeRosters).where({ project_ID: id });
        await DELETE.from(WBSTasks).where({ project_ID: id });
        await DELETE.from(ProjectRoles).where({ project_ID: id });
        await DELETE.from(ProjectModules).where({ project_ID: id });
        const bvs = await SELECT.from(BudgetVersions).columns('ID').where({ project_ID: id });
        const bvIds = bvs.map((b) => b.ID).filter(Boolean);
        if (bvIds.length > 0) {
            await DELETE.from(BudgetLines).where({ budgetVersion_ID: { in: bvIds } });
        }
        await DELETE.from(BudgetVersions).where({ project_ID: id });
    });

    this.after('DELETE', Projects, async (_data, req) => {
        const ctx = await getCtx(req);
        await auditDiffs({
            entityName: 'Projects',
            entityKey: extractId(req),
            action: 'DELETE',
            existingRow: req._prevProject,
            ctx
        });
    });

    // --- ProjectModules & ProjectRoles & BudgetVersions RBAC ---
    this.before(['CREATE', 'UPDATE', 'DELETE'], [ProjectModules, ProjectRoles, BudgetVersions, BudgetLines], async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
        if (req.target === ProjectModules || req.target === ProjectRoles || req.target === BudgetVersions) {
            let projectId = req.data && req.data.project_ID;
            if (!projectId && req.event !== 'CREATE') {
                const id = extractId(req);
                if (id) {
                    const row = await SELECT.one.from(req.target).where({ ID: id });
                    req._prevRow = row;
                    projectId = row && row.project_ID;
                }
            }
            if (projectId) {
                await assertProjectMutableByUser(projectId, ctx, req);
            }
        }
    });

    this.after(['CREATE', 'UPDATE', 'DELETE'], [ProjectModules, BudgetVersions], async (data, req) => {
        const ctx = await getCtx(req);
        const entityName = req.target.name.split('.').pop();
        await auditDiffs({
            entityName,
            entityKey: extractId(req) || (data && data.ID),
            action: req.event,
            existingRow: req._prevRow,
            incomingData: req.data,
            ctx
        });
    });

    // --- Resources normalization, RBAC & cascading cleanup ---
    this.before(['CREATE', 'UPDATE'], Resources, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
        const data = req.data;
        let existing = null;

        if (req.event === 'UPDATE') {
            const id = extractId(req);
            if (id) {
                existing = await SELECT.one.from(Resources).where({ ID: id });
                req._prevResource = existing;
            }
        }

        await normalizeAndEnrichResourceData(data, existing, { Resources, Departments });
    });

    this.after(['CREATE', 'UPDATE'], Resources, async (data, req) => {
        const ctx = await getCtx(req);
        await auditDiffs({
            entityName: 'Resources',
            entityKey: extractId(req) || (data && data.ID),
            action: req.event,
            existingRow: req._prevResource,
            incomingData: req.data,
            ctx
        });
    });

    this.before('DELETE', Resources, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
        const id = extractId(req);
        if (!id) return;
        req._prevResource = await SELECT.one.from(Resources).where({ ID: id });

        await DELETE.from(Allocations).where({ resource_ID: id });
        await DELETE.from(EmployeeRosters).where({ resource_ID: id });
        await DELETE.from(WorkLogs).where({ employee_ID: id });
        await UPDATE(WBSTasks).set({ resource_ID: null }).where({ resource_ID: id });
        await UPDATE(WBSTasks).set({ reallocatedTo_ID: null }).where({ reallocatedTo_ID: id });
        await UPDATE(Tickets).set({ resource_ID: null }).where({ resource_ID: id });
        await UPDATE(Tickets).set({ onBehalfOf_ID: null }).where({ onBehalfOf_ID: id });
    });

    this.after('DELETE', Resources, async (_data, req) => {
        const ctx = await getCtx(req);
        await auditDiffs({
            entityName: 'Resources',
            entityKey: extractId(req),
            action: 'DELETE',
            existingRow: req._prevResource,
            ctx
        });
    });

    this.before(['CREATE', 'UPDATE', 'DELETE'], ResourceRoles, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
    });

    // --- Allocations: 100% Cap, Dedicated->Shared Pool, Overlap, RBAC & Audit ---
    this.before(['CREATE', 'UPDATE'], Allocations, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager'], req);
        const id = req.event === 'UPDATE' ? extractId(req) : null;
        const existing = id ? await SELECT.one.from(Allocations).where({ ID: id }) : null;
        req._prevAlloc = existing;

        const targetProjectId = req.data.project_ID !== undefined ? req.data.project_ID : (existing && existing.project_ID);
        if (targetProjectId) {
            await assertProjectMutableByUser(targetProjectId, ctx, req, { allowModuleLead: true });
        }

        await validateAndPrepareAllocation(req.data, existing, ctx, req);
    });

    this.after(['CREATE', 'UPDATE'], Allocations, async (data, req) => {
        const ctx = await getCtx(req);
        const resId = (data && data.resource_ID) || (req.data && req.data.resource_ID) || (req._prevAlloc && req._prevAlloc.resource_ID);
        await syncResourcePoolType(resId, ctx);
        await auditDiffs({
            entityName: 'Allocations',
            entityKey: extractId(req) || (data && data.ID),
            action: req.event,
            existingRow: req._prevAlloc,
            incomingData: req.data,
            ctx
        });
    });

    this.before('DELETE', Allocations, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager'], req);
        const id = extractId(req);
        if (!id) return;
        const existing = await SELECT.one.from(Allocations).where({ ID: id });
        req._prevAlloc = existing;
        if (existing && existing.project_ID) {
            await assertProjectMutableByUser(existing.project_ID, ctx, req, { allowModuleLead: true });
        }
    });

    this.after('DELETE', Allocations, async (_data, req) => {
        const ctx = await getCtx(req);
        if (req._prevAlloc) {
            await syncResourcePoolType(req._prevAlloc.resource_ID, ctx);
            await auditDiffs({
                entityName: 'Allocations',
                entityKey: req._prevAlloc.ID,
                action: 'DELETE',
                existingRow: req._prevAlloc,
                ctx
            });
        }
    });

    this.before(['CREATE', 'UPDATE', 'DELETE'], EmployeeRosters, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager'], req);
    });

    // --- Templates cascading cleanup ---
    this.before(['CREATE', 'UPDATE', 'DELETE'], [Templates, TemplatePhases, TemplateTasks], async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
    });

    this.before('DELETE', Templates, async (req) => {
        const id = extractId(req);
        if (!id) return;
        const phases = await SELECT.from(TemplatePhases).columns('ID').where({ template_ID: id });
        const phaseIds = phases.map((p) => p.ID).filter(Boolean);

        if (phaseIds.length > 0) {
            await DELETE.from(TemplateTasks).where({ phase_ID: { in: phaseIds } });
        }
        await DELETE.from(TemplatePhases).where({ template_ID: id });
    });

    // --- WBSTasks validation & cleanup ---
    this.before('CREATE', WBSTasks, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager'], req);
        const data = req.data;
        if (!data.status) data.status = 'Not Started';
        if (data.hours !== undefined && data.hours !== null && Number(data.hours) < 0) {
            req.error(400, 'Task hours cannot be negative.');
        }
    });

    this.before('UPDATE', WBSTasks, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager', 'Consultant'], req);
        const data = req.data;
        if (data.hours !== undefined && data.hours !== null && Number(data.hours) < 0) {
            req.error(400, 'Task hours cannot be negative.');
        }

        if (Object.prototype.hasOwnProperty.call(data, 'reallocatedTo_ID')) {
            const id = extractId(req);
            if (id) {
                const existing = await SELECT.one.from(WBSTasks).columns('status', 'reallocatedTo_ID').where({ ID: id });
                if (existing && existing.status === 'Completed' && data.reallocatedTo_ID !== existing.reallocatedTo_ID) {
                    req.error(400, 'Cannot reallocate a task that is already Completed.');
                }
            }
        }
    });

    this.before('DELETE', WBSTasks, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager'], req);
        const id = extractId(req);
        if (!id) return;
        await DELETE.from(WorkLogs).where({ wbs_ID: id });
    });

    // --- Tickets validation (Categories & Project Module rules) ---
    this.before(['CREATE', 'UPDATE'], Tickets, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager', 'Consultant'], req);
        const data = req.data;
        const id = req.event === 'UPDATE' ? extractId(req) : null;
        const existing = id ? await SELECT.one.from(Tickets).where({ ID: id }) : null;
        req._prevTicket = existing;

        if (req.event === 'CREATE' && !data.category) data.category = 'Incident';
        const effectiveCategory = data.category !== undefined ? data.category : (existing && existing.category) || 'Incident';
        if (!TICKET_CATEGORIES.includes(effectiveCategory)) {
            req.error(400, `Invalid ticket category "${effectiveCategory}". Must be one of: ${TICKET_CATEGORIES.join(', ')}.`);
            return;
        }

        const effectiveProjectId = data.project_ID !== undefined ? data.project_ID : (existing && existing.project_ID);
        const effectiveModule = data.module !== undefined ? data.module : (existing && existing.module);

        if (req.event === 'UPDATE' && existing && Object.prototype.hasOwnProperty.call(data, 'resource_ID') && data.resource_ID !== existing.resource_ID) {
            if (!hasAnyRole(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager'])) {
                req.reject(403, 'Only Module Manager, Project Manager, or Head can reassign tickets.');
                return;
            }
        }

        if (effectiveProjectId) {
            const proj = await SELECT.one.from(Projects).columns('ID', 'name', 'status').where({ ID: effectiveProjectId });
            if (proj && proj.status === 'Closed') {
                req.error(400, `Project "${proj.name}" is Closed and cannot accept ticket updates.`);
                return;
            }
            if (effectiveModule) {
                const modCfg = await SELECT.one.from(ProjectModules).where({ project_ID: effectiveProjectId, moduleCode: effectiveModule });
                if (modCfg) {
                    const allowedMap = {
                        Incident: modCfg.allowIncident !== false,
                        CR: modCfg.allowCR !== false,
                        Event: modCfg.allowEvent !== false,
                        Problem: modCfg.allowProblem !== false
                    };
                    if (!allowedMap[effectiveCategory]) {
                        req.error(400, `Ticket category "${effectiveCategory}" is not enabled for module "${effectiveModule}" on project "${effectiveProjectId}".`);
                        return;
                    }
                }
            }
        }

        if (data.status !== undefined || req.event === 'CREATE') {
            const effStatus = data.status !== undefined ? data.status : ((existing && existing.status) || 'Open');
            data.dashboardStatus = normalizeTicketDashboardStatus(effStatus);
            if (data.dashboardStatus === 'Closed' && !data.resolvedDate && !(existing && existing.resolvedDate)) {
                data.resolvedDate = data.date || new Date().toISOString().slice(0, 10);
            }
        }
        if (req.event === 'CREATE' && !data.createdDate) {
            data.createdDate = data.date || new Date().toISOString().slice(0, 10);
        }
    });

    this.after(['CREATE', 'UPDATE'], Tickets, async (data, req) => {
        const ctx = await getCtx(req);
        await auditDiffs({
            entityName: 'Tickets',
            entityKey: extractId(req) || (data && data.ID),
            action: req.event,
            existingRow: req._prevTicket,
            incomingData: req.data,
            ctx
        });
    });

    this.before('DELETE', Tickets, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager'], req);
        const id = extractId(req);
        if (!id) return;
        req._prevTicket = await SELECT.one.from(Tickets).where({ ID: id });
        await UPDATE(WorkLogs).set({ ticket_ID: null }).where({ ticket_ID: id });
        await UPDATE(ApprovalTasks).set({ ticket_ID: null }).where({ ticket_ID: id });
        await DELETE.from(FavoriteTickets).where({ ticket_ID: id });
    });

    this.after('DELETE', Tickets, async (_data, req) => {
        const ctx = await getCtx(req);
        await auditDiffs({
            entityName: 'Tickets',
            entityKey: extractId(req),
            action: 'DELETE',
            existingRow: req._prevTicket,
            ctx
        });
    });

    // --- WorkLogs validation (all 10 Sec 4.4 rules), assignment date bounds, closed project & lock guards ---
    this.before('CREATE', WorkLogs, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager', 'Consultant'], req);
        const data = req.data;

        if (!hasAnyRole(ctx, ['ResourceDeptManager', 'ProjectManager'])) {
            if (!data.employee_ID && ctx.resourceId) {
                data.employee_ID = ctx.resourceId;
            } else if (ctx.resourceId && data.employee_ID !== ctx.resourceId) {
                req.reject(403, 'You can only record work logs for yourself.');
                return;
            }
        }

        const validation = await validateAndPrepareWorkLog(data, null, ctx, this.entities);
        if (!validation.valid) {
            req.error(400, validation.errors.join(' '));
        }
    });

    this.before(['UPDATE', 'DELETE'], WorkLogs, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager', 'Consultant'], req);
        const id = extractId(req);
        const existing = id ? await SELECT.one.from(WorkLogs).where({ ID: id }) : null;
        req._prevWorkLog = existing;

        if (!hasAnyRole(ctx, ['ResourceDeptManager', 'ProjectManager'])) {
            if (existing && ctx.resourceId && existing.employee_ID !== ctx.resourceId) {
                req.reject(403, 'You can only modify your own work logs.');
                return;
            }
        }

        if (req.event === 'DELETE') {
            if (existing && ['Project Manager approved', 'Approved', 'Released for billing', 'Invoiced'].includes(existing.approvalStatus)) {
                req.error(400, `Time entry is "${existing.approvalStatus}" and locked.`);
            }
            return;
        }

        const validation = await validateAndPrepareWorkLog(req.data, existing, ctx, this.entities, {
            allowUnlockedEdit: hasAnyRole(ctx, ['ResourceDeptManager'])
        });
        if (!validation.valid) {
            req.error(400, validation.errors.join(' '));
        }
    });

    this.after(['CREATE', 'UPDATE', 'DELETE'], WorkLogs, async (data, req) => {
        const ctx = await getCtx(req);
        await auditDiffs({
            entityName: 'WorkLogs',
            entityKey: extractId(req) || (data && data.ID),
            action: req.event,
            existingRow: req._prevWorkLog,
            incomingData: req.data,
            ctx
        });
    });

    // --- Workstream 4-11 AdminConfig, PeriodLocks, Notifications & Integration RBAC ---
    this.before(['CREATE', 'UPDATE', 'DELETE'], [ActivityTypes, AdminConfigs, NotificationTemplates], async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager'], req);
        const key = extractId(req);
        if (req.event !== 'CREATE' && key) {
            const keyField = req.target === AdminConfigs ? 'configKey' : 'code';
            req._prevCfg = await SELECT.one.from(req.target).where({ [keyField]: key });
        }
    });

    this.after(['CREATE', 'UPDATE', 'DELETE'], [AdminConfigs, NotificationTemplates], async (data, req) => {
        const ctx = await getCtx(req);
        const entityName = req.target.name.split('.').pop();
        await auditDiffs({
            entityName,
            entityKey: extractId(req) || (data && (data.configKey || data.code)),
            action: req.event,
            existingRow: req._prevCfg,
            incomingData: req.data,
            ctx
        });
    });

    this.before(['CREATE', 'UPDATE', 'DELETE'], LeaveRecords, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
    });

    this.before(['CREATE', 'UPDATE', 'DELETE'], PeriodLocks, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'PMOFinance'], req);
        if (req.data && req.data.status === 'Open' && !hasAnyRole(ctx, ['ResourceDeptManager'])) {
            req.reject(403, 'Only Head (ResourceDeptManager) can reopen a locked period.');
        }
    });

    this.after('READ', [Timesheets, UnlockRequests], async (rows, req) => {
        const ctx = await getCtx(req);
        if (!ctx || !rows || ctx.isHead || ctx.isPMO || ctx.isProjectManager || ctx.isModuleManager) return;
        const arr = Array.isArray(rows) ? rows : [rows];
        const filtered = arr.filter((r) => r && ctx.resourceId && r.employee_ID === ctx.resourceId);
        if (Array.isArray(rows)) rows.splice(0, rows.length, ...filtered);
        else if (filtered.length === 0) req.reject(403, 'Not authorized to view this record.');
    });

    this.after('READ', NotificationLogs, async (rows, req) => {
        const ctx = await getCtx(req);
        if (!ctx || !rows || ctx.isHead) return;
        const arr = Array.isArray(rows) ? rows : [rows];
        const filtered = arr.filter((r) => r && ((ctx.resourceId && r.recipient_ID === ctx.resourceId) || r.recipientUserId === ctx.userId));
        if (Array.isArray(rows)) rows.splice(0, rows.length, ...filtered);
    });

    this.before('READ', BillingBatches, async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'PMOFinance', 'ProjectManager'], req);
    });

    this.after('READ', BillingBatches, async (rows, req) => {
        const ctx = await getCtx(req);
        if (!ctx || !rows || ctx.isHead) return;
        const arr = Array.isArray(rows) ? rows : [rows];
        let filtered = arr;
        if (ctx.isPMO && !ctx.isProjectManager) {
            filtered = arr.filter((b) => b && ['Released', 'Invoiced', 'Returned to PM'].includes(b.status));
        } else if (ctx.isProjectManager && ctx.resourceId) {
            const projs = await SELECT.from(Projects).columns('ID').where({ projectManager_ID: ctx.resourceId });
            const pIds = new Set(projs.map((p) => p.ID));
            filtered = arr.filter((b) => b && pIds.has(b.project_ID));
        }
        if (Array.isArray(rows)) rows.splice(0, rows.length, ...filtered);
    });

    // --- Clone Project Action (Sec 3.6) ---
    this.on('cloneProject', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
        const { projectId, newProjectId, newName, newStartDate, newEndDate } = req.data || {};
        if (!projectId || !newProjectId || !newName) {
            return req.reject(400, 'projectId, newProjectId, and newName are required to clone a project.');
        }

        const source = await SELECT.one.from(Projects).where({ ID: projectId });
        if (!source) return req.reject(404, `Source project "${projectId}" not found.`);

        const duplicate = await SELECT.one.from(Projects).where({ ID: newProjectId });
        if (duplicate) return req.reject(400, `Target project ID "${newProjectId}" already exists.`);

        const startDate = newStartDate || source.startDate;
        const endDate = newEndDate || source.endDate;
        if (startDate && endDate && endDate < startDate) {
            return req.reject(400, 'Cloned project end date cannot be earlier than start date.');
        }

        const cloned = {
            ...source,
            ID: String(newProjectId).trim(),
            name: String(newName).trim(),
            status: 'Draft',
            startDate,
            endDate,
            projectManager_ID: source.projectManager_ID || (ctx.resourceId || null)
        };
        await INSERT.into(Projects).entries(cloned);

        const [roles, modules, budgetVersions] = await Promise.all([
            SELECT.from(ProjectRoles).where({ project_ID: projectId }),
            SELECT.from(ProjectModules).where({ project_ID: projectId }),
            SELECT.from(BudgetVersions).where({ project_ID: projectId }).orderBy('versionNo desc')
        ]);

        if (roles.length > 0) {
            await INSERT.into(ProjectRoles).entries(roles.map((r) => ({
                ID: crypto.randomUUID(),
                project_ID: cloned.ID,
                role: r.role,
                count: r.count
            })));
        }

        const moduleIdMap = {};
        if (modules.length > 0) {
            const newModules = modules.map((m) => {
                const newModId = crypto.randomUUID();
                moduleIdMap[m.ID] = newModId;
                return {
                    ...m,
                    ID: newModId,
                    project_ID: cloned.ID
                };
            });
            await INSERT.into(ProjectModules).entries(newModules);
        }

        if (budgetVersions.length > 0) {
            const latestBv = budgetVersions[0];
            const newBvId = crypto.randomUUID();
            await INSERT.into(BudgetVersions).entries({
                ID: newBvId,
                project_ID: cloned.ID,
                versionNo: 0,
                versionLabel: 'Baseline',
                status: 'Draft',
                reason: `Cloned from ${projectId} (${latestBv.versionLabel})`,
                totalHours: latestBv.totalHours,
                totalAmount: latestBv.totalAmount
            });
            const lines = await SELECT.from(BudgetLines).where({ budgetVersion_ID: latestBv.ID });
            if (lines.length > 0) {
                await INSERT.into(BudgetLines).entries(lines.map((l) => ({
                    ...l,
                    ID: crypto.randomUUID(),
                    budgetVersion_ID: newBvId,
                    projectModule_ID: l.projectModule_ID ? (moduleIdMap[l.projectModule_ID] || null) : null
                })));
            }
        }

        await writeAudit({
            entityName: 'Projects',
            entityKey: cloned.ID,
            action: 'CLONE',
            fieldName: '*',
            oldValue: projectId,
            newValue: cloned.ID,
            reason: `Cloned project from ${projectId}`,
            ctx
        });

        return await SELECT.one.from(Projects).where({ ID: cloned.ID });
    });

    // --- Budget Versioning & Practice Head Approval Actions (Sec 3.3 & 3.6) ---
    this.on('createBudgetRevision', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
        const { projectId, versionLabel, reason, linesJson, approveImmediate } = req.data || {};
        if (!projectId) return req.reject(400, 'projectId is required.');

        const proj = await assertProjectMutableByUser(projectId, ctx, req);
        if (!proj) return;

        let parsedLines = [];
        try {
            parsedLines = linesJson ? JSON.parse(linesJson) : [];
        } catch (_e) {
            return req.reject(400, 'Invalid linesJson payload.');
        }

        const existingVersions = await SELECT.from(BudgetVersions).where({ project_ID: projectId }).orderBy('versionNo desc');
        const nextVersionNo = existingVersions.length > 0 ? (Number(existingVersions[0].versionNo) + 1) : 0;
        const label = versionLabel || (nextVersionNo === 0 ? 'Baseline' : `Revision ${nextVersionNo}`);
        const canApprove = hasAnyRole(ctx, ['ResourceDeptManager']) && (approveImmediate !== false || proj.status === 'Draft');
        const status = canApprove ? 'Approved' : (proj.status === 'Active' ? 'Pending Practice Head' : 'Draft');

        let totalHours = 0;
        let totalAmount = 0;
        const bvId = crypto.randomUUID();
        const lineEntries = (Array.isArray(parsedLines) ? parsedLines : []).map((l) => {
            const hc = Number(l.plannedHeadcount) || 1;
            const hrsPerMo = Number(l.plannedHoursPerMonth) || 0;
            const totHrs = Number(l.totalPlannedHours) || (hc * hrsPerMo);
            const rate = Number(l.rate) || 0;
            const amt = Number(l.plannedAmount) || (totHrs * rate);
            totalHours += totHrs;
            totalAmount += amt;
            return {
                ID: crypto.randomUUID(),
                budgetVersion_ID: bvId,
                projectModule_ID: l.projectModule_ID || null,
                moduleCode: l.moduleCode || '',
                role: l.role || '',
                plannedHeadcount: hc,
                plannedHoursPerMonth: hrsPerMo,
                totalPlannedHours: totHrs,
                rate,
                plannedAmount: amt
            };
        });

        await INSERT.into(BudgetVersions).entries({
            ID: bvId,
            project_ID: projectId,
            versionNo: nextVersionNo,
            versionLabel: label,
            status,
            reason: reason || '',
            approvedBy_ID: canApprove ? (ctx.resourceId || null) : null,
            approvedAt: canApprove ? new Date().toISOString() : null,
            totalHours,
            totalAmount
        });
        if (lineEntries.length > 0) {
            await INSERT.into(BudgetLines).entries(lineEntries);
        }

        if (status === 'Approved' && totalAmount > 0) {
            await UPDATE(Projects).set({ budget: totalAmount }).where({ ID: projectId });
        }

        await writeAudit({
            entityName: 'BudgetVersions',
            entityKey: bvId,
            action: 'CREATE',
            fieldName: 'versionLabel',
            oldValue: '',
            newValue: `${label} (${status})`,
            reason: reason || '',
            ctx
        });

        return await SELECT.one.from(BudgetVersions).where({ ID: bvId });
    });

    this.on('approveBudgetRevision', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager'], req);
        const { budgetVersionId, reason } = req.data || {};
        if (!budgetVersionId) return req.reject(400, 'budgetVersionId is required.');

        const bv = await SELECT.one.from(BudgetVersions).where({ ID: budgetVersionId });
        if (!bv) return req.reject(404, 'Budget version not found.');

        await UPDATE(BudgetVersions)
            .set({ status: 'Superseded' })
            .where({ project_ID: bv.project_ID, status: 'Approved', ID: { '!=': bv.ID } });

        await UPDATE(BudgetVersions)
            .set({
                status: 'Approved',
                approvedBy_ID: ctx.resourceId || null,
                approvedAt: new Date().toISOString(),
                reason: reason || bv.reason || 'Approved by Practice Head'
            })
            .where({ ID: bv.ID });

        if (Number(bv.totalAmount) > 0) {
            await UPDATE(Projects).set({ budget: bv.totalAmount }).where({ ID: bv.project_ID });
        }

        await writeAudit({
            entityName: 'BudgetVersions',
            entityKey: bv.ID,
            action: 'APPROVE',
            fieldName: 'status',
            oldValue: bv.status,
            newValue: 'Approved',
            reason: reason || 'Practice Head budget revision approval',
            ctx
        });

        return await SELECT.one.from(BudgetVersions).where({ ID: bv.ID });
    });

    // --- Bulk Upload with Per-Row Validation Report (Sec 3.5 & 3.6) ---
    this.on('bulkUploadMaster', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager'], req);
        const { uploadType, rowsJson } = req.data || {};

        let rows = [];
        try {
            rows = rowsJson ? JSON.parse(rowsJson) : [];
        } catch (_e) {
            return req.reject(400, 'Invalid rowsJson format.');
        }
        if (!Array.isArray(rows)) {
            return req.reject(400, 'rowsJson must be a JSON array.');
        }

        const results = [];
        let successCount = 0;
        let errorCount = 0;

        for (let idx = 0; idx < rows.length; idx++) {
            const row = rows[idx] || {};
            const rowNum = idx + 1;
            try {
                if (uploadType === 'projects') {
                    if (!hasAnyRole(ctx, ['ResourceDeptManager', 'ProjectManager'])) {
                        throw new Error('Only Project Manager or Head (ResourceDeptManager) can bulk upload projects.');
                    }
                    const id = String(row.ID || row.id || '').trim();
                    const name = String(row.name || '').trim();
                    if (!id || !name || !row.startDate || !row.endDate) {
                        throw new Error('Missing required fields: ID, name, startDate, endDate.');
                    }
                    if (row.endDate < row.startDate) {
                        throw new Error('End date cannot be earlier than start date.');
                    }
                    const existing = await SELECT.one.from(Projects).where({ ID: id });
                    const payload = {
                        ID: id,
                        name,
                        customer_ID: row.customer_ID || null,
                        sapLandscape: row.sapLandscape || 'S/4HANA',
                        projectType: row.projectType || 'Implementation',
                        engagementModel: row.engagementModel || 'Time and Material',
                        owningDepartment_ID: row.owningDepartment_ID || null,
                        projectManager_ID: row.projectManager_ID || ctx.resourceId || null,
                        deliveryHead_ID: row.deliveryHead_ID || null,
                        status: PROJECT_STATUSES.includes(row.status) ? row.status : 'Draft',
                        isHomeProject: Boolean(row.isHomeProject),
                        billingBasis: row.billingBasis || 'Billable',
                        currency: row.currency || 'USD',
                        budget: Number(row.budget) || 0,
                        startDate: row.startDate,
                        endDate: row.endDate,
                        supportShift: row.supportShift || '8/5'
                    };
                    if (existing) {
                        await UPDATE(Projects).set(payload).where({ ID: id });
                    } else {
                        await INSERT.into(Projects).entries(payload);
                    }
                    results.push({ row: rowNum, key: id, status: 'Success', message: existing ? 'Project updated' : 'Project created' });
                    successCount++;
                } else if (uploadType === 'modules') {
                    const projectId = String(row.project_ID || '').trim();
                    const moduleCode = String(row.moduleCode || '').trim();
                    if (!projectId || !moduleCode) throw new Error('Missing project_ID or moduleCode.');
                    const proj = await SELECT.one.from(Projects).where({ ID: projectId });
                    if (!proj) throw new Error(`Project "${projectId}" not found.`);
                    await INSERT.into(ProjectModules).entries({
                        ID: crypto.randomUUID(),
                        project_ID: projectId,
                        moduleCode,
                        moduleName: row.moduleName || moduleCode,
                        scopeDescription: row.scopeDescription || '',
                        moduleLead_ID: row.moduleLead_ID || null,
                        budgetedHours: Number(row.budgetedHours) || 0,
                        allowIncident: row.allowIncident !== false,
                        allowCR: row.allowCR !== false,
                        allowEvent: row.allowEvent !== false,
                        allowProblem: row.allowProblem !== false,
                        isBillable: row.isBillable !== false
                    });
                    results.push({ row: rowNum, key: `${projectId}:${moduleCode}`, status: 'Success', message: 'Module added to project scope' });
                    successCount++;
                } else if (uploadType === 'allocations') {
                    const allocPayload = {
                        ID: crypto.randomUUID(),
                        project_ID: String(row.project_ID || '').trim(),
                        moduleCode: String(row.moduleCode || row.role || '').trim(),
                        resource_ID: String(row.resource_ID || '').trim(),
                        role: String(row.role || row.moduleCode || '').trim(),
                        allocationPct: row.allocationPct !== undefined ? Number(row.allocationPct) : undefined,
                        hours: row.hours !== undefined ? Number(row.hours) : undefined,
                        startDate: row.startDate || undefined,
                        endDate: row.endDate || undefined,
                        isBillable: row.isBillable !== false,
                        shift_code: row.shift_code || '8/5',
                        rosterPattern: row.rosterPattern || 'Mon-Fri',
                        practiceHeadOverride: Boolean(row.practiceHeadOverride),
                        overrideReason: row.overrideReason || ''
                    };
                    let validationErr = null;
                    const fakeReq = {
                        reject: (_code, msg) => { validationErr = msg; },
                        error: (_code, msg) => { validationErr = msg; }
                    };
                    await validateAndPrepareAllocation(allocPayload, null, ctx, fakeReq);
                    if (validationErr) throw new Error(validationErr);
                    await INSERT.into(Allocations).entries(allocPayload);
                    await syncResourcePoolType(allocPayload.resource_ID, ctx);
                    results.push({ row: rowNum, key: `${allocPayload.project_ID}:${allocPayload.resource_ID}`, status: 'Success', message: 'Allocation created' });
                    successCount++;
                } else if (uploadType === 'rosters') {
                    const resourceId = String(row.resource_ID || '').trim();
                    const projectId = String(row.project_ID || '').trim();
                    const shiftCode = String(row.shift_code || '').trim();
                    const rosterDate = String(row.rosterDate || '').trim();
                    if (!resourceId || !shiftCode || !rosterDate) {
                        throw new Error('Missing resource_ID, shift_code, or rosterDate.');
                    }
                    const shift = await SELECT.one.from(Shifts).where({ code: shiftCode });
                    if (!shift) throw new Error(`Shift "${shiftCode}" not found.`);
                    await INSERT.into(EmployeeRosters).entries({
                        ID: crypto.randomUUID(),
                        resource_ID: resourceId,
                        project_ID: projectId || null,
                        shift_code: shiftCode,
                        rosterDate,
                        isWorkingDay: row.isWorkingDay !== false,
                        notes: row.notes || ''
                    });
                    results.push({ row: rowNum, key: `${resourceId}@${rosterDate}`, status: 'Success', message: `Rostered to ${shiftCode}` });
                    successCount++;
                } else if (uploadType === 'resources') {
                    if (!hasAnyRole(ctx, ['ResourceDeptManager', 'ProjectManager'])) {
                        throw new Error('Only Project Manager or Head (ResourceDeptManager) can bulk upload resources.');
                    }
                    const rawEmplId = pickRowValue(row, ['EMPLID', 'emplId', 'empl_id', 'ID', 'id']);
                    const emplId = String(rawEmplId || '').trim();
                    const rawName = pickRowValue(row, ['Employee Name', 'employeeName', 'name']);
                    const cleanName = String(rawName || '').replace(/\s+/g, ' ').trim();
                    if (!emplId || !cleanName) {
                        throw new Error('Missing required fields: EMPLID and Employee Name.');
                    }
                    const resId = String(pickRowValue(row, ['ID', 'id']) || emplId).trim().slice(0, 10);
                    const supervisorName = String(pickRowValue(row, ['Supervisor Name', 'supervisorName', 'supervisor']) || '').replace(/\s+/g, ' ').trim();
                    const rawEc = pickRowValue(row, ['Empl/Contr', 'emplContr', 'empl_contr', 'type']);
                    const ecNorm = normalizeEmplContrAndType(rawEc, pickRowValue(row, ['type']));
                    const dateOfJoining = parseExcelOrTextDate(pickRowValue(row, ['Date of Joining', 'dateOfJoining', 'joiningDate']));
                    const contactNumber = String(pickRowValue(row, ['Contact Number', 'contactNumber', 'phone']) || '').trim();
                    const location = String(pickRowValue(row, ['LOCATION', 'location']) || '').trim();
                    const jobId = String(pickRowValue(row, ['Job ID', 'jobId', 'job_id']) || '').trim();
                    const jobTitle = String(pickRowValue(row, ['Job Title', 'jobTitle', 'job_title']) || '').replace(/\s+/g, ' ').trim();
                    const explicitGrade = pickRowValue(row, ['grade', 'Grade']);
                    const grade = inferGradeFromJobTitle(jobTitle, explicitGrade);
                    const deptId = String(pickRowValue(row, ['DEPT_ID', 'deptId', 'dept_id', 'homeDepartment_ID']) || '').trim();
                    const deptName = String(pickRowValue(row, ['Dept_Name', 'deptName', 'dept_name']) || '').trim();
                    const modRaw = String(pickRowValue(row, ['Module', 'module', 'roles']) || '').trim();
                    const flcVal = parseCurrencyNumber(pickRowValue(row, ['FLC', 'flc', 'hourlyRate']));
                    const email = String(pickRowValue(row, ['email', 'Email']) || '').trim();
                    const statusVal = String(pickRowValue(row, ['status', 'Status']) || 'Active').trim() || 'Active';

                    let resolvedDeptId = deptId || null;
                    if (deptId) {
                        const existingDept = await SELECT.one.from(Departments).where({ ID: deptId });
                        if (!existingDept) {
                            await INSERT.into(Departments).entries({
                                ID: deptId.slice(0, 20),
                                name: (deptName || deptId).slice(0, 100),
                                costCenter: deptId.slice(0, 40),
                                internalTransferRate: 65
                            });
                        }
                        resolvedDeptId = deptId.slice(0, 20);
                    }

                    const existingRes = await SELECT.one.from(Resources).where({ ID: resId })
                        || await SELECT.one.from(Resources).where({ emplId });
                    const finalResId = (existingRes && existingRes.ID) || resId;

                    const payload = {
                        emplId: emplId.slice(0, 20),
                        name: cleanName.slice(0, 100),
                        email: email || (existingRes && existingRes.email) || '',
                        supervisorName: supervisorName.slice(0, 100),
                        emplContr: ecNorm.emplContr,
                        type: ecNorm.type,
                        dateOfJoining: dateOfJoining || (existingRes && existingRes.dateOfJoining) || null,
                        contactNumber: contactNumber.slice(0, 40),
                        location: location.slice(0, 80),
                        jobId: jobId.slice(0, 20),
                        jobTitle: jobTitle.slice(0, 100),
                        grade,
                        deptId: resolvedDeptId || (existingRes && existingRes.deptId) || '',
                        deptName: deptName || (existingRes && existingRes.deptName) || '',
                        homeDepartment_ID: resolvedDeptId || (existingRes && existingRes.homeDepartment_ID) || null,
                        homeProject_ID: (existingRes && existingRes.homeProject_ID) || 'P_HOME',
                        defaultShift_code: (existingRes && existingRes.defaultShift_code) || '8/5',
                        status: statusVal,
                        poolType: (existingRes && existingRes.poolType) || 'Dedicated',
                        salary: (existingRes && existingRes.salary) || 0,
                        officeCost: ecNorm.type === 'Contract' ? 0 : ((existingRes && existingRes.officeCost) || 0),
                        overheadCost: ecNorm.type === 'Contract' ? 0 : ((existingRes && existingRes.overheadCost) || 0),
                        flc: flcVal !== undefined ? flcVal : ((existingRes && existingRes.flc) || 0),
                        hourlyRate: flcVal !== undefined ? flcVal : ((existingRes && existingRes.hourlyRate) || 0)
                    };

                    if (existingRes) {
                        await UPDATE(Resources).set(payload).where({ ID: finalResId });
                    } else {
                        await INSERT.into(Resources).entries({ ID: finalResId, ...payload });
                    }

                    const modList = modRaw ? modRaw.split(',').map((m) => m.trim()).filter(Boolean) : [];
                    for (const modName of modList) {
                        const roleRow = await SELECT.one.from(Roles).where({ name: modName });
                        if (!roleRow) {
                            await INSERT.into(Roles).entries({ name: modName.slice(0, 50), isCustom: true });
                        }
                        const modMaster = await SELECT.one.from(Modules).where({ code: modName });
                        if (!modMaster) {
                            await INSERT.into(Modules).entries({ code: modName.slice(0, 50), name: modName.slice(0, 100) });
                        }
                        const existingResRole = await SELECT.one.from(ResourceRoles).where({ resource_ID: finalResId, role: modName });
                        if (!existingResRole) {
                            await INSERT.into(ResourceRoles).entries({
                                ID: crypto.randomUUID(),
                                resource_ID: finalResId,
                                role: modName.slice(0, 50)
                            });
                        }
                    }

                    results.push({ row: rowNum, key: emplId, status: 'Success', message: existingRes ? 'Resource updated' : 'Resource created' });
                    successCount++;
                } else {
                    throw new Error(`Unsupported uploadType "${uploadType}".`);
                }
            } catch (err) {
                errorCount++;
                results.push({
                    row: rowNum,
                    key: String(row.ID || row.EMPLID || row.emplId || row.project_ID || row.resource_ID || `Row ${rowNum}`),
                    status: 'Error',
                    message: err && err.message ? err.message : 'Validation failed'
                });
            }
        }

        // Second-pass manager_ID resolution after all uploaded Resources exist
        if (uploadType === 'resources' && successCount > 0) {
            const allRes = await SELECT.from(Resources).columns('ID', 'name', 'supervisorName', 'manager_ID');
            const nameMap = new Map();
            allRes.forEach((r) => {
                if (r && r.name) nameMap.set(normalizeNameKey(r.name), r.ID);
            });
            for (const r of allRes) {
                if (!r.manager_ID && r.supervisorName) {
                    const mgrId = nameMap.get(normalizeNameKey(r.supervisorName));
                    if (mgrId && mgrId !== r.ID) {
                        await UPDATE(Resources).set({ manager_ID: mgrId }).where({ ID: r.ID });
                    }
                }
            }
        }

        await writeAudit({
            entityName: 'BulkUpload',
            entityKey: String(uploadType || 'unknown'),
            action: 'BULK_UPLOAD',
            fieldName: '*',
            oldValue: '',
            newValue: `total=${rows.length}, success=${successCount}, errors=${errorCount}`,
            ctx
        });

        return {
            uploadType: String(uploadType || ''),
            totalRows: rows.length,
            successCount,
            errorCount,
            resultsJson: JSON.stringify(results)
        };
    });

    // --- Workstream 4: Weekly Grid, Copy Week & Validation Actions ---
    this.on('getWeeklyGrid', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        const data = await wf.getWeeklyGrid(req.data || {}, ctx, this.entities);
        return JSON.stringify(data);
    });

    this.on('saveWeeklyGrid', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        const data = await wf.saveWeeklyGrid(req.data || {}, ctx, this.entities, req);
        return data ? JSON.stringify(data) : null;
    });

    this.on('copyPreviousWeek', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        const data = await wf.copyPreviousWeek(req.data || {}, ctx, this.entities, req);
        return data ? JSON.stringify(data) : null;
    });

    this.on('validateTimesheet', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        const data = await wf.validateTimesheetEntries(req.data || {}, ctx, this.entities);
        return JSON.stringify(data);
    });

    // --- Workstream 5: Timesheet Submission, 2-Level Approval, Unlocks & Billing Batches ---
    this.on('submitTimesheet', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        const data = await wf.submitTimesheet(req.data || {}, ctx, this.entities, req, writeAudit);
        return data ? JSON.stringify(data) : null;
    });

    this.on('recallTimesheet', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        return await wf.recallTimesheet(req.data || {}, ctx, this.entities, req, writeAudit);
    });

    async function assertApproverOrDelegate(ctx, req) {
        const approverRoles = ['ResourceDeptManager', 'ProjectManager', 'ModuleManager'];
        if (hasAnyRole(ctx, approverRoles)) return;
        if (ctx && ctx.resourceId) {
            const activeDel = await SELECT.one.from(ApproverDelegations).where({ delegate_ID: ctx.resourceId, active: true });
            if (activeDel) return;
        }
        assertRoles(ctx, approverRoles, req);
    }

    this.on('getApproverInbox', async (req) => {
        const ctx = await getCtx(req);
        await assertApproverOrDelegate(ctx, req);
        const rows = await wf.getApproverInbox(req.data || {}, ctx, this.entities);
        return JSON.stringify(rows);
    });

    this.on('reviewApprovalTasks', async (req) => {
        const ctx = await getCtx(req);
        await assertApproverOrDelegate(ctx, req);
        let taskIds = [];
        try {
            taskIds = req.data && req.data.taskIdsJson ? JSON.parse(req.data.taskIdsJson) : [];
        } catch (_e) {
            return req.reject(400, 'Invalid taskIdsJson payload.');
        }
        const res = await wf.reviewApprovalTasks({ ...(req.data || {}), taskIds }, ctx, this.entities, req, writeAudit);
        return res ? JSON.stringify(res) : null;
    });

    this.on('requestUnlock', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        const { employeeId, projectId, periodStart, periodEnd, reason } = req.data || {};
        const empId = employeeId || ctx.resourceId;
        if (!empId || !periodStart || !periodEnd || !String(reason || '').trim()) {
            return req.reject(400, 'employeeId, periodStart, periodEnd, and reason are required.');
        }
        const ur = {
            ID: crypto.randomUUID(),
            employee_ID: empId,
            project_ID: projectId || null,
            periodStart,
            periodEnd,
            reason: String(reason).trim(),
            status: 'Pending'
        };
        await INSERT.into(UnlockRequests).entries(ur);
        await writeAudit({ entityName: 'UnlockRequests', entityKey: ur.ID, action: 'CREATE', fieldName: 'status', oldValue: '', newValue: 'Pending', reason: ur.reason, ctx });
        return ur;
    });

    this.on('approveUnlock', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
        const { unlockRequestId, approve, comment } = req.data || {};
        const ur = await SELECT.one.from(UnlockRequests).where({ ID: unlockRequestId });
        if (!ur) return req.reject(404, 'Unlock request not found.');
        if (ctx.resourceId && ur.employee_ID === ctx.resourceId) {
            return req.reject(403, 'Cannot approve your own unlock request.');
        }
        const nextStatus = approve ? 'Approved' : 'Rejected';
        await UPDATE(UnlockRequests).set({
            status: nextStatus,
            reviewedBy_ID: ctx.resourceId || null,
            reviewedAt: new Date().toISOString(),
            reviewComment: comment || ''
        }).where({ ID: ur.ID });

        await writeAudit({
            entityName: 'UnlockRequests',
            entityKey: ur.ID,
            action: approve ? 'APPROVE' : 'REJECT',
            fieldName: 'status',
            oldValue: ur.status,
            newValue: nextStatus,
            reason: comment || '',
            ctx
        });
        await wf.emitNotification(this.entities, {
            notificationType: 'UNLOCK_DECISION',
            channel: 'Email',
            recipient_ID: ur.employee_ID,
            subject: `Period Unlock Request ${nextStatus}`,
            message: `Your unlock request for ${ur.periodStart}..${ur.periodEnd} was ${nextStatus}. ${comment || ''}`,
            relatedEntity: 'UnlockRequests',
            relatedKey: ur.ID,
            isMandatory: true
        }, ctx);
        return await SELECT.one.from(UnlockRequests).where({ ID: ur.ID });
    });

    this.on('releaseBillingBatch', async (req) => {
        const ctx = await getCtx(req);
        return await wf.releaseBillingBatch(req.data || {}, ctx, this.entities, req, writeAudit);
    });

    this.on('reverseBillingBatch', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager'], req);
        const { batchId, reason } = req.data || {};
        const batch = await SELECT.one.from(BillingBatches).where({ ID: batchId });
        if (!batch) return req.reject(404, 'Billing batch not found.');
        if (batch.status !== 'Released') {
            return req.reject(400, `Cannot reverse batch in status "${batch.status}". Only Released batches not yet picked up by PMO can be reversed.`);
        }
        await UPDATE(BillingBatches).set({ status: 'Reversed', returnReason: reason || 'Reversed by PM' }).where({ ID: batch.ID });
        await UPDATE(WorkLogs).set({ approvalStatus: 'Approved', billingBatchId: null }).where({ billingBatchId: batch.batchNumber });
        await writeAudit({ entityName: 'BillingBatches', entityKey: batch.ID, action: 'REVERSE', fieldName: 'status', oldValue: 'Released', newValue: 'Reversed', reason: reason || '', ctx });
        return await SELECT.one.from(BillingBatches).where({ ID: batch.ID });
    });

    this.on('markBatchInvoiced', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'PMOFinance'], req);
        const { batchIdsJson, invoiceNumber, invoiceDate } = req.data || {};
        let batchIds = [];
        try { batchIds = batchIdsJson ? JSON.parse(batchIdsJson) : []; } catch (_e) { return req.reject(400, 'Invalid batchIdsJson'); }
        if (!invoiceNumber || batchIds.length === 0) return req.reject(400, 'batchIdsJson and invoiceNumber are required.');

        const invDate = invoiceDate || new Date().toISOString().slice(0, 10);
        let invoicedCount = 0;
        for (const bid of batchIds) {
            const b = await SELECT.one.from(BillingBatches).where({ ID: bid });
            if (!b || b.status !== 'Released') continue;
            await UPDATE(BillingBatches).set({ status: 'Invoiced', invoiceNumber, invoiceDate: invDate }).where({ ID: b.ID });
            await UPDATE(WorkLogs).set({ approvalStatus: 'Invoiced' }).where({ billingBatchId: b.batchNumber });
            await writeAudit({ entityName: 'BillingBatches', entityKey: b.ID, action: 'INVOICE', fieldName: 'invoiceNumber', oldValue: '', newValue: invoiceNumber, reason: `Invoiced ${b.batchNumber}`, ctx });
            invoicedCount++;
        }
        return JSON.stringify({ invoicedCount, invoiceNumber, invoiceDate: invDate });
    });

    this.on('returnBillingBatch', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'PMOFinance'], req);
        const { batchId, reason } = req.data || {};
        if (!reason) return req.reject(400, 'Return reason is mandatory.');
        const b = await SELECT.one.from(BillingBatches).where({ ID: batchId });
        if (!b || b.status !== 'Released') return req.reject(400, 'Only Released batches can be returned to PM.');
        await UPDATE(BillingBatches).set({ status: 'Returned to PM', returnReason: reason }).where({ ID: b.ID });
        await UPDATE(WorkLogs).set({ approvalStatus: 'Approved', billingBatchId: null }).where({ billingBatchId: b.batchNumber });
        await writeAudit({ entityName: 'BillingBatches', entityKey: b.ID, action: 'RETURN', fieldName: 'status', oldValue: 'Released', newValue: 'Returned to PM', reason, ctx });
        return await SELECT.one.from(BillingBatches).where({ ID: b.ID });
    });

    this.on('setPeriodLock', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'PMOFinance'], req);
        const { periodMonth, status, cutoffDate, reason } = req.data || {};
        if (!periodMonth || !status) return req.reject(400, 'periodMonth and status are required.');
        if (status === 'Open' && !hasAnyRole(ctx, ['ResourceDeptManager'])) {
            return req.reject(403, 'Only Head (ResourceDeptManager) may reopen a closed accounting period.');
        }
        const existing = await SELECT.one.from(PeriodLocks).where({ periodMonth });
        const now = new Date().toISOString();
        if (existing) {
            await UPDATE(PeriodLocks).set({
                status,
                cutoffDate: cutoffDate || existing.cutoffDate,
                lockedBy: status === 'Open' ? existing.lockedBy : ctx.userId,
                lockedAt: status === 'Open' ? existing.lockedAt : now,
                reopenedBy: status === 'Open' ? ctx.userId : existing.reopenedBy,
                reopenReason: reason || existing.reopenReason
            }).where({ ID: existing.ID });
            return await SELECT.one.from(PeriodLocks).where({ ID: existing.ID });
        }
        const row = { ID: crypto.randomUUID(), periodMonth, status, cutoffDate: cutoffDate || null, lockedBy: ctx.userId, lockedAt: now, reopenReason: reason || '' };
        await INSERT.into(PeriodLocks).entries(row);
        return row;
    });

    // --- Workstream 6: Defaulters & Reminder Job ---
    this.on('getDefaulters', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'PMOFinance', 'ProjectManager', 'ModuleManager'], req);
        const rows = await wf.getDefaulters(req.data || {}, ctx, this.entities);
        return JSON.stringify(rows);
    });

    this.on('runReminderJob', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'PMOFinance'], req);
        const res = await wf.runReminderJob(req.data || {}, ctx, this.entities, writeAudit);
        return JSON.stringify(res);
    });

    this.on('markNotificationRead', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        const { notificationId } = req.data || {};
        const n = await SELECT.one.from(NotificationLogs).where({ ID: notificationId });
        if (!n) return req.reject(404, 'Notification not found.');
        await UPDATE(NotificationLogs).set({ isRead: true, readAt: new Date().toISOString() }).where({ ID: n.ID });
        return await SELECT.one.from(NotificationLogs).where({ ID: n.ID });
    });

    // --- Workstreams 7, 8, 9: Dashboards, Reports 1-5, KPIs 1-16 & Export ---
    this.on('getDashboardData', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        const data = await analytics.getDashboardData(req.data || {}, ctx, this.entities);
        return JSON.stringify(data);
    });

    this.on('getOperationalReport', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        const data = await analytics.getOperationalReport(req.data || {}, ctx, this.entities);
        return JSON.stringify(data);
    });

    this.on('getKpiReport', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        const rows = await analytics.getKpiReport(req.data || {}, ctx, this.entities);
        return JSON.stringify(rows);
    });

    this.on('exportReportData', async (req) => {
        const ctx = await getCtx(req);
        if (!ctx) return req.reject(401, 'Authentication required.');
        const fileObj = await analytics.exportReportData(req.data || {}, ctx, this.entities);
        return JSON.stringify(fileObj);
    });

    // --- Workstream 11: Integration Adapters ---
    this.on('syncHrMaster', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager'], req);
        const payload = req.data && req.data.payloadJson ? JSON.parse(req.data.payloadJson) : {};
        return JSON.stringify(await integrations.syncHrMasterAndLeaves(this.entities, payload, ctx));
    });

    this.on('syncItsmTickets', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'ProjectManager', 'ModuleManager'], req);
        const payload = req.data && req.data.payloadJson ? JSON.parse(req.data.payloadJson) : {};
        return JSON.stringify(await integrations.syncItsmTickets(this.entities, payload, ctx));
    });

    this.on('syncFinanceInvoices', async (req) => {
        const ctx = await getCtx(req);
        assertRoles(ctx, ['ResourceDeptManager', 'PMOFinance'], req);
        const batchIds = req.data && req.data.batchIdsJson ? JSON.parse(req.data.batchIdsJson) : [];
        return JSON.stringify(await integrations.syncFinanceInvoices(this.entities, { batchIds }, ctx));
    });
});
