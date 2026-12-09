import { IntegrationDetailsPage } from "@/components/integration-workflow";

export default async function IntegrationRoute({
  params,
}: {
  params: Promise<{ integrationId: string }>;
}) {
  const { integrationId } = await params;
  return <IntegrationDetailsPage integrationId={integrationId} />;
}
