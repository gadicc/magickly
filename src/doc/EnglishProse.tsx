import Box from "@mui/material/Box";
import { type Theme, ThemeProvider, useTheme } from "@mui/material/styles";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";
import React from "react";
import { prefixer } from "stylis";

const proseCacheOptions = {
  key: "ritual-ltr",
  enableCssLayer: true,
  stylisPlugins: [prefixer],
};
/** Physical MUI styles as well as text direction follow the English ritual. */
export function EnglishProse({
  children,
  className,
  bodyRef,
}: {
  children: React.ReactNode;
  className?: string;
  /** Reader geometry belongs to the actual prose root, without an extra wrapper. */
  bodyRef?: React.Ref<HTMLDivElement>;
}) {
  // useTheme supplies MUI's complete default for isolated readers as well.
  const outer = useTheme();
  const theme = React.useMemo<Theme>(
    () => ({ ...outer, direction: "ltr" }),
    [outer],
  );
  return (
    <AppRouterCacheProvider options={proseCacheOptions}>
      <ThemeProvider theme={theme}>
        <Box ref={bodyRef} className={className} lang="en" dir="ltr">
          {children}
        </Box>
      </ThemeProvider>
    </AppRouterCacheProvider>
  );
}
