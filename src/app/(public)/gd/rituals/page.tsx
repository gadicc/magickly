import { pageMetadata } from "@/seo/metadata";
import RitualsPage from "../../../gd/rituals/RitualsPage";

export const metadata = pageMetadata("/gd/rituals");

export default async function Rituals({
  searchParams,
}: PageProps<"/gd/rituals">) {
  return <RitualsPage searchParams={searchParams} />;
}
