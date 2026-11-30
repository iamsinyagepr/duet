/**
 * "Connect a business": optional, and the only time Duet Studio signs in to
 * anything. Studio works on your own project folders without it; connected
 * to a Tillset business (its control plane's address and your sign-in there),
 * the preview can show that business's live data and the project can be
 * released to its storefront builds and web deploys.
 *
 * The address is remembered on this device (storage); the sign-in is the
 * API client's own session (src/api/client.ts), kept where the platform
 * keeps secrets (the desktop keychain, the browser's storage).
 */
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import type { Membership } from "../api/types";
import { api, session } from "../api/client";
import { storage } from "../platform";

const ADDRESS_KEY = "duet.studio.tillset-api";
const CHANGED = "duet-studio-connection";

/** Where Tillset's control plane is, when a business is connected; null when none is. */
export function connectedApi(): string | null {
  try {
    const value = storage.get(ADDRESS_KEY);
    return value && session.get() ? value : null;
  } catch {
    return null;
  }
}

/** The address the API client talks to: the connected business's, else the build's default (unused until connected). */
export function apiBase(): string {
  try {
    return storage.get(ADDRESS_KEY) || import.meta.env.VITE_API_URL || "https://api.upskalelabs.dev";
  } catch {
    return import.meta.env.VITE_API_URL || "https://api.upskalelabs.dev";
  }
}

/** Remembers the address to connect to (before signing in there). */
export function setApiAddress(address: string) {
  storage.set(ADDRESS_KEY, address.trim().replace(/\/+$/, ""));
  window.dispatchEvent(new Event(CHANGED));
}

/** Connected: the sign-in is kept, and everything that reads the connection updates. */
export function connected(token: string) {
  session.set(token);
  window.dispatchEvent(new Event(CHANGED));
}

/** Disconnects: forgets the sign-in (and with it the business's data); the address stays for next time. */
export function disconnect() {
  session.clear();
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The connected address, or null; re-renders when it changes. */
export function useConnection(): string | null {
  return useSyncExternalStore(subscribe, connectedApi, () => null);
}

/**
 * The businesses the connected sign-in belongs to ([] when nothing is
 * connected): what release and live data pick a business from, as the
 * console's account did.
 */
export function useMemberships(): Membership[] {
  const address = useConnection();
  const me = useQuery({ queryKey: ["me", address], queryFn: api.me, enabled: Boolean(address), retry: false });
  return address ? (me.data?.memberships ?? []) : [];
}
