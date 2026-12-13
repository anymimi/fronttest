import {
  AbilityBuilder,
  createMongoAbility,
  subject,
  type MongoAbility,
} from "@casl/ability";

export type TenantRole = "owner" | "editor" | "viewer";

export type AppAction =
  | "read"
  | "create"
  | "update"
  | "delete"
  | "import"
  | "manage";

export interface TenantSubject {
  id: string;
}

export interface ProjectSubject {
  id?: string;
  tenantId: string;
}

export interface ProjectImportSubject {
  id?: string;
  tenantId: string;
  projectId?: string;
}

export interface BillingSubject {
  tenantId: string;
}

export type AppSubjects =
  | "Tenant"
  | "Project"
  | "ProjectImport"
  | "Billing"
  | "all"
  | (TenantSubject & { __caslSubjectType__?: "Tenant" })
  | (ProjectSubject & { __caslSubjectType__?: "Project" })
  | (ProjectImportSubject & { __caslSubjectType__?: "ProjectImport" })
  | (BillingSubject & { __caslSubjectType__?: "Billing" });

export type AppAbility = MongoAbility<[AppAction, AppSubjects]>;

export interface AuthActor {
  userId: string;
  tenantId: string;
  role: TenantRole;
  email?: string;
}

export class ForbiddenError extends Error {
  readonly statusCode = 403;
  readonly code = "FORBIDDEN";

  constructor(message: string) {
    super(message);
    this.name = "ForbiddenError";
  }
}

export function defineAbilityFor(actor: AuthActor): AppAbility {
  const { can, build } = new AbilityBuilder<AppAbility>(createMongoAbility);
  const tenantScope = { tenantId: actor.tenantId };
  const selfTenantScope = { id: actor.tenantId };

  switch (actor.role) {
    case "owner":
      can(["read", "update", "manage"], "Tenant", selfTenantScope);
      can(["read", "create", "update", "delete"], "Project", tenantScope);
      can(["read", "create", "import", "delete"], "ProjectImport", tenantScope);
      can("read", "Billing", tenantScope);
      break;

    case "editor":
      can("read", "Tenant", selfTenantScope);
      can(["read", "create", "update"], "Project", tenantScope);
      can(["read", "create", "import"], "ProjectImport", tenantScope);
      break;

    case "viewer":
      can("read", "Tenant", selfTenantScope);
      can("read", "Project", tenantScope);
      can("read", "ProjectImport", tenantScope);
      break;
  }

  return build();
}

export function asTenantSubject(tenant: TenantSubject) {
  return subject("Tenant", tenant);
}

export function asProjectSubject(project: ProjectSubject) {
  return subject("Project", project);
}

export function asProjectImportSubject(record: ProjectImportSubject) {
  return subject("ProjectImport", record);
}

export function asBillingSubject(billing: BillingSubject) {
  return subject("Billing", billing);
}

export function assertCan(
  actor: AuthActor,
  action: AppAction,
  target: AppSubjects,
): void {
  const ability = defineAbilityFor(actor);
  if (!ability.can(action, target)) {
    throw new ForbiddenError(
      `Role "${actor.role}" is not allowed to "${action}" on the requested resource.`,
    );
  }
}
