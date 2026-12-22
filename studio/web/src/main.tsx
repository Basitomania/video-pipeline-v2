import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { Router } from "wouter";
import { TooltipProvider } from "@/components/ui/tooltip";
import { guarded } from "@/lib/leave"; // first: see there
import { qc } from "@/lib/api";
import { App } from "@/app";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={qc}><TooltipProvider delayDuration={300}><Router aroundNav={guarded}><App /></Router><Toaster theme="dark" position="top-right" toastOptions={{ style: { background: "var(--popover)", border: "1px solid var(--border)", color: "var(--foreground)", fontFamily: "inherit" } }} /></TooltipProvider></QueryClientProvider>,
);
