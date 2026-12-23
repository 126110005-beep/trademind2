"use client";

import { Moon, Sun } from "lucide-react";
import { IconButton } from "../ui/icon-button";
import { setTheme, useTheme } from "./preferences";

export function ThemeToggle() {
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <IconButton label={`Switch to ${next} theme`} onClick={() => setTheme(next)}>
      {theme === "dark" ? <Sun aria-hidden /> : <Moon aria-hidden />}
    </IconButton>
  );
}
