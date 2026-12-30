import type { ScriptoriumApi } from "../../shared/api.ts";

declare global {
  interface Window {
    scriptorium: ScriptoriumApi;
  }
}
