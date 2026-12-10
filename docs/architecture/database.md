# Database

PostgreSQL, defined in [schema.prisma](../../backend/prisma/schema.prisma). Only the main columns are shown.

```mermaid
erDiagram
    users ||--o{ memberships : has
    organizations ||--o{ memberships : has
    organizations ||--o{ organization_invites : sends
    users ||--o{ refresh_tokens : holds
    organizations ||--o{ refresh_tokens : scopes
    organizations ||--o{ integrations : owns
    organizations ||--o{ api_keys : owns
    organizations ||--o{ audit_logs : records
    integrations ||--o{ integration_configs : versions
    integrations ||--o{ api_endpoints : defines
    integrations |o--o{ api_keys : "may restrict"
    integrations ||--o{ api_events : receives
    integrations ||--o{ incidents : has
    incidents ||--o{ incident_events : groups
    api_events ||--o{ incident_events : "belongs to"
    incidents ||--o{ incident_status_history : tracks

    users {
        uuid id PK
        string email UK
        string password_hash
        string totp_secret "encrypted, empty if two-step is off"
        string_array recovery_code_hashes
        string name
    }
    organizations {
        uuid id PK
        string name
        string slug UK
    }
    memberships {
        uuid organization_id FK
        uuid user_id FK
        enum role "OWNER, ADMIN, DEVELOPER, VIEWER"
    }
    organization_invites {
        string email
        enum role
        string token_hash UK
        datetime expires_at
    }
    refresh_tokens {
        uuid family_id
        string token_hash UK
        datetime used_at
        datetime revoked_at
    }
    integrations {
        uuid id PK
        string name
        string provider
        enum environment
        enum status
        boolean monitoring_enabled
    }
    integration_configs {
        json config
        int version
    }
    api_endpoints {
        string method
        string endpoint
        int expected_status
    }
    api_keys {
        string key_hash UK
        string prefix
        string_array scopes
        datetime expires_at
        datetime revoked_at
        datetime rotated_at
    }
    api_events {
        string event_id "unique per organization"
        string operation
        int status_code
        int latency_ms
        string error_type
        string failure_group_key
        datetime timestamp
    }
    incidents {
        uuid id PK
        enum category
        enum severity
        enum status
        string group_key
        datetime first_seen_at
        datetime last_seen_at
    }
    incident_events {
        uuid incident_id FK
        string event_id FK
    }
    incident_status_history {
        enum from_status
        enum to_status
        uuid changed_by_id "empty when resolved automatically"
    }
    audit_logs {
        string action
        string resource_type
        datetime timestamp
    }
```

## Tenant isolation

Tenant-owned tables have an `organization_id` column and a row-level security policy. Before querying, the API sets the current organization for the transaction:

```sql
SELECT set_config('app.current_org_id', '<organization id>', true);
```

PostgreSQL then hides every other organization's rows, even if a query forgets to filter. The application connects as a separate, less privileged database user than the one that runs migrations.

A few lookups happen before the organization is known, such as finding an API key or a refresh token. Their policies allow reading only the single row whose hash the caller already holds.
