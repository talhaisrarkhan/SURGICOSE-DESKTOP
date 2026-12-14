import type { Api, KioskApi } from "@shared/api";

declare global {
  interface Window {
    api: Api;
    /** Only on the customer screen (src/preload/customer.ts). */
    kiosk: KioskApi;
  }
}
export {};
