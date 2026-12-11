"use client";

import { useQuery } from "@tanstack/react-query";
import { getCities } from "@/server/cities";
import { readFromServer } from "@/lib/server-read";

export const useCitiesQuery = () => {
  return useQuery({
    queryKey: ["cities"],
    queryFn: () => readFromServer(() => getCities()),
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
  });
};
