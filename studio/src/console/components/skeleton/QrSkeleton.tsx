import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";

const SIZE = 9;
/** The three corner squares every QR code has, so it reads as one before it arrives. */
const finder = (row: number, col: number) =>
  [
    [0, 0],
    [0, SIZE - 3],
    [SIZE - 3, 0],
  ].some(([r, c]) => row >= r! && row < r! + 3 && col >= c! && col < c! + 3);
/** A fixed scatter for the rest, the same every time. */
const filled = (row: number, col: number) => finder(row, col) || (row * 7 + col * 13 + row * col) % 3 === 0;

/** A QR code assembling itself, square by square, while the real one is made. */
export function QrSkeleton({ label = 'the code' }: { label?: string }) {
  return (
    <Loading label={label} small>
      {Array.from({ length: SIZE * SIZE }, (_, index) => {
        const row = Math.floor(index / SIZE);
        const col = index % SIZE;
        return filled(row, col) ? <Skeleton key={index} className="aspect-square rounded-[3px]" /> : <span key={index} />;
      })}
    </Loading>
  );
}
