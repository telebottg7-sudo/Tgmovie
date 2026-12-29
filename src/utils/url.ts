export const getProxyUrl=(url:string)=>url&&/^https:\/\//i.test(url)?url:"";
export const cleanDisplayTitle=(title:string)=>title?title.replace(/^(?:download\b\s*[:–-]*\s*)+/i,"").trim():"";
