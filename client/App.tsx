import { useEffect } from "react";
import { ToastHost } from "@/components/Toast";
import { AppRoutes } from "@/routes";
import { useAuthStore } from "@/store/authStore";

export function App() {
  const init = useAuthStore((s) => s.init);

  useEffect(() => {
    void init();
  }, [init]);

  return (
    <>
      <AppRoutes />
      <ToastHost />
    </>
  );
}
