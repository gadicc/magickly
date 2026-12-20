import { gatewayPlans } from "../plans";

// Direct entry needs the other public layouts only after a headset click.
export const dynamic = "force-static";
export function GET() {
  return Response.json(gatewayPlans());
}
