sap.ui.define([
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "../config/apiConfig"
], function (MessageToast, MessageBox, apiConfig) {
    "use strict";

    const BATCH_GROUP = "changesGroup";

    function parseODataJsonResult(raw) {
        if (!raw) return null;
        if (typeof raw === "string") return JSON.parse(raw);
        if (raw.value !== undefined) return typeof raw.value === "string" ? JSON.parse(raw.value) : raw.value;
        return raw;
    }

    function downloadBase64File(fileName, mimeType, base64) {
        const byteChars = atob(base64);
        const byteNumbers = new Array(byteChars.length);
        for (let i = 0; i < byteChars.length; i++) {
            byteNumbers[i] = byteChars.charCodeAt(i);
        }
        const blob = new Blob([new Uint8Array(byteNumbers)], { type: mimeType || "application/octet-stream" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    return {
        onLoadInsightsData: async function () {
            const oModel = this.getView().getModel();
            const oAuth = oModel.getProperty("/auth") || {};
            if (!oAuth.authenticated) return;

            const oF = oModel.getProperty("/insights/filters") || {
                scope: "Practice",
                startDate: "2026-01-01",
                endDate: "2026-12-31",
                projectId: "__ALL__",
                departmentId: "__ALL__",
                includePending: false
            };
            let sRepType = oModel.getProperty("/insights/reportType") || "REPORT_2";
            if (oAuth.isConsultant && sRepType === "REPORT_6") {
                sRepType = "REPORT_2";
                oModel.setProperty("/insights/reportType", sRepType);
            }
            const oODataModel = this._getODataModel();
            const loadOData = async (sPath) => {
                try {
                    const oList = oODataModel.bindList(sPath);
                    const iPage = 500;
                    const aAll = [];
                    let iSkip = 0;
                    while (true) {
                        const aCtx = await oList.requestContexts(iSkip, iPage);
                        const aBatch = aCtx.map((c) => c.getObject());
                        aAll.push(...aBatch);
                        if (aBatch.length < iPage) break;
                        iSkip += iPage;
                    }
                    return aAll;
                } catch (_e) {
                    return [];
                }
            };

            try {
                const sDashUrl = apiConfig.serviceUrl(`/getDashboardData(scope='${encodeURIComponent(oF.scope || "Practice")}',startDate=${oF.startDate || "2026-01-01"},endDate=${oF.endDate || "2026-12-31"},projectId='${encodeURIComponent(oF.projectId || "__ALL__")}',departmentId='${encodeURIComponent(oF.departmentId || "__ALL__")}',employeeId='__ALL__',includePending=${Boolean(oF.includePending)})`);
                const sRepUrl = apiConfig.serviceUrl(`/getOperationalReport(reportType='${encodeURIComponent(sRepType)}',startDate=${oF.startDate || "2026-01-01"},endDate=${oF.endDate || "2026-12-31"},projectId='${encodeURIComponent(oF.projectId || "__ALL__")}',departmentId='${encodeURIComponent(oF.departmentId || "__ALL__")}',moduleCode='__ALL__',employeeId='__ALL__',ticketCategory='__ALL__',budgetVersionId='',includePending=${Boolean(oF.includePending)})`);
                const sKpiUrl = apiConfig.serviceUrl(`/getKpiReport(startDate=${oF.startDate || "2026-01-01"},endDate=${oF.endDate || "2026-12-31"},projectId='${encodeURIComponent(oF.projectId || "__ALL__")}',departmentId='${encodeURIComponent(oF.departmentId || "__ALL__")}')`);
                const sDefStart = (oF.startDate && oF.startDate !== "2026-01-01") ? oF.startDate : "2026-05-04";
                const sDefEnd = (oF.endDate && oF.endDate !== "2026-12-31") ? oF.endDate : "2026-05-10";

                const [dashRaw, repRaw, kpiRaw, defRaw, aNotifs, aConfigs, aIntLogs] = await Promise.all([
                    this._serviceFetch(sDashUrl).catch(() => "{}"),
                    this._serviceFetch(sRepUrl).catch(() => "{}"),
                    this._serviceFetch(sKpiUrl).catch(() => "[]"),
                    (oAuth.canViewAudit || oAuth.isModuleManager || oAuth.isPM)
                        ? this._serviceFetch(apiConfig.serviceUrl(`/getDefaulters(periodStart=${sDefStart},periodEnd=${sDefEnd},projectId='${encodeURIComponent(oF.projectId || "__ALL__")}',departmentId='${encodeURIComponent(oF.departmentId || "__ALL__")}')`)).catch(() => "[]")
                        : Promise.resolve("[]"),
                    loadOData("/NotificationLogs"),
                    loadOData("/AdminConfigs"),
                    (oAuth.isHead || oAuth.isFinance) ? loadOData("/IntegrationSyncLogs") : Promise.resolve([])
                ]);

                const oDash = parseODataJsonResult(dashRaw) || {};
                const oRep = parseODataJsonResult(repRaw) || {};
                const aKpis = parseODataJsonResult(kpiRaw) || [];
                const aDefaulters = parseODataJsonResult(defRaw) || [];

                oModel.setProperty("/insights/dashboard", oDash);
                oModel.setProperty("/insights/reportTitle", oRep.title || sRepType);
                oModel.setProperty("/insights/reportRows", oRep.rows || []);
                oModel.setProperty("/insights/reportMatrix", oRep.matrixSummary || []);
                oModel.setProperty("/insights/kpis", aKpis);
                oModel.setProperty("/insights/defaulters", aDefaulters);
                oModel.setProperty("/insights/notifications", aNotifs);
                oModel.setProperty("/insights/unreadNotificationCount", aNotifs.filter((n) => !n.isRead).length);
                oModel.setProperty("/adminConfigs", aConfigs);
                oModel.setProperty("/integrationSyncLogs", aIntLogs);
            } catch (e) {
                MessageToast.show(this._extractErrorMessage(e, "Failed to load dashboards and reports."));
            }
        },

        onInsightsFilterChange: function () {
            this.onLoadInsightsData();
        },

        onSelectOperationalReport: function () {
            this.onLoadInsightsData();
        },

        onExportInsightsReport: async function (oEvent) {
            const sFormat = oEvent.getSource().data("format") || "csv";
            const oModel = this.getView().getModel();
            const sSource = oModel.getProperty("/insights/exportSource") || oModel.getProperty("/insights/reportType") || "REPORT_2";
            const oF = oModel.getProperty("/insights/filters") || {};

            const oView = this.getView();
            oView.setBusy(true);
            try {
                const raw = await this._serviceFetch(apiConfig.serviceUrl("/exportReportData"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        sourceType: sSource,
                        format: sFormat,
                        paramsJson: JSON.stringify(oF)
                    })
                });
                const oFile = parseODataJsonResult(raw);
                if (oFile && oFile.contentBase64) {
                    downloadBase64File(oFile.fileName, oFile.mimeType, oFile.contentBase64);
                    MessageToast.show(`Exported ${oFile.fileName} (${oFile.rowCount} rows)`);
                }
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to export report."));
            } finally {
                oView.setBusy(false);
            }
        },

        onDrilldownCategoryTile: async function (oEvent) {
            const oCat = oEvent.getSource().getBindingContext().getObject();
            if (!oCat || !oCat.category) return;
            const oModel = this.getView().getModel();
            const oF = oModel.getProperty("/insights/filters") || {};
            try {
                const raw = await this._serviceFetch(
                    apiConfig.serviceUrl(`/getOperationalReport(reportType='REPORT_1',startDate=${oF.startDate || "2026-01-01"},endDate=${oF.endDate || "2026-12-31"},projectId='${encodeURIComponent(oF.projectId || "__ALL__")}',departmentId='__ALL__',moduleCode='__ALL__',employeeId='__ALL__',ticketCategory='${encodeURIComponent(oCat.category)}',budgetVersionId='',includePending=${Boolean(oF.includePending)})`)
                );
                const oRep = parseODataJsonResult(raw) || {};
                oModel.setProperty("/insights/drilldown", {
                    title: `${oCat.category} Time & Ticket Drill-Down`,
                    rows: oRep.rows || []
                });
                this._openDialog("DrilldownDialog");
            } catch (e) {
                MessageToast.show(this._extractErrorMessage(e, "Could not load drill-down rows."));
            }
        },

        onRunReminderJobNow: async function () {
            const oView = this.getView();
            oView.setBusy(true);
            try {
                const oF = oView.getModel().getProperty("/insights/filters") || {};
                const sPeriodStart = (oF.startDate && oF.startDate !== "2026-01-01") ? oF.startDate : "2026-05-04";
                const raw = await this._serviceFetch(apiConfig.serviceUrl("/runReminderJob"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        referenceDate: new Date().toISOString().slice(0, 10),
                        periodStart: sPeriodStart
                    })
                });
                const oRes = parseODataJsonResult(raw) || {};
                MessageToast.show(`Reminder job completed: ${oRes.sentCount || 0} notifications sent, ${oRes.escalatedCount || 0} SLA escalations.`);
                await this.onLoadInsightsData();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to run reminder sweep."));
            } finally {
                oView.setBusy(false);
            }
        },

        onMarkNotificationRead: async function (oEvent) {
            const oRow = oEvent.getSource().getBindingContext().getObject();
            if (!oRow || !oRow.ID) return;
            try {
                await this._serviceFetch(apiConfig.serviceUrl("/markNotificationRead"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ notificationId: oRow.ID })
                });
                await this.onLoadInsightsData();
            } catch (e) {
                MessageToast.show(this._extractErrorMessage(e, "Failed to mark notification as read."));
            }
        },

        onSaveAdminConfigValue: async function (oEvent) {
            const oRow = oEvent.getSource().getBindingContext().getObject();
            if (!oRow || !oRow.configKey) return;
            const oODataModel = this._getODataModel();
            const oView = this.getView();
            oView.setBusy(true);
            try {
                const oBinding = oODataModel.bindContext("/AdminConfigs('" + encodeURIComponent(oRow.configKey) + "')", null, { $$updateGroupId: BATCH_GROUP });
                await oBinding.requestObject();
                oBinding.getBoundContext().setProperty("value", String(oRow.value));
                await oODataModel.submitBatch(BATCH_GROUP);
                MessageToast.show(`Saved setting ${oRow.configKey} = ${oRow.value}`);
                await this.onLoadInsightsData();
            } catch (e) {
                try { if (oODataModel && oODataModel.resetChanges) oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageBox.error(this._extractErrorMessage(e, "Failed to update Admin setting."));
            } finally {
                oView.setBusy(false);
            }
        },

        onRunIntegrationSync: async function (oEvent) {
            const sType = oEvent.getSource().data("syncType") || "ITSM";
            const oView = this.getView();
            oView.setBusy(true);
            try {
                if (sType === "HR") {
                    await this._serviceFetch(apiConfig.serviceUrl("/syncHrMaster"), {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ payloadJson: JSON.stringify({ employees: [], leaves: [] }) })
                    });
                } else if (sType === "FINANCE") {
                    await this._serviceFetch(apiConfig.serviceUrl("/syncFinanceInvoices"), {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ batchIdsJson: JSON.stringify([]) })
                    });
                } else {
                    await this._serviceFetch(apiConfig.serviceUrl("/syncItsmTickets"), {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ payloadJson: JSON.stringify({ sourceSystem: "ServiceNow", tickets: [], pushApprovedWorkLogs: true }) })
                    });
                }
                MessageToast.show(`${sType} integration sync completed and logged.`);
                await this.onLoadInsightsData();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Integration sync failed."));
            } finally {
                oView.setBusy(false);
            }
        }
    };
});
