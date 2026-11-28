import { redirect } from "next/navigation";
import { LANDING_PATH } from "@/lib/constants";

// The proxy sends signed-out visitors to /login; the dashboard page re-checks the session on the server.
export default function Home() {
  redirect(LANDING_PATH);
}
