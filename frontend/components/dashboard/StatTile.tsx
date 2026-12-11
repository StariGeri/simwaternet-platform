import { Card, CardContent } from '@/components/ui/card';

interface StatTileProps {
  label: string;
  value: string;
  unit?: string;
  /** What puts the value in context: where it comes from or what it is measured against. */
  detail?: string;
}

/** One figure of a run. */
export function StatTile({ label, value, unit, detail }: StatTileProps) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tracking-tight">
          {value}
          {unit && <span className="ml-1 text-base font-normal text-muted-foreground">{unit}</span>}
        </p>
        {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
      </CardContent>
    </Card>
  );
}
