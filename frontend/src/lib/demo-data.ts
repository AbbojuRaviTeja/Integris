export type Environment = "Development" | "Staging" | "Production";

export type IntegrationStatus = "Healthy" | "Degraded" | "Failing" | "Pending setup" | "Disabled";

export type IntegrationEndpoint = {
  id: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  expectedStatus: number;
  enabled: boolean;
};

export type Integration = {
  id: string;
  name: string;
  provider: string;
  initials: string;
  accent: string;
  status: IntegrationStatus;
  environment: Environment;
  monitoringEnabled: boolean;
  successRate: string;
  latency: string;
  requests: string;
  updated: string;
  endpoints: IntegrationEndpoint[];
};

export type IncidentStatus = "Investigating" | "Monitoring" | "Resolved";

export type Incident = {
  id: string;
  integrationId: string;
  title: string;
  provider: string;
  severity: "Critical" | "High" | "Medium";
  status: IncidentStatus;
  category: string;
  environment: Environment;
  description: string;
  started: string;
  events: number;
  statusHistory?: Array<{ status: IncidentStatus; changedAt: string }> | undefined;
};

export const integrations: Integration[] = [
  {
    id: "stripe-payments",
    name: "Stripe Payments",
    provider: "Stripe",
    initials: "S",
    accent: "stripe",
    status: "Healthy",
    environment: "Production",
    monitoringEnabled: true,
    successRate: "99.98%",
    latency: "184 ms",
    requests: "128.4k",
    updated: "2 min ago",
    endpoints: [
      { id: "stripe-1", method: "POST", path: "/v1/payment_intents", expectedStatus: 200, enabled: true },
      { id: "stripe-2", method: "GET", path: "/v1/customers", expectedStatus: 200, enabled: true },
    ],
  },
  {
    id: "github-api",
    name: "GitHub API",
    provider: "GitHub",
    initials: "GH",
    accent: "github",
    status: "Healthy",
    environment: "Production",
    monitoringEnabled: true,
    successRate: "99.94%",
    latency: "236 ms",
    requests: "84.2k",
    updated: "4 min ago",
    endpoints: [
      { id: "github-1", method: "GET", path: "/repos/{owner}/{repo}", expectedStatus: 200, enabled: true },
    ],
  },
  {
    id: "slack-notifications",
    name: "Slack Notifications",
    provider: "Slack",
    initials: "sl",
    accent: "slack",
    status: "Degraded",
    environment: "Production",
    monitoringEnabled: true,
    successRate: "97.21%",
    latency: "1.24 s",
    requests: "42.8k",
    updated: "1 min ago",
    endpoints: [
      { id: "slack-1", method: "POST", path: "/api/chat.postMessage", expectedStatus: 200, enabled: true },
    ],
  },
  {
    id: "shopify-storefront",
    name: "Shopify Storefront",
    provider: "Shopify",
    initials: "sh",
    accent: "shopify",
    status: "Healthy",
    environment: "Staging",
    monitoringEnabled: true,
    successRate: "99.87%",
    latency: "312 ms",
    requests: "19.6k",
    updated: "8 min ago",
    endpoints: [
      { id: "shopify-1", method: "GET", path: "/admin/api/orders.json", expectedStatus: 200, enabled: true },
    ],
  },
  {
    id: "maps-geocoding",
    name: "Maps Geocoding",
    provider: "Google Maps",
    initials: "G",
    accent: "maps",
    status: "Failing",
    environment: "Production",
    monitoringEnabled: true,
    successRate: "82.46%",
    latency: "2.86 s",
    requests: "8.1k",
    updated: "Just now",
    endpoints: [
      { id: "maps-1", method: "GET", path: "/maps/api/geocode/json", expectedStatus: 200, enabled: true },
    ],
  },
];

export const incidents: Incident[] = [
  {
    id: "incident-slack-429",
    integrationId: "slack-notifications",
    title: "Elevated 429 responses",
    provider: "Slack Notifications",
    severity: "High",
    status: "Investigating",
    category: "Rate limit",
    environment: "Production",
    description: "The provider is returning more rate-limit responses than the configured baseline.",
    started: "12 min ago",
    events: 47,
  },
  {
    id: "incident-maps-timeout",
    integrationId: "maps-geocoding",
    title: "Geocoding requests timing out",
    provider: "Maps Geocoding",
    severity: "Critical",
    status: "Investigating",
    category: "Timeout",
    environment: "Production",
    description: "Geocoding requests are exceeding the expected response-time threshold.",
    started: "28 min ago",
    events: 132,
  },
  {
    id: "incident-shopify-5xx",
    integrationId: "shopify-storefront",
    title: "Intermittent provider 5xx errors",
    provider: "Shopify Storefront",
    severity: "Medium",
    status: "Monitoring",
    category: "Provider server error",
    environment: "Staging",
    description: "The provider is returning intermittent server errors. Recovery is being monitored.",
    started: "2 hours ago",
    events: 16,
  },
];

export const requestTrends = {
  "24h": [
    { time: "00:00", success: 76, errors: 9 },
    { time: "03:00", success: 66, errors: 7 },
    { time: "06:00", success: 82, errors: 8 },
    { time: "09:00", success: 72, errors: 11 },
    { time: "12:00", success: 91, errors: 9 },
    { time: "15:00", success: 79, errors: 14 },
    { time: "18:00", success: 95, errors: 11 },
    { time: "21:00", success: 84, errors: 8 },
  ],
  "7d": [
    { time: "Mon", success: 65, errors: 8 },
    { time: "Tue", success: 79, errors: 11 },
    { time: "Wed", success: 72, errors: 10 },
    { time: "Thu", success: 89, errors: 9 },
    { time: "Fri", success: 82, errors: 15 },
    { time: "Sat", success: 94, errors: 8 },
    { time: "Sun", success: 87, errors: 7 },
  ],
  "30d": [
    { time: "Nov 10", success: 61, errors: 13 },
    { time: "Nov 14", success: 76, errors: 9 },
    { time: "Nov 18", success: 69, errors: 11 },
    { time: "Nov 22", success: 84, errors: 10 },
    { time: "Nov 26", success: 73, errors: 16 },
    { time: "Nov 30", success: 91, errors: 8 },
    { time: "Dec 04", success: 86, errors: 9 },
    { time: "Dec 08", success: 95, errors: 7 },
  ],
};

export type TrendRange = keyof typeof requestTrends;
