import { Users } from "lucide-react";
import { badgeVariants } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * Marks a city the user sees only because its owner shared it with them: they
 * can look at it and its simulations, not change it. A span, so that it can
 * stand inside a line of text. `compact` says only "Shared", for a row that
 * has the city's name next to it; the rest of the sentence is then its tooltip,
 * and still there for a screen reader.
 */
export function SharedBadge({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <span
      className={cn(badgeVariants({ variant: "secondary" }), "shrink-0 gap-1 whitespace-nowrap font-medium", className)}
      title={compact ? "Shared with you" : undefined}
    >
      <Users className="h-3 w-3" aria-hidden="true" />
      Shared
      <span className={compact ? "sr-only" : undefined}> with you</span>
    </span>
  );
}
