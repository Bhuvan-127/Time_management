sap.ui.define([
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "../config/apiConfig"
], function (MessageToast, MessageBox, apiConfig) {
    "use strict";

    function getMondayIso(d) {
        const dt = d instanceof Date ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())) : new Date(d || Date.now());
        if (isNaN(dt.getTime())) return new Date().toISOString().slice(0, 10);
        const dow = dt.getUTCDay();
        const diff = dow === 0 ? -6 : (1 - dow);
        return new Date(dt.getTime() + diff * 86400000).toISOString().slice(0, 10);
    }

    return {
        _getMondayIso: getMondayIso,

        onLoadWeeklyGrid: async function (sTargetWeekStart) {
            const oModel = this.getView().getModel();
            const oAuth = oModel.getProperty("/auth") || {};
            const sEmpId = oModel.getProperty("/weeklyGrid/employeeId") || oModel.getProperty("/employeeSelectedResourceId") || oAuth.resourceId || (oModel.getProperty("/resources/0/id") || "");
            const sWeekStart = sTargetWeekStart || oModel.getProperty("/weeklyGrid/weekStart") || getMondayIso(new Date());

            if (!sEmpId) return;

            const oView = this.getView();
            oView.setBusy(true);
            try {
                const sRaw = await this._serviceFetch(
                    apiConfig.serviceUrl(`/getWeeklyGrid(employeeId='${encodeURIComponent(sEmpId)}',weekStartDate=${sWeekStart})`)
                );
                const oGrid = typeof sRaw === "string" ? JSON.parse(sRaw) : (sRaw && sRaw.value ? JSON.parse(sRaw.value) : sRaw);
                if (!oGrid) return;

                oGrid.warnings = oGrid.warnings || [];
                oGrid.validationResult = null;
                oModel.setProperty("/weeklyGrid", oGrid);
                this._recalcWeeklyGridTotals();
            } catch (e) {
                MessageToast.show(this._extractErrorMessage(e, "Failed to load weekly timesheet grid"));
            } finally {
                oView.setBusy(false);
            }
        },

        onWeeklyGridEmployeeChange: function () {
            this.onLoadWeeklyGrid();
        },

        onWeeklyGridPrevWeek: function () {
            const sCur = this.getView().getModel().getProperty("/weeklyGrid/weekStart") || getMondayIso(new Date());
            const dPrev = new Date(Date.parse(sCur + "T00:00:00Z") - 7 * 86400000);
            this.onLoadWeeklyGrid(dPrev.toISOString().slice(0, 10));
        },

        onWeeklyGridNextWeek: function () {
            const sCur = this.getView().getModel().getProperty("/weeklyGrid/weekStart") || getMondayIso(new Date());
            const dNext = new Date(Date.parse(sCur + "T00:00:00Z") + 7 * 86400000);
            this.onLoadWeeklyGrid(dNext.toISOString().slice(0, 10));
        },

        onWeeklyGridDateChange: function (oEvent) {
            const sVal = oEvent.getSource().getValue();
            if (sVal) this.onLoadWeeklyGrid(getMondayIso(sVal));
        },

        onWeeklyGridAddRow: function () {
            const oModel = this.getView().getModel();
            const aRows = oModel.getProperty("/weeklyGrid/rows") || [];
            const aAvailProj = oModel.getProperty("/weeklyGrid/availableProjects") || [];
            const oFirstProj = aAvailProj[0] || { ID: "", name: "Non-Billable / Internal", modules: [] };
            aRows.push({
                rowKey: "new_" + Date.now(),
                projectId: oFirstProj.ID || "",
                projectName: oFirstProj.name || "",
                moduleCode: (oFirstProj.modules && oFirstProj.modules[0]) || "",
                ticketCategory: "Incident",
                ticketId: "",
                ticketNo: "",
                ticketTitle: "",
                activityTypeCode: "PROJECT_WORK",
                isBillable: !oFirstProj.isHomeProject,
                d0: 0, d1: 0, d2: 0, d3: 0, d4: 0, d5: 0, d6: 0,
                days: Array.from({ length: 7 }, () => ({ hours: 0, workLogId: null, approvalStatus: "Draft", startTime: "", endTime: "", description: "", overtimeReason: "", ticketAction: "" })),
                rowTotal: 0,
                lineStatus: "Draft",
                description: ""
            });
            oModel.setProperty("/weeklyGrid/rows", [...aRows]);
            this._recalcWeeklyGridTotals();
        },

        onWeeklyGridAddFavorite: function (oEvent) {
            const oFav = oEvent.getSource().getBindingContext().getObject();
            if (!oFav) return;
            const oModel = this.getView().getModel();
            const aRows = oModel.getProperty("/weeklyGrid/rows") || [];
            const aTickets = oModel.getProperty("/weeklyGrid/availableTickets") || [];
            const aProjs = oModel.getProperty("/weeklyGrid/availableProjects") || [];
            const oTk = aTickets.find((t) => t.ID === oFav.ticket_ID) || {};
            const oPr = aProjs.find((p) => p.ID === oFav.project_ID) || {};
            aRows.push({
                rowKey: "fav_" + Date.now(),
                projectId: oFav.project_ID || oTk.project_ID || "",
                projectName: oPr.name || oFav.project_ID || "",
                moduleCode: oFav.moduleCode || oTk.module || "",
                ticketCategory: oTk.category || "Incident",
                ticketId: oFav.ticket_ID || "",
                ticketNo: oTk.ticketNo || "",
                ticketTitle: oTk.description || "",
                activityTypeCode: oFav.activityCode || "PROJECT_WORK",
                isBillable: true,
                d0: 0, d1: 0, d2: 0, d3: 0, d4: 0, d5: 0, d6: 0,
                days: Array.from({ length: 7 }, () => ({ hours: 0, workLogId: null, approvalStatus: "Draft" })),
                rowTotal: 0,
                lineStatus: "Draft",
                description: oTk.description || ""
            });
            oModel.setProperty("/weeklyGrid/rows", [...aRows]);
            MessageToast.show("Added favorite ticket row");
        },

        onWeeklyGridRemoveRow: function (oEvent) {
            const oModel = this.getView().getModel();
            const sPath = oEvent.getSource().getBindingContext().getPath();
            const idx = parseInt(sPath.split("/").pop(), 10);
            const aRows = oModel.getProperty("/weeklyGrid/rows") || [];
            const oRow = aRows[idx];
            if (oRow && ["Submitted", "Module Lead approved", "Approved", "Released for billing", "Invoiced"].includes(oRow.lineStatus)) {
                MessageToast.show(`Cannot remove row in status "${oRow.lineStatus}".`);
                return;
            }
            aRows.splice(idx, 1);
            oModel.setProperty("/weeklyGrid/rows", [...aRows]);
            this._recalcWeeklyGridTotals();
        },

        onWeeklyGridCellChange: function () {
            this._recalcWeeklyGridTotals();
        },

        _recalcWeeklyGridTotals: function () {
            const oModel = this.getView().getModel();
            const aRows = oModel.getProperty("/weeklyGrid/rows") || [];
            const aDaily = [0, 0, 0, 0, 0, 0, 0];
            let fTotal = 0;

            aRows.forEach((r) => {
                let rTot = 0;
                for (let i = 0; i < 7; i++) {
                    const v = parseFloat(r["d" + i]) || 0;
                    r["d" + i] = v;
                    if (!Array.isArray(r.days)) r.days = Array.from({ length: 7 }, () => ({ hours: 0 }));
                    if (!r.days[i]) r.days[i] = {};
                    r.days[i].hours = v;
                    rTot += v;
                    aDaily[i] = Math.round((aDaily[i] + v) * 100) / 100;
                }
                r.rowTotal = Math.round(rTot * 100) / 100;
                fTotal += r.rowTotal;
            });

            oModel.setProperty("/weeklyGrid/rows", aRows);
            oModel.setProperty("/weeklyGrid/dailyTotals", aDaily);
            oModel.setProperty("/weeklyGrid/loggedTotal", Math.round(fTotal * 100) / 100);
        },

        onWeeklyGridSaveDraft: async function () {
            const oModel = this.getView().getModel();
            const oGrid = oModel.getProperty("/weeklyGrid") || {};
            this._recalcWeeklyGridTotals();
            const oView = this.getView();
            oView.setBusy(true);
            try {
                const sRaw = await this._serviceFetch(apiConfig.serviceUrl("/saveWeeklyGrid"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        employeeId: oGrid.employeeId,
                        weekStartDate: oGrid.weekStart,
                        rowsJson: JSON.stringify(oGrid.rows || [])
                    })
                });
                const oUpdated = typeof sRaw === "string" ? JSON.parse(sRaw) : (sRaw && sRaw.value ? JSON.parse(sRaw.value) : sRaw);
                if (oUpdated) oModel.setProperty("/weeklyGrid", oUpdated);
                this._recalcWeeklyGridTotals();
                await this._loadBackendData();
                MessageToast.show("Weekly timesheet draft saved");
                return true;
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Validation error saving weekly timesheet."));
                return false;
            } finally {
                oView.setBusy(false);
            }
        },

        onWeeklyGridCopyPreviousWeek: async function () {
            const oModel = this.getView().getModel();
            const oGrid = oModel.getProperty("/weeklyGrid") || {};
            const oView = this.getView();
            oView.setBusy(true);
            try {
                const sRaw = await this._serviceFetch(apiConfig.serviceUrl("/copyPreviousWeek"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        employeeId: oGrid.employeeId,
                        targetWeekStart: oGrid.weekStart
                    })
                });
                const oUpdated = typeof sRaw === "string" ? JSON.parse(sRaw) : (sRaw && sRaw.value ? JSON.parse(sRaw.value) : sRaw);
                if (oUpdated) oModel.setProperty("/weeklyGrid", oUpdated);
                this._recalcWeeklyGridTotals();
                await this._loadBackendData();
                MessageToast.show("Copied previous week rows");
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to copy previous week."));
            } finally {
                oView.setBusy(false);
            }
        },

        onWeeklyGridValidate: async function () {
            const oModel = this.getView().getModel();
            const oGrid = oModel.getProperty("/weeklyGrid") || {};
            const oView = this.getView();
            oView.setBusy(true);
            try {
                const sRaw = await this._serviceFetch(apiConfig.serviceUrl("/validateTimesheet"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        employeeId: oGrid.employeeId,
                        weekStartDate: oGrid.weekStart
                    })
                });
                const oRes = typeof sRaw === "string" ? JSON.parse(sRaw) : (sRaw && sRaw.value ? JSON.parse(sRaw.value) : sRaw);
                oModel.setProperty("/weeklyGrid/validationResult", oRes);
                if (oRes.valid && (!oRes.missingDays || oRes.missingDays.length === 0)) {
                    MessageToast.show("All validation rules passed.");
                } else {
                    const aMsgs = [
                        ...(oRes.errors || []).map((x) => "Error: " + x),
                        ...(oRes.warnings || []).map((x) => "Warning: " + x),
                        ...(oRes.missingDays || []).map((m) => `Missing day: ${m.date} (expect ${m.expectedHours}h)`)
                    ];
                    MessageBox.warning(aMsgs.join("\n") || "Review validation notices.");
                }
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to validate timesheet."));
            } finally {
                oView.setBusy(false);
            }
        },

        onWeeklyGridSubmit: async function () {
            const bSaved = await this.onWeeklyGridSaveDraft();
            if (!bSaved) return;
            const oModel = this.getView().getModel();
            const oGrid = oModel.getProperty("/weeklyGrid") || {};
            const oView = this.getView();
            oView.setBusy(true);
            try {
                const sRaw = await this._serviceFetch(apiConfig.serviceUrl("/submitTimesheet"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        timesheetId: oGrid.timesheetId || null,
                        employeeId: oGrid.employeeId,
                        weekStartDate: oGrid.weekStart
                    })
                });
                const oRes = typeof sRaw === "string" ? JSON.parse(sRaw) : (sRaw && sRaw.value ? JSON.parse(sRaw.value) : sRaw);
                MessageToast.show(`Timesheet submitted (${(oRes && oRes.submittedLines) || 0} lines).`);
                await this.onLoadWeeklyGrid();
                if (this.onLoadApprovalsWorkspace) await this.onLoadApprovalsWorkspace();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to submit timesheet."));
            } finally {
                oView.setBusy(false);
            }
        },

        onWeeklyGridRecall: async function () {
            const oModel = this.getView().getModel();
            const sTsId = oModel.getProperty("/weeklyGrid/timesheetId");
            if (!sTsId) {
                MessageToast.show("No submitted timesheet found to recall.");
                return;
            }
            const oView = this.getView();
            oView.setBusy(true);
            try {
                await this._serviceFetch(apiConfig.serviceUrl("/recallTimesheet"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ timesheetId: sTsId })
                });
                MessageToast.show("Timesheet recalled back to Draft.");
                await this.onLoadWeeklyGrid();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Cannot recall timesheet."));
            } finally {
                oView.setBusy(false);
            }
        },

        onOpenWeeklyRowDetails: function (oEvent) {
            const oModel = this.getView().getModel();
            const sPath = oEvent.getSource().getBindingContext().getPath();
            const oRow = oModel.getProperty(sPath);
            oModel.setProperty("/weeklyRowEdit", {
                rowPath: sPath,
                projectId: oRow.projectId || "",
                moduleCode: oRow.moduleCode || "",
                ticketCategory: oRow.ticketCategory || "Incident",
                description: oRow.description || "",
                overtimeReason: oRow.overtimeReason || "",
                slaClockStatus: oRow.slaClockStatus || "",
                resolutionCode: oRow.resolutionCode || "",
                changeType: oRow.changeType || "Normal",
                effortPhase: oRow.effortPhase || "Build",
                alertSource: oRow.alertSource || "",
                eventType: oRow.eventType || "Monitoring",
                actionTaken: oRow.actionTaken || "",
                linkedIncidents: oRow.linkedIncidents || "",
                rcaStage: oRow.rcaStage || "Investigation",
                attachmentsJson: oRow.attachmentsJson || ""
            });
            this._openDialog("WeeklyRowDetails");
        },

        onSaveWeeklyRowDetails: function () {
            const oModel = this.getView().getModel();
            const oEdit = oModel.getProperty("/weeklyRowEdit") || {};
            if (oEdit.rowPath) {
                ["description", "overtimeReason", "slaClockStatus", "resolutionCode", "changeType", "effortPhase", "alertSource", "eventType", "actionTaken", "linkedIncidents", "rcaStage", "attachmentsJson"].forEach((k) => {
                    oModel.setProperty(oEdit.rowPath + "/" + k, oEdit[k]);
                });
            }
            const oDlg = this.byId("WeeklyRowDetailsDialog");
            if (oDlg) oDlg.close();
            MessageToast.show("Entry details updated — click Save Draft to persist.");
        },

        onOpenUnlockRequestDialog: function () {
            const oModel = this.getView().getModel();
            const oGrid = oModel.getProperty("/weeklyGrid") || {};
            oModel.setProperty("/unlockRequestForm", {
                employeeId: oGrid.employeeId || "",
                projectId: (oGrid.availableProjects && oGrid.availableProjects[0] && oGrid.availableProjects[0].ID) || "",
                periodStart: oGrid.weekStart || "",
                periodEnd: oGrid.weekEnd || "",
                reason: ""
            });
            this._openDialog("UnlockRequestDialog");
        },

        onSubmitUnlockRequest: async function () {
            const oModel = this.getView().getModel();
            const oForm = oModel.getProperty("/unlockRequestForm") || {};
            if (!oForm.reason) {
                MessageToast.show("Please enter a reason for requesting an unlock.");
                return;
            }
            const oView = this.getView();
            oView.setBusy(true);
            try {
                await this._serviceFetch(apiConfig.serviceUrl("/requestUnlock"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(oForm)
                });
                const oDlg = this.byId("UnlockRequestDialog");
                if (oDlg) oDlg.close();
                MessageToast.show("Unlock request sent to Project Manager.");
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to submit unlock request."));
            } finally {
                oView.setBusy(false);
            }
        }
    };
});
