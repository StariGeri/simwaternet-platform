"use server";

import {
  dehydrate,
  HydrationBoundary,
  QueryClient,
} from "@tanstack/react-query";
import { getCities } from "@/server/cities";
import WaterSystemPageContent from "@/components/generation/CitySystemPageContent";

export default async function Page() {
  const queryClient = new QueryClient();
  // Prefetch the 'cities' query on the server
  await queryClient.prefetchQuery({
    queryKey: ["cities"],
    queryFn: getCities,
  });
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <WaterSystemPageContent />
    </HydrationBoundary>
  );
}
