'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cds = require('@sap/cds');
const { CANONICAL_ROLES, resolveUserContext } = require('./auth');

const DEV_COOKIE_NAME = 'pm_dev_session';
const DEV_SESSION_SECRET = crypto.randomBytes(32);
const CANONICAL_ROLE_SET = new Set(CANONICAL_ROLES);

function isMockedDevAuthEnabled() {
    const authCfg = cds.env && cds.env.requires && cds.env.requires.auth;
    return process.env.NODE_ENV !== 'production' && (!authCfg || authCfg.kind === 'mocked');
}

function normalizeRolesArray(raw) {
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === 'object') return Object.keys(raw);
    return raw ? [String(raw)] : [];
}

function getConfiguredMockUsers() {
    const authCfg = cds.env && cds.env.requires && cds.env.requires.auth;
    const rawUsers = (authCfg && authCfg.users) || {};
    const filtered = {};
    for (const [id, cfg] of Object.entries(rawUsers)) {
        if (!cfg || typeof cfg !== 'object' || cfg.password === undefined) continue;
        const roles = normalizeRolesArray(cfg.roles);
        if (roles.some((r) => CANONICAL_ROLE_SET.has(r))) {
            filtered[id] = cfg;
        }
    }
    return filtered;
}

function parseCookies(cookieHeader) {
    const map = {};
    if (!cookieHeader) return map;
    String(cookieHeader).split(';').forEach((part) => {
        const idx = part.indexOf('=');
        if (idx > 0) {
            const k = part.slice(0, idx).trim();
            const v = part.slice(idx + 1).trim();
            map[k] = decodeURIComponent(v);
        }
    });
    return map;
}

function signDevToken(username) {
    const payload = Buffer.from(JSON.stringify({ u: username, iat: Date.now() }), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', DEV_SESSION_SECRET).update(payload).digest('base64url');
    return `${payload}.${sig}`;
}

function verifyDevToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const [payload, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', DEV_SESSION_SECRET).update(payload).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
    }
    try {
        const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        return decoded && decoded.u ? String(decoded.u) : null;
    } catch (_e) {
        return null;
    }
}

function runMiddlewares(middlewares, req, res) {
    return new Promise((resolve, reject) => {
        let idx = 0;
        function next(err) {
            if (err) return reject(err);
            const mw = middlewares[idx++];
            if (!mw) return resolve();
            try {
                mw(req, res, next);
            } catch (e) {
                reject(e);
            }
        }
        next();
    });
}

cds.on('bootstrap', (app) => {
    // Trust Cloud Foundry GoRouter + AppRouter proxy headers
    app.set('trust proxy', 1);

    // Ensure initial schema/seed upgrade completes before any request queries SQLite
    app.use(async (_req, _res, next) => {
        try {
            if (_autoInitPromise) {
                await _autoInitPromise;
            }
            next();
        } catch (err) {
            next(err);
        }
    });

    // Allow cross-origin requests during local UI development (e.g. fiori run on another port)
    app.use((req, res, next) => {
        const origin = req.headers.origin;
        if (origin) {
            res.setHeader('Access-Control-Allow-Origin', origin);
            res.setHeader('Access-Control-Allow-Credentials', 'true');
            res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,OData-Version,OData-MaxVersion,X-CSRF-Token,Accept,Accept-Language');
            res.setHeader('Access-Control-Expose-Headers', 'OData-Version,Location,X-CSRF-Token');
        }
        if (req.method === 'OPTIONS') {
            return res.sendStatus(204);
        }
        next();
    });

    // In mocked local development only, translate verified HttpOnly dev session cookie into Basic auth header for CAP
    if (isMockedDevAuthEnabled()) {
        app.use((req, _res, next) => {
            if (!req.headers.authorization && req.headers.cookie) {
                const cookies = parseCookies(req.headers.cookie);
                const username = verifyDevToken(cookies[DEV_COOKIE_NAME]);
                const users = getConfiguredMockUsers();
                if (username && users[username]) {
                    const pwd = users[username].password !== undefined ? users[username].password : '';
                    req.headers.authorization = 'Basic ' + Buffer.from(`${username}:${pwd}`, 'utf8').toString('base64');
                }
            }
            next();
        });
    }

    app.get('/auth/session', async (req, res) => {
        const authCfg = cds.env && cds.env.requires && cds.env.requires.auth;
        if (process.env.CDS_REQUIRES_AUTH_KIND === 'dummy' || (authCfg && authCfg.kind === 'dummy')) {
            return res.json({
                authenticated: true,
                authMode: 'dummy',
                user: { id: 'dept_manager', roles: CANONICAL_ROLES },
                personas: []
            });
        }
        const mockedMode = isMockedDevAuthEnabled();
        const users = getConfiguredMockUsers();
        let authenticatedUser = null;

        if (!mockedMode && cds.requires && cds.requires.auth && cds.requires.auth.credentials && req.headers.authorization) {
            try {
                await runMiddlewares(cds.middlewares.before || [], req, res);
                const capUser = (cds.context && cds.context.user) || req.user;
                const pmSrv = cds.services && (cds.services.ProjectManagerService || Object.values(cds.services)[0]);
                const entities = (pmSrv && pmSrv.entities) || {};
                const ctx = await resolveUserContext({ user: capUser }, entities);
                if (ctx) {
                    authenticatedUser = ctx;
                } else if (capUser && capUser.id && capUser.id !== 'anonymous') {
                    authenticatedUser = {
                        id: capUser.id,
                        userId: capUser.id,
                        displayName: (capUser.attr && (capUser.attr.displayName || [capUser.attr.givenName, capUser.attr.familyName].filter(Boolean).join(' '))) || capUser.id,
                        roles: normalizeRolesArray(capUser.roles)
                    };
                }
            } catch (_authErr) {
                authenticatedUser = null;
            }
        } else if (req.headers.authorization && req.headers.authorization.match(/^basic\s+/i)) {
            const [id, pwd] = Buffer.from(req.headers.authorization.slice(6), 'base64').toString('utf8').split(':');
            if (mockedMode && users[id] && String(users[id].password || '') === String(pwd || '')) {
                authenticatedUser = { id, roles: normalizeRolesArray(users[id].roles) };
            }
        } else if (req.user && req.user.id && req.user.id !== 'anonymous') {
            authenticatedUser = { id: req.user.id, roles: normalizeRolesArray(req.user.roles) };
        }

        const personas = mockedMode
            ? Object.entries(users).map(([id, cfg]) => ({
                id,
                roles: normalizeRolesArray(cfg && cfg.roles)
            }))
            : [];

        return res.json({
            authenticated: Boolean(authenticatedUser),
            authMode: mockedMode ? 'mocked' : 'xsuaa',
            user: authenticatedUser,
            personas
        });
    });

    app.post('/auth/login', express.json(), (req, res) => {
        if (!isMockedDevAuthEnabled()) {
            return res.status(404).json({ error: 'Local login is disabled in production SSO mode.' });
        }
        const username = String((req.body && req.body.username) || '').trim();
        const password = String((req.body && req.body.password) || '');
        const users = getConfiguredMockUsers();
        const userEntry = users[username];

        if (!userEntry || String(userEntry.password || '') !== password) {
            return res.status(401).json({ error: 'Invalid username or password.' });
        }

        const token = signDevToken(username);
        res.cookie(DEV_COOKIE_NAME, token, {
            httpOnly: true,
            sameSite: 'lax',
            path: '/'
        });
        return res.json({
            authenticated: true,
            authMode: 'mocked',
            user: {
                id: username,
                roles: normalizeRolesArray(userEntry.roles)
            }
        });
    });

    app.post('/auth/logout', (_req, res) => {
        res.clearCookie(DEV_COOKIE_NAME, { path: '/' });
        return res.json({ authenticated: false });
    });

    // Expose OData V4 $metadata publicly without requiring login
    let _cachedEdmx = null;
    app.get('/browse/$metadata', (_req, res, next) => {
        try {
            if (!_cachedEdmx) {
                const prebuiltPath = path.resolve(__dirname, 'odata/v4/ProjectManagerService.xml');
                if (fs.existsSync(prebuiltPath)) {
                    _cachedEdmx = fs.readFileSync(prebuiltPath, 'utf8');
                } else if (cds.model) {
                    _cachedEdmx = cds.compile.to.edmx(cds.model, { service: 'ProjectManagerService', version: 'v4' });
                }
            }
            if (!_cachedEdmx) return next();
            res.setHeader('OData-Version', '4.0');
            res.type('application/xml; charset=utf-8').send(_cachedEdmx);
        } catch (err) {
            next(err);
        }
    });

    // Serve SheetJS locally so Excel parsing works offline without external CDN dependencies
    const localXlsxPath = path.resolve(__dirname, '../node_modules/xlsx/dist/xlsx.full.min.js');
    if (fs.existsSync(localXlsxPath)) {
        app.get('/project-management-ui/webapp/thirdparty/xlsx.full.min.js', (_req, res) => {
            res.type('application/javascript').sendFile(localXlsxPath);
        });
    }

    // Serve bundled CF UI webapp if present, else dedicated sibling UI or local app/project-management-ui/webapp
    const bundledWebappDir = path.resolve(__dirname, '../app/project-management-ui/webapp');
    const dedicatedWebappDir = path.resolve(__dirname, '../../project-management-ui/webapp');
    const uiStaticDir = [bundledWebappDir, dedicatedWebappDir].find((d) => fs.existsSync(d));
    if (uiStaticDir) {
        app.use('/project-management-ui/webapp', express.static(uiStaticDir));
    }
});

// Auto-initialize SQLite schema and seed data if db.sqlite has not been deployed yet
let _autoInitPromise = null;
cds.once('served', () => {
    const db = cds.db;
    if (!db || db.kind !== 'sqlite') return;

    const dbUrl = db.options && db.options.credentials && db.options.credentials.url;
    if (!dbUrl || dbUrl === ':memory:') return;

    if (!_autoInitPromise) {
        _autoInitPromise = (async () => {
            const reqTables = await db.run(
                "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name IN ('ProjectManagerService_Projects', 'ProjectManagerService_Timesheets', 'ProjectManagerService_AdminConfigs', 'ProjectManagerService_NotificationLogs', 'ProjectManagerService_IntegrationSyncLogs')"
            );
            const hasWorkLogs = await db.run("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'projectmanagement_WorkLogs'");
            const hasTickets = await db.run("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'projectmanagement_Tickets'");
            const hasApprovalTasks = await db.run("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'projectmanagement_ApprovalTasks'");
            const hasBillingBatches = await db.run("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'projectmanagement_BillingBatches'");
            const hasUserRoles = await db.run("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'projectmanagement_UserRoles'");
            const hasResources = await db.run("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'projectmanagement_Resources'");
            let hasNewCols = false;
            let hasValidRolesOnly = false;
            let hasCurrentSeedDates = false;
            let hasFullResourceSeed = false;
            if (hasWorkLogs && hasWorkLogs.length > 0 && hasTickets && hasTickets.length > 0 && hasApprovalTasks && hasApprovalTasks.length > 0 && hasBillingBatches && hasBillingBatches.length > 0 && hasResources && hasResources.length > 0) {
                const wlCols = await db.run("PRAGMA table_info('projectmanagement_WorkLogs')");
                const tkCols = await db.run("PRAGMA table_info('projectmanagement_Tickets')");
                const atCols = await db.run("PRAGMA table_info('projectmanagement_ApprovalTasks')");
                const bbCols = await db.run("PRAGMA table_info('projectmanagement_BillingBatches')");
                const resCols = await db.run("PRAGMA table_info('projectmanagement_Resources')");
                hasNewCols = Array.isArray(wlCols) && wlCols.some((c) => c.name === 'activityType_code')
                    && Array.isArray(tkCols) && tkCols.some((c) => c.name === 'timerStartedAt')
                    && Array.isArray(atCols) && atCols.some((c) => c.name === 'ticket_ID')
                    && Array.isArray(bbCols) && bbCols.some((c) => c.name === 'ticketNos')
                    && Array.isArray(resCols) && resCols.some((c) => c.name === 'emplId')
                    && Array.isArray(resCols) && resCols.some((c) => c.name === 'dateOfJoining')
                    && Array.isArray(resCols) && resCols.some((c) => c.name === 'flc')
                    && Array.isArray(resCols) && resCols.some((c) => c.name === 'location')
                    && Array.isArray(resCols) && resCols.some((c) => c.name === 'jobTitle');
                const resCountRows = await db.run("SELECT count(*) as c FROM projectmanagement_Resources");
                hasFullResourceSeed = Boolean(resCountRows && resCountRows[0] && Number(resCountRows[0].c) >= 230);
            }
            if (hasUserRoles && hasUserRoles.length > 0) {
                const legacyRoles = await db.run(
                    "SELECT count(*) as c FROM projectmanagement_UserRoles WHERE roleName IN ('DeliveryPracticeHead', 'SystemAdmin', 'ModuleLead')"
                );
                hasValidRolesOnly = legacyRoles && legacyRoles[0] && Number(legacyRoles[0].c) === 0;
            }
            const hasProjects = await db.run("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'projectmanagement_Projects'");
            if (hasProjects && hasProjects.length > 0) {
                const p001Rows = await db.run("SELECT endDate FROM projectmanagement_Projects WHERE ID = 'P001'");
                hasCurrentSeedDates = Boolean(p001Rows && p001Rows[0] && String(p001Rows[0].endDate || '') >= '2026-12-31');
            }
            if (!reqTables || reqTables.length < 5 || !hasNewCols || !hasValidRolesOnly || !hasCurrentSeedDates || !hasFullResourceSeed) {
                const staleViews = await db.run("SELECT name FROM sqlite_master WHERE type = 'view' AND name NOT LIKE 'sqlite_%'");
                for (const v of staleViews || []) {
                    await db.run(`DROP VIEW IF EXISTS "${String(v.name).replace(/"/g, '""')}"`);
                }
                const staleTables = await db.run("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
                for (const t of staleTables || []) {
                    await db.run(`DROP TABLE IF EXISTS "${String(t.name).replace(/"/g, '""')}"`);
                }
                await cds.deploy('*').to(db);
            }
        })();
    }
    return _autoInitPromise;
});

module.exports = cds.server;
