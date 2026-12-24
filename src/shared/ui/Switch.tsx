export function Switch({
  label,
  checked,
  disabled,
  set,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  set: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => set(!checked)}
    >
      <span aria-hidden />
      {label}
    </button>
  );
}
