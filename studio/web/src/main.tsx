import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { qc } from "@/lib/api";
import { App } from "@/app";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={qc}><TooltipProvider delayDuration={300}><App /><Toaster theme="dark" position="top-right" toastOptions={{ style: { background: "var(--popover)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "inherit" } }} /></TooltipProvider></QueryClientProvider>,
);
