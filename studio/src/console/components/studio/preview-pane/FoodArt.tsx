import { MdLocalDining } from "react-icons/md";

export function FoodArt({ name }: { name: string }) {
  return (
    <div
      className="fixture-art"
      role="img"
      aria-label={`Illustration of ${name}`}
    >
      <span className="fixture-art-orbit" />
      <MdLocalDining />
      <span className="fixture-art-speck" />
    </div>
  );
}
