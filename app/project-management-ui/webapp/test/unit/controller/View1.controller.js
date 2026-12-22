/*global QUnit*/

sap.ui.define([
	"projectmanagement/controller/View1.controller"
], function (Controller) {
	"use strict";

	QUnit.module("View1 Controller");

	QUnit.test("I should test the View1 controller", function (assert) {
		var oAppController = new Controller();
		var oModel = null;
		oAppController.getView = function () {
			return {
				setModel: function (m) { oModel = m; },
				getModel: function () { return oModel; }
			};
		};
		oAppController._loadBackendData = function () { return Promise.resolve(); };
		oAppController.onInit();
		assert.ok(oAppController);
		assert.ok(oModel, "View model initialized");
		assert.ok(Array.isArray(oModel.getProperty("/projects")), "Projects array initialized");
	});

});
