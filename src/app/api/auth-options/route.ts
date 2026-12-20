import { authOptions } from "@/lib/auth-options";
export function GET() {
  return Response.json(authOptions(), { headers: { "Cache-Control": "no-store" } });
}
