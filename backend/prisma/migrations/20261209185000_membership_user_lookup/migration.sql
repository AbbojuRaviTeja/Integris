DROP POLICY organization_isolation ON memberships;

CREATE POLICY organization_isolation ON memberships
    USING (
        organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    )
    WITH CHECK (
        organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    );

CREATE POLICY membership_self_lookup ON memberships
    FOR SELECT
    USING (
        user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    );
