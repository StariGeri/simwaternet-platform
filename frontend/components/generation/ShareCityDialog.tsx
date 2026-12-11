"use client";

import { useCallback, useEffect, useState } from "react";
import { Share2, X, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getCityShares, shareCity, unshareCity, ShareEntry } from "@/server/cities";
import { readFromServer } from "@/lib/server-read";
import { useToast } from "@/hooks/use-toast";

interface ShareCityDialogProps {
  cityId: number;
  cityName: string;
}

export default function ShareCityDialog({ cityId, cityName }: ShareCityDialogProps) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [shares, setShares] = useState<ShareEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadShares = useCallback(async () => {
    setLoading(true);
    const result = await readFromServer(() => getCityShares(cityId)).catch(
      (error: Error) => ({ success: false as const, error: error.message }),
    );
    if (result.success) {
      setShares(result.data);
    } else {
      toast({ title: "Could not load whom it is shared with", description: result.error, variant: "destructive" });
    }
    setLoading(false);
  }, [cityId, toast]);

  useEffect(() => {
    if (open) {
      void loadShares();
    }
  }, [open, loadShares]);

  const handleShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;

    setSubmitting(true);
    const result = await shareCity(cityId, email.trim());
    if (result.success) {
      setEmail("");
      await loadShares();
      toast({ title: "City shared", description: `Shared with ${result.data.email}` });
    } else {
      toast({ title: "Failed to share", description: result.error, variant: "destructive" });
    }
    setSubmitting(false);
  };

  const handleUnshare = async (userId: number, userEmail: string) => {
    const result = await unshareCity(cityId, userId);
    if (result.success) {
      setShares((prev) => prev.filter((s) => s.user_id !== userId));
      toast({ title: "Share removed", description: `Removed ${userEmail}` });
    } else {
      toast({ title: "Failed to remove share", description: result.error, variant: "destructive" });
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0"
          aria-label={`Share ${cityName}`}
          onClick={(e) => e.stopPropagation()}
        >
          <Share2 className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>Share &quot;{cityName}&quot;</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleShare} className="flex gap-2 mt-4">
          <Input
            type="email"
            placeholder="Enter email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={submitting}
          />
          <Button type="submit" disabled={submitting || !email.trim()}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Share"}
          </Button>
        </form>

        <div className="mt-4">
          <h4 className="text-sm font-medium text-muted-foreground mb-2">
            Shared with
          </h4>
          {loading ? (
            <div className="flex justify-center py-4">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : shares.length === 0 ? (
            <p className="text-sm text-muted-foreground py-2">
              Not shared with anyone yet.
            </p>
          ) : (
            <ul className="space-y-2">
              {shares.map((share) => (
                <li
                  key={share.user_id}
                  className="flex items-center justify-between rounded-md border px-3 py-2"
                >
                  <span className="text-sm">{share.email}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                    onClick={() => handleUnshare(share.user_id, share.email)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
