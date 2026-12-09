import { SetMetadata } from "@nestjs/common";

export const apiKeyScopesMetadata = "integris:api-key-scopes";

export const RequireApiKeyScopes = (...scopes: string[]) =>
  SetMetadata(apiKeyScopesMetadata, scopes);
