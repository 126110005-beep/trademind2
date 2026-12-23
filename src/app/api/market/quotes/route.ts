import { getQuotes } from "@/lib/market/service";

export async function GET() {
  return Response.json(await getQuotes());
}
