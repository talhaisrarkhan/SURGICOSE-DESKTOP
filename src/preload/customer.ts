/**
 * The customer screen's bridge (contextBridge, sandboxed). It exposes `window.kiosk` and
 * nothing else: the product list at this customer's price and "send order". No other part
 * of the app can be reached from the customer screen, and the main process also refuses
 * every other call from this page.
 */
import { contextBridge, ipcRenderer } from "electron";
import { CH, type AppearanceState, type KioskApi, type Result } from "@shared/api";
import { applyAppearanceAttrs } from "@shared/appearance";

class ApiError extends Error {
  constructor(
    message: string,
    public field?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const call =
  <I, O>(channel: string) =>
  async (input?: I): Promise<O> => {
    const r = (await ipcRenderer.invoke(channel, input)) as Result<O>;
    if (!r.ok) throw new ApiError(r.error, r.field);
    return r.data;
  };

const kiosk: KioskApi = {
  data: call(CH.kioskData),
  order: call(CH.kioskOrder),
  onChange: (cb) => {
    const fn = () => cb();
    ipcRenderer.on(CH.evKiosk, fn);
    ipcRenderer.on(CH.evDataChanged, fn);
    return () => {
      ipcRenderer.removeListener(CH.evKiosk, fn);
      ipcRenderer.removeListener(CH.evDataChanged, fn);
    };
  },
};

contextBridge.exposeInMainWorld("kiosk", kiosk);

const initial = ipcRenderer.sendSync(CH.appearanceInitial) as AppearanceState;
const paint = () => document.documentElement && applyAppearanceAttrs(document.documentElement, initial.appearance, initial.dark);
paint();
document.addEventListener("DOMContentLoaded", paint, { once: true });
ipcRenderer.on(CH.evAppearance, (_e, a: AppearanceState) => document.documentElement && applyAppearanceAttrs(document.documentElement, a.appearance, a.dark));
