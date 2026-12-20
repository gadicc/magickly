import { pageMetadata } from "@/seo/metadata";
import { PortalPage } from "../../vr/GatewayPage";

export const metadata = pageMetadata("/vr");

export default function Page() {
  return <PortalPage />;
}
