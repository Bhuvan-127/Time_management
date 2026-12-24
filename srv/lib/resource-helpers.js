'use strict';

const EXCEL_MONTHS = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
};

const VALID_GRADES = new Set(['Consultant', 'Senior Consultant', 'Lead', 'Manager']);

function parseExcelOrTextDate(raw) {
    if (raw === undefined || raw === null) return null;
    if (raw instanceof Date) {
        return Number.isNaN(raw.getTime()) ? null : raw.toISOString().slice(0, 10);
    }
    const s = String(raw).trim();
    if (!s || /^null$/i.test(s) || s === '-') return null;

    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
        return s.slice(0, 10);
    }

    // Excel 1900 serial date (numeric value e.g. 44151 or 46015)
    if (/^\d{4,6}(\.\d+)?$/.test(s)) {
        const serial = Math.floor(Number(s));
        if (serial > 20000 && serial < 90000) {
            const utcMs = Date.UTC(1899, 11, 30) + serial * 86400000;
            return new Date(utcMs).toISOString().slice(0, 10);
        }
    }

    // DD-MMM-YYYY or D-MMM-YYYY (e.g. 08-Sep-2025)
    const dMonY = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[-\s/](\d{4})$/);
    if (dMonY) {
        const mon = EXCEL_MONTHS[dMonY[2].toLowerCase()];
        if (mon) {
            return `${dMonY[3]}-${mon}-${dMonY[1].padStart(2, '0')}`;
        }
    }

    // DD/MM/YYYY
    const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmy) {
        return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    }

    const parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString().slice(0, 10);
    }
    return null;
}

function parseCurrencyNumber(raw) {
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
    const cleaned = String(raw).replace(/[$,\s]/g, '').trim();
    if (!cleaned || /^null$/i.test(cleaned)) return undefined;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : undefined;
}

function normalizeEmplContrAndType(rawEmplContr, rawType) {
    const ec = String(rawEmplContr || '').trim().toUpperCase();
    const tp = String(rawType || '').trim().toLowerCase();

    if (ec === 'CWR' || ec === 'CONTR' || ec === 'CONTRACT' || tp === 'contract' || tp === 'cwr') {
        return { emplContr: 'CWR', type: 'Contract' };
    }
    if (ec === 'EMP' || ec === 'FTE' || tp === 'full time' || tp === 'emp') {
        return { emplContr: 'EMP', type: 'Full Time' };
    }
    return { emplContr: 'EMP', type: 'Full Time' };
}

function inferGradeFromJobTitle(jobTitle, explicitGrade) {
    if (explicitGrade && VALID_GRADES.has(String(explicitGrade).trim())) {
        return String(explicitGrade).trim();
    }
    const jt = String(jobTitle || '').toLowerCase();
    if (!jt) return 'Consultant';
    if (jt.includes('lead') || jt.includes('prin') || jt.includes('architect')) return 'Lead';
    if (jt.includes('mgr') || jt.includes('manager') || jt.includes('head') || jt.includes('dir')) return 'Manager';
    if (jt.includes('sr') || jt.includes('senior')) return 'Senior Consultant';
    return 'Consultant';
}

function pickRowValue(row, aliases) {
    if (!row || typeof row !== 'object') return undefined;
    const keys = Object.keys(row);
    for (const alias of aliases) {
        if (Object.prototype.hasOwnProperty.call(row, alias) && row[alias] !== undefined) {
            return row[alias];
        }
        const target = String(alias).toLowerCase().replace(/[\s_-]+/g, '');
        const matchKey = keys.find((k) => String(k).toLowerCase().replace(/[\s_-]+/g, '') === target);
        if (matchKey !== undefined && row[matchKey] !== undefined) {
            return row[matchKey];
        }
    }
    return undefined;
}

function normalizeNameKey(name) {
    return String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

async function normalizeAndEnrichResourceData(data, existing, { Resources, Departments } = {}) {
    if (!data || typeof data !== 'object') return;

    // Never persist End Date on Resources per business requirement
    if (Object.prototype.hasOwnProperty.call(data, 'endDate')) {
        delete data.endDate;
    }

    if (typeof data.name === 'string') {
        data.name = data.name.replace(/\s+/g, ' ').trim();
    }
    if (typeof data.supervisorName === 'string') {
        data.supervisorName = data.supervisorName.replace(/\s+/g, ' ').trim();
    }
    if (typeof data.contactNumber === 'string') {
        data.contactNumber = data.contactNumber.trim();
    }
    if (typeof data.location === 'string') {
        data.location = data.location.trim();
    }
    if (typeof data.jobId === 'string') {
        data.jobId = data.jobId.trim();
    }
    if (typeof data.jobTitle === 'string') {
        data.jobTitle = data.jobTitle.replace(/\s+/g, ' ').trim();
    }

    if (data.dateOfJoining !== undefined) {
        const parsedJoin = parseExcelOrTextDate(data.dateOfJoining);
        data.dateOfJoining = parsedJoin || null;
    }

    // Sync EMPLID <-> ID cleanly
    const effId = data.ID !== undefined ? String(data.ID).trim() : (existing && existing.ID);
    const effEmplId = data.emplId !== undefined ? String(data.emplId).trim() : (existing && existing.emplId);
    if (!effId && effEmplId) {
        data.ID = effEmplId.slice(0, 10);
    }
    if (data.emplId === undefined && !existing && data.ID) {
        data.emplId = String(data.ID).trim();
    } else if (typeof data.emplId === 'string') {
        data.emplId = data.emplId.trim();
    }

    // Sync Empl/Contr (EMP/CWR) <-> type (Full Time/Contract)
    if (data.emplContr !== undefined || data.type !== undefined || !existing) {
        const rawEc = data.emplContr !== undefined ? data.emplContr : (existing && existing.emplContr);
        const rawType = data.type !== undefined ? data.type : (existing && existing.type);
        const norm = normalizeEmplContrAndType(rawEc, rawType);
        data.emplContr = norm.emplContr;
        data.type = norm.type;
    }

    const effType = data.type !== undefined ? data.type : (existing && existing.type);
    if (effType === 'Contract') {
        data.officeCost = 0;
        data.overheadCost = 0;
    }

    // Sync grade from jobTitle when grade was omitted or defaulted
    const effJobTitle = data.jobTitle !== undefined ? data.jobTitle : (existing && existing.jobTitle);
    if (!data.grade && effJobTitle && !existing) {
        data.grade = inferGradeFromJobTitle(effJobTitle);
    } else if (data.jobTitle !== undefined && data.grade === undefined && existing && (!existing.grade || existing.grade === 'Consultant')) {
        data.grade = inferGradeFromJobTitle(effJobTitle);
    }

    // Sync Department ID / Name <-> homeDepartment_ID
    if (Departments) {
        if (data.homeDepartment_ID) {
            const dept = await SELECT.one.from(Departments).where({ ID: data.homeDepartment_ID });
            if (dept) {
                if (data.deptId === undefined) data.deptId = dept.ID;
                if (data.deptName === undefined) data.deptName = dept.name;
            }
        } else if (data.deptId) {
            const cleanDeptId = String(data.deptId).trim();
            const dept = await SELECT.one.from(Departments).where({ ID: cleanDeptId });
            if (dept) {
                data.homeDepartment_ID = dept.ID;
                if (data.deptName === undefined) data.deptName = dept.name;
            }
        }
    }

    // Sync manager_ID <-> supervisorName
    if (Resources) {
        if (data.manager_ID && data.supervisorName === undefined) {
            const mgr = await SELECT.one.from(Resources).columns('name').where({ ID: data.manager_ID });
            if (mgr && mgr.name) data.supervisorName = mgr.name;
        } else if (data.supervisorName && !data.manager_ID && data.manager_ID !== null) {
            const targetKey = normalizeNameKey(data.supervisorName);
            if (targetKey) {
                const allRes = await SELECT.from(Resources).columns('ID', 'name');
                const matched = allRes.find((r) => normalizeNameKey(r.name) === targetKey);
                if (matched) data.manager_ID = matched.ID;
            }
        }
    }

    // Sync FLC <-> hourlyRate, falling back to (salary + officeCost + overheadCost) / 2080
    const flcProvided = data.flc !== undefined && data.flc !== null;
    const rateProvided = data.hourlyRate !== undefined && data.hourlyRate !== null;

    if (flcProvided) {
        const parsedFlc = parseCurrencyNumber(data.flc);
        data.flc = parsedFlc !== undefined ? parsedFlc : 0;
        if (!rateProvided) {
            data.hourlyRate = data.flc;
        }
    }
    if (rateProvided) {
        const parsedRate = parseCurrencyNumber(data.hourlyRate);
        data.hourlyRate = parsedRate !== undefined ? parsedRate : 0;
        if (!flcProvided) {
            data.flc = data.hourlyRate;
        }
    }
    if (!flcProvided && !rateProvided) {
        const salary = Number(data.salary !== undefined ? data.salary : (existing && existing.salary) || 0);
        const officeCost = Number(data.officeCost !== undefined ? data.officeCost : (existing && existing.officeCost) || 0);
        const overheadCost = Number(data.overheadCost !== undefined ? data.overheadCost : (existing && existing.overheadCost) || 0);
        const total = salary + officeCost + overheadCost;
        if (total > 0 || !existing) {
            const calc = total > 0 ? Math.round(total / 2080) : 0;
            data.hourlyRate = calc;
            data.flc = calc;
        }
    }
}

module.exports = {
    parseExcelOrTextDate,
    parseCurrencyNumber,
    normalizeEmplContrAndType,
    inferGradeFromJobTitle,
    pickRowValue,
    normalizeNameKey,
    normalizeAndEnrichResourceData
};
