import { createContext } from "react";
import { PageMenuRegistry } from "../../../components/pageMenu";
import type { PageMenus } from "../../../components/pageMenu";

export const Registry = createContext<PageMenuRegistry | null>(null);

export const EMPTY: PageMenus[] = [];
