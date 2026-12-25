import { ExternalLink, LogOut, Settings } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Avatar } from "@/components/Avatar";
import { Brand } from "@/components/Brand";
import { Button } from "@/components/Button";
import { useAuthStore } from "@/store/authStore";

export function AppsPage() {
  const user = useAuthStore((s) => s.user);
  const apps = useAuthStore((s) => s.apps);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();

  const signOut = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <main className="min-h-full bg-surface-sunken">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-14 w-full max-w-4xl items-center justify-between gap-4 px-5">
          <Brand />
          <div className="flex items-center gap-3">
            {user ? (
              <Link
                to="/account"
                className="flex items-center gap-2 rounded-sm px-2 py-1 text-[13px] text-ink-soft hover:bg-surface-muted"
              >
                <Avatar name={user.name} src={user.avatarUrl} colorKey={user.id} size="sm" />
                <span>{user.name}</span>
              </Link>
            ) : null}
            <Button variant="ghost" size="sm" icon={<LogOut size={14} />} onClick={() => void signOut()}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-4xl px-5 py-8">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-ink">Brdysch Ecosystem</h1>
            <p className="mt-0.5 text-[13px] text-ink-muted">
              Signed in as <span className="font-medium text-ink-soft">{user?.email}</span>
            </p>
          </div>
          <Link to="/account">
            <Button size="sm" icon={<Settings size={14} />}>
              Account settings
            </Button>
          </Link>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {apps.map((app) => (
            <a
              key={app.id}
              href={app.url}
              className="flex flex-col justify-between rounded-md border border-line bg-surface p-5 shadow-xs transition-shadow hover:border-line-strong hover:shadow-sm"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-semibold text-ink">{app.name}</h2>
                  <ExternalLink size={14} className="text-ink-muted" />
                </div>
                <p className="mt-1.5 text-[13px] text-ink-muted">{app.description}</p>
              </div>
              <div className="mt-4 text-[12px] font-medium text-accent">{app.url}</div>
            </a>
          ))}
        </div>
      </div>
    </main>
  );
}
