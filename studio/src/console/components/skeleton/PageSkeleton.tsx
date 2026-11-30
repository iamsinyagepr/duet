import { CardShape } from "./CardShape";
import { FilterPanelShape } from "./FilterPanelShape";
import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";
import { platform } from "../../../platform";
import { CARD_GRID, CARD_GRID_DESKTOP } from "../../constants/shell/index";

/** A business page: its toolbar, a grid of cards, and the filters beside them. */
export function PageSkeleton({ label = "page" }: { label?: string }) {
  // The desktop app keeps filters in the title bar: no column for them.
  const rail = Boolean(platform().windowFrame);
  return (
    <Loading label={label} className={rail ? "mt-6" : "mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_272px]"}>
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-48 rounded-lg" />
          <Skeleton className="ml-auto h-7 w-36 rounded-full" />
        </div>
        <div className={rail ? CARD_GRID_DESKTOP : CARD_GRID}>
          {[0, 1, 2, 3, 4, 5, 6, 7].slice(0, rail ? 8 : 6).map((index) => (
            <CardShape key={index} avatar={index % 2 === 0} index={index} />
          ))}
        </div>
      </div>
      {!rail && <FilterPanelShape />}
    </Loading>
  );
}
