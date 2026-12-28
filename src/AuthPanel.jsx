import { useState } from "react";

export default function AuthPanel({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [industry, setIndustry] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [verificationEmail, setVerificationEmail] = useState("");
  const [resendLoading, setResendLoading] = useState(false);
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [verificationToken, setVerificationToken] = useState("");
  const [otpLoading, setOtpLoading] = useState(false);
  const [resetOtp, setResetOtp] = useState("");
  const [resetOtpSent, setResetOtpSent] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    const cleanEmail = email.trim().toLowerCase();

    if (mode === "register") {
      if (!otpVerified || !verificationToken) {
        setError("Please verify your email OTP before creating your account.");
        return;
      }

      if (
        !name.trim() ||
        !cleanEmail ||
        !password ||
        !businessName.trim()
      ) {
        setError("Name, email, password and business name are required.");
        return;
      }

      if (password.length < 8) {
        setError("Password must be at least 8 characters.");
        return;
      }
    } else {
      if (!cleanEmail || !password) {
        setError("Email and password are required.");
        return;
      }
    }

    try {
      setLoading(true);

      const response = await fetch(
        mode === "login"
          ? "/api/auth/login"
          : "/api/auth/register",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json"
          },
          body: JSON.stringify(
            mode === "login"
              ? {
                  email: cleanEmail,
                  password
                }
              : {
                  name: name.trim(),
                  email: cleanEmail,
                  password,
                  businessName: businessName.trim(),
                  industry: industry.trim(),
                  verificationToken
                }
          )
        }
      );

      const rawText = await response.text();

      let data = {};

      if (rawText.trim()) {
        try {
          data = JSON.parse(rawText);
        } catch {
          throw new Error(
            `Server returned an invalid response (${response.status}).`
          );
        }
      }

      if (
        !response.ok &&
        mode === "login" &&
        response.status === 403 &&
        data?.error === "Please verify your email before signing in."
      ) {
        setVerificationEmail(cleanEmail);
        setPassword("");
        setMessage(
          "Please verify your email first. You can resend the verification email below."
        );
        return;
      }

      if (!response.ok) {
        throw new Error(
          data?.error ||
          `Authentication failed (${response.status}).`
        );
      }

      if (mode === "register" && data?.verificationRequired) {
        setVerificationEmail(cleanEmail);
        setMessage(
          data?.message ||
          "Account created. Please check your email and verify your account before signing in."
        );
        setPassword("");
        return;
      }

      if (!data?.token) {
        throw new Error("Authentication token was not returned.");
      }

      localStorage.setItem("vikop-auth-token", data.token);

      if (data.user) {
        localStorage.setItem(
          "vikop-auth-user",
          JSON.stringify(data.user)
        );
      }

      onLogin(data.token, data.user || null);
    } catch (err) {
      console.error("Authentication error:", err);

      setError(
        err?.message ||
        "Unable to connect to the server. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  async function sendSignupOtp() {
    setError("");
    setMessage("");

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Please enter a valid email address first.");
      return;
    }

    try {
      setOtpLoading(true);
      const response = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({ email: cleanEmail })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || "Unable to send OTP.");

      setOtpSent(true);
      setOtp("");
      setOtpVerified(false);
      setVerificationToken("");
      setMessage(data?.message || "OTP sent. Check your inbox and spam folder.");
    } catch (err) {
      setError(err?.message || "Unable to send OTP. Please try again.");
    } finally {
      setOtpLoading(false);
    }
  }

  async function verifySignupOtp() {
    setError("");
    setMessage("");

    try {
      setOtpLoading(true);
      const response = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || "OTP verification failed.");
      if (!data?.verified || !data?.verificationToken) {
        throw new Error("Verification token was not returned by the server.");
      }

      setVerificationToken(data.verificationToken);
      setOtpVerified(true);
      setMessage("Your email has been verified. You can now create your account.");
    } catch (err) {
      setOtpVerified(false);
      setVerificationToken("");
      setError(err?.message || "Unable to verify OTP.");
    } finally {
      setOtpLoading(false);
    }
  }

  async function resendVerificationEmail() {
    setError("");
    setMessage("");

    try {
      setResendLoading(true);

      const response = await fetch(
        "/api/auth/resend-verification",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json"
          },
          body: JSON.stringify({
            email: verificationEmail
          })
        }
      );

      const rawText = await response.text();

      let data = {};

      if (rawText.trim()) {
        try {
          data = JSON.parse(rawText);
        } catch {
          throw new Error(
            `Server returned an invalid response (${response.status}).`
          );
        }
      }

      if (!response.ok) {
        throw new Error(
          data?.error ||
          `Unable to resend verification email (${response.status}).`
        );
      }

      setMessage(
        data?.message ||
        "A new verification email has been sent. Please check your inbox and spam folder."
      );
    } catch (err) {
      console.error("Resend verification error:", err);

      setError(
        err?.message ||
        "Unable to resend the verification email. Please try again."
      );
    } finally {
      setResendLoading(false);
    }
  }


  async function requestPasswordReset() {
    setError("");
    setMessage("");
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Please enter a valid email address first.");
      return;
    }
    try {
      setOtpLoading(true);
      const response = await fetch("/api/auth/request-password-reset", {
        method: "POST",
        headers: {"Content-Type": "application/json", Accept: "application/json"},
        body: JSON.stringify({email: cleanEmail})
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || "Unable to send reset code.");
      setResetOtpSent(true);
      setResetOtp("");
      setPassword("");
      setMessage(data?.message || "If the account exists, a reset code has been sent to your email.");
    } catch (err) {
      setError(err?.message || "Unable to send reset code.");
    } finally {
      setOtpLoading(false);
    }
  }

  async function resetPassword(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (resetOtp.length !== 6) {
      setError("Please enter the 6-digit reset code.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("New password and confirm password do not match.");
      return;
    }
    try {
      setLoading(true);
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: {"Content-Type": "application/json", Accept: "application/json"},
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: resetOtp,
          newPassword: password
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || "Unable to reset password.");
      setMode("login");
      setPassword("");
      setConfirmPassword("");
      setResetOtp("");
      setResetOtpSent(false);
      setMessage(data?.message || "Password reset successful. Please log in with your new password.");
    } catch (err) {
      setError(err?.message || "Unable to reset password.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="auth-panel">
      <div className="auth-card">
        <div className="auth-header">
          <div className="brand-icon">🐟</div>

          <h2>
            VikoP <span>AI</span>
          </h2>

          <p>
            {mode === "login"
              ? "Login to your business workspace"
              : mode === "register"
                ? "Create your business workspace"
                : "Reset your password"}
          </p>
        </div>

        {mode !== "reset" && <div className="auth-tabs">
          <button
            type="button"
            className={mode === "login" ? "active" : ""}
            onClick={() => {
              setMode("login");
              setError("");
              setMessage("");
              setVerificationEmail("");
              setOtp("");
              setOtpSent(false);
              setOtpVerified(false);
              setVerificationToken("");
            }}
            disabled={loading}
          >
            Login
          </button>

          <button
            type="button"
            className={mode === "register" ? "active" : ""}
            onClick={() => {
              setMode("register");
              setError("");
              setMessage("");
              setVerificationEmail("");
              setOtp("");
              setOtpSent(false);
              setOtpVerified(false);
              setVerificationToken("");
            }}
            disabled={loading}
          >
            Create Account
          </button>
        </div>}

        {mode === "login" && (
          <button type="button" className="auth-otp-button"
            onClick={() => {
              setMode("reset"); setError(""); setMessage("");
              setPassword(""); setResetOtp(""); setResetOtpSent(false);
            }} disabled={loading}>Forgot Password?</button>
        )}
        {mode === "reset" && (
          <button type="button" className="auth-otp-button"
            onClick={() => {
              setMode("login"); setError(""); setMessage("");
              setResetOtp(""); setResetOtpSent(false);
            }}>Back to Login</button>
        )}

        <form onSubmit={mode === "reset" ? resetPassword : submit}>
          {mode === "register" && (
            <>
              <div className="auth-field">
                <label>Your Name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  autoComplete="name"
                  disabled={loading}
                />
              </div>

              <div className="auth-field">
                <label>Business Name</label>
                <input
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Your company name"
                  autoComplete="organization"
                  disabled={loading}
                />
              </div>

              <div className="auth-field">
                <label>Industry</label>
                <input
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="Real Estate, Gym, Restaurant..."
                  disabled={loading}
                />
              </div>
            </>
          )}

          <div className="auth-field">
            <label>Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setOtp("");
                setOtpSent(false);
                setOtpVerified(false);
                setVerificationToken("");
                setMessage("");
                setError("");
              }}
              placeholder="you@company.com"
              autoComplete="email"
              disabled={loading || otpLoading}
            />
          </div>

          {mode === "reset" && (
            <div className="auth-otp-section">
              <button type="button" className="auth-otp-button"
                onClick={requestPasswordReset} disabled={otpLoading || loading}>
                {otpLoading ? "Sending..." : resetOtpSent ? "Resend Reset Code" : "Send Reset Code"}
              </button>
              {resetOtpSent && (
                <div className="auth-reset-otp-wrap">
                  <div className="auth-reset-otp-boxes" aria-hidden="true">
                    {Array.from({ length: 6 }, (_, index) => (
                      <span className={resetOtp[index] ? "filled" : ""} key={index}>
                        {resetOtp[index] || ""}
                      </span>
                    ))}
                  </div>
                  <input
                    className="auth-reset-otp-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={resetOtp}
                    onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    aria-label="Enter six digit password reset code"
                    disabled={otpLoading || loading}
                  />
                </div>
              )}
            </div>
          )}

          {mode === "register" && (
            <div className="auth-otp-section">
              <button
                type="button"
                className="auth-otp-button"
                onClick={sendSignupOtp}
                disabled={loading || otpLoading || otpVerified}
              >
                {otpLoading ? "Please wait..." : otpSent ? "Resend OTP" : "Send OTP"}
              </button>

              {otpSent && !otpVerified && (
                <div className="auth-otp-verify">
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="Enter 6-digit OTP"
                    disabled={otpLoading || loading}
                  />
                  <button
                    type="button"
                    className="auth-otp-button"
                    onClick={verifySignupOtp}
                    disabled={otpLoading || loading || otp.length !== 6}
                  >
                    {otpLoading ? "Verifying..." : "Verify OTP"}
                  </button>
                </div>
              )}

              {otpVerified && (
                <div className="auth-otp-success" role="status">
                  ✓ Email verified successfully
                </div>
              )}
            </div>
          )}

          {(mode !== "reset" || resetOtpSent) && <div className="auth-field">
            <label>{mode === "reset" ? "New Password" : "Password"}</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              autoComplete={
                mode === "login"
                  ? "current-password"
                  : "new-password"
              }
              disabled={loading}
            />
          </div>}

          {mode === "reset" && resetOtpSent && (
            <div className="auth-field">
              <label>Confirm New Password</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                autoComplete="new-password"
                disabled={loading}
              />
            </div>
          )}

          {message && (
            <div className="auth-note" role="status">
              {message}
            </div>
          )}

          {verificationEmail && (
            <button
              type="button"
              className="auth-submit"
              onClick={resendVerificationEmail}
              disabled={loading || resendLoading}
            >
              {resendLoading
                ? "Sending..."
                : "Resend Verification Email"}
            </button>
          )}

          {error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="auth-submit"
            disabled={loading || (mode === "register" && !otpVerified) || (mode === "reset" && (!resetOtpSent || resetOtp.length !== 6))}
          >
            {loading
              ? "Please wait..."
              : mode === "login"
                ? "Login"
                : mode === "reset"
                  ? "Reset Password"
                  : "Create Business Account"}
          </button>
        </form>

        <small className="auth-note">
          Your business account keeps your company workspace separate from
          other businesses.
        </small>
      </div>
    </section>
  );
}
