import { json, readMutation } from "@/server/auth/http";
import { communityFailure } from "@/server/community/errors";
import { acknowledgeReplies, getReplyState } from "@/server/community/reader-preferences";

export async function GET(request: Request, { params }: { params: Promise<{id:string}> }) {
  try {
    const ids = new URL(request.url).searchParams.getAll("reply");
    return json(await getReplyState(request.headers,(await params).id,ids));
  } catch (error) { return communityFailure(error); }
}

export async function POST(request: Request, { params }: { params: Promise<{id:string}> }) {
  try { return json(await acknowledgeReplies(request.headers,(await params).id,await readMutation(request))); }
  catch (error) { return communityFailure(error); }
}
