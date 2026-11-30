import { useContext } from "react";
import { LivePreviewContext } from "../../../constants/studio/live-preview-context/index";

export const useLivePreview = () => useContext(LivePreviewContext);
