"use client";
import { usePathname } from "next/navigation";
import Studio from "@/components/studio";
export default function Page() {
  return <Studio path={usePathname()} />;
}
