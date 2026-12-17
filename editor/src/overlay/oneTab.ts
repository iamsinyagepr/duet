// One editor per project: two tabs on the same project both save, both
// reload on each rebuild and both drive the phone, and each undoes the
// other's edits. The newest tab wins. Tabs on this site say hello on a
// BroadcastChannel; one that hears a newer tab closes itself, or, where the
// browser won't let a page close a tab it didn't open, goes to a small page
// (the editor's /__duet/elsewhere) that holds nothing open, with a button to
// take the editor back.
import { elsewhereURL } from "../host/channel";

type Hello = { type: "hello"; id: string; born: number };

export function oneTab() {
  // Only the tab itself: a Devices frame is part of its tab.
  if (window.top !== window || typeof BroadcastChannel === "undefined") return;
  const me: Hello = { type: "hello", id: Math.random().toString(36).slice(2), born: Date.now() };
  const channel = new BroadcastChannel("duet-editor-tabs");
  let retired = false;
  channel.onmessage = (event: MessageEvent<Hello>) => {
    const other = event.data;
    if (retired || other?.type !== "hello" || other.id === me.id) return;
    // Newer than this one (or as new, and the larger id): this one goes.
    if (other.born > me.born || (other.born === me.born && other.id > me.id)) {
      retired = true;
      channel.close();
      window.close();
      // Still here: the browser keeps tabs a page didn't open.
      setTimeout(() => location.replace(elsewhereURL(location.href)), 150);
    } else {
      // An older tab that missed this one's hello (it was busy loading): say it again.
      channel.postMessage(me);
    }
  };
  channel.postMessage(me);
}
