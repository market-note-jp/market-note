"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

export default function NewsRedirect() {
  const fallback = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (!fallback.current) return;
    const destination = new URL(fallback.current.href);
    const company = new URLSearchParams(window.location.search).get("company")?.trim();
    if (company) {
      destination.searchParams.set("q", company.slice(0, 300));
      destination.hash = "news-results";
    }
    window.location.replace(destination.href);
  }, []);

  return <Link className="text-link" href="/news" prefetch={false} ref={fallback}>ニュース検索へ</Link>;
}
