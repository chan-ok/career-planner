import { useText } from "@/src/Preferences";
import { Select as Base } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { useId, type RefObject } from "react";

type Props = {
  label: string;
  options: readonly string[];
  optionLabel?: (value: string) => string;
  triggerLabel?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (next: string) => void;
  dialog?: RefObject<HTMLDialogElement | null>;
};
export function Select({
  label,
  options,
  optionLabel,
  triggerLabel,
  name,
  value,
  defaultValue,
  onChange,
  dialog,
}: Props) {
  const t = useText();
  label = t(label);
  const id = useId();
  const items = options.map((value) => ({
    value,
    label: optionLabel ? optionLabel(value) : t(value || "전체"),
  }));
  const picker = (
    <Base.Root<string>
      name={name}
      items={items}
      value={value}
      defaultValue={
        value === undefined ? (defaultValue ?? options[0]) : undefined
      }
      onValueChange={(v) => {
        if (v !== null) onChange?.(v);
      }}
    >
      <Base.Trigger
        id={id}
        className="choice"
        aria-label={label}
        aria-description={triggerLabel ? items.find((item) => item.value === value)?.label : undefined}
      >
        {triggerLabel
          ? <span className="choice-value">{triggerLabel}</span>
          : <Base.Value className="choice-value" />}
        <Base.Icon className="choice-icon">
          <ChevronDown size={16} aria-hidden />
        </Base.Icon>
      </Base.Trigger>
      <Base.Portal container={dialog}>
        <Base.Positioner
          className="choice-position"
          align="start"
          sideOffset={5}
          alignItemWithTrigger={false}
          positionMethod="fixed"
        >
          <Base.Popup className="choice-menu">
            <Base.List className="choice-list">
              {items.map((item) => (
                <Base.Item
                  key={item.value}
                  value={item.value}
                  className="choice-item"
                >
                  <Base.ItemText>{item.label}</Base.ItemText>
                  <Base.ItemIndicator>
                    <Check size={16} aria-hidden />
                  </Base.ItemIndicator>
                </Base.Item>
              ))}
            </Base.List>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
  return dialog ? (
    <div className="choice-field">
      <label htmlFor={id}>{label}</label>
      {picker}
    </div>
  ) : (
    picker
  );
}
