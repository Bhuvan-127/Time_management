using { projectmanagement as db } from '../db/schema';

service ProjectManagerService @(path: '/browse') {

    @cds.redirection.target
    entity Projects       as projection on db.Projects;
    entity Resources      as projection on db.Resources;
    entity Allocations    as projection on db.Allocations;
    entity ProjectRoles   as projection on db.ProjectRoles;
    entity ResourceRoles  as projection on db.ResourceRoles;
    entity Templates      as projection on db.Templates;
    entity TemplatePhases as projection on db.TemplatePhases;
    entity TemplateTasks  as projection on db.TemplateTasks;
    entity WBSTasks       as projection on db.WBSTasks;
    @cds.redirection.target
    entity WorkLogs       as projection on db.WorkLogs;
    entity Tickets        as projection on db.Tickets;

    @readonly
    entity EDiaryView as
        select from db.WorkLogs {
            key ID,
                date,
                hours,
                isBillable,
                nonBillableType,
                description,
                employee.ID                              as employeeId   : String(10),
                employee.name                            as employeeName : String(100),
                wbs.ID                                   as wbsId        : UUID,
                wbs.name                                 as taskName     : String(100),
                wbs.phaseName                            as phaseName    : String(100),
                coalesce(wbs.project.ID, project.ID)     as projectId    : String(10),
                coalesce(wbs.project.name, project.name) as projectName  : String(100)
        };

    @readonly
    entity Analytics_Cost_Consumption as
        select from db.Projects {
            key ID                                                                    as projectId     : String(10),
                name                                                                  as projectName   : String(100),
                budget                                                                as projectBudget : Decimal(15, 2),
                @Core.Computed
                coalesce(sum(allocations.hours * allocations.resource.hourlyRate), 0) as consumedCost  : Decimal(15, 2)
        }
        group by
            ID,
            name,
            budget;
}
