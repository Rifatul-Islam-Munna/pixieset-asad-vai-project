// Central asynchronous dialog service. Never block the browser main thread.
export type AppDialogRequest = {
  id: number;
  kind: "confirm" | "prompt" | "alert";
  message: string;
  initialValue: string;
  inputType?: "email"|"text";
  title: string;
  actionLabel: string;
  cancelLabel: string;
  destructive: boolean;
};
type DialogResult = boolean | string | null;
type Pending = { request: AppDialogRequest; resolve: (value: DialogResult) => void };
let sequence = 0;
let pending: Pending[] = [];
const listeners = new Set<() => void>();
function publish() { for (const listener of listeners) listener(); }
export function subscribeAppDialog(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function getAppDialog(): AppDialogRequest | null { return pending[0]?.request ?? null; }
export function getServerAppDialog(): null { return null; }

function confirmLabels(message: string) {
  const text = message.toLowerCase();
  if (text.includes("unsaved changes") && !text.startsWith("replace")) {
    return { title: "Leave without saving?", actionLabel: "Discard changes", cancelLabel: "Keep editing", destructive: true };
  }
  if (/^create (event|appointment)\?/.test(text)) return { title: "Confirm creation", actionLabel: "Create", cancelLabel: "Cancel", destructive: false };
  if (text.startsWith("replace")) return { title: "Replace content?", actionLabel: "Replace content", cancelLabel: "Keep editing", destructive: true };
  if (/^(permanently )?delete\b/.test(text)) return { title: "Delete this item?", actionLabel: "Delete", cancelLabel: "Cancel", destructive: true };
  if (text.startsWith("remove")) return { title: "Remove this item?", actionLabel: "Remove", cancelLabel: "Cancel", destructive: true };
  if (text.startsWith("cancel ")) return { title: "Cancel this item?", actionLabel: "Confirm cancellation", cancelLabel: "Keep item", destructive: true };
  if (text.startsWith("send ")) return { title: "Send now?", actionLabel: "Send", cancelLabel: "Cancel", destructive: false };
  if (text.startsWith("revert")) return { title: "Revert to draft?", actionLabel: "Revert", cancelLabel: "Cancel", destructive: true };
  if (text.startsWith("unlink")) return { title: "Unlink gallery?", actionLabel: "Unlink", cancelLabel: "Cancel", destructive: true };
  if (text.startsWith("revoke")) return { title: "Revoke access?", actionLabel: "Revoke", cancelLabel: "Cancel", destructive: true };
  if (text.startsWith("disable")) return { title: "Disable subscription?", actionLabel: "Disable", cancelLabel: "Cancel", destructive: true };
  if (text.startsWith("regenerate")) return { title: "Regenerate link?", actionLabel: "Regenerate", cancelLabel: "Cancel", destructive: true };
  if (text.startsWith("block")) return { title: "Block user?", actionLabel: "Block", cancelLabel: "Cancel", destructive: true };
  if (/receipt|received/.test(text)) return { title: "Confirm payment", actionLabel: "Confirm payment", cancelLabel: "Cancel", destructive: false };
  return { title: "Confirm action", actionLabel: "Continue", cancelLabel: "Cancel", destructive: false };
}

type DialogTranslator = (message:string)=>string;
function enqueue(kind: AppDialogRequest["kind"], message: string, initialValue = "", translate:DialogTranslator = value=>value, displayMessage?:string) {
  return new Promise<DialogResult>((resolve) => {
    const labels = kind === "confirm" ? confirmLabels(message) : {
      title: kind === "alert" ? "Notice" : /email/i.test(message) ? "Email address" : /link|url/i.test(message) ? "Add link" : /payment|pay\?/i.test(message) ? "Payment method" : "Enter details",
      actionLabel: kind === "alert" ? "OK" : "Continue",
      cancelLabel: "Cancel",
      destructive: false,
    };
    pending.push({ request: { id: ++sequence, kind, message:displayMessage??translate(message), initialValue, inputType:/email/i.test(message)?"email":"text", ...labels, title:translate(labels.title), actionLabel:translate(labels.actionLabel), cancelLabel:translate(labels.cancelLabel) }, resolve });
    publish();
  });
}
export function confirmAction(message: string, translate?:DialogTranslator, displayMessage?:string): Promise<boolean> {
  return enqueue("confirm", message, "", translate, displayMessage).then(value => value === true);
}
export function promptAction(message: string, initialValue = "", translate?:DialogTranslator, displayMessage?:string): Promise<string | null> {
  return enqueue("prompt", message, initialValue, translate, displayMessage).then(value => typeof value === "string" ? value : null);
}
export function alertAction(message: string, translate?:DialogTranslator, displayMessage?:string): Promise<void> {
  return enqueue("alert", message, "", translate, displayMessage).then(() => undefined);
}
export function resolveAppDialog(id: number, value: DialogResult) {
  const current = pending[0];
  if (!current || current.request.id !== id) return;
  pending = pending.slice(1);
  publish();
  current.resolve(value);
}
