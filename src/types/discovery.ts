export const SEARCH_TYPES = ["posts", "profiles", "rooms", "companies", "fields"] as const;
export type SearchType = typeof SEARCH_TYPES[number];
export type PublicProfileDetails = {example?:boolean;archived?:boolean;affiliation?:string|null;portfolio?:Record<string,string>;id:string;username:string;displayName:string|null;bio:string|null;joinedAt:string;postCount:number};
export type OwnProfile = {id:string;username:string;displayName:string|null;bio:string|null;version:number};
export type DiscoveryResult = {id:string;type:SearchType;title:string;summary:string;url:string;createdAt:string};
