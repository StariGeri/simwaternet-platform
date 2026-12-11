'use client';

import { ReactNode } from 'react';
import { useIsDark } from '@/hooks/use-is-dark';

const ACCENTS = {
  blue: { dot: 'bg-blue-500', glow: 'shadow-blue-400/50', hoverDark: 'hover:text-blue-400', hoverLight: 'hover:text-blue-600' },
  green: { dot: 'bg-green-500', glow: 'shadow-green-400/50', hoverDark: 'hover:text-green-400', hoverLight: 'hover:text-green-600' },
  cyan: { dot: 'bg-cyan-500', glow: 'shadow-cyan-400/50', hoverDark: 'hover:text-cyan-400', hoverLight: 'hover:text-cyan-600' },
  purple: { dot: 'bg-purple-500', glow: 'shadow-purple-400/50', hoverDark: 'hover:text-purple-400', hoverLight: 'hover:text-purple-600' },
  amber: { dot: 'bg-amber-500', glow: 'shadow-amber-400/50', hoverDark: 'hover:text-amber-400', hoverLight: 'hover:text-amber-600' },
} as const;

interface FloatingCardProps {
  title: string;
  accent: keyof typeof ACCENTS;
  collapsed: boolean;
  onToggle: () => void;
  children: ReactNode;
}

/**
 * A glassy panel floating over the map. Collapsed, it shrinks to a coloured
 * dot so it stays out of the way of the network.
 */
export const FloatingCard = ({ title, accent, collapsed, onToggle, children }: FloatingCardProps) => {
  const isDark = useIsDark();
  const colors = ACCENTS[accent];
  const glass = `${isDark ? 'bg-black/20 border-white/10 shadow-lg' : 'bg-white/90 border-gray-200 shadow-md'} backdrop-blur-md border`;
  const name = title.toLowerCase();

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onToggle}
        aria-label={`Expand ${name}`}
        className={`${glass} block rounded-full p-3 ${isDark ? 'hover:bg-black/30' : 'hover:bg-white'} transition-all duration-200`}
      >
        <div className={`w-3 h-3 ${colors.dot} rounded-full ${isDark ? `shadow-lg ${colors.glow}` : 'shadow-sm'}`}></div>
      </button>
    );
  }

  return (
    <div className={`w-80 ${glass} rounded-xl p-4`}>
      <h3 className="mb-3">
        <button
          type="button"
          onClick={onToggle}
          aria-label={`Collapse ${name}`}
          className={`${isDark ? `text-white ${colors.hoverDark}` : `text-gray-900 ${colors.hoverLight}`} font-semibold flex items-center gap-2 transition-colors`}
        >
          <span className={`w-2 h-2 ${colors.dot} rounded-full`}></span>
          {title}
        </button>
      </h3>
      {children}
    </div>
  );
};
