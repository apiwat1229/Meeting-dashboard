"use client";

import { createTheme, MantineProvider } from "@mantine/core";
import type { ReactNode } from "react";

const font = '"Noto Sans Thai Variable", sans-serif';
const theme = createTheme({
  primaryColor: "navy",
  primaryShade: 7,
  colors: { navy: ["#eef2f9", "#dbe3f0", "#b5c5e0", "#8ca5d0", "#6a8ac3", "#547abb", "#4971b8", "#3a60a2", "#2c4b82", "#1b2945"] },
  fontFamily: font,
  headings: { fontFamily: font, fontWeight: "700" },
  defaultRadius: "md",
});

export function BoardProvider({ children }: { children: ReactNode }) {
  return <MantineProvider theme={theme} forceColorScheme="light">{children}</MantineProvider>;
}
