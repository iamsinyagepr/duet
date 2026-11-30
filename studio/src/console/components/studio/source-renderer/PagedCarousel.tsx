import { type ReactNode, useState } from "react";
import { MdChevronLeft, MdChevronRight } from "react-icons/md";

/**
 * A Carousel in the preview: one item at a time, paged (the fitted preview
 * doesn't scroll). Dots (showDots) jump to an item; arrows show when asked
 * for (showArrows), and always when there are no dots, so it can be paged.
 * Paging lands on whole items, so snap changes nothing here.
 */
export function PagedCarousel({
  children,
  gap,
  width,
  showDots = false,
  showArrows = false,
  sourceAttributes,
}: {
  sourceAttributes?: Record<string, string | undefined>;
  children: ReactNode[];
  gap: number;
  width: number;
  showDots?: boolean;
  showArrows?: boolean;
}) {
  const [page, setPage] = useState(0);
  const index = Math.min(page, Math.max(0, children.length - 1));
  return (
    <div {...sourceAttributes} className="source-carousel">
      <div style={{ width, maxWidth: "100%" }}>{children[index]}</div>
      {children.length > 1 && (
        <div className="source-carousel-controls">
          {(showArrows || !showDots) && (
            <button
              type="button"
              aria-label="Previous preview item"
              disabled={index === 0}
              onClick={() => setPage(index - 1)}
            >
              <MdChevronLeft />
            </button>
          )}
          {showDots ? (
            <span className="source-carousel-dots" role="group" aria-label="Items">
              {children.map((_, dot) => (
                <button
                  key={dot}
                  type="button"
                  aria-label={`Item ${dot + 1} of ${children.length}`}
                  aria-current={dot === index || undefined}
                  onClick={() => setPage(dot)}
                />
              ))}
            </span>
          ) : (
            <span>
              {index + 1} / {children.length}
            </span>
          )}
          {(showArrows || !showDots) && (
            <button
              type="button"
              aria-label="Next preview item"
              disabled={index === children.length - 1}
              onClick={() => setPage(index + 1)}
            >
              <MdChevronRight />
            </button>
          )}
        </div>
      )}
      <span style={{ display: "block", height: gap }} />
    </div>
  );
}
