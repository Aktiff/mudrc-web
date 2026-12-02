import TipyApp from "@/components/tipy/TipyApp";
import { tipyRequestContext } from "@/lib/tipy-request";

export const dynamic = "force-dynamic";

export default function TipyHomePage({
  searchParams,
}: {
  searchParams?: { authError?: string; devLogin?: string };
}) {
  const { basePath } = tipyRequestContext();
  return (
    <TipyApp
      basePath={basePath}
      authError={searchParams?.authError ? decodeURIComponent(searchParams.authError) : null}
      preferDevLogin={searchParams?.devLogin === "1"}
    />
  );
}
