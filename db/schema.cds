namespace projectmanagement;

using { cuid } from '@sap/cds/common';

entity Projects {
    key ID                  : String(10);
        name                : String(100);
        budget              : Decimal(15, 2) default 0;
        estimatedBudget     : Decimal(15, 2) default 0;
        startDate           : Date;
        endDate             : Date;
        scopeModules        : String(500);
        scopeCoverage       : String(500);
        budgetedFtes        : Decimal(6, 2) default 0;
        supportShift        : String(40);
        clientBusinessShift : String(100);
        onCallSupport       : Boolean default false;
        onCallNotes         : String(200);
        ticketMapping       : LargeString;
        requiredRoles       : Composition of many ProjectRoles
                                  on requiredRoles.project = $self;
        allocations         : Association to many Allocations
                                  on allocations.project = $self;
        wbsTasks            : Association to many WBSTasks
                                  on wbsTasks.project = $self;
        tickets             : Association to many Tickets
                                  on tickets.project = $self;
}

entity Resources {
    key ID           : String(10);
        name         : String(100);
        type         : String(20);
        salary       : Decimal(15, 2) default 0;
        officeCost   : Decimal(15, 2) default 0;
        overheadCost : Decimal(15, 2) default 0;
        hourlyRate   : Decimal(15, 2) default 0;
        roles        : Composition of many ResourceRoles
                           on roles.resource = $self;
        allocations  : Association to many Allocations
                           on allocations.resource = $self;
}

entity Allocations : cuid {
    project  : Association to Projects;
    resource : Association to Resources;
    role     : String(50);
    hours    : Integer;
}

entity ProjectRoles : cuid {
    project : Association to Projects;
    role    : String(50);
    count   : Integer;
}

entity ResourceRoles : cuid {
    resource : Association to Resources;
    role     : String(50);
}

entity Templates {
    key ID     : String(50);
        name   : String(100);
        phases : Composition of many TemplatePhases
                     on phases.template = $self;
}

entity TemplatePhases : cuid {
    template : Association to Templates;
    name     : String(100);
    sequence : Integer;
    tasks    : Composition of many TemplateTasks
                   on tasks.phase = $self;
}

entity TemplateTasks : cuid {
    phase        : Association to TemplatePhases;
    name         : String(100);
    role         : String(50);
    defaultHours : Integer;
    sequence     : Integer;
}

entity WBSTasks : cuid {
    project        : Association to Projects;
    phaseName      : String(100);
    name           : String(100);
    role           : String(50);
    resource       : Association to Resources;
    reallocatedTo  : Association to Resources;
    hours          : Integer;
    startDate      : Date;
    endDate        : Date;
    status         : String(30) default 'Not Started';
    sequence       : Integer;
    predecessor_ID : String(100);
}

entity WorkLogs : cuid {
    project         : Association to Projects;
    wbs             : Association to WBSTasks;
    employee        : Association to Resources;
    date            : Date;
    hours           : Decimal(10, 2);
    isBillable      : Boolean default true;
    nonBillableType : String(100);
    description     : String(500);
}

entity Tickets : cuid {
    project      : Association to Projects;
    date         : Date;
    module       : String(100);
    ticketNo     : String(50);
    description  : String(500);
    priority     : String(20) default 'Medium';
    plannedHours : Decimal(10, 2) default 0;
    status       : String(40) default 'Open';
    resource     : Association to Resources;
    onBehalfOf   : Association to Resources;
}
