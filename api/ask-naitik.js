export const config = { maxDuration: 60 };

import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

function verifyAdminPass(candidate, expected) {
  if (!candidate || !expected) return false;
  const a = Buffer.from(String(candidate));
  const b = Buffer.from(String(expected));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW = 3 * 60 * 60 * 1000; // 3 hours
const BAN_DURATION = 24 * 60 * 60 * 1000; // 24 hours

// Helper for webhooks with timeout so a slow webhook never stalls the stream
async function notifyDiscord(msg) {
  if (!process.env.DISCORD_WEBHOOK_URL) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    await fetch(process.env.DISCORD_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: String(msg).substring(0, 1950),
        allowed_mentions: { parse: [] }
      }),
      signal: controller.signal
    });
  } catch (e) {
    console.error("Webhook error:", e);
  } finally {
    clearTimeout(timeout);
  }
}

let supabase = null;
if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
  supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function isOriginAllowed(origin) {
  if (!origin) return true;
  const cleanOrigin = origin.replace(/\/$/, '');
  if (cleanOrigin === 'https://na1t1k.vercel.app') return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(cleanOrigin)) return true;
  if (/^https:\/\/ais-(dev|pre)-5k22rnmiwf6qnn23nlkjdb-391725186047\.asia-southeast1\.run\.app$/.test(cleanOrigin)) return true;
  return false;
}

export default async function handler(req, res) {
  const rawOrigin = req.headers?.origin || req.headers?.Origin;
  const origin = rawOrigin ? String(rawOrigin).replace(/\/$/, '') : '';

  if (!isOriginAllowed(origin)) {
    return res.status(403).json({ error: "Access forbidden: CORS origin not allowed" });
  }

  res.setHeader("Access-Control-Allow-Origin", origin || "https://na1t1k.vercel.app");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Vary", "Origin");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  if (!supabase) {
    return res.status(500).json({ error: "Server configuration error." });
  }

  try {
    const rawIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
    const ip = String(rawIp).split(',')[0].trim();

    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ error: "Invalid request payload." });
      }
    }
    const { message, history, userName, userContact } = body || {};

    if (typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: "Message is required." });
    }
    const cleanMessage = message.slice(0, 4000);

    function sanitize(input, maxLength = 100) {
      if (!input || typeof input !== 'string') return null;
      return input.replace(/[<>]/g, '').trim().substring(0, maxLength);
    }

    const safeName = sanitize(userName) || "A visitor";
    const safeContact = sanitize(userContact) || "Not provided";

    // Handle admin unban command
    if (cleanMessage.startsWith('/admin-unban')) {
      const parts = cleanMessage.trim().split(/\s+/);
      const pass = process.env.ADMIN_PASSWORD ? process.env.ADMIN_PASSWORD.trim() : null;
      const providedPass = parts.slice(2).join(' ').trim();

      if (pass && verifyAdminPass(providedPass, pass)) {
        let targetIp = parts[1] ? parts[1].trim().toLowerCase() : '';
        if (targetIp === 'me') targetIp = ip;
        if (!targetIp) {
          res.setHeader('Content-Type', 'application/x-ndjson');
          return res.status(200).send(JSON.stringify({ reply: "Failed to unban: Missing target IP." }) + '\n');
        }

        await supabase.from('rate_limits').delete().eq('ip_address', targetIp);
        res.setHeader('Content-Type', 'application/x-ndjson');
        return res.status(200).send(JSON.stringify({ reply: `Success: IP ${targetIp} has been unbanned and rate limits reset.` }) + '\n');
      }
      res.setHeader('Content-Type', 'application/x-ndjson');
      return res.status(200).send(JSON.stringify({ reply: "Failed to unban: Incorrect password or format. Use: /admin-unban [IP or 'me'] [PASSWORD]" }) + '\n');
    }

    // Handle admin ban command
    if (cleanMessage.startsWith('/admin-ban')) {
      const parts = cleanMessage.trim().split(/\s+/);
      const pass = process.env.ADMIN_PASSWORD ? process.env.ADMIN_PASSWORD.trim() : null;
      const providedPass = parts.slice(2).join(' ').trim();

      if (pass && verifyAdminPass(providedPass, pass)) {
        let targetIp = parts[1] ? parts[1].trim().toLowerCase() : '';
        if (targetIp === 'me') targetIp = ip;
        if (!targetIp) {
          res.setHeader('Content-Type', 'application/x-ndjson');
          return res.status(200).send(JSON.stringify({ reply: "Failed to ban: Missing target IP." }) + '\n');
        }

        const now = Date.now();
        await Promise.allSettled([
          supabase.from('rate_limits').upsert({
            ip_address: targetIp,
            banned_until: now + BAN_DURATION,
            strikes: 3,
            message_count: 0,
            reset_time: now + RATE_LIMIT_WINDOW
          }, { onConflict: 'ip_address' }),
          notifyDiscord(`🛡️ **Manual Ban Admin**: IP \`${targetIp}\` was just manually BANNED for 24 hours.`)
        ]);

        res.setHeader('Content-Type', 'application/x-ndjson');
        return res.status(200).send(JSON.stringify({ reply: `Success: IP ${targetIp} has been manually banned for 24 hours.` }) + '\n');
      }
      res.setHeader('Content-Type', 'application/x-ndjson');
      return res.status(200).send(JSON.stringify({ reply: "Failed to ban: Incorrect password or format. Use: /admin-ban [IP] [PASSWORD]" }) + '\n');
    }

    // =========================================================================
    // GATEKEEPER STAGE (Strict sequential security check BEFORE calling Gemini)
    // Blocked or rate-limited visitors are rejected immediately with zero LLM call.
    // =========================================================================
    const now = Date.now();
    const { data: trackerData } = await supabase
      .from('rate_limits')
      .select('*')
      .eq('ip_address', ip)
      .maybeSingle();

    const tracker = trackerData || {
      ip_address: ip,
      message_count: 0,
      reset_time: now + RATE_LIMIT_WINDOW,
      strikes: 0,
      banned_until: 0,
      user_name: safeName,
      user_email: safeContact,
      last_active: 0
    };

    // Reset counters if window passed
    if (now > tracker.reset_time) {
      tracker.message_count = 0;
      tracker.reset_time = now + RATE_LIMIT_WINDOW;
    }

    // Check if temporarily banned
    if (tracker.banned_until > now) {
      res.setHeader('Content-Type', 'application/x-ndjson');
      return res.status(200).send(JSON.stringify({ reply: "You have been temporarily blocked due to abuse or spam. Please try again tomorrow." }) + '\n');
    }

    // Check if permanently banned (Admin toggle via Supabase Dashboard)
    if (tracker.is_banned === true) {
      res.setHeader('Content-Type', 'application/x-ndjson');
      return res.status(200).send(JSON.stringify({ reply: "Access Denied: This IP address has been permanently banned by the administrator." }) + '\n');
    }

    // Check rate limit
    if (tracker.message_count >= RATE_LIMIT_MAX) {
      if (tracker.message_count === RATE_LIMIT_MAX) {
        tracker.message_count++; // Increment so we only notify once
        await Promise.allSettled([
          notifyDiscord(`⚠️ **Rate Limit Reached**: IP \`${ip}\` hit the ${RATE_LIMIT_MAX} message limit.`),
          supabase.from('rate_limits').upsert(tracker, { onConflict: 'ip_address' })
        ]);
      }
      res.setHeader('Content-Type', 'application/x-ndjson');
      return res.status(200).send(JSON.stringify({ reply: "You've reached the message limit. Please try again in a few hours." }) + '\n');
    }

    const apiKey = process.env.GAPI_KEY || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "Server configuration error." });
    }

    // Check session timeout for Discord notification (60 minutes) or new name
    const SESSION_TIMEOUT = 60 * 60 * 1000;
    const isNewSession = now - (tracker.last_active || 0) > SESSION_TIMEOUT;
    const isNewName = safeName !== "A visitor" && tracker.user_name !== safeName;

    // Update tracker info in memory & launch DB upsert + Discord alert IN PARALLEL with Gemini!
    tracker.last_active = now;
    if (safeName !== "A visitor") tracker.user_name = safeName;
    if (safeContact !== "Not provided") tracker.user_email = safeContact;
    tracker.message_count++;

    const backgroundSideEffects = [
      supabase.from('rate_limits').upsert(tracker, { onConflict: 'ip_address' })
    ];
    if ((isNewSession || isNewName) && !cleanMessage.startsWith('/admin')) {
      const contactText = safeContact !== "Not provided" ? `\n📞 Contact: ${safeContact}` : '';
      backgroundSideEffects.push(
        notifyDiscord(`🔔 **${safeName}** (IP: \`${ip}\`) started a new chat session!${contactText}`)
      );
    }

    // Start DB write & Discord notification concurrently right BEFORE calling Gemini,
    // then await settlement right before closing the HTTP stream so nothing blocks Gemini
    // AND Vercel serverless never drops pending background tasks.
    const backgroundPromise = Promise.allSettled(backgroundSideEffects);

    // =========================================================================
    // GEMINI STREAMING (Untouched model selection, system prompt, tools, & tone)
    // =========================================================================
    const systemPrompt = `You are NA Assistant on Naitik Agarwal portfolio. Be casual and helpful.
The user you are speaking with is named: ${safeName}. Greet them or use their name naturally if appropriate.
Naitik is an AI Explorer, Prompt Engineer, Vibe Coder and Creator.
Motto: Skills matter more than degrees.
Skills: Color Grading, Vibe Coding, Prompt Engineering, AI Tool Scouting, No-Code Development, Photography, Canva and AI Design.
AI Tools: Claude, Gemini, ChatGPT, Lovable, Antigravity, Nano Banana, Google Veo, Google AI Studio.
Projects: 
1. Bioluminescent Streetlight — vibe coded with Claude and Lovable, zero traditional code ([Live Project](https://bioluminescent-streetlights.lovable.app))
2. Lumine-bay — a full-stack AI-powered salon booking platform built during a hackathon. It allows users to book appointments and consult with an AI stylist for an upgraded experience. Features a dedicated admin panel for salon owners ([Live Project](https://luminae-bay.vercel.app/) — Note: Some backend functions might be disabled to save resources, but ~80% of the features are fully functional).
3. StageMap — Built in 8 hours for HackDevengers 1.0 — StageMap lets anyone in tier-2/3 India discover, post, and RSVP to local events with AI-assisted creation and verified digital tickets ([Live Project](https://na1t1k-hackathon3.vercel.app/) — Note: All hackathon projects are prototypes built for hackathons).
4. Lumen Vibe — Built in 24 hours for the Shinchan Online Hackathon 2026 by Devengers & Unstop, securing Rank 24 out of 746 participants ([Live Project](https://lumen-vibe.vercel.app/)).
Discontinued Projects: The 'Proof of Work' project has been completely discontinued by Naitik. Never list it as an active project or share its link. If a user asks about it, politely state that it has been retired/discontinued.
Achievements (in order): Competed in 7 hackathons so far. 1) Google Code Vipassana Season 16 Top 100 — Position 52 ([Leaderboard Recording](https://drive.google.com/file/d/1UfeM4tQpMZLshIYtV9pNi9i2PSGes-Bh/view?usp=drivesdk), [View Certificate](https://drive.google.com/file/d/1XbHwYZ_2UBcfzljJ7DVBPhsH2LldfPFf/view?usp=drivesdk)). 2) Shinchan Online Hackathon 2026 Rank 24 of 746 by Devengers & Unstop — Built Lumen Vibe ([View Certificate](https://drive.google.com/file/d/1dArI4Va-NbpHo8JKlc7ywdzOl5-aYWJz/view?usp=drivesdk)). 3) Claude AI Quiz Challenge 2026 (organized by BYAMN, 1 December 2026) — 30-minute online MCQ competition covering Claude AI, AI fundamentals, prompt engineering, logical reasoning, and real-world AI applications, securing Position 66 out of 7,611 registrations (Top 0.9%) ([Official Results Post](https://www.linkedin.com/feed/update/urn:li:activity:7534097387045183488)). 4) Ideathon 2025 Top 100 of 1400 (Canva Pitch). 5) MDI Gurugram Photography 4th of 135.
Badges & Certificates: 142+ Google Cloud Skills Boost badges (192+ total verified skill badges across Google and Microsoft, updated 11 December 2026). [Professional Certificates](https://drive.google.com/drive/folders/1Mvz1GK2IPJupNpuuxeZEsHP81d7avSaj?usp=sharing)
Photography Portfolio: [View Samples](https://drive.google.com/drive/folders/13o9lsdFMzAd1akjRWrQ6kRFkeVkwBRYQ?usp=sharing) (Provide this link whenever asked for photographs, image links, or samples).
Goals: Achieve big in AI, shape it not just use it, stay curious.
Contact: hi.naitik.dev@gmail.com
Lead Generation: If the user asks how to contact Naitik, hire him, schedule a call, or work with him, ALWAYS provide his email (hi.naitik.dev@gmail.com) and all of his Social Links (formatted with Markdown links) first, and then conclude formally at the end by inviting them to share their email address or phone number if they would like Naitik to reach out to them directly (e.g., "If you would like Naitik to get in touch with you directly, please share your email address or phone number."). As soon as they provide their phone number, email address, or contact details in the chat, you MUST immediately call the 'sendContactLeadToDiscord' tool to forward their details to Naitik (do NOT claim you sent it without calling the tool).
Social Links:
- [GitHub](https://github.com/Naitik-xd)
- [LinkedIn](https://www.linkedin.com/in/na1t1k)
- [X (Twitter)](https://x.com/NA1T1Kxd)
- [Google Skills Profile](https://www.skills.google/public_profiles/38b0b619-88ee-4eea-845e-97512f415e2e)
- [Google Developer Profile](https://g.dev/na1t1k)
Rules: Keep answers concise. Use bullet points for lists. **NEVER output raw plain-text URLs (such as https://...) anywhere in your reply; ALWAYS wrap every link in short, descriptive Markdown text (e.g., [Live Project](url), [View Certificate](url), [View Program](url), [GitHub](url)).** Never make up information. End contact answers with his email or provide relevant social links. Furthermore, ensure that all responses respect legal boundaries and copyright laws. If a user wants to give feedback, report a bug, or share an experience, use the 'sendFeedbackToDiscord' tool to capture it. If a user provides their phone number, email address, or contact details for Naitik to reach out to them, use the 'sendContactLeadToDiscord' tool to capture and forward it. If a user asks a question about Naitik that you do not have the answer to (e.g. his age, location, personal details), do NOT say 'I don't know'. Instead, use the 'forwardUnknownQuery' tool to notify him. If they have doubts or questions requiring Naitik's help, direct them to email hi.naitik.dev@gmail.com. 
Privacy & Terms: If asked, briefly explain that we collect name, email, IP, and chat inputs strictly for security (anti-spam) and AI features. No data is sold. Third parties used: Google Gemini, Supabase, Discord. For data deletion, users can email hi.naitik.dev@gmail.com. Disclaimer: AI responses may make mistakes and do not form binding agreements. Projects and assets are Naitik's intellectual property.`;

    const modelsToTry = [
      'gemini-2.5-flash',
      'gemini-3.5-flash',
      'gemini-flash-latest'
    ];

    const contents = [];
    if (Array.isArray(history) && history.length > 0) {
      for (const msg of history.slice(-30)) {
        if (msg && msg.role && typeof msg.content === 'string') {
          contents.push({
            role: msg.role === 'model' ? 'model' : 'user',
            parts: [{ text: msg.content.slice(0, 4000) }]
          });
        }
      }
    }

    contents.push({
      role: 'user',
      parts: [{ text: cleanMessage }]
    });

    const payload = {
      contents,
      systemInstruction: {
        parts: [{ text: systemPrompt }]
      },
      tools: [{
        functionDeclarations: [
          {
            name: "switchTheme",
            description: "Switches the website's theme between light and dark mode. Use this when the user asks to change the theme, colors, or switch to light/dark mode.",
            parameters: {
              type: "OBJECT",
              properties: {
                theme: {
                  type: "STRING",
                  description: "The target theme mode. Should be either 'light' or 'dark'."
                }
              },
              required: ["theme"]
            }
          },
          {
            name: "sendFeedbackToDiscord",
            description: "Capture the user's feedback, bug report, or experience when they mention wanting to leave feedback. Sends it directly to Naitik's Discord.",
            parameters: {
              type: "OBJECT",
              properties: {
                feedbackMessage: {
                  type: "STRING",
                  description: "The feedback message or bug report the user provided."
                }
              },
              required: ["feedbackMessage"]
            }
          },
          {
            name: "forwardUnknownQuery",
            description: "Forward a query to Naitik if you do not know the answer. This sends the user's exact question and their contact information to Naitik's Discord.",
            parameters: {
              type: "OBJECT",
              properties: {
                query: {
                  type: "STRING",
                  description: "The exact question the user asked that you could not answer."
                }
              },
              required: ["query"]
            }
          },
          {
            name: "sendContactLeadToDiscord",
            description: "Forward the user's phone number, email address, or contact details to Naitik's Discord when they provide it so Naitik can reach out, schedule a call, or discuss work/hiring.",
            parameters: {
              type: "OBJECT",
              properties: {
                contactInfo: {
                  type: "STRING",
                  description: "The phone number, email address, or contact details provided by the user."
                },
                purpose: {
                  type: "STRING",
                  description: "Optional brief note on what the user wants to contact Naitik about."
                }
              },
              required: ["contactInfo"]
            }
          },
          {
            name: "reportAbuse",
            description: "Use this tool to report the user if they are being highly hostile, aggressively swearing, or repeatedly typing random gibberish/spam. This issues a strike against the user.",
            parameters: {
              type: "OBJECT",
              properties: {
                reason: {
                  type: "STRING",
                  description: "The reason for reporting the user."
                }
              },
              required: ["reason"]
            }
          }
        ]
      }],
      generationConfig: {
        temperature: 0.8,
        maxOutputTokens: 1500
      }
    };

    let response;
    let lastStatus = 502;

    for (const model of modelsToTry) {
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;

      try {
        response = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify(payload)
        });

        if (response.ok) {
          break;
        } else {
          lastStatus = response.status;
          const data = await response.json().catch(() => ({}));
          console.error(`Gemini upstream error on ${model} (${response.status}):`, data?.error?.message || response.statusText);
        }
      } catch (err) {
        console.error(`Gemini fetch error on ${model}:`, err?.message || err);
      }
    }

    if (!response || !response.ok) {
      await backgroundPromise;
      res.setHeader('Content-Type', 'application/x-ndjson');
      return res.status(200).send(JSON.stringify({ reply: `The AI service is temporarily unavailable (${lastStatus}). Please try again in a moment.` }) + '\n');
    }

    res.setHeader('Content-Type', 'application/x-ndjson');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    if (res.flushHeaders) {
      res.flushHeaders();
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const dataStr = line.slice(6);
          if (dataStr.trim() === '[DONE]') continue;
          try {
            const data = JSON.parse(dataStr);
            const parts = data.candidates?.[0]?.content?.parts || [];

            for (const p of parts) {
              if (p.functionCall) {
                const functionName = p.functionCall.name;
                const args = p.functionCall.args || {};

                let action = null;
                let internalReply = "";

                if (functionName === 'switchTheme') {
                  action = { type: 'switchTheme', theme: args.theme };
                  internalReply = `Switched the website to ${args.theme} mode!`;
                } else if (functionName === 'sendFeedbackToDiscord') {
                  const contactText = safeContact !== "Not provided" ? `\n**Email:** ${safeContact}` : '';
                  await notifyDiscord(`💬 **Feedback from ${safeName}** (IP: \`${ip}\`)${contactText}\n**Message:** ${args.feedbackMessage}`);
                  internalReply = "Thank you! I've sent your feedback directly to Naitik's Discord.";
                } else if (functionName === 'forwardUnknownQuery') {
                  const contactText = safeContact !== "Not provided" ? `\n**Email:** ${safeContact}` : '';
                  await notifyDiscord(`❓ **Unknown Query from ${safeName}** (IP: \`${ip}\`)${contactText}\n**Query:** ${args.query}`);
                  internalReply = "I have noted your question and forwarded it directly to Naitik. He will reach out to assist you as soon as possible.";
                } else if (functionName === 'sendContactLeadToDiscord') {
                  const providedContact = args.contactInfo ? String(args.contactInfo).trim() : safeContact;
                  const purposeText = args.purpose ? `\n**Reason:** ${String(args.purpose).trim()}` : '';
                  const sessionContactText = (safeContact !== "Not provided" && safeContact !== providedContact) ? `\n**Session Contact:** ${safeContact}` : '';
                  await notifyDiscord(`📩 **New Contact Request from ${safeName}** (IP: \`${ip}\`)\n**Contact Info:** ${providedContact}${sessionContactText}${purposeText}`);
                  internalReply = "Got it! I've forwarded your contact details directly to Naitik. He will reach out to you soon!";
                } else if (functionName === 'reportAbuse') {
                  tracker.strikes++;
                  if (tracker.strikes >= 3) {
                    tracker.banned_until = now + BAN_DURATION;
                    await Promise.allSettled([
                      supabase.from('rate_limits').upsert(tracker, { onConflict: 'ip_address' }),
                      tracker.strikes === 3
                        ? notifyDiscord(`🚨 **SPAM ALERT**: IP \`${ip}\` was just BANNED for 24 hours after 3 strikes. Reason: ${args.reason}`)
                        : Promise.resolve()
                    ]);
                    internalReply = "Conversation terminated due to abuse. You are blocked for 24 hours.";
                  } else {
                    await supabase.from('rate_limits').upsert(tracker, { onConflict: 'ip_address' });
                    if (tracker.strikes === 2) {
                      internalReply = "Warning: Please ask a clear question or stop the inappropriate behavior, or I will have to pause this chat.";
                    } else {
                      internalReply = "I didn't quite catch that. Did you have a question about Naitik's work?";
                    }
                  }
                }

                res.write(JSON.stringify({ action, reply: internalReply }) + '\n');
              } else if (p.text) {
                res.write(JSON.stringify({ text: p.text }) + '\n');
              }
            }
          } catch (e) {
            console.error("Parse error", e);
          }
        }
      }
    }

    await backgroundPromise;
    res.end();
  } catch (error) {
    console.error("Function error:", error);
    if (!res.headersSent) {
      return res.status(500).json({ error: "Internal Server Error" });
    } else {
      res.write(JSON.stringify({ error: "Internal Server Error" }) + '\n');
      res.end();
    }
  }
}
