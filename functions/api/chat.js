export async function onRequestPost(context) {
  const { request, env } = context;
  try {
    const body = await request.json();
    const { system, messages } = body;
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return jsonResponse({ text: "Invalid request.", fallback: true }, 400);
    }
    const safeMessages = messages.slice(-20).map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || "").slice(0, 4000),
    }));
    const safeSystem = system ? String(system).slice(0, 4000) : "";

    // 1) Groq (current production model; llama-3.3-70b-versatile shut down 2026-08-16)
    const groqKeys = [env.GROQ_API_KEY, env.GROQ_API_KEY2, env.GROQ_API_KEY3].filter(Boolean);
    for (const key of groqKeys) {
      try {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model: "openai/gpt-oss-120b",
            messages: [
              ...(safeSystem ? [{ role: "system", content: safeSystem }] : []),
              ...safeMessages,
            ],
            max_tokens: 800,
            temperature: 0.8,
          }),
        });
        if (!res.ok) { console.log("Groq error status:", res.status); continue; }
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content;
        if (text) return jsonResponse({ text });
      } catch (e) { console.log("Groq network error"); continue; }
    }

    // 2) Gemini fallback (gemini-1.5-flash shut down 2025-09-29)
    const geminiKey = env.GEMINI_API_KEY || env["Gemini API Key"];
    if (geminiKey) {
      try {
        const res = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
            body: JSON.stringify({
              ...(safeSystem ? { system_instruction: { parts: [{ text: safeSystem }] } } : {}),
              contents: safeMessages.map((m) => ({
                role: m.role === "assistant" ? "model" : "user",
                parts: [{ text: m.content }],
              })),
              generationConfig: { maxOutputTokens: 800, temperature: 0.8 },
            }),
          }
        );
        if (!res.ok) { console.log("Gemini error status:", res.status); }
        else {
          const data = await res.json();
          const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("");
          if (text) return jsonResponse({ text });
        }
      } catch (e) { console.log("Gemini network error"); }
    }

    // 3) Sab fail — frontend ko fallback flag do, taaki retry button dikhe
    return jsonResponse({
      text: "I'm having trouble connecting right now. Please try again in a moment.",
      fallback: true,
    });
  } catch {
    return jsonResponse({
      text: "I'm having trouble connecting right now. Please try again in a moment.",
      fallback: true,
    });
  }
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
