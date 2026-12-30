sap.ui.define([], function () {
    "use strict";

    /**
     * Centralized backend endpoint configuration for the SAP Practice Time Management UI.
     *
     * At runtime, requests default to same-origin relative paths ("/browse", "/auth", "/do/logout")
     * so the application works identically behind:
     *   1. SAP BTP Cloud Foundry AppRouter (production XSUAA session & CSRF protection), and
     *   2. Local development proxy (`npm start` via dev-server.js or ui5.yaml fiori-tools-proxy).
     *
     * To override the backend base URL at runtime without modifying source files, define:
     *   window.__TIME_TRACKING_CONFIG__ = { apiBaseUrl: "https://...", servicePath: "/browse" };
     */
    const DEFAULT_BACKEND_ORIGIN = "https://org-build-stefbuildjs-build-time-tracking-approuter.cfapps.us10-001.hana.ondemand.com";
    const DEFAULT_SERVICE_PATH = "/browse";
    const DEFAULT_AUTH_PATH = "/auth";
    const DEFAULT_LOGOUT_URL = "/do/logout";

    function getRuntimeOverrides() {
        if (typeof window !== "undefined" && window.__TIME_TRACKING_CONFIG__ && typeof window.__TIME_TRACKING_CONFIG__ === "object") {
            return window.__TIME_TRACKING_CONFIG__;
        }
        return {};
    }

    function trimTrailingSlash(sUrl) {
        return String(sUrl || "").replace(/\/+$/, "");
    }

    function ensureLeadingSlash(sPath) {
        const s = String(sPath || "");
        if (!s) return "";
        return s.startsWith("/") ? s : "/" + s;
    }

    function getApiBaseUrl() {
        const oCfg = getRuntimeOverrides();
        return trimTrailingSlash(oCfg.apiBaseUrl || "");
    }

    function getServicePath() {
        const oCfg = getRuntimeOverrides();
        return ensureLeadingSlash(trimTrailingSlash(oCfg.servicePath || DEFAULT_SERVICE_PATH));
    }

    function getAuthPath() {
        const oCfg = getRuntimeOverrides();
        return ensureLeadingSlash(trimTrailingSlash(oCfg.authPath || DEFAULT_AUTH_PATH));
    }

    return {
        DEFAULT_BACKEND_ORIGIN: DEFAULT_BACKEND_ORIGIN,
        SERVICE_PATH: DEFAULT_SERVICE_PATH,
        AUTH_PATH: DEFAULT_AUTH_PATH,
        LOGOUT_URL: DEFAULT_LOGOUT_URL,

        getDeployedBackendOrigin: function () {
            const oCfg = getRuntimeOverrides();
            return trimTrailingSlash(oCfg.backendOrigin || DEFAULT_BACKEND_ORIGIN);
        },

        getODataServiceUri: function () {
            return getApiBaseUrl() + getServicePath() + "/";
        },

        serviceUrl: function (sSubPath) {
            const sSuffix = sSubPath ? ensureLeadingSlash(sSubPath) : "/";
            return getApiBaseUrl() + getServicePath() + sSuffix;
        },

        authUrl: function (sSubPath) {
            const sSuffix = sSubPath ? ensureLeadingSlash(sSubPath) : "";
            return getApiBaseUrl() + getAuthPath() + sSuffix;
        },

        getLogoutUrl: function () {
            const oCfg = getRuntimeOverrides();
            return getApiBaseUrl() + ensureLeadingSlash(oCfg.logoutUrl || DEFAULT_LOGOUT_URL);
        },

        isServiceUrl: function (sUrl) {
            const sVal = String(sUrl || "");
            const sPrefix = getApiBaseUrl() + getServicePath();
            return sVal === sPrefix || sVal.startsWith(sPrefix + "/") || sVal.startsWith(sPrefix + "?") || sVal.startsWith(sPrefix + "(");
        }
    };
});
