BEGIN;

DO $$
DECLARE
    organization_a UUID := gen_random_uuid();
    organization_b UUID := gen_random_uuid();
    user_a UUID := gen_random_uuid();
    user_b UUID := gen_random_uuid();
    visible_rows BIGINT;
BEGIN
    INSERT INTO users (id, email, password_hash, name, created_at, updated_at)
    VALUES
        (user_a, user_a::TEXT || '@example.test', 'test-hash', 'Tenant A User', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
        (user_b, user_b::TEXT || '@example.test', 'test-hash', 'Tenant B User', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

    PERFORM set_config('app.current_org_id', organization_a::TEXT, true);
    INSERT INTO organizations (id, name, slug, updated_at)
    VALUES (organization_a, 'Tenant A', organization_a::TEXT, CURRENT_TIMESTAMP);

    PERFORM set_config('app.current_org_id', organization_b::TEXT, true);
    INSERT INTO organizations (id, name, slug, updated_at)
    VALUES (organization_b, 'Tenant B', organization_b::TEXT, CURRENT_TIMESTAMP);

    PERFORM set_config('app.current_org_id', organization_a::TEXT, true);
    INSERT INTO memberships (id, organization_id, user_id, role, created_at)
    VALUES (gen_random_uuid(), organization_a, user_a, 'OWNER', CURRENT_TIMESTAMP);

    PERFORM set_config('app.current_org_id', organization_b::TEXT, true);
    INSERT INTO memberships (id, organization_id, user_id, role, created_at)
    VALUES (gen_random_uuid(), organization_b, user_b, 'OWNER', CURRENT_TIMESTAMP);

    PERFORM set_config('app.current_org_id', '', true);
    PERFORM set_config('app.current_user_id', user_a::TEXT, true);
    SELECT count(*) INTO visible_rows FROM memberships;
    IF visible_rows <> 1 THEN
        RAISE EXCEPTION 'A user should see only their own membership; saw %', visible_rows;
    END IF;

    PERFORM set_config('app.current_org_id', organization_a::TEXT, true);
    INSERT INTO integrations (
        id,
        organization_id,
        name,
        provider,
        environment,
        status,
        monitoring_enabled,
        created_at,
        updated_at
    )
    VALUES (
        gen_random_uuid(),
        organization_a,
        'Tenant A integration',
        'generic',
        'DEVELOPMENT',
        'HEALTHY',
        true,
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
    );

    SELECT count(*) INTO visible_rows FROM integrations;
    IF visible_rows <> 1 THEN
        RAISE EXCEPTION 'Tenant A should see one integration; saw %', visible_rows;
    END IF;

    PERFORM set_config('app.current_org_id', organization_b::TEXT, true);
    SELECT count(*) INTO visible_rows FROM integrations;
    IF visible_rows <> 0 THEN
        RAISE EXCEPTION 'Tenant B must not see Tenant A integrations; saw %', visible_rows;
    END IF;
END
$$;

ROLLBACK;
