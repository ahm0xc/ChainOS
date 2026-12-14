import { Outlet } from "@hamur/adapter-react";

import { Toaster } from "#app/components/ui/toast";
import { TooltipProvider } from "#app/components/ui/tooltip";

import "./globals.css";

export default function App() {
  return (
    <Toaster>
      <TooltipProvider>
        <Outlet />
      </TooltipProvider>
    </Toaster>
  );
}
