

export function ResetButton({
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
      className="studio-config-reset"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      Reset
    </button>
  );
}
