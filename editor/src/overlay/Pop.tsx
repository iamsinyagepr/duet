// A popover above a control of the Devices bar: drawn in the portals' layer
// (above the code panel and Claude, which sit beside the device), opening
// upward from the bar, and toward the middle of the window.
import { forwardRef, useLayoutEffect, useState, type HTMLAttributes, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { portalRoot } from "../host/portal";

export const Pop = forwardRef<
  HTMLDivElement,
  {
    anchor: RefObject<HTMLElement>;
    className?: string;
    children: ReactNode;
  } & Omit<HTMLAttributes<HTMLDivElement>, "className" | "children" | "style">
>(function Pop({ anchor, className = "", children, ...rest }, ref) {
  const [place, setPlace] = useState<{ bottom: number; left?: number; right?: number; maxHeight: number }>();
  useLayoutEffect(() => {
    const measure = () => {
      const element = anchor.current;
      const view = element?.ownerDocument.defaultView;
      if (!element || !view) return;
      const box = element.getBoundingClientRect();
      const bottom = view.innerHeight - box.top + 8;
      const maxHeight = Math.max(160, box.top - 16);
      setPlace(
        box.left + box.width / 2 > view.innerWidth / 2
          ? { bottom, right: Math.max(8, view.innerWidth - box.right), maxHeight }
          : { bottom, left: Math.max(8, box.left), maxHeight },
      );
    };
    measure();
    const view = anchor.current?.ownerDocument.defaultView;
    view?.addEventListener("resize", measure);
    return () => view?.removeEventListener("resize", measure);
  }, [anchor]);
  return createPortal(
    <div {...rest} ref={ref} className={"duet-bar-pop " + className} style={place ?? { visibility: "hidden" }}>
      {children}
    </div>,
    portalRoot(),
  );
});
