'use client';

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';

/**
 * Whether the dark theme is active.
 *
 * The server cannot know the visitor's theme, so the first render (on the
 * server and during hydration) is always light and the real theme applies
 * right after mounting. Reading the theme directly during render made the
 * server and the browser disagree, which left dark-mode pages half light.
 */
export function useIsDark(): boolean {
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return mounted && resolvedTheme === 'dark';
}
