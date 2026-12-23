import { PostInputError } from "./post-policy";
export function publicSearchText(value:string) {
 const q=value.trim().replace(/\s+/gu," ");
 if(!q.isWellFormed()||q.includes("\0")||[...q].length>80)throw new PostInputError("Use a search of at most 80 characters.");
 const terms=q.match(/[\p{L}\p{M}\p{N}_]+/gu)??[];
 if(q&&(terms.length>8||terms.join("").length<2))throw new PostInputError("Use 2 or more searchable characters and at most eight terms.");
 // PostgreSQL indexes dotted identifiers as a single host token.
 const tokens=q.match(/[\p{L}\p{M}\p{N}_]+(?:\.[\p{L}\p{M}\p{N}_]+)*/gu)??[];
 return {q,tsquery:tokens.map(term=>{
   const part=term.split(".").map(word=>`'${word}'${[...word].length>=2?':*':''}`).join(" & ");
   return term.includes(".")?`('${term}':* | (${part}))`:part;
 }).join(" & ")};
}
