export type ApiKeyPrincipal = {
  id: string;
  organizationId: string;
  integrationId: string | null;
  scopes: string[];
};
