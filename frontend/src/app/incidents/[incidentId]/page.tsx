import { IncidentDetailsPage } from "@/components/incident-workflow";

export default async function IncidentRoute({
  params,
}: {
  params: Promise<{ incidentId: string }>;
}) {
  const { incidentId } = await params;
  return <IncidentDetailsPage incidentId={incidentId} />;
}
