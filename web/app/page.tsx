import { requireSession } from "./_ui/session.ts";
import Dashboard from "./_ui/Dashboard.tsx";

export const dynamic = "force-dynamic";

export default async function Home() {
  await requireSession();
  return <Dashboard />;
}
