'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEBAPP_DIR = path.resolve(__dirname, '../app/project-management-ui/webapp');

function listXmlFiles(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            out.push(...listXmlFiles(full));
        } else if (entry.name.endsWith('.xml')) {
            out.push(full);
        }
    }
    return out;
}

function assertWellFormedXml(xml, fileLabel) {
    // Strip XML declarations and comments before validating tag nesting
    const cleaned = xml
        .replace(/<\?xml[\s\S]*?\?>/g, '')
        .replace(/<!--[\s\S]*?-->/g, '');
    const stack = [];
    let i = 0;
    while (i < cleaned.length) {
        const lt = cleaned.indexOf('<', i);
        if (lt === -1) break;
        let j = lt + 1;
        let quote = '';
        while (j < cleaned.length) {
            const ch = cleaned[j];
            if (quote) {
                if (ch === quote) quote = '';
            } else if (ch === '"' || ch === "'") {
                quote = ch;
            } else if (ch === '>') {
                break;
            }
            j++;
        }
        assert.ok(j < cleaned.length, `${fileLabel}: Unterminated tag starting at index ${lt}`);
        const tag = cleaned.slice(lt + 1, j).trim();
        i = j + 1;
        if (!tag || tag.startsWith('!') || tag.startsWith('?')) continue;

        if (tag.startsWith('/')) {
            const closeName = tag.slice(1).trim();
            assert.ok(stack.length > 0, `${fileLabel}: Unexpected closing tag </${closeName}>`);
            const popped = stack.pop();
            assert.equal(popped, closeName, `${fileLabel}: Mismatched closing tag </${closeName}> (expected </${popped}>)`);
        } else {
            const nameMatch = tag.match(/^([A-Za-z_][\w:.-]*)/);
            assert.ok(nameMatch, `${fileLabel}: Invalid opening tag <${tag}>`);
            const isSelfClosing = tag.endsWith('/');
            if (!isSelfClosing) {
                stack.push(nameMatch[1]);
            }
        }
    }
    assert.equal(stack.length, 0, `${fileLabel}: Unclosed tags: ${stack.join(', ')}`);
}

describe('UI Views, Bindings, and Responsive CSS Integrity', () => {
    it('validates all XML views and fragments are well-formed', () => {
        const xmlFiles = listXmlFiles(path.join(WEBAPP_DIR, 'view'));
        assert.ok(xmlFiles.length >= 21);
        for (const filePath of xmlFiles) {
            const content = fs.readFileSync(filePath, 'utf8');
            assertWellFormedXml(content, path.relative(WEBAPP_DIR, filePath));
        }
    });

    it('includes Workstream 1-11 UI workspaces, helpers, notifications bell, and BTP config integrity', () => {
        const viewXml = fs.readFileSync(path.join(WEBAPP_DIR, 'view/View1.view.xml'), 'utf8');
        assert.ok(viewXml.includes('/analytics/ticketCategorySummary/Incident/total'));
        assert.ok(viewXml.includes('/analytics/ticketCategorySummary/CR/total'));
        assert.ok(viewXml.includes('/analytics/ticketCategorySummary/Event/total'));
        assert.ok(viewXml.includes('/analytics/ticketCategorySummary/Problem/total'));
        assert.ok(viewXml.includes('key="weekly_timesheet"'));
        assert.ok(viewXml.includes('key="approvals"'));
        assert.ok(viewXml.includes('key="insights"'));
        assert.ok(viewXml.includes('key="governance"'));
        assert.ok(viewXml.includes('onJumpToAlerts'));
        assert.ok(viewXml.includes('onRunIntegrationSync'));

        const rootDir = path.resolve(WEBAPP_DIR, '../../..');
        assert.ok(fs.existsSync(path.join(rootDir, 'mta.yaml')));
        assert.ok(fs.existsSync(path.join(rootDir, 'xs-security.json')));
        assert.ok(fs.existsSync(path.join(rootDir, 'app/router/xs-app.json')));
        assert.ok(fs.existsSync(path.join(rootDir, 'app/project-management-ui/ui5.yaml')));
        assert.ok(fs.existsSync(path.join(WEBAPP_DIR, 'controller/TimesheetGrid.helper.js')));
        assert.ok(fs.existsSync(path.join(WEBAPP_DIR, 'controller/ApprovalsBilling.helper.js')));
        assert.ok(fs.existsSync(path.join(WEBAPP_DIR, 'controller/AnalyticsReports.helper.js')));

        const manifest = JSON.parse(fs.readFileSync(path.join(WEBAPP_DIR, 'manifest.json'), 'utf8'));
        assert.equal(manifest['sap.ui5'].models[''].preload, false);
        assert.equal(manifest['sap.ui5'].models[''].settings.earlyRequests, false);
        assert.equal(manifest['sap.ui5'].models[''].settings.updateGroupId, 'changesGroup');
        assert.equal(manifest['sap.ui5'].models[''].settings.groupProperties.changesGroup.submit, 'API');

        // Consultant must not see redundant Select Resource / Employee switchers
        const myTsSelectBlock = viewXml.match(/<VBox class="kpiCard paddedCard sapUiSmallMarginBottom"[^>]*>/);
        assert.ok(myTsSelectBlock && myTsSelectBlock[0].includes('!${/auth/isConsultant}'));
        const weeklyXml = fs.readFileSync(path.join(WEBAPP_DIR, 'view/fragments/WeeklyTimesheet.fragment.xml'), 'utf8');
        assert.ok(weeklyXml.includes('visible="{= !${/auth/isConsultant}'));
    });

    it('uses fixed bindings in ManualLogWork and E-Diary without duplicate description bindings', () => {
        const manualXml = fs.readFileSync(
            path.join(WEBAPP_DIR, 'view/fragments/ManualLogWork.fragment.xml'),
            'utf8'
        );
        assert.ok(!manualXml.includes('enrichedResources'));
        assert.ok(!manualXml.includes('key="{ID}"'));
        assert.ok(manualXml.includes('/manualModules'));
        assert.ok(manualXml.includes('/manualTasks'));
        assert.ok(manualXml.includes('/manualTickets'));
        assert.ok(manualXml.includes('/newManualWorkLog/ticketDescription'));
        assert.equal((manualXml.match(/\/newManualWorkLog\/description/g) || []).length, 1);

        const viewXml = fs.readFileSync(
            path.join(WEBAPP_DIR, 'view/View1.view.xml'),
            'utf8'
        );
        assert.ok(viewXml.includes('{= ${ticketDescription}'));
        assert.ok(viewXml.includes('{= ${ticketNo}'));
        assert.ok(!viewXml.includes('Assign tasks in the Project WBS tab'));
        assert.ok(viewXml.includes('/employeeCompletedTickets'));
        assert.ok(viewXml.includes('/completedTicketsFilters/projectId'));
        assert.ok(viewXml.includes('/completedTicketsFilters/period'));
        assert.ok(viewXml.includes('<!-- Employee Tasks Table (Hidden for now'));
        assert.ok(manualXml.includes('visible="{= false &amp;&amp; !!${/newManualWorkLog/projectId}'));
        const logWorkXml = fs.readFileSync(
            path.join(WEBAPP_DIR, 'view/fragments/LogWork.fragment.xml'),
            'utf8'
        );
        assert.ok(logWorkXml.includes('<core:Item key="Completed" text="Completed" />'));
        const approvalsXml = fs.readFileSync(
            path.join(WEBAPP_DIR, 'view/fragments/ApprovalsBilling.fragment.xml'),
            'utf8'
        );
        assert.ok(approvalsXml.includes('Ticket #'));
        assert.ok(approvalsXml.includes("{= ${ticketNo} || '—' }"));
        const insightsXml = fs.readFileSync(
            path.join(WEBAPP_DIR, 'view/fragments/InsightsWorkspace.fragment.xml'),
            'utf8'
        );
        assert.ok(insightsXml.includes("${ticketNo} ? ' • ' + ${ticketNo} : ''"));
        assert.ok(insightsXml.includes('/insights/dashboard/monthlyTicketAgeing'));
        assert.ok(insightsXml.includes('visible="{= !${/auth/isConsultant} }"'));
        assert.ok(insightsXml.includes('key="REPORT_6"'));
        assert.ok(insightsXml.includes('Monthly Ticket Ageing Analysis'));
        const allocXml = fs.readFileSync(
            path.join(WEBAPP_DIR, 'view/fragments/CreateAllocation.fragment.xml'),
            'utf8'
        );
        assert.ok(allocXml.includes("items=\"{path: 'availableResources', templateShareable: true}\""));
        assert.ok(allocXml.includes('onAllocSlotRoleChange'));
        const ticketsBlockMatch = viewXml.match(/<Table items="\{\/ticketsForDisplay\}"[\s\S]*?<\/Table>/);
        assert.ok(ticketsBlockMatch && !ticketsBlockMatch[0].includes('text="Actions"') && !ticketsBlockMatch[0].includes('onDeleteTicket'));
        assert.ok(viewXml.includes('<IconTabFilter text="E-Diary" key="ediary" icon="sap-icon://time-entry-request" visible="{= ${/auth/isPM} || ${/auth/isModuleManager} || ${/auth/isFinance} || ${/auth/isHead} }">'));
        const tabKeys = ['projects', 'resources', 'projections', 'employees', 'tickets', 'weekly_timesheet', 'ediary', 'approvals', 'insights', 'governance'];
        const tabPositions = tabKeys.map((k) => viewXml.indexOf(`key="${k}"`));
        assert.ok(tabPositions.every((idx) => idx > -1));
        for (let i = 1; i < tabPositions.length; i++) {
            assert.ok(tabPositions[i] > tabPositions[i - 1], `Expected tab "${tabKeys[i]}" after "${tabKeys[i - 1]}"`);
        }

        // Verify Resource Master fields (excluding End Date), filters, and Resource Import Mapping UI
        assert.ok(viewXml.includes('/analytics/filteredResources'));
        assert.ok(viewXml.includes('onOpenBulkUploadResources'));
        assert.ok(viewXml.includes('resourcesExcelFileUploader'));
        assert.ok(viewXml.includes('onResourceFilterChange'));
        const createResXml = fs.readFileSync(path.join(WEBAPP_DIR, 'view/fragments/CreateResource.fragment.xml'), 'utf8');
        ['emplId', 'supervisorName', 'emplContr', 'dateOfJoining', 'contactNumber', 'location', 'jobId', 'jobTitle', 'flc'].forEach((fld) => {
            assert.ok(createResXml.includes(fld), `CreateResource.fragment.xml missing field ${fld}`);
        });
        assert.ok(!createResXml.includes('endDate'), 'CreateResource.fragment.xml must not expose endDate');
        const bulkUploadXml = fs.readFileSync(path.join(WEBAPP_DIR, 'view/fragments/BulkUpload.fragment.xml'), 'utf8');
        assert.ok(bulkUploadXml.includes('key="resources"'));
        assert.ok(bulkUploadXml.includes('/bulkUpload/mappingFields'));
        assert.ok(bulkUploadXml.includes('onAutoMatchBulkUploadFields'));
        assert.ok(bulkUploadXml.includes('onBulkUploadSheetChange'));
    });

    it('removes localStorage dependencies, missing helpers, and external SheetJS CDN from View1.controller.js', () => {
        const controllerCode = fs.readFileSync(
            path.join(WEBAPP_DIR, 'controller/View1.controller.js'),
            'utf8'
        );
        assert.ok(!controllerCode.includes('localStorage'));
        assert.ok(!controllerCode.includes('_parseDateOnlyUTC'));
        assert.ok(!controllerCode.includes('cdn.sheetjs.com'));
        assert.ok(controllerCode.includes('thirdparty/xlsx.full.min.js'));
        assert.ok(controllerCode.includes('setSizeLimit(10000)'));
    });

    it('contains responsive breakpoints and dialog/table sizing rules for tablet and mobile devices', () => {
        const css = fs.readFileSync(
            path.join(WEBAPP_DIR, 'css/style.css'),
            'utf8'
        );
        assert.ok(css.includes('@media screen and (max-width: 1024px)'));
        assert.ok(css.includes('@media screen and (max-width: 600px)'));
        assert.ok(css.includes('max-width: calc(100vw - 1rem)'));
        assert.ok(css.includes('.actionBtnEdit'));
        assert.ok(css.includes('.actionBtnDelete'));
        assert.ok(css.includes('.allocSlotRole'));
    });

    it('enforces valid SAPUI5 XML settings, formatters, dotted callbacks, i18n config, and resolves all referenced controller handlers', () => {
        const manifest = JSON.parse(fs.readFileSync(path.join(WEBAPP_DIR, 'manifest.json'), 'utf8'));
        assert.deepEqual(manifest['sap.ui5'].models.i18n.settings.supportedLocales, ['']);
        assert.equal(manifest['sap.ui5'].models.i18n.settings.fallbackLocale, '');

        // Load helper modules + View1 controller via Node vm
        const vm = require('node:vm');
        const loadSapUiModule = (filePath, depMap) => {
            const code = fs.readFileSync(filePath, 'utf8');
            let exported = null;
            const sandbox = {
                sap: {
                    ui: {
                        define: (deps, factory) => {
                            const args = deps.map((d) => depMap[d]);
                            exported = factory(...args);
                        }
                    }
                },
                console, Math, Date, JSON, parseFloat, parseInt, Number, String, Boolean, Array, Object, Set, Map, RegExp, Promise, isNaN, isFinite, encodeURIComponent, decodeURIComponent
            };
            vm.runInNewContext(code, sandbox, { filename: filePath });
            return exported;
        };

        const StubMsg = { show: () => {}, error: () => {}, confirm: () => {} };
        const StubDateFmt = { getDateInstance: () => ({ format: (d) => String(d) }) };
        const tsHelper = loadSapUiModule(path.join(WEBAPP_DIR, 'controller/TimesheetGrid.helper.js'), {
            'sap/m/MessageToast': StubMsg,
            'sap/m/MessageBox': StubMsg
        });
        const apHelper = loadSapUiModule(path.join(WEBAPP_DIR, 'controller/ApprovalsBilling.helper.js'), {
            'sap/m/MessageToast': StubMsg,
            'sap/m/MessageBox': StubMsg
        });
        const anHelper = loadSapUiModule(path.join(WEBAPP_DIR, 'controller/AnalyticsReports.helper.js'), {
            'sap/m/MessageToast': StubMsg,
            'sap/m/MessageBox': StubMsg
        });
        const controllerProto = loadSapUiModule(path.join(WEBAPP_DIR, 'controller/View1.controller.js'), {
            'sap/ui/core/mvc/Controller': { extend: (_name, def) => def },
            'sap/ui/model/json/JSONModel': function (d) { this.d = d; },
            'sap/m/MessageToast': StubMsg,
            'sap/m/MessageBox': StubMsg,
            'sap/ui/core/format/DateFormat': StubDateFmt,
            './TimesheetGrid.helper': tsHelper,
            './ApprovalsBilling.helper': apHelper,
            './AnalyticsReports.helper': anHelper
        });

        // Verify strictly 5 roles exist in xs-security.json and package.json
        const rootDir = path.resolve(WEBAPP_DIR, '../..', '..');
        const xsSec = JSON.parse(fs.readFileSync(path.join(rootDir, 'xs-security.json'), 'utf8'));
        assert.equal(xsSec.scopes.length, 5);
        assert.equal(xsSec['role-templates'].length, 5);

        // Verify _buildAuthFlags handles CAP object-normalized roles across the 5 roles + ticket timer handlers exist
        const authState = controllerProto._buildAuthFlags(
            { id: 'consultant', roles: { Consultant: 1 } },
            'mocked',
            [{ id: 'consultant', roles: { Consultant: 1 } }]
        );
        assert.deepEqual(authState.roles, ['Consultant']);
        assert.equal(authState.personas[0].roles[0], 'Consultant');
        assert.equal(controllerProto.formatSumExtraCost(120, 30.5), '150.50');
        assert.equal(typeof controllerProto.onTicketStart, 'function');
        assert.equal(typeof controllerProto.onTicketPause, 'function');
        assert.equal(typeof controllerProto.onTicketStop, 'function');
        assert.equal(typeof controllerProto.onTicketUpdateWork, 'function');
        assert.equal(typeof controllerProto.onSubmitCurrentWeekFromMyTimesheet, 'function');
        assert.equal(typeof controllerProto.onAllocSlotRoleChange, 'function');

        // Verify module-based resource filtering for Allocate Resource to Project popup
        const sampleRes = [
            { id: 'R001', name: 'Aarav', roles: ['ABAP', 'BTP / CAPM'] },
            { id: 'R002', name: 'Priya', roles: ['UI5 / Fiori', 'BTP / CAPM'] },
            { id: 'R003', name: 'Marcus', roles: ['SD', 'MM'] },
            { id: 'R005', name: 'Vikram', roles: ['Basis / Security', 'ABAP'] }
        ];
        assert.deepEqual(controllerProto._getFilteredResourcesForModule('ABAP', sampleRes).map((r) => r.id), ['R001', 'R005']);
        assert.deepEqual(controllerProto._getFilteredResourcesForModule('BTP / CAPM', sampleRes).map((r) => r.id), ['R001', 'R002']);
        assert.deepEqual(controllerProto._getFilteredResourcesForModule('CAPM', sampleRes).map((r) => r.id), ['R001', 'R002']);
        assert.deepEqual(controllerProto._getFilteredResourcesForModule('SD', sampleRes).map((r) => r.id), ['R003']);
        assert.equal(controllerProto._getFilteredResourcesForModule('', sampleRes).length, 4);
        assert.deepEqual(controllerProto._getFilteredResourcesForModule('SD', sampleRes, 'R001').map((r) => r.id), ['R001', 'R003']);

        const xmlFiles = listXmlFiles(path.join(WEBAPP_DIR, 'view'));
        for (const filePath of xmlFiles) {
            const label = path.relative(WEBAPP_DIR, filePath);
            const xml = fs.readFileSync(filePath, 'utf8');

            assert.ok(!xml.includes('NumberFormat.getFloatInstance().format'), `${label}: Invalid inline NumberFormat expression`);
            assert.equal(/<(?!Toolbar\b)[A-Za-z0-9:._-]+\b[^>]*\bstyle=/.test(xml), false, `${label}: Unsupported style="..." attribute on SAPUI5 control`);

            // escapeHandler & formatters must use leading '.' controller resolution
            for (const m of xml.matchAll(/escapeHandler="([^"]+)"/g)) {
                assert.ok(m[1].startsWith('.'), `${label}: escapeHandler="${m[1]}" must start with '.'`);
                const fnName = m[1].slice(1);
                assert.equal(typeof controllerProto[fnName], 'function', `${label}: Missing controller handler ${fnName}`);
            }
            for (const m of xml.matchAll(/formatter:\s*'([^']+)'/g)) {
                assert.ok(m[1].startsWith('.'), `${label}: formatter '${m[1]}' must start with '.'`);
                const fnName = m[1].slice(1);
                assert.equal(typeof controllerProto[fnName], 'function', `${label}: Missing controller formatter ${fnName}`);
            }
            for (const m of xml.matchAll(/\b(?:press|change|submit|confirm|liveChange|search|select)="([A-Za-z0-9_.]+)"/g)) {
                const rawName = m[1];
                if (rawName.startsWith('{')) continue;
                const fnName = rawName.startsWith('.') ? rawName.slice(1) : rawName;
                assert.equal(typeof controllerProto[fnName], 'function', `${label}: Missing event handler "${fnName}" in View1 controller/helpers`);
            }
        }
    });
});
