import { ask } from "../components/Dialogs";

export const deletePurchase = (p: { id: string; name: string; received: boolean }, done?: () => void) =>
  ask({
    title: `Delete purchase ${p.name}?`,
    text: p.received ? "Its items leave your stock and you no longer owe this amount. You can put it back from Deleted items." : "It had not arrived yet, so your stock does not change. You can put it back from Deleted items.",
    run: () => window.api.purchases.remove(p.id),
    done,
  });
