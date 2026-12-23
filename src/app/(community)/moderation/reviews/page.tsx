import { moderatorHeaders } from "../access";
import { currentPublicProfile } from "@/server/auth/identity";
import { PrivateReview } from "../../private-review";
export default async function ReviewModeration() {
  const owner = (await currentPublicProfile(await moderatorHeaders()))!;
  return <PrivateReview owner={owner.id} moderate />;
}
