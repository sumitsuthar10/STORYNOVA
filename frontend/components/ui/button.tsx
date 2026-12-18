import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
const variants = cva(
  "inline-flex items-center justify-center gap-2 rounded-xl font-medium cursor-pointer disabled:opacity-50",
  { variants: { variant: { default: "primary", outline: "outlineBtn" } } },
);
export function Button({
  asChild,
  variant = "default",
  className = "",
  ...props
}: React.ComponentProps<"button"> & {
  asChild?: boolean;
  variant?: "default" | "outline";
}) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp className={variants({ variant }) + " " + className} {...props} />
  );
}
