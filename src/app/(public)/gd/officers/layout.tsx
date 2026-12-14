import Officers from "@/app/gd/officers/Officers";
// Keep the viewer mounted as Next swaps each officer's head and breadcrumbs.
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Officers />
    </>
  );
}
