/** Providers an integration can be created for. The web app reads this list from the API. */
export const integrationProviders = [
  { name: "Generic REST API", category: "Custom" },
  { name: "Stripe", category: "Payments" },
  { name: "GitHub", category: "Developer tools" },
  { name: "Slack", category: "Messaging" },
  { name: "Shopify", category: "Commerce" },
  { name: "Google Maps", category: "Location" },
] as const;

export const integrationProviderNames: string[] = integrationProviders.map(
  (provider) => provider.name,
);
