import { Check } from "lucide-react";
import type { ComponentPropsWithoutRef } from "react";
import "./checkbox.css";

export function Checkbox(props: Omit<ComponentPropsWithoutRef<"input">, "type">) {
  return (
    <span className="planner-checkbox">
      <input {...props} type="checkbox" />
      <Check size={16} aria-hidden />
    </span>
  );
}
