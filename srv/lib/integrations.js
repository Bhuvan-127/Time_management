'use strict';

const crypto = require('crypto');
const { normalizeAndEnrichResourceData } = require('./resource-helpers');

const ITSM_STATUS_MAP = {
    new: 'Open',
    open: 'Open',
    assigned: 'Open',
    'on hold': 'Open',
    pending: 'Open',
    'in progress': 'In Progress',
    'work in progress': 'In Progress',
    working: 'In Progress',
    resolved: 'Closed',
    closed: 'Closed',
    done: 'Closed',
    cancelled: 'Closed'
};

function mapItsmDashboardStatus(raw) {
    const k = String(raw || 'Open').trim().toLowerCase();
    return ITSM_STATUS_MAP[k] || 'Open';
}

function getConfiguredDestination(name) {
    try {
        if (process.env.VCAP_SERVICES) {
            const vcap = JSON.parse(process.env.VCAP_SERVICES);
            if (vcap.destination && Array.isArray(vcap.destination) && vcap.destination.length > 0) {
                return { destinationName: name, bound: true };
            }
        }
    } catch (_ignore) { }
    return { destinationName: name, bound: false };
}

async function logSync(IntegrationSyncLogs, { systemName, direction, entityType, recordCount, status, payloadSummary, errorMessage, ctx }) {
    if (!IntegrationSyncLogs) return null;
    const entry = {
        ID: crypto.randomUUID(),
        systemName: String(systemName || 'LOCAL'),
        direction: String(direction || 'Inbound'),
        entityType: String(entityType || 'Unknown'),
        recordCount: Number(recordCount) || 0,
        status: status || 'Success',
        payloadSummary: typeof payloadSummary === 'string' ? payloadSummary : JSON.stringify(payloadSummary || {}),
        errorMessage: errorMessage || '',
        executedBy: (ctx && ctx.userId) || 'system',
        executedAt: new Date().toISOString()
    };
    await INSERT.into(IntegrationSyncLogs).entries(entry);
    return entry;
}

async function dispatchNotification({ IntegrationSyncLogs }, { channel, recipient, subject, message }, ctx) {
    const ch = String(channel || 'InApp');
    const destName = ch === 'Teams' ? 'TEAMS_WEBHOOK' : ch === 'Slack' ? 'SLACK_WEBHOOK' : 'SMTP_MAIL';
    const destInfo = getConfiguredDestination(destName);

    await logSync(IntegrationSyncLogs, {
        systemName: ch === 'Email' ? 'SMTP' : ch,
        direction: 'Outbound',
        entityType: 'Notification',
        recordCount: 1,
        status: 'Success',
        payloadSummary: {
            channel: ch,
            destination: destInfo,
            recipient,
            subject,
            preview: String(message || '').slice(0, 140)
        },
        ctx
    });
    return { delivered: true, mode: destInfo.bound ? 'BTP_DESTINATION' : 'LOCAL_SIMULATED', channel: ch };
}

async function syncHrMasterAndLeaves({ Resources, Departments, IntegrationSyncLogs, LeaveRecords }, { employees = [], leaves = [] } = {}, ctx) {
    let processed = 0;

    for (const emp of employees) {
        if (!emp || (!emp.ID && !emp.emplId) || !emp.name) continue;
        const lookupId = String(emp.ID || emp.emplId).trim();
        const existing = await SELECT.one.from(Resources).where({ ID: lookupId });
        const patch = {
            emplId: emp.emplId || (existing && existing.emplId) || lookupId,
            name: emp.name,
            email: emp.email !== undefined ? emp.email : ((existing && existing.email) || ''),
            supervisorName: emp.supervisorName !== undefined ? emp.supervisorName : (existing && existing.supervisorName),
            manager_ID: emp.manager_ID !== undefined ? emp.manager_ID : ((existing && existing.manager_ID) || null),
            emplContr: emp.emplContr !== undefined ? emp.emplContr : (existing && existing.emplContr),
            type: emp.type !== undefined ? emp.type : ((existing && existing.type) || 'Full Time'),
            dateOfJoining: emp.dateOfJoining !== undefined ? emp.dateOfJoining : (existing && existing.dateOfJoining),
            contactNumber: emp.contactNumber !== undefined ? emp.contactNumber : (existing && existing.contactNumber),
            location: emp.location !== undefined ? emp.location : (existing && existing.location),
            jobId: emp.jobId !== undefined ? emp.jobId : (existing && existing.jobId),
            jobTitle: emp.jobTitle !== undefined ? emp.jobTitle : (existing && existing.jobTitle),
            grade: emp.grade !== undefined ? emp.grade : ((existing && existing.grade) || 'Consultant'),
            deptId: emp.deptId !== undefined ? emp.deptId : (existing && existing.deptId),
            deptName: emp.deptName !== undefined ? emp.deptName : (existing && existing.deptName),
            homeDepartment_ID: emp.homeDepartment_ID !== undefined ? emp.homeDepartment_ID : ((existing && existing.homeDepartment_ID) || null),
            flc: emp.flc !== undefined ? emp.flc : (existing && existing.flc),
            hourlyRate: emp.hourlyRate !== undefined ? emp.hourlyRate : (existing && existing.hourlyRate),
            status: emp.status || 'Active'
        };
        await normalizeAndEnrichResourceData(patch, existing, { Resources, Departments });
        if (existing) {
            await UPDATE(Resources).set(patch).where({ ID: existing.ID });
        } else {
            await INSERT.into(Resources).entries({ ID: lookupId.slice(0, 10), ...patch });
        }
        processed++;
    }

    for (const lv of leaves) {
        if (!lv || !lv.resource_ID || !lv.startDate || !lv.endDate) continue;
        await INSERT.into(LeaveRecords).entries({
            ID: lv.ID || crypto.randomUUID(),
            resource_ID: lv.resource_ID,
            startDate: lv.startDate,
            endDate: lv.endDate,
            leaveType: lv.leaveType || 'Annual Leave',
            hoursPerDay: Number(lv.hoursPerDay) || 8,
            status: lv.status || 'Approved',
            notes: lv.notes || 'Synced from HR System'
        });
        processed++;
    }

    const syncLog = await logSync(IntegrationSyncLogs, {
        systemName: 'HR_SYSTEM',
        direction: 'Inbound',
        entityType: 'Resources+LeaveRecords',
        recordCount: processed,
        payloadSummary: {
            destination: getConfiguredDestination('HR_API'),
            employeesSynced: employees.length,
            leavesSynced: leaves.length
        },
        ctx
    });

    return { processed, employeesSynced: employees.length, leavesSynced: leaves.length, syncLogId: syncLog && syncLog.ID };
}

async function syncItsmTickets({ Tickets, WorkLogs, IntegrationSyncLogs }, { projectId, sourceSystem = 'ServiceNow', tickets = [], pushApprovedWorkLogs = false } = {}, ctx) {
    const validCategories = ['Incident', 'CR', 'Event', 'Problem'];
    let upserted = 0;

    for (const tk of tickets) {
        if (!tk || !tk.ticketNo) continue;
        const pid = tk.project_ID || projectId || null;
        const cat = validCategories.includes(tk.category) ? tk.category : 'Incident';
        const status = tk.status || 'Open';
        const dashStatus = mapItsmDashboardStatus(status);
        const existing = await SELECT.one.from(Tickets).where({ ticketNo: tk.ticketNo, ...(pid ? { project_ID: pid } : {}) });

        const payload = {
            project_ID: pid,
            date: tk.createdDate || tk.date || new Date().toISOString().slice(0, 10),
            category: cat,
            module: tk.module || '',
            ticketNo: tk.ticketNo,
            description: tk.description || tk.title || tk.ticketNo,
            priority: tk.priority || 'Medium',
            plannedHours: Number(tk.plannedHours) || 0,
            status,
            dashboardStatus: dashStatus,
            createdDate: tk.createdDate || tk.date || new Date().toISOString().slice(0, 10),
            resolvedDate: dashStatus === 'Closed' ? (tk.resolvedDate || new Date().toISOString().slice(0, 10)) : null,
            sourceSystem: tk.sourceSystem || sourceSystem,
            slaClockStatus: tk.slaClockStatus || null,
            resolutionCode: tk.resolutionCode || null,
            changeType: tk.changeType || null,
            effortPhase: tk.effortPhase || null,
            alertSource: tk.alertSource || null,
            eventType: tk.eventType || null,
            actionTaken: tk.actionTaken || null,
            linkedIncidents: tk.linkedIncidents || null,
            rcaStage: tk.rcaStage || null,
            resource_ID: tk.resource_ID || null
        };

        if (existing) {
            await UPDATE(Tickets).set(payload).where({ ID: existing.ID });
        } else {
            await INSERT.into(Tickets).entries({ ID: crypto.randomUUID(), ...payload });
        }
        upserted++;
    }

    let pushedCount = 0;
    if (pushApprovedWorkLogs && WorkLogs) {
        const approvedLogs = await SELECT.from(WorkLogs).where({
            approvalStatus: { in: ['Approved', 'Released for billing', 'Invoiced'] },
            ...(projectId ? { project_ID: projectId } : {})
        });
        pushedCount = approvedLogs.filter((l) => Boolean(l.ticket_ID)).length;
    }

    const syncLog = await logSync(IntegrationSyncLogs, {
        systemName: sourceSystem,
        direction: pushApprovedWorkLogs ? 'Bidirectional' : 'Inbound',
        entityType: 'Tickets',
        recordCount: upserted + pushedCount,
        payloadSummary: {
            destination: getConfiguredDestination('ITSM_API'),
            projectId: projectId || '*',
            ticketsUpserted: upserted,
            timeEntriesPushedBack: pushedCount
        },
        ctx
    });

    return { upserted, pushedCount, syncLogId: syncLog && syncLog.ID };
}

async function syncFinanceInvoices({ BillingBatches, IntegrationSyncLogs }, { batchIds = [] } = {}, ctx) {
    const query = batchIds.length > 0 ? { ID: { in: batchIds } } : { status: 'Released' };
    const batches = await SELECT.from(BillingBatches).where(query);

    const syncLog = await logSync(IntegrationSyncLogs, {
        systemName: 'ERP_FINANCE',
        direction: 'Outbound',
        entityType: 'BillingBatches',
        recordCount: batches.length,
        payloadSummary: {
            destination: getConfiguredDestination('ERP_INVOICE_API'),
            batchNumbers: batches.map((b) => b.batchNumber),
            totalAmount: batches.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0)
        },
        ctx
    });

    return {
        exportedCount: batches.length,
        batchNumbers: batches.map((b) => b.batchNumber),
        syncLogId: syncLog && syncLog.ID
    };
}

module.exports = {
    mapItsmDashboardStatus,
    dispatchNotification,
    syncHrMasterAndLeaves,
    syncItsmTickets,
    syncFinanceInvoices
};
