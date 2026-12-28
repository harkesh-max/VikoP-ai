import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import pool from "./db.js";

function createId() {
  return crypto.randomUUID();
}

export function createToken(user, activeBusinessId = null) {
  return jwt.sign(
    {
      userId: user.id,
      businessId: activeBusinessId || user.business_id || user.businessId,
      role: user.role,
      tokenVersion: Number(user.token_version ?? user.tokenVersion ?? 0)
    },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

function hashVerificationToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

async function sendVerificationEmail({ to, name, token }) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.BREVO_SENDER_NAME || "VikoP AI";

  if (!apiKey || !senderEmail) {
    throw new Error("Brevo email verification is not configured.");
  }

  const appUrl = (
    process.env.PUBLIC_APP_URL ||
    "https://vikop-ai.onrender.com"
  ).replace(/\/+$/, "");

  const verifyUrl =
    appUrl +
    "/api/auth/verify-email?token=" +
    encodeURIComponent(token);

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      sender: {
        name: senderName,
        email: senderEmail
      },
      to: [{ email: to, name: name || undefined }],
      subject: "Verify your VikoP AI account",
      textContent:
        "Welcome to VikoP AI.\n\n" +
        "Please verify your email address using this link:\n" +
        verifyUrl +
        "\n\nThis link expires in 24 hours."
    })
  });

  if (!response.ok) {
    let details = "";

    try {
      const data = await response.json();
      details = data?.message || data?.code || "";
    } catch {}

    throw new Error(
      "Brevo email failed (" +
      response.status +
      ")" +
      (details ? ": " + details : "")
    );
  }
}

async function cleanupPendingAccount(userId, businessId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query(
      "DELETE FROM users WHERE id = $1",
      [userId]
    );

    await client.query(
      "DELETE FROM businesses WHERE id = $1",
      [businessId]
    );

    await client.query("COMMIT");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {}

    throw error;
  } finally {
    client.release();
  }
}

export async function verifyEmail(req, res) {
  try {
    const token =
      typeof req.query.token === "string"
        ? req.query.token.trim()
        : "";

    if (!token) {
      return res.status(400).type("html").send(
        "<h2>Invalid verification link</h2>"
      );
    }

    const tokenHash = hashVerificationToken(token);

    const result = await pool.query(
      "SELECT id FROM users WHERE verification_token_hash = $1 AND email_verified = FALSE AND verification_expires_at > NOW() LIMIT 1",
      [tokenHash]
    );

    if (result.rows.length === 0) {
      return res.status(400).type("html").send(
        "<h2>Invalid or expired verification link</h2><p>Please request a new verification email.</p>"
      );
    }

    await pool.query(
      "UPDATE users SET email_verified = TRUE, verification_token_hash = NULL, verification_expires_at = NULL WHERE id = $1",
      [result.rows[0].id]
    );

    const appUrl = (
      process.env.PUBLIC_APP_URL ||
      "https://vikop-ai.onrender.com"
    ).replace(/\/+$/, "");

    return res.status(200).type("html").send(
      "<!DOCTYPE html><html><body style='font-family:Arial,sans-serif;text-align:center;padding:40px'>" +
      "<h2>Email verified successfully ✅</h2>" +
      "<p>Your VikoP AI account is now active.</p>" +
      "<p><a href='" +
      escapeHtml(appUrl) +
      "'>Go to VikoP AI Login</a></p>" +
      "</body></html>"
    );
  } catch (error) {
    console.error("Email verification error:", error);

    return res.status(500).type("html").send(
      "<h2>Verification failed</h2><p>Please try again later.</p>"
    );
  }
}


function signupOtpHash(email, otp) {
  return crypto.createHmac("sha256", process.env.JWT_SECRET)
    .update(email + ":" + otp)
    .digest("hex");
}

async function sendSignupOtpEmail(email, otp) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.BREVO_SENDER_NAME || "VikoP AI";

  if (!apiKey || !senderEmail) {
    throw new Error("Brevo email service is not configured.");
  }

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email }],
      subject: "Your VikoP AI verification code",
      textContent:
        "Your VikoP AI email verification OTP is: " + otp +
        "\n\nThis OTP expires in 10 minutes. Do not share it with anyone."
    })
  });

  if (!response.ok) {
    throw new Error("Brevo email failed (" + response.status + ").");
  }
}


async function ensurePasswordResetTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS password_reset_otps (
      email TEXT PRIMARY KEY,
      otp_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      resend_after TIMESTAMPTZ
    )
  `);
}

function passwordResetOtpHash(email, otp) {
  return crypto.createHmac("sha256", process.env.JWT_SECRET)
    .update(`${email}:${otp}`).digest("hex");
}

async function sendPasswordResetOtpEmail(email, otp) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  if (!apiKey || !senderEmail) throw new Error("Brevo email is not configured.");

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      sender: {
        name: process.env.BREVO_SENDER_NAME || "VikoP AI",
        email: senderEmail
      },
      to: [{ email }],
      subject: "Your VikoP AI password reset code",
      textContent:
        `Your VikoP AI password reset OTP is: ${otp}\n\n` +
        "This code expires in 10 minutes. If you did not request this, ignore this email."
    })
  });

  if (!response.ok) throw new Error(`Brevo reset email failed (${response.status}).`);
}

export async function requestPasswordReset(req, res) {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }

    await ensurePasswordResetTable();

    const user = await pool.query(
      "SELECT id FROM users WHERE email = $1 AND is_active = TRUE",
      [email]
    );

    if (user.rows.length) {
      const previous = await pool.query(
        "SELECT resend_after FROM password_reset_otps WHERE email = $1",
        [email]
      );

      if (previous.rows[0]?.resend_after &&
          new Date(previous.rows[0].resend_after).getTime() > Date.now()) {
        return res.json({
          message: "If an account exists, a reset code has been sent. Please check your inbox and spam folder."
        });
      }

      const otp = crypto.randomInt(100000, 1000000).toString();
      await sendPasswordResetOtpEmail(email, otp);

      await pool.query(
        `INSERT INTO password_reset_otps
          (email, otp_hash, expires_at, attempts, resend_after)
         VALUES ($1, $2, NOW() + INTERVAL '10 minutes', 0, NOW() + INTERVAL '60 seconds')
         ON CONFLICT (email) DO UPDATE SET
          otp_hash = EXCLUDED.otp_hash,
          expires_at = EXCLUDED.expires_at,
          attempts = 0,
          resend_after = EXCLUDED.resend_after`,
        [email, passwordResetOtpHash(email, otp)]
      );
    }

    return res.json({
      message: "If an account exists, a reset code has been sent. Please check your inbox and spam folder."
    });
  } catch (error) {
    console.error("Password reset request error:", error);
    return res.status(500).json({
      error: "Unable to send the reset code right now. Please try again."
    });
  }
}

export async function resetPassword(req, res) {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const otp = String(req.body?.otp || "").trim();
  const newPassword = String(req.body?.newPassword || "");

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !/^\d{6}$/.test(otp) || newPassword.length < 8) {
    return res.status(400).json({
      error: "Enter a valid email, 6-digit OTP and password of at least 8 characters."
    });
  }

  const client = await pool.connect();
  try {
    await ensurePasswordResetTable();
    await client.query("BEGIN");

    const result = await client.query(
      "SELECT otp_hash, expires_at, attempts FROM password_reset_otps WHERE email = $1 FOR UPDATE",
      [email]
    );

    if (!result.rows.length) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Invalid or expired reset code. Request a new code." });
    }

    const record = result.rows[0];
    if (new Date(record.expires_at).getTime() <= Date.now() || Number(record.attempts) >= 5) {
      await client.query("DELETE FROM password_reset_otps WHERE email = $1", [email]);
      await client.query("COMMIT");
      return res.status(400).json({ error: "Reset code expired or attempt limit reached. Request a new code." });
    }

    const expected = Buffer.from(record.otp_hash, "hex");
    const actual = Buffer.from(passwordResetOtpHash(email, otp), "hex");
    const valid = expected.length === actual.length &&
      crypto.timingSafeEqual(expected, actual);

    if (!valid) {
      await client.query(
        "UPDATE password_reset_otps SET attempts = attempts + 1 WHERE email = $1",
        [email]
      );
      await client.query("COMMIT");
      return res.status(400).json({ error: "Incorrect reset code." });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    const updated = await client.query(
      `UPDATE users
       SET password_hash = $1, token_version = COALESCE(token_version, 0) + 1
       WHERE email = $2 AND is_active = TRUE
       RETURNING id`,
      [passwordHash, email]
    );

    await client.query("DELETE FROM password_reset_otps WHERE email = $1", [email]);
    await client.query("COMMIT");

    if (!updated.rows.length) {
      return res.status(400).json({ error: "Unable to reset this account's password." });
    }

    return res.json({ message: "Password reset successful. Please log in with your new password." });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    console.error("Password reset error:", error);
    return res.status(500).json({ error: "Unable to reset password. Please try again." });
  } finally {
    client.release();
  }
}

export async function requestSignupOtp(req, res) {
  try {
    const email = typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }

    const existing = await pool.query(
      "SELECT id FROM users WHERE email = $1 LIMIT 1",
      [email]
    );

    if (existing.rows.length) {
      return res.status(409).json({
        error: "An account with this email already exists. Please log in."
      });
    }

    const previous = await pool.query(
      "SELECT resend_after FROM signup_email_otps WHERE email = $1",
      [email]
    );

    if (previous.rows[0]?.resend_after &&
        new Date(previous.rows[0].resend_after) > new Date()) {
      return res.status(429).json({
        error: "Please wait before requesting another OTP."
      });
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = signupOtpHash(email, otp);

    await sendSignupOtpEmail(email, otp);

    await pool.query(
      `INSERT INTO signup_email_otps
       (email, otp_hash, expires_at, attempts, resend_after,
        verified_at, verification_token_hash, verification_token_expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '10 minutes', 0,
               NOW() + INTERVAL '60 seconds', NULL, NULL, NULL)
       ON CONFLICT (email) DO UPDATE SET
         otp_hash = EXCLUDED.otp_hash,
         expires_at = EXCLUDED.expires_at,
         attempts = 0,
         resend_after = EXCLUDED.resend_after,
         verified_at = NULL,
         verification_token_hash = NULL,
         verification_token_expires_at = NULL`,
      [email, otpHash]
    );

    return res.json({
      message: "OTP sent. Please check your email inbox and spam folder."
    });
  } catch (error) {
    console.error("Signup OTP send error:", error);
    return res.status(503).json({
      error: "OTP could not be sent. Please try again later."
    });
  }
}

export async function verifySignupOtp(req, res) {
  try {
    const email = typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";
    const otp = typeof req.body?.otp === "string"
      ? req.body.otp.trim()
      : "";

    if (!email || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ error: "Enter your 6-digit OTP." });
    }

    const result = await pool.query(
      `SELECT otp_hash, expires_at, attempts
       FROM signup_email_otps WHERE email = $1 LIMIT 1`,
      [email]
    );

    const record = result.rows[0];

    if (!record || new Date(record.expires_at) <= new Date()) {
      return res.status(400).json({
        error: "OTP is invalid or expired. Please request a new OTP."
      });
    }

    if (Number(record.attempts) >= 5) {
      return res.status(429).json({
        error: "Too many incorrect attempts. Please request a new OTP."
      });
    }

    const submittedHash = signupOtpHash(email, otp);
    const expected = Buffer.from(record.otp_hash, "hex");
    const submitted = Buffer.from(submittedHash, "hex");

    if (expected.length !== submitted.length ||
        !crypto.timingSafeEqual(expected, submitted)) {
      await pool.query(
        "UPDATE signup_email_otps SET attempts = attempts + 1 WHERE email = $1",
        [email]
      );
      return res.status(400).json({
        error: "Incorrect OTP. Please check your email and try again."
      });
    }

    const verificationToken = crypto.randomBytes(32).toString("hex");
    const verificationTokenHash = hashVerificationToken(verificationToken);

    await pool.query(
      `UPDATE signup_email_otps
       SET verified_at = NOW(),
           verification_token_hash = $1,
           verification_token_expires_at = NOW() + INTERVAL '15 minutes'
       WHERE email = $2`,
      [verificationTokenHash, email]
    );

    return res.json({
      verified: true,
      verificationToken,
      message: "Email verified successfully."
    });
  } catch (error) {
    console.error("Signup OTP verification error:", error);
    return res.status(500).json({
      error: "Unable to verify OTP. Please try again."
    });
  }
}

export async function register(req, res) {
  const client = await pool.connect();

  try {
    const { name, email, password, businessName, industry, verificationToken } =
      req.body || {};

    const normalizedEmail = typeof email === "string"
      ? email.trim().toLowerCase()
      : "";

    if (!name?.trim() || !normalizedEmail || !password ||
        !businessName?.trim() || !verificationToken) {
      return res.status(400).json({
        error: "Complete all fields and verify your email OTP first."
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        error: "Password must be at least 8 characters."
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const businessId = createId();
    const userId = createId();

    await client.query("BEGIN");

    const otpResult = await client.query(
      `SELECT email, verified_at, verification_token_hash,
              verification_token_expires_at
       FROM signup_email_otps
       WHERE email = $1
       FOR UPDATE`,
      [normalizedEmail]
    );

    const otpRecord = otpResult.rows[0];
    const submittedTokenHash = hashVerificationToken(verificationToken);

    if (!otpRecord || !otpRecord.verified_at ||
        !otpRecord.verification_token_expires_at ||
        new Date(otpRecord.verification_token_expires_at) <= new Date() ||
        otpRecord.verification_token_hash !== submittedTokenHash) {
      await client.query("ROLLBACK");
      return res.status(403).json({
        error: "Please verify your email OTP again before creating your account."
      });
    }

    const existing = await client.query(
      "SELECT id FROM users WHERE email = $1 LIMIT 1",
      [normalizedEmail]
    );

    if (existing.rows.length) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: "An account with this email already exists."
      });
    }

    await client.query(
      "INSERT INTO businesses (id, name, industry) VALUES ($1, $2, $3)",
      [businessId, businessName.trim(), industry?.trim() || null]
    );

    await client.query(
      `INSERT INTO users
       (id, business_id, name, email, password_hash, email_verified)
       VALUES ($1, $2, $3, $4, $5, TRUE)`,
      [userId, businessId, name.trim(), normalizedEmail, passwordHash]
    );

    await client.query(
      "INSERT INTO business_memberships (user_id, business_id) VALUES ($1, $2)",
      [userId, businessId]
    );

    const trialStartedAt = new Date();
    const trialEndsAt = new Date(trialStartedAt.getTime() + 7 * 24 * 60 * 60 * 1000);

    await client.query(
      `INSERT INTO subscriptions
       (id, user_id, plan, status, trial_started_at, trial_ends_at)
       VALUES ($1, $2, 'pro', 'trialing', $3, $4)`,
      [createId(), userId, trialStartedAt, trialEndsAt]
    );

    await client.query(
      "DELETE FROM signup_email_otps WHERE email = $1",
      [normalizedEmail]
    );

    await client.query("COMMIT");

    const user = {
      id: userId,
      role: "owner",
      token_version: 0,
      business_id: businessId
    };

    return res.status(201).json({
      token: createToken(user, businessId),
      user: {
        id: userId,
        name: name.trim(),
        email: normalizedEmail,
        businessId,
        businessName: businessName.trim(),
        industry: industry?.trim() || null
      }
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Register error:", error);
    return res.status(500).json({
      error: "Registration failed. Please try again."
    });
  } finally {
    client.release();
  }
}

export async function resendVerificationEmail(req, res) {
  const client = await pool.connect();

  try {
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";

    if (!email) {
      return res.status(400).json({
        error: "Email is required."
      });
    }

    await client.query("BEGIN");

    const result = await client.query(
      `SELECT
        id,
        name,
        email,
        email_verified,
        verification_token_hash,
        verification_expires_at
       FROM users
       WHERE email = $1
       LIMIT 1
       FOR UPDATE`,
      [email]
    );

    if (
      result.rows.length === 0 ||
      result.rows[0].email_verified
    ) {
      await client.query("ROLLBACK");

      return res.json({
        message:
          "If the account needs verification, a new verification email will be sent."
      });
    }

    const user = result.rows[0];

    const oldTokenHash = user.verification_token_hash;
    const oldExpiresAt = user.verification_expires_at;

    const verificationToken =
      crypto.randomBytes(32).toString("hex");

    const verificationTokenHash =
      hashVerificationToken(verificationToken);

    const verificationExpiresAt = new Date(
      Date.now() + 24 * 60 * 60 * 1000
    );

    await client.query(
      `UPDATE users
       SET
         verification_token_hash = $1,
         verification_expires_at = $2
       WHERE id = $3
         AND email_verified = FALSE`,
      [
        verificationTokenHash,
        verificationExpiresAt,
        user.id
      ]
    );

    await client.query("COMMIT");

    try {
      await sendVerificationEmail({
        to: user.email,
        name: user.name,
        token: verificationToken
      });
    } catch (emailError) {
      console.error(
        "Resend verification email error:",
        emailError
      );

      await pool.query(
        `UPDATE users
         SET
           verification_token_hash = $1,
           verification_expires_at = $2
         WHERE id = $3
           AND email_verified = FALSE
           AND verification_token_hash = $4`,
        [
          oldTokenHash,
          oldExpiresAt,
          user.id,
          verificationTokenHash
        ]
      ).catch((restoreError) => {
        console.error(
          "Verification token restore error:",
          restoreError
        );
      });

      return res.status(503).json({
        error:
          "Verification email could not be sent. Please try again later."
      });
    }

    return res.json({
      message:
        "A new verification email has been sent. Please check your inbox and spam folder."
    });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {}

    console.error(
      "Resend verification error:",
      error
    );

    return res.status(503).json({
      error:
        "Verification email could not be sent. Please try again later."
    });
  } finally {
    client.release();
  }
}

export async function login(req, res) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        error: "Email and password are required."
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const result = await pool.query(
      `SELECT
        u.id,
        u.name,
        u.email,
        u.password_hash,
        u.business_id,
        u.email_verified,
        u.role,
        u.is_active,
        u.token_version,
        b.name AS business_name,
        b.industry
       FROM users u
       JOIN businesses b ON b.id = u.business_id
       WHERE u.email = $1`,
      [normalizedEmail]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        error: "Invalid email or password."
      });
    }

    const user = result.rows[0];

    const validPassword = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!validPassword) {
      return res.status(401).json({
        error: "Invalid email or password."
      });
    }

    if (!user.email_verified) {
      return res.status(403).json({
        error:
          "Please verify your email before signing in."
      });
    }

    if (user.is_active === false) {
      return res.status(403).json({ error: "This account is disabled." });
    }

    const token = createToken(user);

    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        businessId: user.business_id,
        businessName: user.business_name,
        industry: user.industry
      }
    });
  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      error: "Login failed. Please try again."
    });
  }
}

export async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Authentication required." });
    }

    const decoded = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    const result = await pool.query(
      "SELECT id, business_id, role, is_active, token_version FROM users WHERE id = $1",
      [decoded.userId]
    );
    const user = result.rows[0];

    if (!user || user.is_active === false ||
        Number(user.token_version || 0) !== Number(decoded.tokenVersion ?? 0)) {
      return res.status(401).json({ error: "Account session is no longer valid." });
    }

    const activeBusinessId = decoded.businessId || user.business_id;
    const membership = await pool.query(
      `SELECT 1 FROM business_memberships
       WHERE user_id = $1 AND business_id = $2 LIMIT 1`,
      [user.id, activeBusinessId]
    );

    if (!membership.rows.length) {
      return res.status(403).json({
        error: "You do not have access to this business."
      });
    }

    req.user = {
      ...decoded,
      id: user.id,
      userId: user.id,
      businessId: activeBusinessId,
      role: user.role,
      tokenVersion: Number(user.token_version || 0)
    };

    return next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Invalid or expired authentication token." });
    }
    console.error("Authentication error:", error);
    return res.status(500).json({ error: "Unable to verify account." });
  }
}
