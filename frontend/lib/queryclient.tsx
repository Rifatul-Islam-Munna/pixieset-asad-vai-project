"use client";
import React, { useEffect } from "react";
import { invalidateBilling, invalidateRelated, cacheTarget } from "./cache-invalidation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
// Preserve default behavior for unrelated modules; tune freshness per audited query.
const queryClient = new QueryClient();
const QueryClint = ({ children }: { children: React.ReactNode }) => {
  useEffect(() => {
    const billingChanged = () => void invalidateBilling(queryClient);
    const contactsChanged = () => void invalidateRelated(queryClient, [cacheTarget(["client-contacts"])]);
    window.addEventListener("gallerista-billing-changed", billingChanged);
    window.addEventListener("gallerista-contacts-changed", contactsChanged);
    return () => {
      window.removeEventListener("gallerista-billing-changed", billingChanged);
      window.removeEventListener("gallerista-contacts-changed", contactsChanged);
    };
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      {process.env.NODE_ENV === "development" && (
        <ReactQueryDevtools buttonPosition="bottom-right" />
      )}

      {children}
    </QueryClientProvider>
  );
};

export default QueryClint;
