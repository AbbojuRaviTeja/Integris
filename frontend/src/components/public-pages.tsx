import { ArrowRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import overview from "./overview-screenshot.png";

const example = `const integris = new IntegrisClient({
  apiKey: process.env.INTEGRIS_API_KEY,
  baseUrl: "http://localhost:3001",
  integrationId: process.env.INTEGRIS_INTEGRATION_ID,
  environment: "PRODUCTION",
});

// Wrap a call you already make.
const response = await integris.monitor(
  { operation: "create-charge", method: "POST", endpoint: "/v1/charges" },
  () => fetch("https://api.stripe.com/v1/charges", options),
);`;

export function LandingPage() {
  return (
    <main className="landing">
      <section className="landing-intro">
        <h1>Know when an API you depend on starts failing.</h1>
        <p>
          Integris watches the calls your app makes to payments, email, maps and other services, and
          tells you which one is broken.
        </p>
        <div className="landing-actions">
          <Link className="button button-primary" href="/register">
            Create an account <ArrowRight size={16} />
          </Link>
          <Link className="button button-secondary" href="/login">
            Sign in
          </Link>
        </div>
      </section>

      <figure className="landing-shot">
        <Image
          alt="The Integris overview: a warning that Payments is failing, three totals, and a list of integrations with their status"
          priority
          src={overview}
        />
        <figcaption>The overview, shown with test data.</figcaption>
      </figure>

      <section className="landing-code">
        <div>
          <h2>Connect it in a few lines</h2>
          <p>
            Wrap the calls you want watched. Only the status, timing and path are sent, never request
            or response contents.
          </p>
          <Link className="text-link" href="/docs">
            Full instructions <ArrowRight size={14} />
          </Link>
        </div>
        <pre>
          <code>{example}</code>
        </pre>
      </section>
    </main>
  );
}

export function DocumentationPage() {
  return (
    <main className="public-page">
      <h1>Connect your app</h1>
      <p className="public-page-intro">Three steps, then your calls show up on the overview.</p>

      <section className="docs-section">
        <h2>1. Add an integration</h2>
        <p>
          Sign in, choose <strong>Integrations</strong>, then <strong>Add integration</strong>. Open
          it and copy its <strong>Integration ID</strong> from the Settings tab.
        </p>
      </section>

      <section className="docs-section">
        <h2>2. Create an API key</h2>
        <p>
          Under <strong>Settings → API keys</strong>, create a key that can send calls. It is shown
          once.
        </p>
      </section>

      <section className="docs-section">
        <h2>3. Send your calls</h2>
        <p>With Node.js, use the SDK in this repository (packages/sdk-node):</p>
        <pre>
          <code>{`const { IntegrisClient } = require("@integris/sdk-node");

${example}`}</code>
        </pre>
        <p>From any other language, post up to 100 calls at a time:</p>
        <pre>
          <code>{`curl -X POST http://localhost:3001/v1/events/ingest \\
  -H "Authorization: Bearer $INTEGRIS_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"events":[{
    "eventId": "evt-1",
    "integrationId": "YOUR-INTEGRATION-ID",
    "environment": "PRODUCTION",
    "operation": "create-charge",
    "statusCode": 502,
    "latencyMs": 840
  }]}'`}</code>
        </pre>
      </section>

      <section className="docs-section">
        <h2>All API routes</h2>
        <p>
          The running API lists every route at{" "}
          <a className="text-link" href="http://localhost:3001/docs">
            localhost:3001/docs
          </a>
          .
        </p>
      </section>
    </main>
  );
}
