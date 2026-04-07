"use client";

import { useState, useEffect, useRef } from "react";
import {
  ShieldCheck, Lock, Wifi, Eye, EyeOff,
  Copy, Check, ArrowLeft, KeyRound, UserPlus,
  LogIn, Import, AlertTriangle, RefreshCw, HelpCircle,
} from "lucide-react";
import { useMessenger } from "@/lib/messenger-store";
import { loadStoredIdentity, formatUsername } from "@/lib/identity";
import { cn } from "@/lib/utils";
import { RecoveryView } from "./recovery-view";
import {
  wrapSecretKey,
  unwrapSecretKey,
  storePinAuth,
  hasPinAuth,
  getPinAuthData,
  getPinHint,
  clearPinAuth,
} from "@/lib/pin-auth";
import { OnboardingProgressStepper, type OnboardingStepKey } from "./onboarding-progress-stepper";

// ── View states ───────────────────────────────────────────────────────────────

type View = "landing" | "resume" | "register" | "register-key" | "register-pin" | "login" | "import" | "recovery";

// Map view to onboarding step key for progress tracking
function getViewStep(view: View): OnboardingStepKey {
  switch (view) {
    case "landing":
    case "resume":
    case "login":
    case "import":
    case "recovery":
      return "landing";
    case "register":
      return "username";
    case "register-key":
      return "save-key";
    case "register-pin":
      return "pin";
    default:
      return "landing";
  }
}

// ── Main onboarding component ─────────────────────────────────────────────────

export function Onboarding() {
  const [view, setView] = useState<View>("landing");
  const [storedUsername, setStoredUsername] = useState<string | null>(null);
  const { initialized, pendingUsername } = useMessenger();
  const hasInitializedRef = useRef(false);

  // Animation state for step transitions
  const [animationState, setAnimationState] = useState<"idle" | "entering" | "exiting">("entering");
  const [displayView, setDisplayView] = useState<View>("landing");
  const ANIMATION_DURATION = 350; // ms — matches onboarding-step-in

  const transitionToView = (newView: View) => {
    if (newView === view) return;
    setAnimationState("exiting");
    setTimeout(() => {
      setDisplayView(newView);
      setView(newView);
      setAnimationState("entering");
      setTimeout(() => setAnimationState("idle"), ANIMATION_DURATION);
    }, 250); // matches onboarding-step-out duration
  };

  // Map view to step key for the progress stepper
  const currentStep = getViewStep(view);

  // Track if we've ever been initialized
  useEffect(() => {
    if (initialized) {
      hasInitializedRef.current = true;
    }
  }, [initialized]);

  useEffect(() => {
    // Don't check stored identity if we're already initialized or registering
    // Also don't show ResumeView if we've been initialized before (prevents flicker)
    if (initialized || pendingUsername || hasInitializedRef.current) return;

    const record = loadStoredIdentity();
    if (record) {
      setStoredUsername(record.username);
      setDisplayView("resume");
      setView("resume");
    }
  }, [initialized, pendingUsername]);

  // Reset initialization ref on logout so ResumeView is shown
  useEffect(() => {
    const handler = () => {
      hasInitializedRef.current = false;
    };
    window.addEventListener("jimmix:logout", handler);
    return () => window.removeEventListener("jimmix:logout", handler);
  }, []);

  const handleRecovered = (secretKey: string) => {
    // Auto-fill the recovered key in login form
    setView("login");
    // Store temporarily for auto-login
    localStorage.setItem("jimmix_recovered_key", secretKey);
  };

  return (
    <div className="flex h-screen w-full items-center justify-center bg-[var(--chat-bg)]">
      <div className="w-full max-w-sm mx-4">
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-20 h-20 rounded-3xl bg-primary flex items-center justify-center mb-4 shadow-lg shadow-primary/30">
            <ShieldCheck className="w-10 h-10 text-primary-foreground" strokeWidth={1.5} />
          </div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight">Jimmix</h1>
          <p className="text-muted-foreground text-sm mt-1 font-mono">End-to-end encrypted · P2P</p>
        </div>

        {/* Progress stepper — only shown during registration flow */}
        {currentStep !== "landing" && (
          <OnboardingProgressStepper currentStep={currentStep} />
        )}

        {/* View router with animation */}
        <div
          key={displayView}
          className={cn(
            animationState === "entering" && "animate-onboarding-step-in",
            animationState === "exiting" && "animate-onboarding-step-out",
          )}
        >
          {displayView === "landing"      && <LandingView setView={transitionToView} onRecover={() => transitionToView("recovery")} />}
          {displayView === "resume"       && <ResumeView storedUsername={storedUsername!} setView={transitionToView} />}
          {displayView === "register"     && <RegisterView setView={transitionToView} />}
          {displayView === "register-key" && <RegisterKeyView setView={transitionToView} />}
          {displayView === "register-pin" && <RegisterPinView setView={transitionToView} />}
          {displayView === "login"        && <LoginView setView={transitionToView} onRecover={() => transitionToView("recovery")} />}
          {displayView === "import"       && <ImportView setView={transitionToView} />}
          {displayView === "recovery"     && <RecoveryView setView={transitionToView} onRecovered={handleRecovered} />}
        </div>
      </div>
    </div>
  );
}

// ── Landing ───────────────────────────────────────────────────────────────────

function LandingView({ setView, onRecover }: { setView: (v: View) => void; onRecover: () => void }) {
  return (
    <div className="flex flex-col gap-3">
      <FeatureBadges />
      <button
        onClick={() => setView("register")}
        className="w-full flex items-center justify-center gap-2 rounded-2xl bg-primary py-3 text-sm font-semibold text-primary-foreground hover:opacity-90 active:scale-[0.98] transition"
        aria-label="Create new account"
      >
        <UserPlus className="w-4 h-4" aria-hidden="true" />
        Create new account
      </button>
      <button
        onClick={() => setView("login")}
        className="w-full flex items-center justify-center gap-2 rounded-2xl border border-border bg-card py-3 text-sm font-semibold text-foreground hover:bg-muted active:scale-[0.98] transition"
        aria-label="Sign in with secret key"
      >
        <LogIn className="w-4 h-4" aria-hidden="true" />
        Sign in with secret key
      </button>
      <button
        onClick={() => setView("import")}
        className="w-full flex items-center justify-center gap-2 rounded-2xl border border-border bg-card py-3 text-sm font-semibold text-foreground hover:bg-muted active:scale-[0.98] transition"
        aria-label="Import from another device"
      >
        <Import className="w-4 h-4" aria-hidden="true" />
        Import from another device
      </button>
      <button
        onClick={onRecover}
        className="w-full flex items-center justify-center gap-2 rounded-2xl border border-border bg-card py-3 text-sm font-semibold text-foreground hover:bg-muted active:scale-[0.98] transition"
        aria-label="Recover access via friends"
      >
        <HelpCircle className="w-4 h-4" aria-hidden="true" />
        Recover access via friends
      </button>
      <p className="text-center text-xs text-muted-foreground mt-1 leading-relaxed">
        Your identity and keys never leave your device unencrypted.
      </p>
    </div>
  );
}

// ── Resume (stored identity on this device) ───────────────────────────────────

function ResumeView({
  storedUsername,
  setView,
}: {
  storedUsername: string;
  setView: (v: View) => void;
}) {
  const { resume } = useMessenger();
  const [secretKey, setSecretKey] = useState("");
  const [pin, setPin] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const usePin = hasPinAuth();
  const pinHint = getPinHint();

  const handleResume = async () => {
    setLoading(true);
    setError("");
    try {
      let key = secretKey.trim();
      if (usePin) {
        if (!pin || pin.length !== 6) { setError("Enter your 6-digit PIN"); setLoading(false); return; }
        const authData = getPinAuthData();
        if (!authData) { setError("PIN data not found"); setLoading(false); return; }
        key = await unwrapSecretKey(authData.wrappedKey, authData.salt, pin);
      }
      if (!key) { setError("Enter your secret key"); setLoading(false); return; }
      await resume(key);
    } catch (e) {
      setError(usePin ? "Incorrect PIN. Try again or use your secret key." : (e as Error).message);
      setLoading(false);
    }
  };

  return (
    <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
      <div className="flex items-center gap-2 mb-4">
        <div className="w-9 h-9 rounded-full bg-primary/15 flex items-center justify-center">
          <KeyRound className="w-4 h-4 text-primary" />
        </div>
        <div>
          <div className="text-sm font-semibold text-foreground">Welcome back</div>
          <div className="text-xs text-muted-foreground font-mono">{formatUsername(storedUsername)}</div>
        </div>
      </div>

      {usePin ? (
        <>
          <label className="block text-xs font-medium text-foreground mb-1.5">PIN</label>
          <div className="flex items-center rounded-xl border border-input bg-background px-3 py-2.5 focus-within:ring-2 focus-within:ring-ring transition mb-3">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pin}
              onChange={(e) => { setPin(e.target.value.replace(/\D/g, "")); setError(""); }}
              onKeyDown={(e) => e.key === "Enter" && handleResume()}
              placeholder="Enter 6-digit PIN"
              autoFocus
              className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none tracking-widest"
            />
          </div>
          {pinHint && (
            <p className="text-xs text-muted-foreground mb-3">
              Hint: your key starts with <strong className="text-foreground font-mono">{pinHint}</strong>
            </p>
          )}
          <button
            onClick={() => { clearPinAuth(); setPin(""); setSecretKey(""); }}
            className="text-xs text-muted-foreground hover:text-foreground transition mb-3"
          >
            Use secret key instead
          </button>
        </>
      ) : (
        <>
          <SecretKeyInput
            value={secretKey}
            show={show}
            onToggle={() => setShow(!show)}
            onChange={(v) => { setSecretKey(v); setError(""); }}
            onEnter={handleResume}
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            label="Your secret key"
          />
        </>
      )}
      {error && <ErrorMsg text={error} />}

      <button
        onClick={handleResume}
        disabled={loading}
        className="mt-4 w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 active:scale-[0.98] transition disabled:opacity-50"
      >
        {loading ? "Unlocking…" : "Enter Jimmix"}
      </button>

      <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
        <button
          onClick={() => setView("login")}
          className="flex items-center gap-1 hover:text-foreground transition"
          aria-label="Switch to a different account"
        >
          <RefreshCw className="w-3 h-3" aria-hidden="true" /> Different account
        </button>
        <button
          onClick={() => setView("landing")}
          className="flex items-center gap-1 hover:text-foreground transition"
          aria-label="Go back"
        >
          <ArrowLeft className="w-3 h-3" aria-hidden="true" /> Back
        </button>
      </div>
    </div>
  );
}

// ── Register Step 1: pick username ────────────────────────────────────────────

interface RegisterState {
  username: string;
  secretKey: string;
}

// Persist pending registration in sessionStorage so it survives HMR/page reload
const PENDING_KEY = "jimmix:pending-registration";

interface RegisterState {
  username: string;
  secretKey: string;
}

function getPendingRegister(): RegisterState | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function setPendingRegister(state: RegisterState | null): void {
  if (state) {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(state));
  } else {
    sessionStorage.removeItem(PENDING_KEY);
  }
}

function RegisterView({ setView }: { setView: (v: View) => void }) {
  const { register } = useMessenger();
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleNext = async () => {
    const clean = username.replace(/^@+/, "").toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (!clean || clean.length < 3) {
      setError("Username must be at least 3 characters (a–z, 0–9, _)");
      return;
    }
    setLoading(true);
    setError("");
    try {
      // register() internally generates the key, starts the session, AND returns the key
      const secretKey = await register(clean);
      setPendingRegister({ username: clean, secretKey });
      setView("register-key");
    } catch (e) {
      setError((e as Error).message);
      setLoading(false);
    }
  };

  return (
    <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
      <button
        onClick={() => setView("landing")}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition mb-4"
      >
        <ArrowLeft className="w-3 h-3" /> Back
      </button>

      <h2 className="text-base font-semibold text-foreground mb-1">Create account</h2>
      <p className="text-xs text-muted-foreground mb-4">
        Choose a unique username. It will be your permanent identity — you can use it from any device.
      </p>

      <label className="block text-xs font-medium text-foreground mb-1.5">Username</label>
      <div className="flex items-center rounded-xl border border-input bg-background px-3 py-2.5 focus-within:ring-2 focus-within:ring-ring transition">
        <span className="text-muted-foreground text-sm mr-0.5 select-none">@</span>
        <input
          type="text"
          value={username}
          onChange={(e) => { setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "")); setError(""); }}
          onKeyDown={(e) => e.key === "Enter" && handleNext()}
          placeholder="username"
          maxLength={24}
          autoFocus
          className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
        />
      </div>
      {error && <ErrorMsg text={error} />}

      <button
        onClick={handleNext}
        disabled={loading}
        className="mt-4 w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 active:scale-[0.98] transition disabled:opacity-50"
      >
        {loading ? "Creating identity…" : "Continue"}
      </button>
    </div>
  );
}

// ── Register Step 2: show secret key ─────────────────────────────────────────

function RegisterKeyView({ setView }: { setView: (v: View) => void }) {
  const { finalizeRegistration } = useMessenger();
  const [copied, setCopied] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const pending = getPendingRegister();
  if (!pending) {
    return null;
  }

  const { username, secretKey } = pending;

  const copy = async () => {
    await navigator.clipboard.writeText(secretKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  const handleContinue = () => {
    if (!confirmed) return;
    setView("register-pin");
  };

  const handleSkipPin = async () => {
    setPendingRegister(null);
    await finalizeRegistration();
  };

  return (
    <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
      <button
        onClick={() => setView("register")}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition mb-4"
      >
        <ArrowLeft className="w-3 h-3" /> Back
      </button>

      <div className="flex items-center gap-2 mb-4">
        <div className="w-8 h-8 rounded-full bg-amber-500/15 flex items-center justify-center">
          <AlertTriangle className="w-4 h-4 text-amber-500" />
        </div>
        <h2 className="text-sm font-semibold text-foreground">Save your secret key</h2>
      </div>

      <p className="text-xs text-muted-foreground mb-3 leading-relaxed">
        This key is the <strong className="text-foreground">only way</strong> to access your account
        on another device or after clearing your browser. It is never sent to any server.
      </p>

      <div className="rounded-xl bg-muted border border-border p-3 mb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="font-mono text-sm text-foreground tracking-widest break-all select-all leading-relaxed">
            {secretKey}
          </div>
          <button
            onClick={copy}
            className="shrink-0 p-2 rounded-lg bg-card hover:bg-[var(--sidebar-hover)] border border-border transition"
            title="Copy secret key"
          >
            {copied ? <Check className="w-4 h-4 text-primary" /> : <Copy className="w-4 h-4 text-muted-foreground" />}
          </button>
        </div>
      </div>

      <div className="rounded-xl bg-primary/8 border border-primary/20 p-3 mb-4 text-xs text-muted-foreground leading-relaxed">
        <strong className="text-foreground">Your account:</strong> {formatUsername(username)}<br />
        Your peer ID is derived from your username and is the same everywhere.
      </div>

      <label className="flex items-start gap-2.5 cursor-pointer select-none mb-4">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          className="mt-0.5 rounded accent-primary cursor-pointer"
        />
        <span className="text-xs text-muted-foreground leading-relaxed">
          I have saved my secret key in a safe place. I understand it cannot be recovered.
        </span>
      </label>

      <button
        onClick={handleContinue}
        disabled={!confirmed}
        className="w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 active:scale-[0.98] transition disabled:opacity-50 mb-2"
      >
        Set up PIN (optional)
      </button>
      <button
        onClick={handleSkipPin}
        className="w-full rounded-xl border border-border py-2.5 text-sm font-semibold text-foreground hover:bg-muted active:scale-[0.98] transition"
      >
        Skip — enter with secret key only
      </button>
    </div>
  );
}

// ── Register Step 3: optional PIN setup ──────────────────────────────────────

function RegisterPinView({ setView }: { setView: (v: View) => void }) {
  const { finalizeRegistration } = useMessenger();
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const pending = getPendingRegister();
  if (!pending) return null;

  const { secretKey } = pending;

  const handleSetupPin = async () => {
    if (pin.length !== 6 || !/^\d{6}$/.test(pin)) {
      setError("PIN must be exactly 6 digits");
      return;
    }
    if (pin !== confirmPin) {
      setError("PINs do not match");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { wrappedKey, salt, hint } = await wrapSecretKey(secretKey, pin);
      storePinAuth(wrappedKey, salt, hint);
      // CRITICAL: finalizeRegistration FIRST, only clear pending on success.
      // If we clear pending first and finalizeRegistration fails (e.g. HMR),
      // no view can render → blank screen.
      await finalizeRegistration();
      setPendingRegister(null);
    } catch (e) {
      setError((e as Error).message);
      setLoading(false);
      // Do NOT clear pending — user can retry with the same secretKey
    }
  };

  const handleSkip = async () => {
    setLoading(true);
    setError("");
    try {
      // CRITICAL: finalizeRegistration FIRST, only clear pending on success
      await finalizeRegistration();
      setPendingRegister(null);
    } catch (e) {
      setError((e as Error).message);
      setLoading(false);
    }
  };

  return (
    <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
      <button
        onClick={() => setView("register-key")}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition mb-4"
      >
        <ArrowLeft className="w-3 h-3" /> Back
      </button>

      <div className="flex items-center gap-2 mb-4">
        <div className="w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center">
          <KeyRound className="w-4 h-4 text-primary" />
        </div>
        <h2 className="text-sm font-semibold text-foreground">Set up a PIN</h2>
      </div>

      <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
        Create a 6-digit PIN for quick login on this device. Your secret key will be encrypted with the PIN
        and stored locally. You can always use your secret key instead.
      </p>

      <label className="block text-xs font-medium text-foreground mb-1.5">PIN</label>
      <div className="flex items-center rounded-xl border border-input bg-background px-3 py-2.5 focus-within:ring-2 focus-within:ring-ring transition mb-3">
        <input
          type="password"
          inputMode="numeric"
          maxLength={6}
          value={pin}
          onChange={(e) => { setPin(e.target.value.replace(/\D/g, "")); setError(""); }}
          onKeyDown={(e) => e.key === "Enter" && handleSetupPin()}
          placeholder="Enter 6-digit PIN"
          autoFocus
          className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none tracking-widest"
        />
      </div>

      <label className="block text-xs font-medium text-foreground mb-1.5">Confirm PIN</label>
      <div className="flex items-center rounded-xl border border-input bg-background px-3 py-2.5 focus-within:ring-2 focus-within:ring-ring transition mb-3">
        <input
          type="password"
          inputMode="numeric"
          maxLength={6}
          value={confirmPin}
          onChange={(e) => { setConfirmPin(e.target.value.replace(/\D/g, "")); setError(""); }}
          onKeyDown={(e) => e.key === "Enter" && handleSetupPin()}
          placeholder="Confirm 6-digit PIN"
          className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none tracking-widest"
        />
      </div>

      {error && <ErrorMsg text={error} />}

      <button
        onClick={handleSetupPin}
        disabled={loading}
        className="w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 active:scale-[0.98] transition disabled:opacity-50 mb-2"
      >
        {loading ? "Setting up…" : "Set PIN and enter Jimmix"}
      </button>
      <button
        onClick={handleSkip}
        className="w-full rounded-xl border border-border py-2.5 text-sm font-semibold text-foreground hover:bg-muted active:scale-[0.98] transition"
      >
        Skip — use secret key only
      </button>
    </div>
  );
}

// ── Login (sign in with username + key or PIN) ───────────────────────────────

function LoginView({ setView, onRecover }: { setView: (v: View) => void; onRecover: () => void }) {
  const { login, resume } = useMessenger();
  const [username, setUsername] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Check if PIN auth is available for this device
  const usePin = hasPinAuth();
  const pinHint = getPinHint();
  const [pin, setPin] = useState("");
  const [usePinLogin, setUsePinLogin] = useState(usePin);

  // Auto-fill recovered key if available
  useEffect(() => {
    const recovered = localStorage.getItem("jimmix_recovered_key");
    if (recovered) {
      setSecretKey(recovered);
      localStorage.removeItem("jimmix_recovered_key");
    }
  }, []);

  const handleLogin = async () => {
    const clean = username.replace(/^@+/, "").toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (!clean) { setError("Enter your username"); return; }

    setLoading(true);
    setError("");
    try {
      if (usePinLogin) {
        // PIN-based login
        if (!pin || pin.length !== 6) { setError("Enter your 6-digit PIN"); setLoading(false); return; }
        const authData = getPinAuthData();
        if (!authData) { setError("PIN data not found on this device"); setLoading(false); return; }
        const key = await unwrapSecretKey(authData.wrappedKey, authData.salt, pin);
        await resume(key);
      } else {
        // Secret key login
        if (!secretKey.trim()) { setError("Enter your secret key"); setLoading(false); return; }
        await login(clean, secretKey.trim());
      }
    } catch (e) {
      setError(usePinLogin ? "Incorrect PIN. Try again or use your secret key." : (e as Error).message);
      setLoading(false);
    }
  };

  return (
    <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
      <button
        onClick={() => setView("landing")}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition mb-4"
      >
        <ArrowLeft className="w-3 h-3" /> Back
      </button>

      <h2 className="text-base font-semibold text-foreground mb-1">Sign in</h2>
      <p className="text-xs text-muted-foreground mb-4">
        {usePinLogin
          ? "Use your PIN or switch to secret key login."
          : "Enter your username and secret key to restore your identity on this device."}
      </p>

      {usePin && (
        <button
          type="button"
          onClick={() => setUsePinLogin(!usePinLogin)}
          className="mb-3 text-xs text-primary hover:underline"
        >
          {usePinLogin ? "Use secret key instead" : "Use PIN instead"}
        </button>
      )}

      <label className="block text-xs font-medium text-foreground mb-1.5">Username</label>
      <div className="flex items-center rounded-xl border border-input bg-background px-3 py-2.5 focus-within:ring-2 focus-within:ring-ring transition mb-3">
        <span className="text-muted-foreground text-sm mr-0.5 select-none">@</span>
        <input
          type="text"
          value={username}
          onChange={(e) => { setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "")); setError(""); }}
          placeholder="username"
          maxLength={24}
          autoFocus
          className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
        />
      </div>

      {usePinLogin ? (
        <>
          <label className="block text-xs font-medium text-foreground mb-1.5">PIN</label>
          <input
            type="text"
            inputMode="numeric"
            value={pin}
            onChange={(e) => { setPin(e.target.value.replace(/\D/g, "").slice(0, 6)); setError(""); }}
            onKeyDown={(e) => e.key === "Enter" && handleLogin()}
            placeholder="Enter 6-digit PIN"
            maxLength={6}
            className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition mb-2 tracking-[0.5em] text-center font-mono"
          />
          {pinHint && (
            <p className="text-xxs text-muted-foreground mb-3">
              Hint: your key starts with <strong className="text-foreground font-mono">{pinHint}</strong>
            </p>
          )}
        </>
      ) : (
        <SecretKeyInput
          value={secretKey}
          show={show}
          onToggle={() => setShow(!show)}
          onChange={(v) => { setSecretKey(v); setError(""); }}
          onEnter={handleLogin}
          placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
          label="Secret key"
        />
      )}
      {error && <ErrorMsg text={error} />}

      <button
        onClick={handleLogin}
        disabled={loading}
        className="mt-4 w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 active:scale-[0.98] transition disabled:opacity-50"
      >
        {loading ? "Unlocking identity…" : "Sign in"}
      </button>

      <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
        <button
          onClick={onRecover}
          className="flex items-center gap-1 hover:text-foreground transition"
        >
          <HelpCircle className="w-3 h-3" /> Forgot key?
        </button>
        <button
          onClick={() => setView("register")}
          className="flex items-center gap-1 hover:text-foreground transition"
        >
          Create account
        </button>
      </div>
    </div>
  );
}

// ── Import bundle from another device ────────────────────────────────────────

function ImportView({ setView }: { setView: (v: View) => void }) {
  const { importBundle } = useMessenger();
  const [bundle, setBundle] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleImport = async () => {
    if (!bundle.trim()) { setError("Paste your identity bundle"); return; }
    if (!secretKey.trim()) { setError("Enter your secret key"); return; }
    setLoading(true);
    setError("");
    try {
      await importBundle(bundle.trim(), secretKey.trim());
    } catch (e) {
      setError((e as Error).message);
      setLoading(false);
    }
  };

  return (
    <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
      <button
        onClick={() => setView("landing")}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition mb-4"
      >
        <ArrowLeft className="w-3 h-3" /> Back
      </button>

      <h2 className="text-base font-semibold text-foreground mb-1">Import identity</h2>
      <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
        In Jimmix Settings on your other device, tap <strong className="text-foreground">Export Identity Bundle</strong>.
        Paste the bundle and enter your secret key here.
      </p>

      <label className="block text-xs font-medium text-foreground mb-1.5">Identity bundle</label>
      <textarea
        value={bundle}
        onChange={(e) => { setBundle(e.target.value); setError(""); }}
        placeholder="Paste your base64 identity bundle here…"
        rows={3}
        className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition resize-none font-mono mb-3"
      />

      <SecretKeyInput
        value={secretKey}
        show={show}
        onToggle={() => setShow(!show)}
        onChange={(v) => { setSecretKey(v); setError(""); }}
        onEnter={handleImport}
        placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
        label="Secret key"
      />
      {error && <ErrorMsg text={error} />}

      <button
        onClick={handleImport}
        disabled={loading}
        className="mt-4 w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 active:scale-[0.98] transition disabled:opacity-50"
      >
        {loading ? "Importing…" : "Import and enter Jimmix"}
      </button>
    </div>
  );
}

// ── Shared sub-components ─────────────────────────────────────────────────────

function FeatureBadges() {
  return (
    <div className="grid grid-cols-3 gap-2 mb-2">
      {[
        { icon: Lock, label: "AES-256-GCM" },
        { icon: Wifi, label: "WebRTC P2P" },
        { icon: ShieldCheck, label: "No server storage" },
      ].map(({ icon: Icon, label }) => (
        <div
          key={label}
          className="flex flex-col items-center gap-1.5 rounded-xl bg-card border border-border p-3 text-center"
        >
          <Icon className="w-4 h-4 text-primary" strokeWidth={1.5} />
          <span className="text-xs text-muted-foreground leading-tight">{label}</span>
        </div>
      ))}
    </div>
  );
}

function SecretKeyInput({
  value,
  show,
  onToggle,
  onChange,
  onEnter,
  placeholder,
  label,
}: {
  value: string;
  show: boolean;
  onToggle: () => void;
  onChange: (v: string) => void;
  onEnter: () => void;
  placeholder: string;
  label: string;
}) {
  return (
    <>
      <label className="block text-xs font-medium text-foreground mb-1.5">{label}</label>
      <div className="flex items-center rounded-xl border border-input bg-background px-3 py-2.5 focus-within:ring-2 focus-within:ring-ring transition">
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onEnter()}
          placeholder={placeholder}
          className={cn(
            "flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none",
            !show && "tracking-widest"
          )}
          autoComplete="off"
          spellCheck={false}
        />
        <button
          type="button"
          onClick={onToggle}
          className="ml-2 text-muted-foreground hover:text-foreground transition"
          tabIndex={-1}
        >
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </>
  );
}

function ErrorMsg({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-1.5 mt-2">
      <AlertTriangle className="w-3.5 h-3.5 text-destructive shrink-0 mt-0.5" />
      <p className="text-xs text-destructive leading-tight">{text}</p>
    </div>
  );
}
