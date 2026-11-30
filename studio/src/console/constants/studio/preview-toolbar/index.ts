import { MdPhoneIphone, MdTabletMac, MdDesktopWindows } from "react-icons/md";

export const screens = [
  { id: "mobile", label: "Mobile", Icon: MdPhoneIphone },
  { id: "tablet", label: "Tablet", Icon: MdTabletMac },
  { id: "desktop", label: "Desktop", Icon: MdDesktopWindows },
] as const;
