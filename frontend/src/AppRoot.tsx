/** The app (everything under /app): router with basename, wallet/auth providers, styles. */
import "./polyfill";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./lib/wallet";
import "./styles/kit.css";
import "./styles/app.css";

export default function AppRoot() {
  return (
    <BrowserRouter basename="/app">
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  );
}
