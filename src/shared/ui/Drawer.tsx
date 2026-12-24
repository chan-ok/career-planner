import type { ComponentPropsWithRef } from "react";
/** Modal side panel. The editor owns showModal(), cancel and focus restoration. */
export function Drawer(props: ComponentPropsWithRef<"dialog">) {
  return <dialog {...props} className="drawer" />;
}
