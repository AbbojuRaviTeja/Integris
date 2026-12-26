import { redirect } from "next/navigation";

// This page was folded into the home page; old links still work.
export default function Route() {
  redirect("/");
}
