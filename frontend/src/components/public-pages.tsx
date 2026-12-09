import {
  Activity,
  ArrowRight,
  BellRing,
  ChartNoAxesCombined,
  CircleAlert,
  Clock3,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import Link from "next/link";

const features = [
  {
    icon: Activity,
    title: "Integration health at a glance",
    description: "See availability, errors, and latency across providers from one workspace.",
  },
  {
    icon: CircleAlert,
    title: "Actionable incident tracking",
    description: "Group recurring failures into incidents and follow recovery through a timeline.",
  },
  {
    icon: ChartNoAxesCombined,
    title: "Performance trends",
    description: "Compare success rate and latency over time without scanning raw logs.",
  },
  {
    icon: ShieldCheck,
    title: "Tenant-aware foundations",
    description: "A PostgreSQL schema and row-level security foundation for organization data.",
  },
  {
    icon: Workflow,
    title: "Provider-neutral design",
    description: "Start with a generic REST integration model and extend it for providers.",
  },
  {
    icon: BellRing,
    title: "Deterministic incident detection",
    description: "Ingested events are grouped into incidents using explicit, explainable rules.",
  },
];

function ProductPreview() {
  return (
    <div aria-label="Illustrative dashboard preview" className="hero-preview" role="img">
      <div className="preview-topbar">
        <span className="preview-brand">
          <Activity size={15} /> Integris overview
        </span>
        <span className="preview-live">Illustrative preview</span>
      </div>
      <div className="preview-metrics">
        <div className="preview-metric">
          <span>Integrations</span>
          <strong>05</strong>
        </div>
        <div className="preview-metric">
          <span>Healthy</span>
          <strong>03</strong>
        </div>
        <div className="preview-metric">
          <span>Incidents</span>
          <strong>02</strong>
        </div>
      </div>
      <div aria-hidden="true" className="preview-chart">
        {[39, 61, 50, 77, 59, 88, 68, 96, 73, 82, 61, 91].map((height, index) => (
          <span key={index} style={{ height: `${height}%` }} />
        ))}
      </div>
      <div className="preview-list">
        <div className="preview-row">
          <i className="preview-status preview-status-ok" />
          <span>Stripe Payments</span>
          <strong>Healthy</strong>
        </div>
        <div className="preview-row">
          <i className="preview-status preview-status-warning" />
          <span>Slack Notifications</span>
          <strong>Degraded</strong>
        </div>
        <div className="preview-row">
          <i className="preview-status preview-status-error" />
          <span>Maps Geocoding</span>
          <strong>Failing</strong>
        </div>
      </div>
    </div>
  );
}

export function LandingPage() {
  return (
    <>
      <div className="marketing-content">
        <section className="hero-section">
          <div className="hero-copy">
            <span className="hero-eyebrow">
              <Clock3 size={13} /> Know when dependencies fail
            </span>
            <h1>
              Make every API integration <span>more reliable.</span>
            </h1>
            <p>
              Integris is being built to help SaaS teams monitor third-party API health, investigate
              failures, and understand the impact on their applications.
            </p>
            <div className="hero-actions">
              <Link className="button button-primary" href="/dashboard">
                Open your workspace <ArrowRight size={15} />
              </Link>
              <Link className="button button-secondary" href="/features">
                Explore features
              </Link>
            </div>
            <p className="hero-footnote">
              Workspace workflows and telemetry-driven metrics use the backend. Send events with an
              API key to populate integration health.
            </p>
          </div>
          <ProductPreview />
        </section>
      </div>
      <div className="public-data-note">
        <CircleAlert aria-hidden="true" size={15} />
        The hero illustration is sample data. Workspace metrics are organization-scoped database
        data; provider telemetry appears after event ingestion.
      </div>
      <section className="section-wrap">
        <div className="section-title">
          <h2>One place to understand provider health</h2>
          <p>
            Designed for teams that depend on external APIs and need clear, explainable signals when
            they fail.
          </p>
        </div>
        <div className="feature-grid">
          {features.slice(0, 3).map(({ icon: Icon, title, description }) => (
            <article className="marketing-card" key={title}>
              <span className="marketing-card-icon">
                <Icon size={18} />
              </span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}

export function FeaturesPage() {
  return (
    <main className="public-page">
      <span className="hero-eyebrow">Product capabilities</span>
      <h1>Built for integration reliability</h1>
      <p className="public-page-intro">
        Manage integrations, configure monitored endpoints, ingest telemetry, and track incidents
        through an organization-scoped workspace.
      </p>
      <div className="feature-detail-grid">
        {features.map(({ icon: Icon, title, description }) => (
          <article className="marketing-card" key={title}>
            <span className="marketing-card-icon">
              <Icon size={18} />
            </span>
            <h3>{title}</h3>
            <p>{description}</p>
            <span className="feature-stage">Available</span>
          </article>
        ))}
      </div>
      <div className="public-data-note">
        <CircleAlert aria-hidden="true" size={15} />
        Integris does not poll external providers. Health metrics are derived from telemetry your
        application sends to the event ingestion API.
      </div>
    </main>
  );
}

export function PricingPage() {
  return (
    <main className="public-page">
      <span className="hero-eyebrow">Pricing</span>
      <h1>Pricing is not available yet</h1>
      <p className="public-page-intro">
        Integris is an early product foundation. There are no paid plans, subscriptions, or billing
        flows in this preview.
      </p>
      <div className="pricing-grid">
        <article className="marketing-card pricing-card">
          <span className="marketing-card-icon">
            <Activity size={18} />
          </span>
          <h3>Developer preview</h3>
          <p>
            Create an account to view the API-backed workspace summary. No paid plan or provider
            connection is created.
          </p>
          <Link className="button button-primary" href="/register">
            Create an account
          </Link>
        </article>
        <article className="marketing-card pricing-card">
          <span className="marketing-card-icon">
            <ShieldCheck size={18} />
          </span>
          <h3>Commercial plans</h3>
          <p>
            Plan limits and pricing will be published after commercial packaging and production
            operations are established.
          </p>
          <Link className="button button-secondary" href="/docs">
            Read current status
          </Link>
        </article>
      </div>
    </main>
  );
}

export function DocumentationPage() {
  return (
    <main className="public-page">
      <span className="hero-eyebrow">Documentation</span>
      <h1>Developer documentation</h1>
      <p className="public-page-intro">
        This documentation summarizes the API-backed workspace and event ingestion capabilities
        available in this release.
      </p>
      <section className="docs-section">
        <h2>Workspace dashboard</h2>
        <p>
          Register or sign in to view organization-scoped integration status, active incident
          counts, and metrics derived from recorded API events. The dashboard uses live API
          responses and shows empty telemetry states when the database has no events.
        </p>
      </section>
      <section className="docs-section">
        <h2>Currently available backend routes</h2>
        <ul>
          <li>
            <code>POST /v1/auth/register</code> — create an account and first workspace.
          </li>
          <li>
            <code>POST /v1/auth/login</code> — sign in and receive a short-lived access token.
          </li>
          <li>
            <code>GET /v1/auth/me</code> — return the authenticated user and workspace.
          </li>
          <li>
            <code>GET /v1/dashboard/summary</code> — organization-scoped dashboard counts, event
            metrics, trends, integrations, and active incidents. Accepts <code>environment</code>{" "}
            and <code>range</code>.
          </li>
          <li>
            <code>GET /v1/health</code> — API process liveness.
          </li>
          <li>
            <code>GET /v1/health/ready</code> — API and PostgreSQL readiness.
          </li>
          <li>
            <code>/docs</code> — Swagger UI.
          </li>
        </ul>
      </section>
      <section className="docs-section">
        <h2>Available API endpoints</h2>
        <p>
          The authenticated API supports integration and endpoint CRUD, organization and profile
          settings, member roles and invitations, API-key issuance and revocation, schema history,
          incident lifecycle updates, and telemetry ingestion. API keys are scoped and returned
          only once. Never send provider credentials to Integris.
        </p>
        <ul className="docs-endpoints">
          <li><code>/v1/integrations</code> — manage integrations and monitored endpoints.</li>
          <li><code>/v1/organization</code>, <code>/v1/profile</code> — manage workspace and profile settings.</li>
          <li><code>/v1/organization/members</code>, <code>/v1/organization/invitations</code> — manage access and invitations.</li>
          <li><code>/v1/api-keys</code> — issue and revoke scoped API keys.</li>
          <li><code>/v1/schema-history</code> — list integration configuration snapshots.</li>
          <li><code>/v1/incidents</code> — list, inspect, and update incident status.</li>
          <li><code>POST /v1/events/ingest</code> — submit up to 100 telemetry events per request.</li>
        </ul>
      </section>
      <section className="docs-section">
        <h2>Start the local services</h2>
        <pre>
          <code>{`docker compose up -d postgres
pnpm --filter @integris/backend dev
pnpm --filter @integris/frontend dev`}</code>
        </pre>
      </section>
    </main>
  );
}
