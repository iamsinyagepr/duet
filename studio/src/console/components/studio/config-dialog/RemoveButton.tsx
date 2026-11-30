

export function RemoveButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="studio-config-reset studio-config-remove"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      Remove
    </button>
  );
}
