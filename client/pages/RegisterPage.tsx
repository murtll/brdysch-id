import { isExternalRedirect, resolveSafeNextUrl } from "@shared/redirect";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { describeApiError, errorText } from "@/api/client";
import { BrandCorner } from "@/components/Brand";
import { Button } from "@/components/Button";
import { EmailVerification } from "@/components/EmailVerification";
import { Field, Input } from "@/components/Field";
import { GoogleButton } from "@/components/GoogleButton";
import { useAuthStore } from "@/store/authStore";

export function RegisterPage() {
  const [params] = useSearchParams();
  const status = useAuthStore((s) => s.status);
  const allowedOrigins = useAuthStore((s) => s.allowedOrigins);
  const register = useAuthStore((s) => s.register);
  const navigate = useNavigate();

  const next = resolveSafeNextUrl(params.get("next"), allowedOrigins, "/apps");

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const oauthError = params.get("error");
  const [error, setError] = useState<string | null>(
    oauthError === "oauth_failed" || oauthError === "oauth_unavailable" ? errorText(oauthError) : null,
  );
  const [busy, setBusy] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  const goNext = (target: string) => {
    if (isExternalRedirect(target)) {
      window.location.assign(target);
    } else {
      navigate(target, { replace: true });
    }
  };

  useEffect(() => {
    if (status === "authenticated") {
      goNext(next);
    }
  }, [status, next]);

  const passwordTooShort = password.length > 0 && password.length < 8;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (passwordTooShort) return;
    setBusy(true);
    setError(null);
    try {
      const address = email.trim();
      await register(address, name.trim(), password);
      setPassword("");
      setPendingEmail(address);
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="relative flex min-h-full items-center justify-center bg-surface-sunken px-4 py-10">
      <BrandCorner />
      <div className="w-full max-w-sm rounded-md border border-line bg-surface p-6 shadow-sm">
        {pendingEmail !== null ? (
          <EmailVerification
            email={pendingEmail}
            onVerified={() => goNext(next)}
            onChangeEmail={() => {
              setPendingEmail(null);
              setError(null);
            }}
          />
        ) : (
          <>
            <h1 className="text-lg font-semibold text-ink">Create account</h1>
            <p className="mt-1 text-[13px] text-ink-muted">Single account for Brdysch & Brdysch Office.</p>

            <div className="mt-5">
              <GoogleButton next={next} />
            </div>

            <form className="mt-5 flex flex-col gap-4" onSubmit={submit} noValidate>
              {error ? (
                <p role="alert" className="rounded-sm border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger">
                  {error}
                </p>
              ) : null}

              <Field label="Email" htmlFor="register-email">
                <Input
                  id="register-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </Field>

              <Field label="Name" htmlFor="register-name">
                <Input
                  id="register-name"
                  type="text"
                  autoComplete="name"
                  maxLength={60}
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>

              <Field
                label="Password"
                htmlFor="register-password"
                hint="At least 8 characters."
                error={passwordTooShort ? "Password must be at least 8 characters." : null}
              >
                <Input
                  id="register-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </Field>

              <Button
                type="submit"
                variant="primary"
                disabled={busy || passwordTooShort || email.length === 0 || name.trim().length === 0}
              >
                {busy ? "Creating…" : "Create account"}
              </Button>
            </form>

            <p className="mt-4 text-[13px] text-ink-muted">
              Already registered?{" "}
              <Link to={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-accent hover:underline">
                Sign in
              </Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
