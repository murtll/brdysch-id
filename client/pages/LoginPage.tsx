import { isExternalRedirect, resolveSafeNextUrl } from "@shared/redirect";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { describeApiError, errorCodeOf, errorText } from "@/api/client";
import { Brand } from "@/components/Brand";
import { Button } from "@/components/Button";
import { EmailVerification } from "@/components/EmailVerification";
import { Field, Input } from "@/components/Field";
import { GoogleButton } from "@/components/GoogleButton";
import { useAuthStore } from "@/store/authStore";

export function LoginPage() {
  const [params] = useSearchParams();
  const status = useAuthStore((s) => s.status);
  const allowedOrigins = useAuthStore((s) => s.allowedOrigins);
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  const next = resolveSafeNextUrl(params.get("next"), allowedOrigins, "/apps");

  const [email, setEmail] = useState("");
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

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const address = email.trim();
      await login(address, password);
      goNext(next);
    } catch (err) {
      if (errorCodeOf(err) === "email_not_verified") {
        setPassword("");
        setError(null);
        setPendingEmail(email.trim());
        return;
      }
      setError(describeApiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="relative flex min-h-full flex-col items-center justify-center gap-6 bg-surface-sunken px-4 py-10">
      <Brand />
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
            <h1 className="text-lg font-semibold text-ink">Sign in</h1>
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

              <Field label="Email" htmlFor="login-email">
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </Field>

              <Field label="Password" htmlFor="login-password">
                <Input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </Field>

              <Button type="submit" variant="primary" disabled={busy || email.length === 0 || password.length === 0}>
                {busy ? "Signing in…" : "Sign in"}
              </Button>
            </form>

            <p className="mt-4 text-[13px] text-ink-muted">
              No account?{" "}
              <Link to={`/register?next=${encodeURIComponent(next)}`} className="font-medium text-accent hover:underline">
                Create one
              </Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
