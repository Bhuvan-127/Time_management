const cds = require('@sap/cds');

/**
 * Extracts the primary key ID from a CAP request (params or payload).
 * @param {import('@sap/cds').Request} req
 * @returns {string|undefined}
 */
function extractId(req) {
    if (req.data && req.data.ID !== undefined) return req.data.ID;
    const firstParam = req.params && req.params[0];
    if (firstParam && typeof firstParam === 'object') return firstParam.ID;
    return firstParam;
}

module.exports = cds.service.impl(async function () {
    const {
        Projects,
        Resources,
        Allocations,
        ProjectRoles,
        Templates,
        TemplatePhases,
        TemplateTasks,
        WBSTasks,
        WorkLogs,
        Tickets
    } = this.entities;

    // --- Projects validation & cascading cleanup ---
    this.before(['CREATE', 'UPDATE'], Projects, async (req) => {
        const data = req.data;
        if (req.event === 'CREATE' && (data.budget === undefined || data.budget === null)) {
            data.budget = 0;
        }

        let startDate = data.startDate;
        let endDate = data.endDate;

        if (req.event === 'UPDATE' && (startDate === undefined || endDate === undefined)) {
            const id = extractId(req);
            if (id) {
                const existing = await SELECT.one.from(Projects).where({ ID: id });
                if (existing) {
                    if (startDate === undefined) startDate = existing.startDate;
                    if (endDate === undefined) endDate = existing.endDate;
                }
            }
        }

        if (startDate && endDate && endDate < startDate) {
            req.error(400, 'Project end date cannot be earlier than start date.');
        }
    });

    this.before('DELETE', Projects, async (req) => {
        const id = extractId(req);
        if (!id) return;

        const wbsRows = await SELECT.from(WBSTasks).columns('ID').where({ project_ID: id });
        const wbsIds = wbsRows.map((row) => row.ID).filter(Boolean);

        if (wbsIds.length > 0) {
            await DELETE.from(WorkLogs).where({ wbs_ID: { in: wbsIds } });
        }
        await DELETE.from(WorkLogs).where({ project_ID: id });
        await DELETE.from(Tickets).where({ project_ID: id });
        await DELETE.from(Allocations).where({ project_ID: id });
        await DELETE.from(WBSTasks).where({ project_ID: id });
        await DELETE.from(ProjectRoles).where({ project_ID: id });
    });

    // --- Resources normalization & cascading cleanup ---
    this.before(['CREATE', 'UPDATE'], Resources, async (req) => {
        const data = req.data;
        let existing = null;

        if (req.event === 'UPDATE') {
            const id = extractId(req);
            if (id) {
                existing = await SELECT.one.from(Resources).where({ ID: id });
            }
        }

        const effectiveType = data.type !== undefined ? data.type : (existing && existing.type);
        if (effectiveType === 'Contract') {
            data.officeCost = 0;
            data.overheadCost = 0;
        }

        if (data.hourlyRate === undefined || data.hourlyRate === null) {
            const salary = Number(data.salary !== undefined ? data.salary : (existing && existing.salary) || 0);
            const officeCost = Number(data.officeCost !== undefined ? data.officeCost : (existing && existing.officeCost) || 0);
            const overheadCost = Number(data.overheadCost !== undefined ? data.overheadCost : (existing && existing.overheadCost) || 0);
            const total = salary + officeCost + overheadCost;
            if (total > 0 || req.event === 'CREATE') {
                data.hourlyRate = total > 0 ? Math.round(total / 2080) : 0;
            }
        }
    });

    this.before('DELETE', Resources, async (req) => {
        const id = extractId(req);
        if (!id) return;

        await DELETE.from(Allocations).where({ resource_ID: id });
        await DELETE.from(WorkLogs).where({ employee_ID: id });
        await UPDATE(WBSTasks).set({ resource_ID: null }).where({ resource_ID: id });
        await UPDATE(WBSTasks).set({ reallocatedTo_ID: null }).where({ reallocatedTo_ID: id });
        await UPDATE(Tickets).set({ resource_ID: null }).where({ resource_ID: id });
        await UPDATE(Tickets).set({ onBehalfOf_ID: null }).where({ onBehalfOf_ID: id });
    });

    // --- Templates cascading cleanup ---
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
    this.before('CREATE', WBSTasks, (req) => {
        const data = req.data;
        if (!data.status) {
            data.status = 'Not Started';
        }
        if (data.hours !== undefined && data.hours !== null && Number(data.hours) < 0) {
            req.error(400, 'Task hours cannot be negative.');
        }
    });

    this.before('UPDATE', WBSTasks, async (req) => {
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
        const id = extractId(req);
        if (!id) return;
        await DELETE.from(WorkLogs).where({ wbs_ID: id });
    });

    // --- WorkLogs validation & project enrichment ---
    this.before('CREATE', WorkLogs, async (req) => {
        const data = req.data;
        if (data.hours === undefined || data.hours === null || Number(data.hours) <= 0) {
            req.error(400, 'Logged work hours must be greater than zero.');
            return;
        }

        if (data.isBillable === false) {
            data.wbs_ID = null;
            data.project_ID = null;
            return;
        }

        if (data.isBillable === undefined || data.isBillable === null) {
            data.isBillable = true;
        }

        if (data.wbs_ID && !data.project_ID) {
            const wbsTask = await SELECT.one.from(WBSTasks).columns('project_ID').where({ ID: data.wbs_ID });
            if (wbsTask && wbsTask.project_ID) {
                data.project_ID = wbsTask.project_ID;
            }
        }
    });

    this.before('UPDATE', WorkLogs, (req) => {
        if (req.data.hours !== undefined && (req.data.hours === null || Number(req.data.hours) <= 0)) {
            req.error(400, 'Logged work hours must be greater than zero.');
        }
    });
});
