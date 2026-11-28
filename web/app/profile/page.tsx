import { requireSession } from "../_ui/session.ts";
import ProfileEditor from "../_ui/ProfileEditor.tsx";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  await requireSession();
  return <ProfileEditor />;
}
