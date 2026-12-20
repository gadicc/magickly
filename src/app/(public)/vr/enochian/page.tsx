import GatewayPage from "@/app/vr/GatewayPage";
import { pageMetadata } from "@/seo/metadata";

export const metadata = pageMetadata("/vr/enochian");

export default function Page() {
  return <GatewayPage tablets />;
}
