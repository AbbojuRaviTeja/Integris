export type IntegrationStatus = "Healthy" | "Degraded" | "Failing";

export type Integration = {
  name: string;
  provider: string;
  initials: string;
  accent: string;
  status: IntegrationStatus;
  successRate: string;
  latency: string;
  requests: string;
  updated: string;
};

export type Incident = {
  title: string;
  provider: string;
  severity: "Critical" | "High" | "Medium";
  status: "Investigating" | "Monitoring" | "Resolved";
  started: string;
  events: number;
};

export const integrations: Integration[] = [
  {
    name: "Stripe Payments",
    provider: "Stripe",
    initials: "S",
    accent: "stripe",
    status: "Healthy",
    successRate: "99.98%",
    latency: "184 ms",
    requests: "128.4k",
    updated: "2 min ago",
  },
  {
    name: "GitHub API",
    provider: "GitHub",
    initials: "GH",
    accent: "github",
    status: "Healthy",
    successRate: "99.94%",
    latency: "236 ms",
    requests: "84.2k",
    updated: "4 min ago",
  },
  {
    name: "Slack Notifications",
    provider: "Slack",
    initials: "sl",
    accent: "slack",
    status: "Degraded",
    successRate: "97.21%",
    latency: "1.24 s",
    requests: "42.8k",
    updated: "1 min ago",
  },
  {
    name: "Shopify Storefront",
    provider: "Shopify",
    initials: "sh",
    accent: "shopify",
    status: "Healthy",
    successRate: "99.87%",
    latency: "312 ms",
    requests: "19.6k",
    updated: "8 min ago",
  },
  {
    name: "Maps Geocoding",
    provider: "Google Maps",
    initials: "G",
    accent: "maps",
    status: "Failing",
    successRate: "82.46%",
    latency: "2.86 s",
    requests: "8.1k",
    updated: "Just now",
  },
];

export const incidents: Incident[] = [
  {
    title: "Elevated 429 responses",
    provider: "Slack Notifications",
    severity: "High",
    status: "Investigating",
    started: "12 min ago",
    events: 47,
  },
  {
    title: "Geocoding requests timing out",
    provider: "Maps Geocoding",
    severity: "Critical",
    status: "Investigating",
    started: "28 min ago",
    events: 132,
  },
  {
    title: "Intermittent provider 5xx errors",
    provider: "Shopify Storefront",
    severity: "Medium",
    status: "Monitoring",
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
