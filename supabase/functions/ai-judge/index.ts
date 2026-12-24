// Supabase Edge Function: ai-judge (Powered by Groq with 3-model fallback)
// Deploy to your Supabase project (fgpufbrdtweghywootsg)
// Secret required: GROQ_API_KEY (Dashboard -> Edge Functions -> Secrets)
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MODELS = ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "llama-3.1-8b-instant"];

async function askGroq(apiKey: string, model: string, prompt: string, temperature: number) {
  const payload: Record<string, unknown> = {
    model,
    temperature,
    max_tokens: 700,
    messages: [
      { role: "system", content: "أنت حكم ألعاب ذكي ودقيق باللهجة المصرية. التزم بصيغة JSON المطلوبة فقط بدون أي شرح إضافي." },
      { role: "user", content: prompt },
    ],
  };
  const res = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    return { ok: false, status: res.status, text: "", error: errText.slice(0, 300) };
  }
  const data = await res.json();
  const text = String(data?.choices?.[0]?.message?.content || "").trim();
  return { ok: Boolean(text), status: 200, text, error: text ? "" : "empty_content" };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const apiKey = Deno.env.get("GROQ_API_KEY");
  if (!apiKey) {
    return new Response(JSON.stringify({ error: "Missing GROQ_API_KEY secret on server" }), {
      status: 500,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  try {
    const body = await req.json();
    const prompt = String(body?.prompt || "").trim();
    const rawTemp = typeof body?.temperature === "number" ? body.temperature : 0.3;
    const temperature = Math.max(0.05, Math.min(1.2, rawTemp));
    if (!prompt || prompt.length > 8000) {
      return new Response(JSON.stringify({ error: "Invalid prompt length" }), {
        status: 400,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }

    let lastErr = "";
    for (const model of MODELS) {
      const r = await askGroq(apiKey, model, prompt, temperature);
      if (r.ok && r.text) {
        return new Response(JSON.stringify({ text: r.text, model }), {
          status: 200,
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        });
      }
      lastErr = `${model}:${r.status}:${r.error}`;
    }

    return new Response(JSON.stringify({ error: "Upstream Groq error", detail: lastErr.slice(0, 400) }), {
      status: 502,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
});
