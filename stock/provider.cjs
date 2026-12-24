"use strict";
const {URL}=require("node:url");
// Server-side provider contract. Credentials remain in the server environment.
function createProvider({baseUrl,token,fetchImpl=globalThis.fetch}){
 const base=new URL(baseUrl);if(base.protocol!=="https:"&&!(base.protocol==="http:"&&["localhost","127.0.0.1"].includes(base.hostname)))throw Error("secure provider URL required");
 async function get(path,params){const url=new URL(path,base);for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);const response=await fetchImpl(url,{headers:token?{Authorization:"Bearer "+token}:{},redirect:"error",signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error("provider HTTP "+response.status);return response.json()}
 return {list:asOf=>get("/market/list",{asOf}),history:(item,asOf)=>get("/market/history",{id:item.id,asOf}),quote:id=>get("/market/quote",{id}),trades:(id,since)=>get("/market/trades",{id,since}),news:(id,asOf)=>get("/research/news",{id,asOf})};
}
module.exports={createProvider};
