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

    return {
        onLoadApprovalsWorkspace: async function () {
            const oModel = this.getView().getModel();
            const oAuth = oModel.getProperty("/auth") || {};
            if (!oAuth.authenticated) return;

            const oFilters = oModel.getProperty("/approvals/filters") || { projectId: "__ALL__", category: "__ALL__", status: "Pending" };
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
                const sInboxUrl = apiConfig.serviceUrl(`/getApproverInbox(projectId='${encodeURIComponent(oFilters.projectId || "__ALL__")}',moduleCode='__ALL__',category='${encodeURIComponent(oFilters.category || "__ALL__")}',employeeId='__ALL__',status='${encodeURIComponent(oFilters.status || "Pending")}')`);
                const sRep3Url = apiConfig.serviceUrl("/getOperationalReport(reportType='REPORT_3',startDate=2026-01-01,endDate=2026-12-31,projectId='__ALL__',departmentId='__ALL__',moduleCode='__ALL__',employeeId='__ALL__',ticketCategory='__ALL__',budgetVersionId='',includePending=false)");

                const [inboxRaw, rep3Raw, aDelegations, aUnlocks, aLocks] = await Promise.all([
                    (oAuth.canAllocate || oAuth.isModuleManager || oAuth.isPM || oAuth.isHead)
                        ? this._serviceFetch(sInboxUrl).catch(() => "[]")
                        : Promise.resolve("[]"),
                    (oAuth.isPM || oAuth.isFinance || oAuth.isHead)
                        ? this._serviceFetch(sRep3Url).catch(() => "{}")
                        : Promise.resolve("{}"),
                    loadOData("/ApproverDelegations"),
                    loadOData("/UnlockRequests"),
                    loadOData("/PeriodLocks")
                ]);

                const aInbox = (parseODataJsonResult(inboxRaw) || []).map((row) => Object.assign({ selected: false }, row));
                const oRep3 = parseODataJsonResult(rep3Raw) || {};

                oModel.setProperty("/approvals/inbox", aInbox);
                oModel.setProperty("/approvals/pendingCount", aInbox.filter((r) => r.status === "Pending" || r.status === "Escalated").length);
                oModel.setProperty("/approvals/exceptionCount", aInbox.filter((r) => r.hasException).length);
                oModel.setProperty("/approvals/delegations", aDelegations);
                oModel.setProperty("/approvals/unlockRequests", aUnlocks);
                oModel.setProperty("/approvals/periodLocks", aLocks);
                oModel.setProperty("/billing/readyLines", oRep3.readyToRelease || []);
                oModel.setProperty("/billing/batches", oRep3.rows || []);
            } catch (e) {
                MessageToast.show(this._extractErrorMessage(e, "Failed to load Approvals & Billing workspace."));
            }
        },

        onApprovalFilterChange: function () {
            this.onLoadApprovalsWorkspace();
        },

        onApproveSingleTask: async function (oEvent) {
            const oTask = oEvent.getSource().getBindingContext().getObject();
            if (!oTask || !oTask.taskId) return;
            await this._executeApprovalReview([oTask.taskId], "Approve", "Approved by reviewer", null, null, true);
        },

        onBulkApproveSelectedTasks: async function () {
            const oModel = this.getView().getModel();
            const aInbox = oModel.getProperty("/approvals/inbox") || [];
            const aIds = aInbox.filter((t) => t.selected).map((t) => t.taskId);
            if (aIds.length === 0) {
                MessageToast.show("Select one or more pending items first (exceptions are listed at the top).");
                return;
            }
            await this._executeApprovalReview(aIds, "Approve", "Bulk approved", null, null, true);
        },

        onOpenRejectTaskDialog: function (oEvent) {
            const oTask = oEvent.getSource().getBindingContext().getObject();
            const oModel = this.getView().getModel();
            oModel.setProperty("/approvals/rejectDialog", {
                taskId: oTask.taskId,
                employeeName: oTask.employeeName,
                hours: oTask.hours,
                isBillable: oTask.isBillable !== false,
                mode: "Reject",
                reason: ""
            });
            this._openDialog("ApproveRejectDialog");
        },

        onOpenEditApproveTaskDialog: function (oEvent) {
            const oTask = oEvent.getSource().getBindingContext().getObject();
            const oModel = this.getView().getModel();
            oModel.setProperty("/approvals/rejectDialog", {
                taskId: oTask.taskId,
                employeeName: oTask.employeeName,
                hours: String(oTask.hours || 0),
                isBillable: oTask.isBillable !== false,
                mode: "EditApprove",
                reason: ""
            });
            this._openDialog("ApproveRejectDialog");
        },

        onConfirmTaskDecisionDialog: async function () {
            const oModel = this.getView().getModel();
            const oDlg = oModel.getProperty("/approvals/rejectDialog") || {};
            if (!String(oDlg.reason || "").trim()) {
                MessageToast.show("Please enter a mandatory reason / audit comment.");
                return;
            }
            const oDialogCtrl = this.byId("ApproveRejectDialog");
            if (oDlg.mode === "EditApprove") {
                await this._executeApprovalReview([oDlg.taskId], "Approve", oDlg.reason, parseFloat(oDlg.hours), oDlg.isBillable, true);
            } else {
                await this._executeApprovalReview([oDlg.taskId], "Reject", oDlg.reason, null, null, false);
            }
            if (oDialogCtrl) oDialogCtrl.close();
        },

        _executeApprovalReview: async function (aTaskIds, sDecision, sReason, fOverrideHours, bOverrideBillable, bAckOvertime) {
            const oView = this.getView();
            oView.setBusy(true);
            try {
                await this._serviceFetch(apiConfig.serviceUrl("/reviewApprovalTasks"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        taskIdsJson: JSON.stringify(aTaskIds),
                        decision: sDecision,
                        reason: sReason,
                        overrideHours: fOverrideHours !== null && fOverrideHours !== undefined && Number.isFinite(fOverrideHours) ? fOverrideHours : null,
                        overrideBillable: bOverrideBillable !== null && bOverrideBillable !== undefined ? bOverrideBillable : null,
                        acknowledgeOvertime: Boolean(bAckOvertime)
                    })
                });
                MessageToast.show(`Approval task(s) ${sDecision === "Approve" ? "approved" : "rejected"}.`);
                await this.onLoadApprovalsWorkspace();
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to update approval task."));
            } finally {
                oView.setBusy(false);
            }
        },

        onApproveUnlockRequest: async function (oEvent) {
            const oRow = oEvent.getSource().getBindingContext().getObject();
            await this._decideUnlockRequest(oRow.ID, true, "Approved by PM");
        },

        onRejectUnlockRequest: async function (oEvent) {
            const oRow = oEvent.getSource().getBindingContext().getObject();
            await this._decideUnlockRequest(oRow.ID, false, "Rejected by PM");
        },

        _decideUnlockRequest: async function (sId, bApprove, sComment) {
            const oView = this.getView();
            oView.setBusy(true);
            try {
                await this._serviceFetch(apiConfig.serviceUrl("/approveUnlock"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ unlockRequestId: sId, approve: bApprove, comment: sComment })
                });
                MessageToast.show(`Unlock request ${bApprove ? "approved" : "rejected"}.`);
                await this.onLoadApprovalsWorkspace();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to decide unlock request."));
            } finally {
                oView.setBusy(false);
            }
        },

        onSaveDelegation: async function () {
            const oModel = this.getView().getModel();
            const oDel = oModel.getProperty("/approvals/delegation") || {};
            const sDelegator = oDel.delegatorId || oModel.getProperty("/auth/resourceId");
            if (!sDelegator || !oDel.delegateId || !oDel.startDate || !oDel.endDate) {
                MessageToast.show("Please fill Delegator, Delegate, Start Date, and End Date.");
                return;
            }
            const oODataModel = this._getODataModel();
            const oView = this.getView();
            oView.setBusy(true);
            try {
                const oCtx = this._createEntry(oODataModel, "/ApproverDelegations", {
                    delegator_ID: sDelegator,
                    delegate_ID: oDel.delegateId,
                    startDate: this._formatDateForOData(oDel.startDate),
                    endDate: this._formatDateForOData(oDel.endDate),
                    active: true,
                    reason: oDel.reason || "Out of office delegation"
                });
                const aWait = [oODataModel.submitBatch(BATCH_GROUP)];
                if (oCtx && oCtx.created) aWait.push(oCtx.created());
                await Promise.all(aWait);
                oModel.setProperty("/approvals/delegation", { delegatorId: "", delegateId: "", startDate: "", endDate: "", reason: "" });
                MessageToast.show("Approver delegation saved.");
                await this.onLoadApprovalsWorkspace();
            } catch (e) {
                try { if (oODataModel && oODataModel.resetChanges) oODataModel.resetChanges(BATCH_GROUP); } catch (_ignore) { }
                MessageBox.error(this._extractErrorMessage(e, "Failed to save delegation."));
            } finally {
                oView.setBusy(false);
            }
        },

        onReleaseBillingBatch: async function () {
            const oModel = this.getView().getModel();
            const oRel = oModel.getProperty("/billing/releaseForm") || {};
            if (!oRel.projectId) {
                MessageToast.show("Select a project to release billable hours.");
                return;
            }
            const sStart = oRel.periodStart || "2026-01-01";
            const sEnd = oRel.periodEnd || "2026-12-31";
            if (sStart > sEnd) {
                MessageToast.show("Period Start Date cannot be after Period End Date.");
                return;
            }
            const oView = this.getView();
            oView.setBusy(true);
            try {
                const oBatch = await this._serviceFetch(apiConfig.serviceUrl("/releaseBillingBatch"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        projectId: oRel.projectId,
                        periodStart: sStart,
                        periodEnd: sEnd,
                        overrideReason: oRel.overrideReason || ""
                    })
                });
                MessageToast.show(`Released Billing Batch ${oBatch.batchNumber} (${oBatch.totalHours}h).`);
                await this.onLoadApprovalsWorkspace();
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Could not release billing batch."));
            } finally {
                oView.setBusy(false);
            }
        },

        onReverseBillingBatch: async function (oEvent) {
            const oBatch = oEvent.getSource().getBindingContext().getObject();
            if (!oBatch || !oBatch.ID) return;
            const oView = this.getView();
            oView.setBusy(true);
            try {
                await this._serviceFetch(apiConfig.serviceUrl("/reverseBillingBatch"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ batchId: oBatch.ID, reason: "PM reversed release before PMO invoicing" })
                });
                MessageToast.show(`Batch ${oBatch.batchNumber} reversed.`);
                await this.onLoadApprovalsWorkspace();
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to reverse batch."));
            } finally {
                oView.setBusy(false);
            }
        },

        onMarkBatchInvoiced: async function (oEvent) {
            const oBatch = oEvent.getSource().getBindingContext().getObject();
            if (!oBatch || !oBatch.ID) return;
            const sBatchNo = String(oBatch.batchNumber || oBatch.ID);
            const sInvNo = "INV-" + sBatchNo.replace("BATCH-", "");
            const oView = this.getView();
            oView.setBusy(true);
            try {
                await this._serviceFetch(apiConfig.serviceUrl("/markBatchInvoiced"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        batchIdsJson: JSON.stringify([oBatch.ID]),
                        invoiceNumber: sInvNo,
                        invoiceDate: new Date().toISOString().slice(0, 10)
                    })
                });
                MessageToast.show(`Batch ${sBatchNo} marked Invoiced (${sInvNo}).`);
                await this.onLoadApprovalsWorkspace();
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to mark batch invoiced."));
            } finally {
                oView.setBusy(false);
            }
        },

        onReturnBillingBatch: async function (oEvent) {
            const oBatch = oEvent.getSource().getBindingContext().getObject();
            if (!oBatch || !oBatch.ID) return;
            const oView = this.getView();
            oView.setBusy(true);
            try {
                await this._serviceFetch(apiConfig.serviceUrl("/returnBillingBatch"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ batchId: oBatch.ID, reason: "Returned by PMO for rate/PO verification" })
                });
                MessageToast.show(`Batch ${oBatch.batchNumber} returned to PM.`);
                await this.onLoadApprovalsWorkspace();
                await this._loadBackendData();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to return batch."));
            } finally {
                oView.setBusy(false);
            }
        },

        onApplyPeriodLock: async function () {
            const oModel = this.getView().getModel();
            const oLock = oModel.getProperty("/approvals/periodLock") || {};
            if (!oLock.periodMonth || !oLock.status) {
                MessageToast.show("Enter YYYY-MM period month and target lock status.");
                return;
            }
            const oView = this.getView();
            oView.setBusy(true);
            try {
                await this._serviceFetch(apiConfig.serviceUrl("/setPeriodLock"), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        periodMonth: oLock.periodMonth,
                        status: oLock.status,
                        cutoffDate: oLock.cutoffDate || null,
                        reason: oLock.reason || "Month-end control update"
                    })
                });
                MessageToast.show(`Period ${oLock.periodMonth} set to "${oLock.status}".`);
                await this.onLoadApprovalsWorkspace();
            } catch (e) {
                MessageBox.error(this._extractErrorMessage(e, "Failed to update period lock."));
            } finally {
                oView.setBusy(false);
            }
        }
    };
});
