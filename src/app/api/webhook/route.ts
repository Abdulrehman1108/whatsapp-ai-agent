import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import OpenAI from "openai";
import fs from "fs";
import path from "path";

// Force this route to always be dynamic (never statically pre-rendered)
export const dynamic = "force-dynamic";

// ─── Lazy singletons ────────────────────────────────────────────────────────
// We initialise all clients inside a function so they are only created at
// request-time, never at build-time when env vars are absent.

function getSupabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

function getOpenAI() {
  return new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });
}

function getSystemPrompt() {
  return fs.readFileSync(
    path.join(process.cwd(), "AGENT_PROMPT.md"),
    "utf8"
  );
}

// ─── GET — Meta webhook verification ────────────────────────────────────────

export async function GET(request: Request) {
  console.log("[Webhook GET] Received verification challenge");

  const url = new URL(request.url);
  const mode      = url.searchParams.get("hub.mode");
  const token     = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    console.log("[Webhook GET] Verification successful ✅");
    return new NextResponse(challenge, { status: 200 });
  }

  console.log("[Webhook GET] Verification failed ❌ — token mismatch");
  return new NextResponse("Forbidden", { status: 403 });
}

// ─── POST — incoming WhatsApp message ───────────────────────────────────────

export async function POST(request: Request) {
  console.log("[Webhook POST] Received event from Meta");

  try {
    const body = await request.json();

    // Only handle WhatsApp Business Account webhooks
    if (body.object !== "whatsapp_business_account") {
      return new NextResponse("OK", { status: 200 });
    }

    const message = body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];

    if (!message || message.type !== "text") {
      // Non-text messages (images, stickers, etc.) — acknowledge and skip
      return new NextResponse("OK", { status: 200 });
    }

    const phoneNumber = message.from as string;
    const messageText = message.text.body as string;

    console.log(`[Webhook POST] Message from ${phoneNumber}: "${messageText}"`);

    // ── Lazy-init clients ───────────────────────────────────────────────────
    const supabaseAdmin = getSupabaseAdmin();
    const openai        = getOpenAI();
    const systemPrompt  = getSystemPrompt();

    // ── 1. Upsert conversation ──────────────────────────────────────────────
    let conversationId: string;

    const { data: existingConv, error: convSelectError } = await supabaseAdmin
      .from("conversations")
      .select("id")
      .eq("phone_number", phoneNumber)
      .single();

    if (convSelectError && convSelectError.code !== "PGRST116") {
      console.error("[Webhook POST] Supabase select conversation error:", convSelectError);
    }

    if (existingConv) {
      conversationId = existingConv.id;
      const { error: updateError } = await supabaseAdmin
        .from("conversations")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", conversationId);
      if (updateError) {
        console.error("[Webhook POST] Supabase update conversation error:", updateError);
      }
    } else {
      const { data: newConv, error: insertConvError } = await supabaseAdmin
        .from("conversations")
        .insert([{ phone_number: phoneNumber }])
        .select("id")
        .single();

      if (insertConvError || !newConv) {
        console.error("[Webhook POST] Supabase insert conversation error:", insertConvError);
        return new NextResponse("DB Error", { status: 500 });
      }
      conversationId = newConv.id;
    }

    // ── 2. Save user message ────────────────────────────────────────────────
    const { error: userMsgError } = await supabaseAdmin
      .from("messages")
      .insert([{ conversation_id: conversationId, role: "user", content: messageText }]);

    if (userMsgError) {
      console.error("[Webhook POST] Supabase insert user message error:", userMsgError);
    }

    // ── 3. Fetch conversation history (last 20 turns for context) ───────────
    const { data: history, error: historyError } = await supabaseAdmin
      .from("messages")
      .select("role, content")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(20);

    if (historyError) {
      console.error("[Webhook POST] Supabase fetch history error:", historyError);
    }

    // ── 4. Call OpenAI ──────────────────────────────────────────────────────
    const openAiMessages: { role: "system" | "user" | "assistant"; content: string }[] = [
      { role: "system", content: systemPrompt },
      ...(history || []).map((msg) => ({
        role: msg.role === "user" ? ("user" as const) : ("assistant" as const),
        content: msg.content as string,
      })),
    ];

    const completion = await openai.chat.completions.create({
      model: "gpt-4-turbo",
      messages: openAiMessages,
    });

    const aiResponseText =
      completion.choices[0]?.message?.content ||
      "Sorry, I'm having trouble right now. Please try again in a moment.";

    // ── 5. Save AI response ─────────────────────────────────────────────────
    const { error: aiMsgError } = await supabaseAdmin
      .from("messages")
      .insert([{ conversation_id: conversationId, role: "assistant", content: aiResponseText }]);

    if (aiMsgError) {
      console.error("[Webhook POST] Supabase insert AI message error:", aiMsgError);
    }

    // ── 6. Send reply via WhatsApp Cloud API ────────────────────────────────
    const waRes = await fetch(
      `https://graph.facebook.com/v18.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: phoneNumber,
          text: { body: aiResponseText },
        }),
      }
    );

    if (!waRes.ok) {
      const waError = await waRes.text();
      console.error("[Webhook POST] WhatsApp API error:", waError);
    } else {
      console.log(`[Webhook POST] Reply sent to ${phoneNumber} ✅`);
    }

    return new NextResponse("OK", { status: 200 });
  } catch (error) {
    console.error("[Webhook POST] Unhandled error:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
