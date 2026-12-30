"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * every: seconds. Laptops send every 5 minutes; a little later the new total is in.
 * While the page is open and in front: reload it when something new should have arrived. Hidden tabs wait.
 */
export default function ActivityRefresh({ at, every = 320 }) {
  const router = useRouter();
  useEffect(() => {
    const EVERY = every * 1000;
    let due = Math.max(Date.parse(at) + EVERY, Date.now() + 20e3);
    let timer;
    const check = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      if (Date.now() >= due) {
        due = Date.now() + EVERY;
        router.refresh();
      }
      timer = setTimeout(check, due - Date.now() + 50);
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [at, every, router]);
  return null;
}
