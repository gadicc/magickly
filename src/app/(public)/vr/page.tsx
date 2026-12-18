import { pageMetadata } from "@/seo/metadata";
import GatewayPage from "../../vr/GatewayPage";

export const metadata = pageMetadata("/vr");

export default function Page() {
  return <GatewayPage />;
}
