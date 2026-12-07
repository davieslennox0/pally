import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";

const root = createRoot(document.getElementById("root")!);
const path = location.pathname;

if (path === "/" || path === "/index.html") {
  // Landing page: its own small chunk, no wallet libraries.
  const Landing = lazy(() => import("./landing/Landing"));
  root.render(<StrictMode><Suspense fallback={null}><Landing /></Suspense></StrictMode>);
} else if (path === "/app" || path.startsWith("/app/")) {
  const AppRoot = lazy(() => import("./AppRoot"));
  root.render(<StrictMode><Suspense fallback={null}><AppRoot /></Suspense></StrictMode>);
} else {
  // Old paths (/m/…, /o/…, /c/…, /x/…, /me, …) moved under /app. Share links keep working.
  location.replace(`/app${path}${location.search}${location.hash}`);
}
