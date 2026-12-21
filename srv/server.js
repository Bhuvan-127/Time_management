const path = require('path');
const fs = require('fs');
const express = require('express');
const cds = require('@sap/cds');

cds.on('bootstrap', (app) => {
    // Allow cross-origin requests during local UI development (e.g. fiori run on another port)
    app.use((req, res, next) => {
        const origin = req.headers.origin;
        if (origin) {
            res.setHeader('Access-Control-Allow-Origin', origin);
            res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,OData-Version,OData-MaxVersion,X-CSRF-Token,Accept,Accept-Language');
            res.setHeader('Access-Control-Expose-Headers', 'OData-Version,Location');
        }
        if (req.method === 'OPTIONS') {
            return res.sendStatus(204);
        }
        next();
    });

    // Serve the dedicated sibling UI live if present, falling back to app/project-management-ui/webapp
    const dedicatedWebappDir = path.resolve(__dirname, '../../project-management-ui/webapp');
    if (fs.existsSync(dedicatedWebappDir)) {
        app.use('/project-management-ui/webapp', express.static(dedicatedWebappDir));
    }
});

// Auto-deploy schema and seed data on first startup if the SQLite database file is uninitialized
cds.on('served', async () => {
    if (!cds.db || cds.db.kind !== 'sqlite') return;
    const existing = await cds.db.run(
        "SELECT name FROM sqlite_master WHERE (type = 'table' AND name = 'projectmanagement_Projects') OR (type = 'view' AND name = 'ProjectManagerService_Projects')"
    );
    if (!existing || existing.length < 2) {
        await cds.deploy('*').to(cds.db);
    }
});

module.exports = cds.server;
