export const config = { maxDuration: 60 };

import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';

const WELCOME_COOLDOWN = 24 * 60 * 60 * 1000; // 24 hours

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Helper for webhooks with timeout so a slow webhook never stalls the request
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

// Ensure nodemailer transporter is set up correctly with OAuth2 & bounded timeouts
const transporter = nodemailer.createTransport({
  service: 'gmail',
  connectionTimeout: 10000,
  greetingTimeout: 10000,
  socketTimeout: 15000,
  auth: {
    type: 'OAuth2',
    user: process.env.EMAIL_USER || '',
    clientId: process.env.OAUTH_CLIENT_ID || process.env.CLIENT_ID || '',
    clientSecret: process.env.OAUTH_CLIENT_SECRET || process.env.CLIENT_SECRET || '',
    refreshToken: process.env.OAUTH_REFRESH_TOKEN || '',
  }
});

// Fallback to App Password if refresh token fails or is not present
const fallbackTransporter = nodemailer.createTransport({
  service: 'gmail',
  connectionTimeout: 10000,
  greetingTimeout: 10000,
  socketTimeout: 15000,
  auth: {
    user: process.env.EMAIL_USER || '',
    pass: process.env.EMAIL_APP_PASSWORD || ''
  }
});

function isOriginAllowed(origin) {
  if (!origin) return true;
  const cleanOrigin = origin.replace(/\/$/, '');
  if (cleanOrigin === 'https://na1t1k.vercel.app') return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(cleanOrigin)) return true;
  if (/^https:\/\/ais-(dev|pre)-5k22rnmiwf6qnn23nlkjdb-391725186047\.asia-southeast1\.run\.app$/.test(cleanOrigin)) return true;
  return false;
}

async function verifyRecaptcha(recaptchaToken, ip) {
  if (!process.env.RECAPTCHA_SECRET_KEY) return { ok: true };
  if (!recaptchaToken || typeof recaptchaToken !== 'string') {
    return { ok: false, status: 400, error: "reCAPTCHA verification required." };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const params = new URLSearchParams({
      secret: process.env.RECAPTCHA_SECRET_KEY,
      response: recaptchaToken,
      remoteip: ip
    });
    const recaptchaRes = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      body: params,
      signal: controller.signal
    });
    const recaptchaJson = await recaptchaRes.json();

    if (!recaptchaJson.success || (typeof recaptchaJson.score === 'number' && recaptchaJson.score < 0.5)) {
      console.warn("reCAPTCHA failed or score too low:", recaptchaJson);
      return { ok: false, status: 400, error: "Bot detected." };
    }
    return { ok: true };
  } catch (err) {
    console.error("reCAPTCHA verify error:", err);
    return { ok: false, status: 400, error: "reCAPTCHA verification failed." };
  } finally {
    clearTimeout(timeout);
  }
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

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ error: "Invalid request payload." });
      }
    }
    const { userName, userContact, recaptchaToken } = body || {};

    const rawName = typeof userName === 'string' ? userName.substring(0, 50).replace(/[<>]/g, "").trim() : '';
    const safeName = rawName || "Anonymous";
    const safeHtmlName = escapeHtml(safeName);
    const safeContact = typeof userContact === 'string' ? userContact.substring(0, 100).replace(/[<>]/g, "").trim() : '';
    const rawIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1';
    const ip = String(rawIp).split(',')[0].trim();

    // Validate disposable email early (pure CPU, 0ms) before any network calls
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const hasEmail = Boolean(safeContact && emailRegex.test(safeContact));
    const normalizedEmail = hasEmail ? safeContact.toLowerCase() : '';

    if (hasEmail) {
      const domain = normalizedEmail.split('@')[1];
      const tempKeywords = ['temp', '10minute', '10min', 'yopmail', 'mailinator', 'guerrilla', 'fake', 'throwaway', 'nada', 'maildrop', 'trash', 'sharklasers', 'mohmal', 'emailondeck', 'dispostable', 'minuteinbox', 'burner', 'generator', 'anon', 'spam'];
      const exactBlocked = ['temp-mail.org', 'temp-mail.io', 'tempmail.com', 'tempmail.net', 'fakemail.net', 'prodbits.com', 'getnada.com', 'dropmail.me', '10minutemail.com'];

      const isTemp = tempKeywords.some(keyword => domain.includes(keyword)) || exactBlocked.includes(domain);
      if (isTemp) {
        console.warn(`Blocked disposable email: ${safeContact}`);
        return res.status(400).json({ error: "Temporary or disposable email addresses are not allowed." });
      }
    }

    const emailTrackerKey = hasEmail ? `EMAIL_${normalizedEmail}` : '';
    const ipTrackerKey = `WELCOME_IP_${ip}`;
    const isAdmin = normalizedEmail === 'naitik.270810@gmail.com';
    const now = Date.now();

    // =========================================================================
    // GATEKEEPER STAGE (Runs FIRST in parallel: reCAPTCHA + 1 batch Supabase read)
    // Nothing downstream (Discord or Gmail) executes if any check fails!
    // =========================================================================
    const keysToFetch = hasEmail ? [ip, ipTrackerKey, emailTrackerKey] : [ip, ipTrackerKey];

    const [recaptchaResult, supabaseQueryResult] = await Promise.all([
      verifyRecaptcha(recaptchaToken, ip),
      supabase
        ? supabase.from('rate_limits').select('*').in('ip_address', keysToFetch)
        : Promise.resolve({ data: [] })
    ]);

    if (!recaptchaResult.ok) {
      return res.status(recaptchaResult.status).json({ error: recaptchaResult.error });
    }

    const rows = Array.isArray(supabaseQueryResult?.data) ? supabaseQueryResult.data : [];
    const rowByKey = new Map(rows.map(row => [row.ip_address, row]));

    const chatIpRecord = rowByKey.get(ip);
    const ipRecord = rowByKey.get(ipTrackerKey);
    const emailRecord = emailTrackerKey ? rowByKey.get(emailTrackerKey) : null;

    // Enforce chat IP bans strictly before allowing Discord pings or welcome emails
    if (!isAdmin) {
      const isPermanentlyBanned = chatIpRecord?.is_banned === true || ipRecord?.is_banned === true;
      const isTempChatBanned = Boolean(chatIpRecord?.banned_until && chatIpRecord.banned_until > now);
      if (isPermanentlyBanned || isTempChatBanned) {
        return res.status(403).json({ error: "Access denied." });
      }
    }

    let canSendEmail = hasEmail;
    let currentIpCount = 0;

    if (hasEmail && supabase && !isAdmin) {
      if (ipRecord) {
        currentIpCount = ipRecord.message_count || 0;
        if (currentIpCount >= 3 && ipRecord.banned_until > now) {
          canSendEmail = false;
          console.log("Blocked welcome email spam attempt from IP:", ip);
        }
      }
      if (emailRecord && emailRecord.banned_until && emailRecord.banned_until > now) {
        canSendEmail = false;
      }
    }

    // =========================================================================
    // PARALLEL NOTIFICATION STAGE (Runs simultaneously AFTER gatekeeper passes)
    // Discord webhook + Welcome Email + Batch Cooldown Save execute concurrently!
    // =========================================================================
    const discordPromise = notifyDiscord(
      `👋 **New chat started!**\nName: ${safeName}\nContact: ${safeContact || 'None provided'}\nIP: ||${ip}||`
    );

    const emailAndCooldownPromise = (async () => {
      if (!canSendEmail) return;

      const mailOptions = {
        from: `"Naitik Agarwal" <${process.env.EMAIL_USER || ''}>`,
        to: safeContact,
        subject: 'Thanks for visiting my portfolio!',
        html: `
          <!DOCTYPE html>
          <html>
          <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
          </head>
          <body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
            <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8fafc; padding: 40px 20px;">
              <tr>
                <td align="center">
                  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; box-shadow: 0 4px 15px rgba(0,0,0,0.05); overflow: hidden;">
                    <!-- Header -->
                    <tr>
                      <td align="center" style="background-color: #07091a; padding: 40px 20px; border-bottom: 4px solid #4a9eff;">
                        <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 700; letter-spacing: 0.5px;">Naitik Agarwal</h1>
                        <p style="color: #4a9eff; margin: 8px 0 0 0; font-size: 14px; text-transform: uppercase; letter-spacing: 1px; font-weight: 600;">AI Explorer & Vibe Coder</p>
                      </td>
                    </tr>
                    <!-- Body -->
                    <tr>
                      <td style="padding: 40px 40px 20px 40px;">
                        <h2 style="color: #1e293b; font-size: 20px; margin-top: 0; margin-bottom: 20px;">Hi ${safeHtmlName},</h2>
                        <p style="color: #475569; font-size: 16px; line-height: 1.6; margin-bottom: 24px;">
                          Thank you for visiting my interactive portfolio and exploring my work. I truly appreciate you taking the time out of your day to chat with my AI assistant and view my projects.
                        </p>
                        
                        <!-- Feedback Block -->
                        <div style="background-color: #f1f5f9; border-left: 4px solid #4a9eff; padding: 20px; margin-bottom: 30px; border-radius: 0 8px 8px 0;">
                          <h3 style="margin-top: 0; color: #0f172a; font-size: 16px; margin-bottom: 12px;">I would value your feedback</h3>
                          <p style="color: #475569; font-size: 15px; line-height: 1.5; margin: 0;">
                            Whether it's a thought on the user experience, a bug you spotted, or just a quick hello—your feedback helps me continuously improve.
                          </p>
                          <p style="color: #475569; font-size: 15px; line-height: 1.5; margin: 16px 0 0 0;">
                            You can share your thoughts by:
                            <br><br>
                            ✉️ <strong>Replying</strong> directly to this email<br>
                            💬 <strong>Messaging</strong> me on WhatsApp: <a href="https://wa.me/919259645560" style="color: #4a9eff; text-decoration: none; font-weight: 600;">+91 92596 45560</a>
                          </p>
                        </div>

                        <p style="color: #475569; font-size: 16px; line-height: 1.6; margin-bottom: 40px;">
                          Looking forward to connecting with you!
                        </p>
                      </td>
                    </tr>
                    <!-- Footer -->
                    <tr>
                      <td style="background-color: #f8fafc; padding: 30px 40px; text-align: center; border-top: 1px solid #e2e8f0;">
                        <p style="color: #94a3b8; font-size: 13px; margin: 0 0 16px 0; line-height: 1.5;">
                          Sent by Naitik's AI Assistant.<br>
                        </p>
                        <p style="color: #64748b; font-size: 11px; margin: 0; line-height: 1.5; text-align: justify;">
                          <strong>Disclaimer:</strong> This automated email was sent because this address was entered into the visitor welcome form at Naitik Agarwal's interactive portfolio. If you initiated this, we are thrilled to connect! If you did not request this email, please accept our sincere apologies. You can safely ignore or delete this message; please do not mark it as spam or report it, as it was likely a typo by another visitor.
                        </p>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </body>
          </html>
        `,
        text: `Hi ${safeName},\n\nThank you for visiting my interactive portfolio and exploring my work. I truly appreciate you taking the time out of your day to chat with my AI assistant and view my projects.\n\nI would value your feedback. Whether it's a thought on the user experience, a bug you spotted, or just a quick hello—your feedback helps me continuously improve.\n\nYou can share your thoughts by replying directly to this email or messaging me on WhatsApp: +91 92596 45560.\n\nLooking forward to connecting with you!\n\n---\nSent by Naitik's AI Assistant.\n\nDisclaimer: This automated email was sent because this address was entered into the visitor welcome form at Naitik Agarwal's interactive portfolio. If you initiated this, we are thrilled to connect! If you did not request this email, please accept our sincere apologies. You can safely ignore or delete this message; please do not mark it as spam or report it, as it was likely a typo by another visitor.`
      };

      try {
        if (process.env.OAUTH_REFRESH_TOKEN) {
          await transporter.sendMail(mailOptions);
        } else if (process.env.EMAIL_APP_PASSWORD) {
          await fallbackTransporter.sendMail(mailOptions);
        } else {
          console.log("No Email Credentials available to send email");
          return;
        }

        // Single batched upsert for both email and IP cooldown records
        if (supabase && !isAdmin) {
          await supabase.from('rate_limits').upsert([
            {
              ip_address: emailTrackerKey,
              strikes: 0,
              message_count: 1,
              banned_until: now + WELCOME_COOLDOWN
            },
            {
              ip_address: ipTrackerKey,
              strikes: 0,
              message_count: currentIpCount + 1,
              banned_until: now + WELCOME_COOLDOWN
            }
          ], { onConflict: 'ip_address' });
        }
      } catch (mailError) {
        console.error("Failed to send welcome email:", mailError);
      }
    })();

    await Promise.allSettled([discordPromise, emailAndCooldownPromise]);

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Chat start error:", error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
}
