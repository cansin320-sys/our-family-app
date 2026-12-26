// Shared singleton Durable Object. All external attempts reserve quota first.
export class MedicalQuota {
  constructor(ctx) { this.ctx = ctx; }
  async fetch(request) {
    if (request.method !== "POST") return new Response(null, {status:405});
    const day = new Date(Date.now()+9*3600000).toISOString().slice(0,10);
    const result = await this.ctx.storage.transaction(async tx => {
      const old = await tx.get("quota");
      const count = old?.day === day ? old.count : 0;
      if (count >= 900) return {allowed:false, remaining:0};
      await tx.put("quota",{day,count:count+1});
      return {allowed:true,remaining:899-count};
    });
    return Response.json(result,{status:result.allowed?200:429});
  }
}
// Invoke only on cache misses, before each external fetch (including retries).
export async function reserveExternalCall(env) {
  const stub = env.MEDICAL_QUOTA.get(env.MEDICAL_QUOTA.idFromName("global"));
  const response = await stub.fetch("https://quota.internal/reserve",{method:"POST"});
  return response.ok;
}
