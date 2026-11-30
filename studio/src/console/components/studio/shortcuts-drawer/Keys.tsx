import { mac } from "../../../constants/studio/shortcuts-drawer/index";

export function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="studio-shortcut-keys">
      {keys.map((key, index) => (
        <kbd key={index}>{key === "Ctrl" && mac ? "⌘" : key}</kbd>
      ))}
    </span>
  );
}
