import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";
import { CardShape } from "./CardShape";
import { platform } from "../../../platform";
import { CARD_GRID, CARD_GRID_DESKTOP } from "../../constants/shell/index";

/** A grid of cards, laid out like CardGrid (with its dashed "add" tile first, where the page has one). */
export function CardsSkeleton({
  label,
  count = platform().windowFrame ? 8 : 6,
  avatar = true,
  add = false,
}: {
  label: string;
  count?: number;
  avatar?: boolean;
  /** The grid starts with a dashed "add" tile on this page. */
  add?: boolean;
}) {
  return (
    <Loading label={label} className={platform().windowFrame ? CARD_GRID_DESKTOP : CARD_GRID}>
      {add && (
        <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-hairline">
          <Skeleton className="h-10 w-10 rounded-full" />
          <Skeleton className="h-3 w-20" />
        </div>
      )}
      {Array.from({ length: add ? count - 1 : count }, (_, index) => (
        <CardShape key={index} avatar={avatar} index={index} />
      ))}
    </Loading>
  );
}
