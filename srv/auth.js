'use strict';

const CANONICAL_ROLES = [
    'Consultant',
    'ProjectManager',
    'ModuleManager',
    'PMOFinance',
    'ResourceDeptManager'
];

/**
 * Resolves the authenticated user's effective roles (strictly 5 canonical roles),
 * linked resource ID, and home department ID from token/mocked auth and UserRoles.
 */
async function resolveUserContext(req, { UserRoles, Resources }) {
    const rawUser = req && req.user;
    if (!rawUser || rawUser.id === 'anonymous' || rawUser.is('anonymous')) {
        return null;
    }

    const userId = String(rawUser.id || '').trim();
    const roleSet = new Set();

    for (const role of CANONICAL_ROLES) {
        if (typeof rawUser.is === 'function' && rawUser.is(role)) {
            roleSet.add(role);
        } else if (rawUser.roles && rawUser.roles[role]) {
            roleSet.add(role);
        }
    }

    let resourceId = (rawUser.attr && rawUser.attr.resourceId) || null;
    let departmentId = (rawUser.attr && rawUser.attr.departmentId) || null;
    let displayName = (rawUser.attr && rawUser.attr.displayName) || userId;
    let email = (rawUser.attr && rawUser.attr.email) || '';

    if (UserRoles) {
        const dbAssignments = await SELECT.from(UserRoles).where({
            userId: userId,
            active: true
        });
        for (const row of dbAssignments) {
            if (row.roleName && CANONICAL_ROLES.includes(row.roleName)) {
                roleSet.add(row.roleName);
            }
            if (!resourceId && row.resource_ID) resourceId = row.resource_ID;
            if (!departmentId && row.department_ID) departmentId = row.department_ID;
            if (row.displayName) displayName = row.displayName;
            if (row.email && !email) email = row.email;
        }
    }

    if (resourceId && Resources) {
        const resRow = await SELECT.one.from(Resources)
            .columns('name', 'homeDepartment_ID', 'email')
            .where({ ID: resourceId });
        if (resRow) {
            if (displayName === userId && resRow.name) displayName = resRow.name;
            if (!departmentId && resRow.homeDepartment_ID) departmentId = resRow.homeDepartment_ID;
            if (!email && resRow.email) email = resRow.email;
        }
    }

    const roles = Array.from(roleSet);
    const isHead = roleSet.has('ResourceDeptManager');
    return {
        userId,
        displayName,
        email,
        resourceId,
        departmentId,
        roles,
        isConsultant: roleSet.has('Consultant'),
        isProjectManager: roleSet.has('ProjectManager'),
        isModuleManager: roleSet.has('ModuleManager'),
        isModuleLead: roleSet.has('ModuleManager'),
        isPMO: roleSet.has('PMOFinance'),
        isDeptManager: isHead,
        isHead,
        isPracticeHead: isHead,
        isAdmin: isHead
    };
}

/**
 * Checks whether the resolved user context holds at least one of the required roles.
 */
function hasAnyRole(ctx, allowedRoles) {
    if (!ctx || !Array.isArray(ctx.roles)) return false;
    return allowedRoles.some((r) => ctx.roles.includes(r));
}

/**
 * Computes the two-level approval routing with self-approval prevention and escalation:
 * - Consultant work:
 *   - Level 1: Project Manager (or ResourceDeptManager Head if PM missing/self)
 *   - Level 2: Module Manager (if assigned on module and distinct from submitter & PM)
 * - Project Manager or Module Manager work:
 *   - Routes directly to ResourceDeptManager (Head) for executive approval (self-approval blocked)
 */
function resolveApproverChain({ project, projectModule, submitterResourceId, submitterRoles = [], headResourceId = 'R005' }) {
    const projectManagerId = project && project.projectManager_ID ? project.projectManager_ID : null;
    const moduleLeadId = projectModule && projectModule.moduleLead_ID ? projectModule.moduleLead_ID : null;
    const deliveryHeadId = project && project.deliveryHead_ID ? project.deliveryHead_ID : null;

    const resolveHead = () => {
        if (deliveryHeadId && deliveryHeadId !== submitterResourceId) return deliveryHeadId;
        if (headResourceId && headResourceId !== submitterResourceId) return headResourceId;
        return null;
    };

    const rolesArr = Array.isArray(submitterRoles) ? submitterRoles : [];
    const submitterIsPm = Boolean((projectManagerId && submitterResourceId && projectManagerId === submitterResourceId) || rolesArr.includes('ProjectManager'));
    const submitterIsMm = Boolean((moduleLeadId && submitterResourceId && moduleLeadId === submitterResourceId) || rolesArr.includes('ModuleManager'));
    const submitterIsHead = Boolean(rolesArr.includes('ResourceDeptManager') && !submitterIsPm && !submitterIsMm);

    // PM or Module Manager submitting their own work -> Head (ResourceDeptManager) approves
    if (submitterIsPm || submitterIsMm) {
        const effHead = resolveHead();
        return {
            firstLevelApproverId: effHead,
            firstLevelRole: 'ResourceDeptManager',
            firstLevelEscalated: true,
            secondLevelApproverId: null,
            secondLevelRole: null,
            secondLevelEscalated: false
        };
    }

    // Head submitting work -> escalate to Project Manager (non-self) so Head never self-approves
    if (submitterIsHead) {
        const fallbackApprover = (projectManagerId && projectManagerId !== submitterResourceId) ? projectManagerId : null;
        return {
            firstLevelApproverId: fallbackApprover,
            firstLevelRole: fallbackApprover ? 'ProjectManager' : 'ResourceDeptManager',
            firstLevelEscalated: true,
            secondLevelApproverId: null,
            secondLevelRole: null,
            secondLevelEscalated: false
        };
    }

    // Standard Consultant flow: Project Manager first (L1) -> Module Manager second (L2)
    let firstLevelApproverId = projectManagerId;
    let firstLevelRole = 'ProjectManager';
    let firstLevelEscalated = false;

    if (!firstLevelApproverId || (submitterResourceId && firstLevelApproverId === submitterResourceId)) {
        firstLevelApproverId = resolveHead();
        firstLevelRole = 'ResourceDeptManager';
        firstLevelEscalated = true;
    }

    let secondLevelApproverId = null;
    let secondLevelRole = null;
    let secondLevelEscalated = false;

    if (moduleLeadId && moduleLeadId !== submitterResourceId && moduleLeadId !== firstLevelApproverId) {
        secondLevelApproverId = moduleLeadId;
        secondLevelRole = 'ModuleManager';
    }

    return {
        firstLevelApproverId,
        firstLevelRole,
        firstLevelEscalated,
        secondLevelApproverId,
        secondLevelRole,
        secondLevelEscalated
    };
}

module.exports = {
    CANONICAL_ROLES,
    resolveUserContext,
    hasAnyRole,
    resolveApproverChain
};
