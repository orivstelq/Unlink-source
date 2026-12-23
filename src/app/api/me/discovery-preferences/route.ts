import { json, readMutation } from "@/server/auth/http";
import { communityFailure } from "@/server/community/errors";
import { changeDiscoveryPreferences, getDiscoveryPreferences } from "@/server/community/reader-preferences";

export async function GET(request: Request) {
  try { return json(await getDiscoveryPreferences(request.headers)); }
  catch (error) { return communityFailure(error); }
}
export async function POST(request: Request) {
  try { return json(await changeDiscoveryPreferences(request.headers,await readMutation(request))); }
  catch (error) { return communityFailure(error); }
}
