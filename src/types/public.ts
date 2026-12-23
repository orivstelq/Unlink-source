export type PublicProfile = {
  id: string;
  username: string;
  example?: boolean;
};

export type PublicRoom = {
  rules?: string;
  id: string;
  slug: string;
  name: string;
  description: string;
};

export type PublicPost = {
  example?: boolean;
  club?: string;
  format?: string;
  deadline?: string;
  relayed?: boolean;
  finished?: boolean;
  structured?: import("../lib/structured-post-policy").StructuredContent;
  attachments?: import('../lib/video-policy').PublicAttachment[];
  images?: import("../lib/media-policy").PublicImage[];
  editedAt?: string;
  interview?: import("../lib/interview-policy").InterviewExperience;
  company?: {id:string;slug:string;name:string;status:string}|null;
  likeCount: number;
  replyCount: number;
  id: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  author: PublicProfile;
  room: PublicRoom;
};

export type PublicPostCursor = Pick<PublicPost, "id" | "createdAt">;
