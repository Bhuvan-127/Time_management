# Project Management CAPM Backend (`project-mng-capm`)

SAP Cloud Application Programming Model (CAP) OData V4 backend built for the dedicated SAPUI5 frontend in `../project-management-ui`.

## Project Structure

- `db/schema.cds` — Domain entities (`Projects`, `Resources`, `Allocations`, `ProjectRoles`, `ResourceRoles`, `Templates`, `TemplatePhases`, `TemplateTasks`, `WBSTasks`, `WorkLogs`, `Tickets`)
- `db/data/` — Initial CSV seed data for SQLite
- `srv/service.cds` — `ProjectManagerService` exposed at `/browse` (including `EDiaryView` and `Analytics_Cost_Consumption`)
- `srv/service.js` — Business validations, hourly rate defaults, `WorkLogs` project enrichment, and cascading cleanups
- `srv/server.js` — Serves `../project-management-ui/webapp` live at `/project-management-ui/webapp` (falling back to `app/project-management-ui/webapp`) and enables CORS for local UI tooling
- `test/odata-contract.test.js` — Automated OData V4 & UI serving contract tests

## Running Locally

```bash
# Deploy schema & seed data to db.sqlite (already initialized)
npm run deploy

# Start CAPM server (serves OData V4 at /browse and UI at /project-management-ui/webapp/index.html)
npm start
# or with live reload:
npm run watch
```

Open `http://localhost:4004/project-management-ui/webapp/index.html` (or `http://localhost:4004/` for the CAP launchpad).

## Testing

```bash
npm test
```
