/**
 * The customer screen: a second window on the shop PC where a customer browses the products
 * at their own price and sends an order. It loads its own page (customer.html) with its own
 * preload (window.kiosk only), so nothing else in the app can be reached from it.
 *
 * With a second display it opens full screen there (a screen facing the customer); on one
 * display it opens as a normal window that staff can close.
 */
import { BrowserWindow, screen } from "electron";
import { join } from "node:path";
import { CH, type CustomerScreenState } from "@shared/api";

export class CustomerScreen {
  private win: BrowserWindow | null = null;
  private customerId: string | null = null;

  constructor(
    private readonly o: {
      /** Loads customer.html into the window. */
      load: (w: BrowserWindow) => void;
      main: () => BrowserWindow | null;
      icon: string;
      background: () => string;
      /** The open state changed (to refresh the button on New sale). */
      onChange: () => void;
    },
  ) {}

  state(): CustomerScreenState {
    return { open: !!this.win, customerId: this.customerId };
  }

  /** The customer the screen is serving now (null: walk-in). Orders are saved for this customer. */
  currentCustomer(): string | null {
    return this.customerId;
  }

  open(customerId: string | null): CustomerScreenState {
    this.customerId = customerId;
    if (this.win) {
      // Already open: show the new customer's prices, and start a fresh order.
      this.win.webContents.send(CH.evKiosk);
      this.win.show();
      return this.state();
    }
    const main = this.o.main();
    const here = main ? screen.getDisplayMatching(main.getBounds()) : screen.getPrimaryDisplay();
    const other = screen.getAllDisplays().find((d) => d.id !== here.id);
    const w = new BrowserWindow({
      ...(other ? { x: other.bounds.x, y: other.bounds.y, width: other.bounds.width, height: other.bounds.height, fullscreen: true } : { width: 1280, height: 800 }),
      minWidth: 900,
      minHeight: 600,
      show: false,
      title: "SURGICOZ: order here",
      backgroundColor: this.o.background(),
      autoHideMenuBar: true,
      icon: this.o.icon,
      webPreferences: {
        preload: join(__dirname, "../preload/customer.js"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false,
      },
    });
    w.removeMenu();
    w.once("ready-to-show", () => {
      if (!other) w.maximize();
      w.show();
    });
    w.on("closed", () => {
      this.win = null;
      this.o.onChange();
    });
    this.win = w;
    this.o.load(w);
    this.o.onChange();
    return this.state();
  }

  close(): CustomerScreenState {
    this.win?.close();
    this.win = null;
    return this.state();
  }

  /** Tells staff an order came in: the app's taskbar button flashes until they look. */
  notifyStaff() {
    const m = this.o.main();
    if (!m || m.isFocused()) return;
    m.flashFrame(true);
    m.once("focus", () => m.flashFrame(false));
  }
}
